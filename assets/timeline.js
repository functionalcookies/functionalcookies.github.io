// Home page: a see-through slider that sorts the posts by date.
// Top = newest first, bottom = oldest first; in between, the sets closest to that date lead.
(() => {
  const list = document.querySelector(".posts");
  if (!list) return;
  const posts = [...list.children].map(el => {
    const time = el.querySelector("time");
    const [y, m, d = 1] = time.dateTime.split("-").map(Number);
    return { el, label: time.textContent, at: Date.UTC(y, m - 1, d) };
  });
  const stops = posts.filter((p, i) => !i || p.at !== posts[i - 1].at);   // already newest first
  if (stops.length < 2) return;

  const rail = document.createElement("div");
  rail.className = "timeline";
  rail.innerHTML = '<input type="range" min="0" step="1" value="0" autocomplete="off" ' +
    'aria-label="Sort photos by date" aria-orientation="vertical"><output aria-hidden="true"></output>';
  const [input, label] = rail.children;
  input.max = stops.length - 1;

  function sort() {
    const i = +input.value, { at, label: text } = stops[i];
    label.textContent = text;
    rail.style.setProperty("--at", i / (stops.length - 1));
    input.setAttribute("aria-valuetext", text);
    list.append(...[...posts].sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at)).map(p => p.el));
  }
  input.addEventListener("input", () => { sort(); window.scrollTo({ top: 0 }); });
  document.body.append(rail);
  sort();
})();
