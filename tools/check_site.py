#!/usr/bin/env python3
"""Static integrity checks: one h1, ordered headings, alt text, local resources, atlases, scene and world data."""
import json
import struct
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
A = ROOT / "assets"


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids, self.links, self.headings, self.images, self.clips = [], [], [], [], []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if "id" in a:
            self.ids.append(a["id"])
        self.links += [a[k] for k in ("src", "href", "poster") if k in a]
        if tag in ("h1", "h2", "h3"):
            self.headings.append(int(tag[1]))
        if tag == "img":
            self.images.append(a)
        if "data-clip" in a:  # a repair chip names the suffix of its fix-<clip> atlas
            self.clips.append(("fix-" if "data-fam" in a else "") + a["data-clip"])
        if "data-take" in a:
            self.clips.append(a["data-take"])


page = Page()
page.feed((ROOT / "index.html").read_text())
assert len(page.ids) == len(set(page.ids)), "duplicate ids"
assert page.headings.count(1) == 1 and all(b - a <= 1 for a, b in zip(page.headings, page.headings[1:])), "heading order"
assert all("alt" in i and "width" in i for i in page.images), "image without alt or size"
for link in page.links:
    if not link.startswith(("http", "#", "data:", "mailto:")):
        assert (ROOT / link).is_file(), f"missing {link}"
manifest = json.loads((A / "media/manifest.json").read_text())
for clip in set(page.clips) | {"hero", "montage", "drive"}:
    assert clip in manifest and (A / f"media/{clip}.mp4").stat().st_size > 10000, f"missing clip {clip}"
for name, c in manifest.items():
    for layer, rects in c.items():
        if isinstance(rects, dict) and name != "hero":
            expected = 4 if name.startswith("static-") else 7
            assert len(rects) == expected, f"{name}/{layer} expected {expected} cameras, got {len(rects)}"
strip = json.loads((A / "media/data/strip.json").read_text())
assert len(strip) == 9 and all((ROOT / s["src"]).is_file() and s["drives"] > 0 for s in strip), "data reel"
for clip in ("riders", "crosswalk", "scooters", "night", "highway", "truck"):
    d = json.loads((A / f"bev/{clip}.json").read_text())
    assert len(d["ego"]) == d["n"] == 80 and d["map"] and d["tracks"], f"bev {clip}"
AGENT = ("ghost_ped", "ghost_cyclist", "ghost_car", "left", "congestion", "construction", "roundabout")
FUTURES = {"hub": 4, "lturn": 3, "xwalk": 3}
for case in AGENT:
    d = json.loads((A / f"edit/{case}.json").read_text())
    assert len(d["ego"]) == d["n"] and d["map"] and "edit" in d["branches"] and "gt" in d["meta"]["edit"], f"edit {case}"
    assert {"rec", "edit"} <= set(manifest[f"gen-{case}"]), f"atlas gen-{case}"
    assert (A / f"media/layout-{case}.mp4").is_file() and (A / f"world/{case}.json").is_file(), f"layout or world {case}"
for kind in ("ghost", "left", "congestion", "construction", "roundabout"):
    assert (A / f"pool/{kind}.webp").is_file(), f"pool {kind}"
for case, n in FUTURES.items():
    d = json.loads((A / f"edit/{case}.json").read_text())
    assert len(d["branches"]) == n and 0 < d["fork"] < d["n"] and all("progress" in m for m in d["meta"].values()), f"futures {case}"
    assert set(d["branches"]) <= set(manifest[f"cf-{case}"]), f"atlas cf-{case}"
for e in ("xwalk", "lturn"):
    m = json.loads((A / f"edit/{e}.json").read_text())
    assert m["meta"]["wrong"]["contact"] * 10 > m["fork"] and not m["meta"]["opt"]["contact"], f"{e}: only the wrong decision collides, after the decision"
for f in ("seams", "ghosts", "road", "blur", "holes"):
    assert {"degraded", "restored", "gt"} <= set(manifest[f"fix-{f}"]), f"fix {f}"
STATIC = ("hwy1", "hwy2", "urb1", "urb2", "corner1")
for f in STATIC:
    assert {"edit", "base", "edit_clean", "base_clean"} <= set(manifest[f"static-{f}"]), f"static {f}"
    d = json.loads((A / f"bev/static-{f}.json").read_text())
    assert all(d[k] for k in ("title", "change", "why")), f"static copy {f}"
    assert len(d["edit"]["ego"]) == d["n"] and d["edit"]["map"] and d["edit"]["new"] and d["edit"]["tracks"], f"static bev edit {f}"
    assert len(d["base"]["ego"]) == d["n"] and d["base"]["map"], f"static bev base {f}"
AERIAL = ["drive-aerial", "drive-junction", "drive-orbit"]
for f in ["drive", *AERIAL, *(f"gen-{c}" for c in AGENT), *(f"cf-{c}" for c in FUTURES), *(f"static-{c}" for c in STATIC)]:
    mbit = (A / f"media/{f}.mp4").stat().st_size * 8 / 1e6 / manifest[f].get("seconds", 39.7 if f == "drive" else 19.6)
    assert mbit < 12, f"{f} streams at {mbit:.1f} Mbit/s; it would stall on an ordinary link"
for w in ("crosswalk", "drive", *AERIAL, *AGENT):
    d = json.loads((A / f"world/{w}.json").read_text())
    assert len(d["ego"]) == 3 * d["n"] and d["map"] and d["tracks"], f"world {w}"
