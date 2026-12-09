/* Every video on the page streams through here.
   Each clip exists in two tiers: as encoded (hd, the default) and a fallback at half size capped near 1.5 Mbit/s (sd; the
   film at 720p) that any 2 Mbit/s link plays in real time. A load takes sd only when the visitor asked for less data
   (Save-Data, 2g) or hd actually stalled; the stall holds sd for a while (longer each time) and a fast download brings
   hd back. A bar over each video shows how much of it has arrived. Only videos near the viewport use the network, the
   clip a section shows next arrives while the reader watches this one, and errors and stalled connections heal. */
const conn = navigator.connection || {};
const NEAR = "150% 0px";  // nearer than this a video keeps loading; further away it parks (stops downloading) after PARK
const PARK = 2500, SLOW_START = 4000, REBUFFER = 1500, STUCK = 8000, HOLD = 45000, FAST = 1.5, TRIES = 6, AHEAD = 4, CALM = 3000, SHOW_BAR = 250;
const S = { tiers: {}, hold: 0, demoted: 0, tight: -1e9, warm: new Map(), feeds: new Set(), fetched: new Set() };
const feeds = new WeakMap(), hosts = new Map(), bars = new WeakMap();
const noop = () => {};
const lean = () => conn.saveData || /^(slow-)?2g$/.test(conn.effectiveType || "");
const tight = () => performance.now() - S.tight < CALM;
// Seconds buffered past the playhead.
const ahead = (v) => {
  const b = v.buffered, t = v.currentTime;
  for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.1 && b.end(i) > t) return b.end(i) - t;
  return 0;
};
// Seconds of the clip downloaded so far, wherever the ranges lie.
const covered = (v) => {
  let s = 0;
  for (let i = 0; i < v.buffered.length; i++) s += v.buffered.end(i) - v.buffered.start(i);
  return s;
};

export const url = (key, tier) => `assets/media/${tier === "sd" ? "sd/" : ""}${key}.mp4`;

