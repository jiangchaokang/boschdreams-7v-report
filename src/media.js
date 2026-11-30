/* Every video on the page streams through here.
   Each clip exists in two tiers: as encoded (hd) and at half size with its bitrate capped near 1.5 Mbit/s (sd; the film
   at 720p), so a 2 Mbit/s link plays any sd clip in real time. A load takes sd when the screen cannot show more than sd
   holds or the link cannot carry hd in real time; a stall drops the session to sd for two minutes. Only videos near the
   viewport use the network, the clip a section shows next arrives while the reader watches this one, and network errors
   and stalls heal themselves. */
const conn = navigator.connection || {};
const NEAR = "150% 0px";  // nearer than this a video keeps loading; further away it parks (stops downloading) after PARK
const PARK = 2500, SLOW_START = 4000, REBUFFER = 1500, STUCK = 8000, HOLD = 120000, HEADROOM = 1.3, TRIES = 6, AHEAD = 4, CALM = 3000;
const S = { tiers: {}, bps: 0, hold: 0, tight: -1e9, warm: new Map(), feeds: new Set(), fetched: new Set() };
const feeds = new WeakMap(), hosts = new Map();
const noop = () => {};
const lean = () => conn.saveData || /2g|3g/.test(conn.effectiveType || "");
const tight = () => performance.now() - S.tight < CALM;
// Seconds buffered past the playhead.
const ahead = (v) => {
  const b = v.buffered, t = v.currentTime;
  for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.1 && b.end(i) > t) return b.end(i) - t;
  return 0;
};

export const url = (key, tier) => `assets/media/${tier === "sd" ? "sd/" : ""}${key}.mp4`;