drive = json.loads((A / "world/drive.json").read_text())
assert [e for _, e in drive["events"]] == ["cyclist", "lead_brakes", "u_turn", "wreck", "median", "trees"] and any(t.get("e") for t in drive["tracks"]), "drive beats"
assert manifest["drive"]["size"] == [2560, 1408] and drive["n"] == 397, "drive atlas"
for name in AERIAL:
    t = json.loads((A / f"world/{name}.json").read_text())
    assert len(t["ego3"]) == 5 * t["n"] == 5 * round(manifest[name].get("seconds", 18.9) * 10) and manifest[name]["size"] == [2560, 1408], name
chapters = json.loads((A / "media/film/chapters.json").read_text())
assert len(chapters) == 7 and all((ROOT / c["src"]).is_file() and (ROOT / c["src"]).with_suffix(".webp").is_file() for c in chapters), "film chapters"


def mp4(path):
    """(seconds, width, height, faststart) from the file's boxes: mvhd, the video tkhd, and moov ahead of mdat.
    The top-level boxes must tile the file exactly, so a truncated upload fails."""
    info, order, end = {}, [], 0

    def boxes(data, lo, hi):
        while lo + 8 <= hi:
            size, kind = struct.unpack(">I4s", data[lo:lo + 8])
            head = 16 if size == 1 else 8
            size = struct.unpack(">Q", data[lo + 8:lo + 16])[0] if size == 1 else size or hi - lo
            yield kind, lo + head, lo + size
            lo += size

    def walk(data, lo, hi):
        for kind, a, b in boxes(data, lo, hi):
            if kind in (b"trak", b"mdia"):
                walk(data, a, b)
            elif kind == b"mvhd":
                v = data[a]
                scale, dur = struct.unpack(">IQ" if v else ">II", data[a + (20 if v else 12):a + (32 if v else 20)])
                info["seconds"] = dur / scale
            elif kind == b"tkhd" and "width" not in info:
                w, h = struct.unpack(">II", data[b - 8:b])
                if w:
                    info["width"], info["height"] = w >> 16, h >> 16

    with path.open("rb") as f:
        while head := f.read(16):
            size, kind = struct.unpack(">I4s", head[:8])
            size = struct.unpack(">Q", head[8:16])[0] if size == 1 else size
            order.append(kind)
            end += size
            if kind == b"moov":
                f.seek(-len(head), 1)
                moov = f.read(size)
                walk(moov, 8, len(moov))
            elif not size:
                break
            else:
                f.seek(size - len(head), 1)
    assert end == path.stat().st_size, f"{path.name} is truncated"
    return info["seconds"], info["width"], info["height"], order.index(b"moov") < order.index(b"mdat")


# Two tiers per page video: as encoded, and sd at the tier's scale under media/sd/, capped so 2 Mbit/s plays it in real time.
tiers = json.loads((A / "media/tiers.json").read_text())
page_media = {"hero", "montage", *page.clips, *(f"gen-{c}" for c in AGENT), *(f"cf-{c}" for c in FUTURES), *(f"static-{c}" for c in STATIC),
              *(c["src"][len("assets/media/"):-len(".mp4")] for c in chapters)}
assert page_media <= set(tiers), f"no sd tier for {sorted(page_media - set(tiers))}"
# Nothing ships that the page cannot load: every clip, poster and edit file has a reader.
reachable = page_media | {f"layout-{c}" for c in AGENT}
stray = sorted(f.name for f in (A / "media").iterdir() if f.suffix in (".mp4", ".webp") and f.stem not in reachable)
stray += sorted(f"edit/{f.name}" for f in (A / "edit").glob("*.json") if f.stem not in {*AGENT, *FUTURES})
stray += sorted(f"manifest:{k}" for k in manifest if k not in reachable)
assert not stray, f"files the page never loads: {stray}"
for key, t in tiers.items():
    hd, sd = mp4(A / f"media/{key}.mp4"), mp4(A / f"media/sd/{key}.mp4")
    assert hd[3] and sd[3], f"{key}: moov must precede mdat (faststart)"
    assert abs(hd[0] - sd[0]) < 0.2, f"{key}: sd runs {sd[0]:.2f} s, hd {hd[0]:.2f} s"
    assert (sd[1], sd[2]) == (round(hd[1] * t["k"]), round(hd[2] * t["k"])) and t["w"] == hd[1], f"{key}: sd is {sd[1]}x{sd[2]}"
    kbps = (A / f"media/sd/{key}.mp4").stat().st_size * 8 / sd[0] / 1000
    assert kbps < 1600 and t["sd"] < t["hd"], f"sd/{key} streams at {kbps:.0f} kbit/s"
for f in [*(A / "media").glob("*.mp4"), *(A / "media/data").glob("*.mp4")]:
    assert mp4(f)[3], f"{f.name}: moov must precede mdat (faststart)"
assert not (A / "BoschDreams-technical-report.pdf").exists() and "staticrypt" not in (ROOT / ".github/workflows/deploy.yml").read_text().lower(), "the page is public; the report lives on arXiv"
for f in ("vendor/three/three.module.js", "vendor/three/three.core.js", "vendor/three/addons/loaders/GLTFLoader.js", "models/sedanSports.glb",
          "vendor/gsap.min.js", "vendor/ScrollTrigger.min.js", "figures/bd.js", "figures/figs/fig6.js", "fonts/display-light.ttf", "fonts/mono-regular.ttf"):
    assert (A / f).is_file(), f"missing assets/{f}"
css = (ROOT / "src/site.css").read_text()
assert "transition: all" not in css and "prefers-reduced-motion" in css
print(f"Static checks passed: {len(page.ids)} ids, {len(page.links)} links, {len(manifest)} clips")