export async function initMedia() {
  S.tiers = await fetch("assets/media/tiers.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  setInterval(watch, 400);
  addEventListener("online", () => S.feeds.forEach((f) => f.failed && f.retry(0)));
}

export function pick(key) {
  return S.tiers[key]?.sd && (lean() || performance.now() < S.hold) ? "sd" : "hd";
}

class Feed {
  constructor(v) {
    this.v = v;
    const on = (type, fn) => v.addEventListener(type, fn);
    on("loadedmetadata", () => { if (this.at != null) { v.currentTime = this.at; this.at = null; } this.paint(); });
    on("loadeddata", () => { this.first = true; this.tries = 0; this.failed = false; this.busy(false); });
    on("timeupdate", () => { if (this.at == null && v.readyState >= 2) this.t = v.currentTime; });
    on("progress", () => { this.seen = performance.now(); this.idle = false; this.check(); this.probe(); this.paint(); });
    on("loadstart", () => { this.idle = false; });
    on("suspend", () => { if (!this.done) { this.throttled = true; this.idle = true; this.check(); this.paint(); } });
    on("waiting", () => { this.waiting ||= performance.now(); });
    for (const type of ["playing", "canplay", "pause"]) on(type, () => { this.waiting = 0; });
    on("play", () => { this.want = true; if (!this.first) this.asked = performance.now(); if (this.parked && this.near) this.unpark(); });
    on("pause", () => { this.want = false; });
    on("error", () => this.fail());
  }

  load(tier, at = null, resume = this.want) {
    const v = this.v, now = performance.now();
    Object.assign(this, { tier, at, first: false, done: false, throttled: false, idle: false, probed: false, waiting: 0, start: now, asked: now, seen: now });
    v.src = url(this.key, tier);
    if (resume) v.play().catch(noop);
    this.paint();
  }
  // Same clip, other tier (or the same one again), from where it is now.
  swap(tier) { this.restored = true; this.load(tier, this.v.readyState >= 1 ? this.v.currentTime : this.at, this.want); }
  retry(delay) {
    clearTimeout(this.timer);
    const at = this.at ?? this.t ?? null, sd = S.tiers[this.key]?.sd, resume = this.want;
    const tier = sd && this.tries >= 2 ? (this.tier === "hd" ? "sd" : "hd") : this.tier;  // a missing or broken file: try the other tier
    this.failed = false;
    this.timer = setTimeout(() => { if (!this.dead && !this.parked) { this.restored = true; this.load(tier, at, resume); } }, delay);
  }
  fail() {
    const v = this.v;
    if (this.dead || this.parked || !v.getAttribute("src") || v.error?.code === 1) return;
    if (++this.tries > TRIES) { this.failed = true; this.busy(false); return; }
    this.retry(Math.min(15000, 700 * 2 ** (this.tries - 1)) * (0.75 + Math.random() / 2));
  }

  get full() {
    const d = this.v.duration;
    return d > 0 && covered(this.v) >= d - 0.3;
  }
  // Downloaded, or the browser paused fetching with plenty buffered (it stops about 15 s ahead): time to fetch what comes next.
  check() {
    if (this.done || !(this.full || (this.idle && covered(this.v) >= 10))) return;
    this.done = true;
    this.paint();
    this.onfull?.();
  }

  // A lite clip that fills quickly shows the link has recovered: bring hd back, from where it is (once ~6 s have arrived).
  probe() {
    const t = S.tiers[this.key], v = this.v, c = covered(v);
    if (this.probed || this.tier !== "sd" || !t || lean() || S.demoted >= 3 || this.restored || !this.near || !(v.duration > 0) || c < Math.min(6, v.duration - 0.3)) return;
    this.probed = true;
    if ((t.sd * 1000 * c) / Math.max(0.2, (performance.now() - this.start) / 1000) > t.hd * 1000 * FAST) {
      S.hold = 0;
      this.swap("hd");
    }
  }

  // The bar over the video: shown while its download is in progress, with how much has arrived.
  paint() {
    const ui = this.ui;
    if (!ui) return;
    const v = this.v, t = S.tiers[this.key], d = v.duration, now = performance.now();
    const show = !this.parked && !this.dead && !this.failed && !this.done && !this.idle && !!v.getAttribute("src") && now - this.start > SHOW_BAR;
    ui.classList.toggle("loading", show);
    if (!show) return;
    let bar = bars.get(ui);
    if (!bar) {
      bar = Object.assign(document.createElement("div"), { className: "ld", innerHTML: "<b></b><em></em>" });
      bar.setAttribute("aria-hidden", "true");
      ui.append(bar);
      bars.set(ui, bar);
    }
    const frac = d > 0 ? Math.min(1, covered(v) / d) : 0, mb = t && d > 0 ? (t[this.tier] * d) / 8000 : 0;
    const text = d > 0
      ? `Loading ${Math.floor(frac * 100)}%${mb ? ` \u00b7 ${(frac * mb).toFixed(1)} of ${mb.toFixed(1)} MB` : ""}${this.tier === "sd" ? (lean() ? " \u00b7 data saver" : " \u00b7 lite quality") : ""}`
      : "Loading\u2026";
    bar.style.setProperty("--ld", frac.toFixed(3));
    if (bar.lastChild.textContent !== text) bar.lastChild.textContent = text;
  }

  park(yielding = false) {
    const v = this.v;
    if ((this.near && !yielding) || !this.parkable || this.parked || this.done || this.dead || !v.getAttribute("src")) return;
    Object.assign(this, { parked: true, yielded: yielding, resume: this.want, at: v.readyState >= 1 ? v.currentTime : this.at });
    v.removeAttribute("src");
    v.load();
    this.busy(false);
    this.paint();
  }
  unpark() {
    if (!this.parked || (this.yielded && !this.want && !this.onScreen() && tight())) return;
    this.parked = this.yielded = false;
    this.restored = true;
    this.load(pick(this.key), this.at, this.resume || this.want);
  }

  busy(on) {
    if (!this.ui || this.ui.classList.contains("buffering") === on) return;
    if (on && !this.ui.querySelector(":scope > .buf")) this.ui.append(Object.assign(document.createElement("i"), { className: "buf" }));
    this.ui.classList.toggle("buffering", on);
  }
  onScreen() { return !!hosts.get(this.host)?.inView; }
}

const inView = new IntersectionObserver((entries) => entries.forEach((e) => {
  const h = hosts.get(e.target);
  if (h) h.inView = e.isIntersecting;
}));

const near = new IntersectionObserver((entries) => entries.forEach((e) => {
  const h = hosts.get(e.target);
  if (!h) return;
  h.near = e.isIntersecting;
  for (const f of h.feeds) {
    f.near = h.near;
    clearTimeout(f.parkTimer);
    if (f.near && f.failed) { f.tries = 0; f.retry(0); }
    if (f.near) f.unpark();
    else f.parkTimer = setTimeout(() => f.park(), PARK);
  }
}), { rootMargin: NEAR });

function attach(f, host) {
  if (f.host === host) return;
  hosts.get(f.host)?.feeds.delete(f);
  f.host = host;
  let h = hosts.get(host);
  if (!h) { hosts.set(host, (h = { near: true, inView: false, feeds: new Set() })); near.observe(host); inView.observe(host); }
  h.feeds.add(f);
  f.near = h.near;
}

// One supervisor per element: give it a clip and it streams the right tier, gated by `host`'s distance to the viewport,
// with a spinner on `ui` while a wanted frame is late. The caller keeps owning play/pause and its own seeks.
export function feed(v, key, { host = v.parentElement, ui = null, park = true, onfull = null } = {}) {
  let f = feeds.get(v);
  if (!f) feeds.set(v, (f = new Feed(v)));
  Object.assign(f, { key, ui, parkable: park, onfull, tries: 0, failed: false, dead: false, parked: false, restored: false });
  S.feeds.add(f);
  if (host) attach(f, host);
  const tier = pick(key);
  const have = [tier, tier === "hd" ? "sd" : "hd"].find((x) => v.getAttribute("src") === url(key, x));
  if (have) {  // already loading (a prefetched element, or the same clip again)
    const now = performance.now();
    Object.assign(f, { tier: have, at: null, first: v.readyState >= 2, done: false, idle: false, start: now, asked: now, seen: now, restored: true });
    f.check();
    f.paint();
  } else f.load(tier);
  return f;
}

// Stop a video's download now (a removed element otherwise keeps loading until it is collected).
export function drop(v) {
  if (!v) return;
  const f = feeds.get(v);
  if (f) {
    Object.assign(f, { dead: true, onfull: null });
    clearTimeout(f.timer);
    clearTimeout(f.parkTimer);
    f.busy(false);
    f.paint();
    S.feeds.delete(f);
    hosts.get(f.host)?.feeds.delete(f);
  }
  v.pause();
  v.removeAttribute("src");
  v.load();
  v.remove();
}

// The next clip a section will show, loaded quietly into `host` so it starts at once; claim() hands it over.
export function warm(key, host) {
  if (!key || !host || lean() || tight() || S.warm.has(key)) return;
  const tier = pick(key);
  if (["hd", "sd"].some((x) => host.querySelector(`video[src="${url(key, x)}"]`))) return;
  const v = Object.assign(document.createElement("video"), { muted: true, playsInline: true, preload: "auto", className: "vsrc" });
  v.setAttribute("aria-hidden", "true");
  v.src = url(key, tier);
  host.append(v);
  S.warm.set(key, { v, tier });
  for (const [k, w] of S.warm) if (S.warm.size > 2) { S.warm.delete(k); drop(w.v); }
}
export function claim(key) {
  const w = S.warm.get(key);
  if (!w) return null;
  S.warm.delete(key);
  if (w.tier === pick(key) || w.v.readyState >= 3) return w.v;
  drop(w.v);
  return null;
}
// A pointer resting on a choice starts loading what it will show, a beat before the click lands.
export function intent(el, keyOf, host) {
  let timer = 0;
  el.addEventListener("pointerenter", (e) => {
    if (e.pointerType !== "mouse" || performance.now() < S.hold) return;
    timer = setTimeout(() => warm(keyOf(), host), 90);
  });
  for (const type of ["pointerleave", "pointerdown"]) el.addEventListener(type, () => clearTimeout(timer));
}
// Small files the page reuses through the HTTP cache.
export function prefetch(key) {
  const u = url(key, pick(key));
  if (lean() || tight() || S.fetched.has(u)) return;
  S.fetched.add(u);
  fetch(u, { priority: "low" }).then((r) => r.blob()).catch(() => S.fetched.delete(u));
}

// Every 0.4 s: the network goes to what the reader is watching (an off-screen video still loading yields while a
// watched one is short of buffer), the progress bar and spinner, a stall (hd → sd), and connections that stopped delivering.
function watch() {
  const now = performance.now();
  for (const f of S.feeds) {
    if (f.want && !f.done && !f.parked && !f.failed && f.v.getAttribute("src") && (!f.first || ahead(f.v) < AHEAD)) S.tight = now;
  }
  for (const f of S.feeds) {
    const v = f.v;
    if (!v.isConnected) { drop(v); continue; }
    if (f.parked) {
      if (f.yielded && f.near && (f.want || f.onScreen() || !tight())) f.unpark();
      continue;
    }
    if (tight() && !f.want && !f.onScreen()) f.park(true);
    f.paint();
    if (f.parked || f.failed || !v.getAttribute("src")) { f.busy(false); continue; }
    const late = !f.want ? 0 : !f.first ? now - f.asked : f.waiting ? now - f.waiting : 0;
    f.busy(late > 400);
    const t = S.tiers[f.key];
    if (f.tier === "hd" && t?.sd && f.near && late > (f.first ? REBUFFER : SLOW_START)) {
      if (now >= S.hold) S.demoted++;
      S.hold = Math.max(S.hold, now + HOLD * 2 ** Math.min(S.demoted - 1, 4));  // each new stall holds sd twice as long
      f.swap("sd");
    } else if (late > STUCK && now - f.seen > STUCK - 2000) {
      if (++f.tries > TRIES) { f.failed = true; f.busy(false); } else f.swap(f.tier);
    }
  }
}
