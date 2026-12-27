// Home page: a see-through date slider that stays in step with the page's scroll bar.
// Posts run newest to oldest, so scrolling moves the slider and dragging it scrolls the page.
(() => {
  const dates = [...document.querySelectorAll(".posts time")].map(t => t.textContent);
  if (dates.length < 2) return;

  const rail = document.createElement("div");
  rail.className = "timeline";
  rail.innerHTML = '<input type="range" min="0" max="100" step="any" value="0" autocomplete="off" ' +
    'aria-label="Scroll photos by date" aria-orientation="vertical"><output aria-hidden="true"></output>';
  const [input, label] = rail.children;
  const root = document.documentElement;
  const range = () => root.scrollHeight - root.clientHeight;
  let timer;

  function sync() {
    const max = range();
    rail.hidden = max < 1;
    if (rail.hidden) return;
    const at = Math.min(1, Math.max(0, window.scrollY / max));
    // Leave the knob alone if it is already within a pixel, so a drag stays smooth.
    if (Math.abs(input.value / 100 - at) * max > 1) input.value = at * 100;
    const text = dates[Math.min(dates.length - 1, Math.floor(at * dates.length))];
    label.textContent = text;
    input.setAttribute("aria-valuetext", text);
    rail.style.setProperty("--at", at);
  }

  input.addEventListener("input", () => {
    window.scrollTo({ top: input.value / 100 * range(), behavior: "instant" });
    sync();
  });
  window.addEventListener("scroll", () => {
    sync();
    rail.classList.add("moving");        // show the date briefly while scrolling
    clearTimeout(timer);
    timer = setTimeout(() => rail.classList.remove("moving"), 900);
  }, { passive: true });
  document.body.append(rail);
  new ResizeObserver(sync).observe(document.body);
  window.addEventListener("resize", sync);
  sync();
})();
