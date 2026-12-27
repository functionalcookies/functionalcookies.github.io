#!/usr/bin/env python3
"""Site generator for functionalcookies.com.

  python3 build.py --preview   build posts + drafts into _preview/ and serve them locally
  python3 build.py             build the published site (posts only) into this folder

A post is a folder in content/posts/ (or content/drafts/) holding post.md and its photos.
"""
import argparse, functools, hashlib, html, http.server, io, os, re, shutil, sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import markdown
from PIL import Image, ImageCms, ImageOps

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / "_cache"
SITE = "https://functionalcookies.com"
NAME = "Functional Cookies"
TAGLINE = "Motorsport photography"
INSTAGRAM = "https://www.instagram.com/functionalcookies/"
IG_ICON = ('<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" '
           'stroke-width="2" aria-hidden="true"><rect x="2.5" y="2.5" width="19" height="19" rx="5.5"/>'
           '<circle cx="12" cy="12" r="4.5"/>'
           '<circle cx="17.4" cy="6.6" r="1.3" fill="currentColor" stroke="none"/></svg>')

WIDTHS = [640, 1280, 1920, 2560]   # page-sized versions
TILE = 1024                        # full-resolution tiles for the zoom viewer
PAGE_Q, TILE_Q = 82, 84
SETTINGS = f"v1 {WIDTHS} {TILE} {PAGE_Q} {TILE_Q}"
SIZE_WARNING = 800 * 1024**2       # GitHub Pages sites are limited to 1 GB

Image.MAX_IMAGE_PIXELS = None      # these are our own, deliberately huge, photos
esc = functools.partial(html.escape, quote=True)
PHOTO = re.compile(r'^!\[([^\]]*)\]\(([^)"]+?)(?:\s+"([^"]*)")?\)$')


def fail(msg):
    sys.exit(f"build.py: {msg}")