export async function initMedia() {
  S.tiers = await fetch("assets/media/tiers.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  S.bps = Math.max(startupRate(), (conn.downlink || 0) * 1e6);
  setInterval(watch, 500);
  addEventListener("online", () => S.feeds.forEach((f) => f.failed && f.retry(0)));
}

// A first guess at the link: the page's own files, bytes over the time any of them was arriving.
function startupRate() {
  const es = performance.getEntriesByType("resource").filter((e) => e.transferSize > 30000 && e.responseEnd > e.responseStart)
    .sort((a, b) => a.responseStart - b.responseStart);
  let bytes = 0, busy = 0, end = 0;
  for (const e of es) {
    bytes += e.transferSize;
    busy += Math.max(0, e.responseEnd - Math.max(e.responseStart, end));
    end = Math.max(end, e.responseEnd);
  }
  return busy > 30 ? (bytes * 8 * 1000) / busy : 0;
}
const sample = (bps) => { S.bps = S.bps ? 0.5 * S.bps + 0.5 * Math.min(bps, 2e8) : bps; };

// need: device pixels per hd source pixel of the largest view (0 when unknown).
export function pick(key, need = 0) {
  const t = S.tiers[key];
  if (!t?.sd) return "hd";
  if (lean() || (need > 0 && need <= t.k * 1.25) || performance.now() < S.hold) return "sd";
  return S.bps && S.bps < t.hd * 1000 * HEADROOM ? "sd" : "hd";
}

class Feed {
  constructor(v) {
    this.v = v;
    const on = (type, fn) => v.addEventListener(type, fn);
    on("loadedmetadata", () => { if (this.at != null) { v.currentTime = this.at; this.at = null; } });
    on("loadeddata", () => { this.first = true; this.tries = 0; this.failed = false; this.busy(false); });
    on("timeupdate", () => { if (this.at == null && v.readyState >= 2) this.t = v.currentTime; });
    on("progress", () => { this.seen = performance.now(); this.check(); });
    on("suspend", () => { if (!this.done) this.throttled = true; });
    on("waiting", () => { this.waiting ||= performance.now(); });
    for (const type of ["playing", "canplay", "pause"]) on(type, () => { this.waiting = 0; });
    on("play", () => { this.want = true; if (!this.first) this.asked = performance.now(); if (this.parked && this.near) this.unpark(); });
    on("pause", () => { this.want = false; });
    on("error", () => this.fail());
  }

  load(tier, at = null, resume = this.want) {
    const v = this.v, now = performance.now();
    Object.assign(this, { tier, at, first: false, done: false, throttled: false, waiting: 0, start: now, asked: now, seen: now });
    v.src = url(this.key, tier);
    if (resume) v.play().catch(noop);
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
    const v = this.v, b = v.buffered, d = v.duration;
    return d > 0 && b.length === 1 && b.start(0) <= 0.25 && b.end(0) >= d - 0.3;
  }
  // Fully downloaded: an honest throughput sample when nothing throttled or cached it, and time to fetch what comes next.
  check() {
    if (this.done || !this.full) return;
    this.done = true;
    const t = S.tiers[this.key], secs = (performance.now() - this.start) / 1000;
    if (t && !this.throttled && !this.restored && secs > 0.2) sample((t[this.tier] * 1000 * this.v.duration) / secs);
    this.onfull?.();
  }

  park(yielding = false) {
    const v = this.v;
    if ((this.near && !yielding) || !this.parkable || this.parked || this.done || this.dead || !v.getAttribute("src")) return;
    Object.assign(this, { parked: true, yielded: yielding, resume: this.want, at: v.readyState >= 1 ? v.currentTime : this.at });
    v.removeAttribute("src");
    v.load();
    this.busy(false);
  }
  unpark() {
    if (!this.parked || (this.yielded && !this.want && !this.onScreen() && tight())) return;
    this.parked = this.yielded = false;
    this.restored = true;
    this.load(pick(this.key, this.need), this.at, this.resume || this.want);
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
export function feed(v, key, { need = 0, host = v.parentElement, ui = null, park = true, onfull = null } = {}) {
  let f = feeds.get(v);
  if (!f) feeds.set(v, (f = new Feed(v)));
  Object.assign(f, { key, need, ui, parkable: park, onfull, tries: 0, failed: false, dead: false, parked: false, restored: false });
  S.feeds.add(f);
  if (host) attach(f, host);
  const tier = pick(key, need);
  const have = [tier, tier === "hd" ? "sd" : "hd"].find((x) => v.getAttribute("src") === url(key, x));
  if (have) {  // already loading (a prefetched element, or the same clip again)
    const now = performance.now();
    Object.assign(f, { tier: have, at: null, first: v.readyState >= 2, done: false, start: now, asked: now, seen: now, restored: true });
    f.check();
  } else f.load(tier);
  return f;
}

// Switch tier if the screen now needs another one (the film entering full screen).
export function retier(v, need) {
  const f = feeds.get(v);
  if (!f || f.parked || f.dead) return;
  f.need = need;
  const tier = pick(f.key, need);
  if (tier !== f.tier) f.swap(tier);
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
    S.feeds.delete(f);
    hosts.get(f.host)?.feeds.delete(f);
  }
  v.pause();
  v.removeAttribute("src");
  v.load();
  v.remove();
}

// The next clip a section will show, loaded quietly into `host` so it starts at once; claim() hands it over.
export function warm(key, host, need = 0) {
  if (!key || !host || lean() || tight() || S.warm.has(key)) return;
  const tier = pick(key, need);
  if (["hd", "sd"].some((x) => host.querySelector(`video[src="${url(key, x)}"]`))) return;
  const v = Object.assign(document.createElement("video"), { muted: true, playsInline: true, preload: "auto", className: "vsrc" });
  v.setAttribute("aria-hidden", "true");
  v.src = url(key, tier);
  host.append(v);
  S.warm.set(key, { v, tier });
  for (const [k, w] of S.warm) if (S.warm.size > 2) { S.warm.delete(k); drop(w.v); }
}
export function claim(key, need = 0) {
  const w = S.warm.get(key);
  if (!w) return null;
  S.warm.delete(key);
  if (w.tier === pick(key, need) || w.v.readyState >= 3) return w.v;
  drop(w.v);
  return null;
}
// A pointer resting on a choice starts loading what it will show, a beat before the click lands.
export function intent(el, keyOf, host, needOf = () => 0) {
  let timer = 0;
  el.addEventListener("pointerenter", (e) => {
    if (e.pointerType !== "mouse" || performance.now() < S.hold) return;
    timer = setTimeout(() => { const k = keyOf(); warm(k, host, needOf(k)); }, 90);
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

// Every half second: the network goes to what the reader is watching (an off-screen video still loading yields while a
// watched one is short of buffer), spinners, slow starts and rebuffers (hd → sd), and connections that stopped delivering.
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
    if (f.parked || f.failed || !v.getAttribute("src")) { f.busy(false); continue; }
    const late = !f.want ? 0 : !f.first ? now - f.asked : f.waiting ? now - f.waiting : 0;
    f.busy(late > 400);
    const t = S.tiers[f.key];
    if (f.tier === "hd" && t?.sd && f.near && late > (f.first ? REBUFFER : SLOW_START)) {
      S.hold = now + HOLD;
      S.bps = Math.min(S.bps || Infinity, t.hd * 1000);
      f.swap("sd");
    } else if (late > STUCK && now - f.seen > STUCK - 2000) {
      if (++f.tries > TRIES) { f.failed = true; f.busy(false); } else f.swap(f.tier);
    }
  }
}
