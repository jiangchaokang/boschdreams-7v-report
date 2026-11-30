import { feed, claim, drop, warm } from "./media.js";

export const CAM = { FW: "Front", CR: "Right", RR: "Rear right", RT: "Rear", RL: "Rear left", CL: "Left", FT: "Tele" };
export const SEVEN = ["CL", "FW", "FT", "CR", "RL", "RT", "RR"];
export const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches || location.search.includes("still");
export const dpr = () => Math.min(devicePixelRatio || 1, 2);
export const FPS = 10;  // every atlas is encoded at 10 fps
export const RVFC = "requestVideoFrameCallback" in HTMLVideoElement.prototype;

// Cover-fit atlas rect r = [x, y, w, h] into a cw x ch canvas (tiles share the source aspect, so nothing is cut).
// An sd frame is the atlas at scale img.k: its rects scale with it, one pixel in so no neighbouring tile bleeds in.
export function blit(ctx, img, r, cw, ch) {
  const k = img.k || 1, e = k < 1 ? 1 : 0, x = r[0] * k + e, y = r[1] * k + e, w = r[2] * k - 2 * e, h = r[3] * k - 2 * e;
  const s = Math.max(cw / w, ch / h);
  ctx.drawImage(img, x + (w - cw / s) / 2, y + (h - ch / s) / 2, cw / s, ch / s, 0, 0, cw, ch);
}
// Size a canvas to its box at device resolution; true when it changed.
export function fit(cv) {
  const w = Math.round(cv.clientWidth * dpr()), h = Math.round(cv.clientHeight * dpr());
  if (cv.width === w && cv.height === h) return false;
  Object.assign(cv, { width: w, height: h });
  return true;
}

/* Seven canvases fed by one atlas video: every view, and every layer of it, stays frame-locked.
   Layers: a base (`layer`), an overlay blended at `mix` (`over`) and a `wipeLayer` left of the `wipe` x. */