def slugify(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-") or "photo"


# ---------- photos ----------

def load(path):
    """Open upright, in sRGB, with all metadata (GPS, serial numbers) dropped."""
    im = ImageOps.exif_transpose(Image.open(path))
    icc = im.info.get("icc_profile")
    if icc:
        try:
            im = ImageCms.profileToProfile(
                im, ImageCms.ImageCmsProfile(io.BytesIO(icc)),
                ImageCms.createProfile("sRGB"), outputMode="RGB",
                renderingIntent=ImageCms.Intent.RELATIVE_COLORIMETRIC)
        except ImageCms.PyCMSError as e:
            print(f"  warning: colour profile in {path.name} ignored ({e})")
    im = im.convert("RGB")
    im.info = {}
    return im


def process(path):
    """Return the photo's cache folder and dimensions, creating files if needed."""
    h = hashlib.sha256(SETTINGS.encode())
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    out = CACHE / f"{slugify(path.stem)}-{h.hexdigest()[:10]}"
    if not out.exists():
        print(f"  processing {path.name}")
        tmp = out.with_suffix(".tmp")
        shutil.rmtree(tmp, ignore_errors=True)
        tmp.mkdir(parents=True)
        im = load(path)
        w, h_ = im.size
        opts = dict(format="WEBP", method=4, use_sharp_yuv=True)
        widths = [x for x in WIDTHS if x < w] or []
        if w <= WIDTHS[-1]:
            widths.append(w)
        for x in widths:
            im.resize((x, max(1, round(h_ * x / w))), Image.LANCZOS).save(
                tmp / f"{x}.webp", quality=PAGE_Q, **opts)
        social = im.copy()
        social.thumbnail((1200, 1200), Image.LANCZOS)
        social.save(tmp / "social.jpg", quality=85)
        level = 0
        while (w >> level) > WIDTHS[-1]:
            lw, lh = w >> level, max(1, h_ >> level)
            lim = im if level == 0 else im.resize((lw, lh), Image.LANCZOS)
            d = tmp / str(level)
            d.mkdir()

            def save_tile(xy):
                x, y = xy
                lim.crop((x, y, min(x + TILE, lw), min(y + TILE, lh))).save(
                    d / f"{x // TILE}_{y // TILE}.webp", quality=TILE_Q, **opts)

            with ThreadPoolExecutor(min(6, os.cpu_count() or 1)) as pool:
                list(pool.map(save_tile, [(x, y) for y in range(0, lh, TILE)
                                          for x in range(0, lw, TILE)]))
            level += 1
        (tmp / "size").write_text(f"{w} {h_} {level} {' '.join(map(str, widths))}")
        tmp.rename(out)
    w, h_, levels, *widths = map(int, (out / "size").read_text().split())
    return dict(dir=out, url=f"/media/{out.name}", w=w, h=h_, levels=levels, widths=widths)


def asset(name):
    """Versioned address, so browsers fetch a changed file instead of a saved copy."""
    return f"/assets/{name}?v={hashlib.sha256((ROOT / 'assets' / name).read_bytes()).hexdigest()[:10]}"


def img(p, alt, sizes, eager=False):
    srcset = ", ".join(f"{p['url']}/{x}.webp {x}w" for x in p["widths"])
    mid = min(p["widths"], key=lambda x: abs(x - 1280))
    load_attr = 'fetchpriority="high"' if eager else 'loading="lazy"'
    return (f'<img src="{p["url"]}/{mid}.webp" srcset="{srcset}" sizes="{sizes}" '
            f'width="{p["w"]}" height="{p["h"]}" alt="{esc(alt)}" {load_attr}>')


def figure(p, alt, caption, sizes, eager=False):
    big = p["widths"][-1]
    cap = f"<figcaption>{esc(caption)}</figcaption>" if caption else ""
    return (f'<figure style="--r:{p["w"] / p["h"]:.4f}">'
            f'<a class="photo" href="{p["url"]}/{big}.webp" data-base="{p["url"]}" '
            f'data-w="{p["w"]}" data-h="{p["h"]}" data-levels="{p["levels"]}" '
            f'data-basew="{big}" data-caption="{esc(caption or alt)}">'
            f"{img(p, alt, sizes, eager)}</a>{cap}</figure>")


# ---------- posts ----------

def read_post(folder):
    src = folder / "post.md"
    m = re.match(r"---\n(.*?)\n---\n(.*)", src.read_text(encoding="utf-8"), re.S)
    if not m:
        fail(f"{src} must start with a --- header --- block")
    meta = {}
    for line in m[1].splitlines():
        if line.strip():
            k, sep, v = line.partition(":")
            if not sep:
                fail(f"{src}: can't read header line {line!r}")
            meta[k.strip().lower()] = v.strip()
    for k in ("title", "date", "cover"):
        if not meta.get(k):
            fail(f"{src}: header needs '{k}'")
    meta["when"] = meta["date"]        # as written; the day is optional
    try:
        d = meta["date"]
        meta["date"] = date.fromisoformat(d if len(d) > 7 else d + "-01")
    except ValueError:
        fail(f"{src}: date must look like 2026-12-26 or 2026-12")

    photos = {}

    def photo(name):
        name = name.strip()
        path = (folder / name).resolve()
        if not path.is_file() or not path.is_relative_to(folder.resolve()):
            fail(f"{src}: photo not found: {name}")
        if name not in photos:
            photos[name] = process(path)
        return photos[name]

    blocks = []
    for block in re.split(r"\n\s*\n", m[2].strip()):
        found = [PHOTO.match(x.strip()) for x in block.splitlines()]
        if found and all(found):       # photos on adjacent lines share a row
            ps = [(photo(f[2]), f[1], f[3]) for f in found]
            total = sum(p["w"] / p["h"] for p, _, _ in ps)
            blocks.append(f'<div class="row" style="--sum:{total:.4f}">' + "".join(
                figure(p, a, c, f'(max-width: 700px) 100vw, '
                                f'min({100 * p["w"] / p["h"] / total:.0f}vw, '
                                f'{1600 * p["w"] / p["h"] / total:.0f}px, '
                                f'{92 * p["w"] / p["h"]:.0f}vh)')
                for p, a, c in ps) + "</div>")
        else:
            blocks.append(block)
    body = markdown.markdown("\n\n".join(blocks), extensions=["extra", "smarty"])
    return dict(meta, slug=slugify(folder.name), body=body, cover=photo(meta["cover"]),
                cover_alt=meta.get("cover_alt", ""), photos=photos)


# ---------- pages ----------

def page(title, body, path, desc="", image=None, script=None):
    full = f"{title} | {NAME}" if title else f"{NAME} | {TAGLINE}"
    og = f'<meta property="og:image" content="{SITE}{image}">\n' if image else ""
    js = f'<script src="{asset(script)}" defer></script>\n' if script else ""
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(full)}</title>
<meta name="description" content="{esc(desc or TAGLINE)}">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#0d0f11">
<meta property="og:title" content="{esc(title or NAME)}">
<meta property="og:url" content="{SITE}{path}">
<meta name="twitter:card" content="summary_large_image">
{og}<link rel="canonical" href="{SITE}{path}">
<link rel="preload" href="/assets/archivo.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="{asset("style.css")}">
{js}</head>
<body>
<header class="site"><a href="/">{NAME}</a>
<div><p>{TAGLINE}</p><a class="ig" href="{INSTAGRAM}" rel="me" aria-label="Functional Cookies on Instagram">{IG_ICON}</a></div></header>
<main>
{body}
</main>
<footer class="site"><p>© {date.today().year} {NAME}. All photographs are protected by copyright.</p></footer>
</body>
</html>
"""


def when(p):
    d = p["date"]
    day = f"{d.day} " if len(p["when"]) > 7 else ""
    bits = [f'<time datetime="{p["when"]}">{day}{d:%B %Y}</time>']
    if p.get("location"):
        bits.append(f'<span>{esc(p["location"])}</span>')
    return f'<p class="meta">{"".join(bits)}</p>'


def home(posts):
    if not posts:
        return '<p class="empty">The first photographs are on their way.</p>'
    out = []
    for i, p in enumerate(posts):
        sizes = "(max-width: 700px) 100vw, 33vw"
        summary = f'<p>{esc(p["summary"])}</p>' if p.get("summary") else ""
        out.append(f'<article><a href="/posts/{p["slug"]}/">'
                   f'{img(p["cover"], p["cover_alt"], sizes, i < 3)}'
                   f'<h2>{esc(p["title"])}</h2></a>{when(p)}{summary}</article>')
    return '<div class="posts">' + "\n".join(out) + "</div>"


def prepare(folders):
    """Process new photos a few at a time (more would use too much memory)."""
    found = set()
    for f in folders:
        text = (f / "post.md").read_text(encoding="utf-8")
        names = re.findall(r"^cover:\s*(.+?)\s*$", text, re.M)
        names += [m[2].strip() for m in map(PHOTO.match, map(str.strip, text.splitlines())) if m]
        found.update(f / n for n in names if (f / n).is_file())
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(process, sorted(found)))


def build(out, folders):
    prepare(folders)
    posts = [read_post(f) for f in folders]
    posts.sort(key=lambda p: (p["date"], p["slug"]), reverse=True)
    slugs = [p["slug"] for p in posts]
    if len(set(slugs)) != len(slugs):
        fail("two posts have the same folder name")

    # Everything was read successfully, so it is safe to replace the old output.
    for d in ("posts", "media"):
        shutil.rmtree(out / d, ignore_errors=True)
    (out / "media").mkdir(parents=True)
    if out != ROOT:
        shutil.rmtree(out / "assets", ignore_errors=True)
        shutil.copytree(ROOT / "assets", out / "assets")
    size = 0
    for p in posts:
        for ph in p["photos"].values():
            dest = out / "media" / ph["dir"].name
            if not dest.exists():
                shutil.copytree(ph["dir"], dest, copy_function=os.link,
                                ignore=shutil.ignore_patterns("size"))
                size += sum(f.stat().st_size for f in dest.rglob("*") if f.is_file())
        d = out / "posts" / p["slug"]
        d.mkdir(parents=True)
        body = (f'<article class="post"><header><h1>{esc(p["title"])}</h1>{when(p)}</header>'
                f'<div class="body">{p["body"]}</div></article>')
        (d / "index.html").write_text(page(p["title"], body, f'/posts/{p["slug"]}/',
            p.get("summary", ""), f'{p["cover"]["url"]}/social.jpg', "viewer.js"), encoding="utf-8")
    image = f'{posts[0]["cover"]["url"]}/social.jpg' if posts else None
    (out / "index.html").write_text(page("", home(posts), "/", image=image, script="timeline.js"), encoding="utf-8")
    print(f"Built {len(posts)} post(s) into {out}, photos {size / 1024**2:.0f} MB")
    if size > SIZE_WARNING:
        print("WARNING: close to GitHub Pages' 1 GB site limit; move photos to other hosting soon.")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--preview", action="store_true", help="include drafts and serve locally")
    ap.add_argument("--no-serve", action="store_true", help="with --preview, build only")
    ap.add_argument("--port", type=int, default=8000)
    a = ap.parse_args()
    find = lambda d: sorted(x.parent for x in (ROOT / "content" / d).glob("*/post.md"))
    if not a.preview:
        return build(ROOT, find("posts"))
    out = ROOT / "_preview"
    build(out, find("posts") + find("drafts"))
    if not a.no_serve:
        handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(out))
        print(f"Preview: http://localhost:{a.port}  (Ctrl+C to stop)")
        try:
            http.server.ThreadingHTTPServer(("127.0.0.1", a.port), handler).serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
