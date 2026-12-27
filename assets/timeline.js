// Home page: a see-through date slider that stays in step with the page's scroll bar.
// Posts run newest to oldest, so scrolling moves the knob and dragging the knob scrolls the page.
// Drawn by hand because phone browsers disagree on vertical <input type="range">.
(() => {
  const dates = [...document.querySelectorAll(".posts time")].map(t => t.textContent);
  if (dates.length < 2) return;

  const rail = document.createElement("div");
  rail.className = "timeline";
  // Focusable: the arrow, Page and Home/End keys already scroll the page, which moves the knob.
  rail.innerHTML = '<div class="knob" role="slider" tabindex="0" aria-label="Scroll photos by date" ' +
    'aria-orientation="vertical" aria-valuemin="0" aria-valuemax="100"><span aria-hidden="true"></span></div>';
  const knob = rail.firstChild, label = knob.firstChild;
  const range = () => document.documentElement.scrollHeight - window.innerHeight;
  let timer, grab = null;

  function sync() {
    const max = range();
    rail.hidden = max < 1;
    if (rail.hidden) return;
    const at = Math.min(1, Math.max(0, window.scrollY / max));
    const text = dates[Math.min(dates.length - 1, Math.floor(at * dates.length))];
    knob.style.top = `${at * 100}%`;
    label.textContent = text;
    knob.setAttribute("aria-valuenow", Math.round(at * 100));
    knob.setAttribute("aria-valuetext", text);
  }

  function drag(e) {
    const r = rail.getBoundingClientRect();
    const at = Math.min(1, Math.max(0, (e.clientY - grab - r.top) / r.height));
    window.scrollTo({ top: at * range(), behavior: "instant" });
    sync();
  }
  rail.addEventListener("pointerdown", e => {
    if (e.button) return;
    const k = knob.getBoundingClientRect();
    grab = knob.contains(e.target) ? e.clientY - (k.top + k.height / 2) : 0;
    rail.setPointerCapture(e.pointerId);
    rail.classList.add("dragging");
    drag(e);
  });
  rail.addEventListener("pointermove", e => { if (grab !== null) drag(e); });
  rail.addEventListener("lostpointercapture", () => {
    grab = null;
    rail.classList.remove("dragging");
  });

  window.addEventListener("scroll", () => {
    sync();
    rail.classList.add("moving");        // show the date briefly while scrolling
    clearTimeout(timer);
    timer = setTimeout(() => rail.classList.remove("moving"), 900);
  }, { passive: true });
  document.body.append(rail);
  if (window.ResizeObserver) new ResizeObserver(sync).observe(document.body);
  window.addEventListener("resize", sync);
  window.addEventListener("pageshow", sync);
  sync();
})();