export class Rig {
  constructor(el, manifest, opts = {}) {
    Object.assign(this, { el, manifest, layer: "tiles", over: "layout", mix: 0, wipe: null, wipeLayer: "layout", visible: false, userPaused: reduced, loop: true, onframe: null }, opts);
    this.tiles = (opts.order || SEVEN).map((cam) => {
      const b = document.createElement(opts.swap ? "button" : "div");
      if (opts.swap) b.type = "button";
      b.className = "tile";
      b.dataset.cam = b.dataset.slot = cam;
      b.innerHTML = `<canvas aria-hidden="true"></canvas><span class="tag">${CAM[cam]}</span>`;
      b.canvas = b.firstChild;
      b.ctx = b.canvas.getContext("2d", { alpha: false });
      return b;
    });
    el.prepend(...this.tiles);
    this.host = opts.watch || el;
    if (opts.swap) for (const t of this.tiles) t.addEventListener("click", () => this.focus(t.dataset.cam));
    new ResizeObserver(() => this.resize()).observe(el);
    new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.sync(); }, { threshold: 0.02 }).observe(this.host);
    document.addEventListener("visibilitychange", () => this.sync());
    if (el.dataset.clip) this.setClip(el.dataset.clip);
  }

  // Any view can be the big one: a click swaps it with the main tile.
  focus(cam) {
    const main = this.tiles.find((x) => x.dataset.slot === "FW"), t = this.tiles.find((x) => x.dataset.cam === cam);
    if (!t || t === main) return;
    [t.dataset.cam, main.dataset.cam] = [main.dataset.cam, t.dataset.cam];
    for (const x of [t, main]) x.lastChild.textContent = CAM[x.dataset.cam];
    this.draw();
    this.el.dispatchEvent(new Event("focus-cam"));
  }

  // Device pixels per atlas pixel of the largest view, so a small rig streams the sd tier.
  needOf(name) {
    const clip = this.manifest[name] || {}, base = clip[this.layer] || clip.tiles || Object.values(clip).find((x) => x?.FW);
    return Math.max(0, ...this.tiles.map((t) => (t.clientWidth * dpr()) / (base?.[t.dataset.cam]?.[2] || Infinity)));
  }

  setClip(name, at = 0) {
    if (this.cur?.name === name) {
      if (at && Math.abs(this.cur.v.currentTime - at) > 0.2) this.time = at;
      this.sync();
      return;
    }
    const need = this.needOf(name);
    const v = claim(name, need) || Object.assign(document.createElement("video"), { muted: true, playsInline: true, preload: "auto", className: "vsrc" });
    v.loop = this.loop;
    v.setAttribute("aria-hidden", "true");
    drop(this.cur?.v);  // its last frame stays in the buffer until the new clip's first frame replaces it
    const poster = Object.assign(new Image(), { src: `assets/media/${name}.webp` });
    const cur = (this.cur = { name, clip: this.manifest[name], v, poster, seek: at, lastF: -1, frameAt: 0, rvfc: 0, pumping: false });
    if (v.parentNode !== this.el) this.el.append(v);
    feed(v, name, { need, host: this.host, ui: this.el, onfull: () => {
      const next = this.cur === cur && this.next?.();
      if (next) warm(next, this.el, this.needOf(next));
    } });
    const show = () => { this.grab(v); this.onframe?.(v); };
    // One copy per presented frame (requestVideoFrameCallback); the rAF pump only stands in where that is missing or throttled.
    const step = () => {
      if (this.cur !== cur) return;
      cur.frameAt = performance.now();
      cur.lastF = Math.floor(v.currentTime * FPS + 1e-3);
      if (v.readyState >= 2) show();
      cur.rvfc = v.requestVideoFrameCallback(step);
    };
    const kick = () => {
      if (!RVFC) return;
      if (cur.rvfc) v.cancelVideoFrameCallback(cur.rvfc);
      cur.rvfc = v.requestVideoFrameCallback(step);
    };
    cur.pump = () => {
      cur.pumping = false;
      if (this.cur !== cur || !this.visible || document.hidden || v.paused) return;
      const f = Math.floor(v.currentTime * FPS + 1e-3);
      if (v.readyState >= 2 && f !== cur.lastF && performance.now() - cur.frameAt > 250) { cur.lastF = f; show(); }
      cur.pumping = true;
      requestAnimationFrame(cur.pump);
    };
    // Every (re)load of the element (first load, a retry, a tier switch, back from parking) lands here.
    const meta = () => { if (this.cur === cur && cur.seek) { v.currentTime = cur.seek; cur.seek = 0; } };
    const data = () => {
      if (this.cur !== cur) return;
      meta();
      show();
      kick();
      this.sync();
    };
    v.addEventListener("loadedmetadata", meta);
    v.addEventListener("loadeddata", data);
    v.addEventListener("canplay", () => { if (this.cur === cur) this.sync(); });
    v.addEventListener("seeked", () => { if (this.cur === cur && v.readyState >= 2) show(); });
    for (const t of ["play", "pause", "ended"]) v.addEventListener(t, () => {
      if (this.cur !== cur) return;
      if (t === "play") this.pumpOn();
      this.el.dispatchEvent(new Event(t === "ended" ? "ended" : "playstate"));
    });
    poster.onload = () => this.cur === cur && v.readyState < 2 && this.grab(poster);
    if (v.readyState >= 1) meta();
    if (v.readyState >= 2) data();
    this.sync();
  }

  // One copy per decoded frame: every tile and overlay then reads identical pixels.
  grab(img) {
    const b = (this.buf ||= document.createElement("canvas")), w = img.videoWidth || img.naturalWidth, h = img.videoHeight || img.naturalHeight;
    if (!w) return;
    if (b.width !== w || b.height !== h) { Object.assign(b, { width: w, height: h }); this.bctx = b.getContext("2d", { alpha: false }); }
    (this.bctx || b.getContext("2d", { alpha: false })).drawImage(img, 0, 0);
    this.bufClip = this.cur.clip;
    b.k = this.bufClip?.size ? w / this.bufClip.size[0] : 1;
    this.draw();
  }

  get video() { return this.cur.v; }
  get playing() { return !!(this.cur?.v && !this.cur.v.paused); }
  get time() { return this.cur?.v?.currentTime || 0; }
  set time(t) {
    if (!this.cur?.v) return;
    if (this.cur.v.readyState >= 1) { this.cur.v.currentTime = t; this.cur.seek = 0; }
    else this.cur.seek = t;
  }
  toggle() { this.userPaused = this.playing; this.sync(); }
  pumpOn() {
    const cur = this.cur;
    if (cur?.pump && !cur.pumping) { cur.pumping = true; requestAnimationFrame(cur.pump); }
  }
  sync() {
    const v = this.cur?.v;
    if (!v) return;
    if (this.visible && !this.userPaused && !document.hidden) {
      if (v.paused) v.play().catch(() => {});
      this.pumpOn();
    } else if (!v.paused) v.pause();
  }

  resize() {
    for (const t of this.tiles) fit(t.canvas);
    this.draw();
  }

  draw() {
    if (!this.cur || !this.buf || !this.bufClip) return;
    const clip = this.bufClip, img = this.buf;
    const k = dpr(), base = clip[this.layer] || clip.tiles || Object.values(clip).find((x) => x?.FW), over = this.mix > 0 && clip[this.over], wipe = this.wipe != null && clip[this.wipeLayer];
    for (const t of this.tiles) {
      const { ctx } = t, cw = t.canvas.width, ch = t.canvas.height, cam = t.dataset.cam;
      if (!cw || !base?.[cam]) continue;
      blit(ctx, img, base[cam], cw, ch);
      if (over) {
        ctx.globalAlpha = this.mix;
        blit(ctx, img, over[cam], cw, ch);
        ctx.globalAlpha = 1;
      }
      if (wipe) {
        const wx = Math.min(cw, (this.wipe - t.offsetLeft) * k);
        if (wx > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, wx, ch);
          ctx.clip();
          blit(ctx, img, wipe[cam], cw, ch);
          ctx.restore();
        }
        if (wx > 0 && wx < cw) { ctx.fillStyle = "rgba(255,255,255,.9)"; ctx.fillRect(wx - k, 0, 2 * k, ch); }
      }
    }
  }
}
