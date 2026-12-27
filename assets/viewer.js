// Full-resolution photo viewer. Loads only the tiles that are on screen.
// Scale is in CSS pixels per photo pixel, so 1/devicePixelRatio is true 1:1.
(() => {
  const TILE = 1024;
  const photos = [...document.querySelectorAll("a.photo")];
  if (!photos.length) return;

  const dlg = document.createElement("dialog");
  dlg.className = "viewer";
  dlg.setAttribute("aria-label", "Photo viewer");
  dlg.innerHTML = `<canvas></canvas><div class="bar"><p aria-live="polite"></p>
    <button data-do="prev">Previous</button><button data-do="next">Next</button>
    <button data-do="zoom">Full size</button><button data-do="close">Close</button></div>`;
  document.body.append(dlg);
  const canvas = dlg.querySelector("canvas"), ctx = canvas.getContext("2d");
  const caption = dlg.querySelector("p"), zoomBtn = dlg.querySelector("[data-do=zoom]");
  if (photos.length < 2)
    dlg.querySelectorAll("[data-do=prev],[data-do=next]").forEach(b => b.hidden = true);

  let index = 0, photo, base, thumb, tiles = new Map();
  let dpr = 1, vw = 0, vh = 0, s = 1, x = 0, y = 0, queued = false;

  const actual = () => 1 / dpr;
  const fit = () => Math.min(vw / photo.w, vh / photo.h, actual());
  const maxScale = () => 2 * actual();
  const zoomed = () => s > fit() * 1.001;
  const ready = im => im.complete && im.naturalWidth > 0;

  function clamp() {
    s = Math.min(Math.max(s, fit()), maxScale());
    const w = photo.w * s, h = photo.h * s;
    x = w <= vw ? (vw - w) / 2 : Math.min(0, Math.max(vw - w, x));
    y = h <= vh ? (vh - h) / 2 : Math.min(0, Math.max(vh - h, y));
  }
  function redraw() {
    if (!queued) { queued = true; requestAnimationFrame(draw); }
  }
  function zoomTo(next, cx = vw / 2, cy = vh / 2) {
    const px = (cx - x) / s, py = (cy - y) / s;
    s = Math.min(Math.max(next, fit()), maxScale());
    x = cx - px * s; y = cy - py * s;
    clamp(); redraw();
  }
  const toggle = (cx, cy) => zoomTo(zoomed() ? fit() : actual(), cx, cy);

  function tile(level, tx, ty) {
    const key = `${level}/${tx}_${ty}`;
    let im = tiles.get(key);
    if (im) tiles.delete(key);           // re-insert so the oldest stay first
    else {
      im = new Image();
      im.onload = redraw;
      im.src = `${photo.base}/${key}.webp`;
    }
    tiles.set(key, im);
    return im;
  }

  function drawLevel(level, request) {
    const f = 2 ** level, lw = Math.floor(photo.w / f), lh = Math.floor(photo.h / f);
    const kx = photo.w * s / lw, ky = photo.h * s / lh;   // CSS px per level px
    const x0 = Math.max(0, Math.floor(-x / kx / TILE)), y0 = Math.max(0, Math.floor(-y / ky / TILE));
    const x1 = Math.min(Math.ceil(lw / TILE), Math.ceil((vw - x) / kx / TILE));
    const y1 = Math.min(Math.ceil(lh / TILE), Math.ceil((vh - y) / ky / TILE));
    const px = v => Math.round((x + v * kx) * dpr), py = v => Math.round((y + v * ky) * dpr);
    for (let ty = y0; ty < y1; ty++) for (let tx = x0; tx < x1; tx++) {
      const im = request ? tile(level, tx, ty) : tiles.get(`${level}/${tx}_${ty}`);
      if (!im || !ready(im)) continue;
      const l = px(tx * TILE), t = py(ty * TILE);
      ctx.drawImage(im, l, t, px(Math.min(lw, (tx + 1) * TILE)) - l, py(Math.min(lh, (ty + 1) * TILE)) - t);
    }
  }

  function draw() {
    queued = false;
    if (!dlg.open) return;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    const under = ready(base) ? base : ready(thumb) ? thumb : null;
    if (under) ctx.drawImage(under, x * dpr, y * dpr, photo.w * s * dpr, photo.h * s * dpr);
    if (photo.levels && photo.w * s * dpr > photo.basew) {
      const want = Math.min(photo.levels - 1, Math.max(0, Math.floor(-Math.log2(s * dpr) + 1e-6)));
      for (let l = photo.levels - 1; l > want; l--) drawLevel(l, false);
      drawLevel(want, true);
      for (const [key, im] of tiles) {
        if (tiles.size <= 96) break;
        im.onload = null; tiles.delete(key);
      }
    }
    canvas.classList.toggle("zoomed", zoomed());
    zoomBtn.textContent = zoomed() ? "Fit to screen" : "Full size";
    zoomBtn.disabled = fit() >= actual();
  }

  function resize() {
    if (!dlg.open) return;
    const wasZoomed = photo && zoomed();
    dpr = window.devicePixelRatio || 1;
    vw = dlg.clientWidth; vh = dlg.clientHeight;
    canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
    if (!wasZoomed) s = 0;
    clamp(); redraw();
  }

  function show(i) {
    index = (i + photos.length) % photos.length;
    const a = photos[index], d = a.dataset;
    photo = { base: d.base, w: +d.w, h: +d.h, levels: +d.levels, basew: +d.basew };
    tiles.forEach(im => im.onload = null);
    tiles = new Map();
    thumb = a.querySelector("img");
    base = new Image();
    base.onload = redraw;
    base.src = a.href;
    caption.textContent = (d.caption ? d.caption + "  " : "") + `(${index + 1} of ${photos.length})`;
    if (!dlg.open) dlg.showModal();
    s = 0; resize();
  }

  photos.forEach((a, i) => a.addEventListener("click", e => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault(); show(i);
  }));
  dlg.addEventListener("click", e => {
    const what = e.target.dataset?.do;
    if (what === "prev") show(index - 1);
    if (what === "next") show(index + 1);
    if (what === "zoom") toggle();
    if (what === "close") dlg.close();
  });
  dlg.addEventListener("close", () => {
    tiles.forEach(im => im.onload = null);
    tiles = new Map();
    photos[index].focus({ preventScroll: true });
    photos[index].scrollIntoView({ block: "nearest" });
  });
  dlg.addEventListener("keydown", e => {
    const step = 120;
    if (e.key === "ArrowLeft") zoomed() ? (x += step) : show(index - 1);
    else if (e.key === "ArrowRight") zoomed() ? (x -= step) : show(index + 1);
    else if (e.key === "ArrowUp") y += step;
    else if (e.key === "ArrowDown") y -= step;
    else if (e.key === "+" || e.key === "=") return zoomTo(s * 1.5);
    else if (e.key === "-") return zoomTo(s / 1.5);
    else return;
    e.preventDefault(); clamp(); redraw();
  });
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    const d = e.deltaY * (e.deltaMode === 1 ? 30 : 1);
    zoomTo(s * Math.exp(-Math.max(-300, Math.min(300, d)) * 0.002), e.clientX, e.clientY);
  }, { passive: false });

  // Drag to pan, pinch to zoom, click or tap to switch between fit and full size
  const fingers = new Map();
  let moved = 0;
  canvas.addEventListener("pointerdown", e => {
    if (e.button) return;
    canvas.setPointerCapture(e.pointerId);
    if (!fingers.size) moved = 0; else moved = Infinity;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    canvas.classList.add("dragging");
  });
  canvas.addEventListener("pointermove", e => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    const now = [e.clientX, e.clientY];
    if (fingers.size === 1) {
      moved += Math.hypot(now[0] - was[0], now[1] - was[1]);
      x += now[0] - was[0]; y += now[1] - was[1];
      clamp(); redraw();
    } else {
      const other = [...fingers].find(([id]) => id !== e.pointerId)[1];
      const before = Math.hypot(was[0] - other[0], was[1] - other[1]) || 1;
      const after = Math.hypot(now[0] - other[0], now[1] - other[1]);
      x += (now[0] - was[0]) / 2; y += (now[1] - was[1]) / 2;
      zoomTo(s * after / before, (now[0] + other[0]) / 2, (now[1] + other[1]) / 2);
    }
    fingers.set(e.pointerId, now);
  });
  const lift = e => {
    if (!fingers.delete(e.pointerId)) return;
    if (!fingers.size) {
      canvas.classList.remove("dragging");
      if (e.type === "pointerup" && moved < 6) toggle(e.clientX, e.clientY);
    }
  };
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);
  window.addEventListener("resize", resize);
})();
