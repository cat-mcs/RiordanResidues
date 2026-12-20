/* Gallery (the home page): ten curated posters, drawn live, five on light and five on dark backgrounds. Opening one starts a poster from
   it. Exposes window.Shop. */
(() => {
"use strict";

const $ = (id) => document.getElementById(id);
// pattern, shape, rows, modulus, colours: each palette once (five light, five dark), each shape twice, ten different
// patterns. Rows are one of Design's Detail levels for that modulus, so opening one in Design shows the same picture.
const ITEMS = [
  ["catalan", "mandala", 81, 3, "paper"],                    // light, in shape order
  ["fibonacci", "quilt", 125, 5, "riso"],
  ["pascal", "square", 343, 7, "delft"],
  ["motzkin", "tiles", 81, 3, "terracotta"],
  ["central-trinomial", "diamond", 64, 4, "ink"],
  ["schroder", "mandala", 125, 5, "midnight"],                // dark, in the same order
  ["central-delannoy", "quilt", 64, 2, "graphite"],
  ["padovan", "square", 125, 5, "forest"],
  ["compositions", "tiles", 64, 2, "jewel"],
  ["delannoy", "diamond", 125, 5, "synthwave"],
].map(([preset, layout, rows, m, pal]) => {
  const design = { preset, ...presetFormula(presetById(preset)), layout, rows, sectors: 6, m, palette: { ...paletteById(pal) } };
  return { title: defaultTitle(design), design };
});
const subtitle = (d) => `${familyFor(d)} · mod ${d.m}`;

const grid = $("shopGrid"), filters = $("filters"), ink = $("filterInk");
let filter = "all", built = null, arrived;
const settledOnce = new Promise((r) => { arrived = r; });
// The cards, built the first time the shop is shown; resolves once the first row of posters is drawn
function build() {
  ITEMS.forEach((it) => {
    const card = document.createElement("button");
    card.type = "button"; card.className = "card";
    card.setAttribute("aria-label", `${it.title}: open`);
    card.innerHTML = `<span class="mat"><canvas width="300" height="400" aria-hidden="true"></canvas><span class="cta">Open →</span></span>
      <span class="cap"><strong></strong><span></span></span>`;
    card.querySelector("strong").textContent = it.title;
    card.querySelector(".cap span").textContent = subtitle(it.design);
    card.addEventListener("click", () => window.App.openPoster(it.design));
    grid.append(card);
    it.card = card;
  });
  return new Promise((firstRowDrawn) => drawAll(firstRowDrawn));
}
// The posters are drawn one at a time, so the page stays responsive
async function drawAll(firstRowDrawn) {
  await loadPosterFonts();
  for (const [i, it] of ITEMS.entries()) {
    const c = it.card.querySelector("canvas"), w = it.card.querySelector(".mat").clientWidth || 260;
    const W = Math.min(900, Math.round(w * Math.min(2.5, screenScale()))), H = Math.round(W * 4 / 3);
    c.width = W; c.height = H;
    try { drawPoster(c.getContext("2d"), W, H, posterSpec(it.design, it.title, subtitle(it.design)), await renderMotif(it.design, motifSide(W))); }
    catch (e) {}                                     // leave the mat blank
    if (i === 3) { firstRowDrawn(); await settledOnce; }
    await pause();
  }
  firstRowDrawn();
}
// The shown cards rise into place one after another: when the site opens on the shop, and when the filter changes
function rise() {
  let i = 0;
  for (const it of ITEMS) {
    it.card.hidden = filter !== "all" && it.design.palette.tone !== filter;
    it.card.classList.remove("rise");
    if (!it.card.hidden) { it.card.style.setProperty("--i", i++); void it.card.offsetWidth; it.card.classList.add("rise"); }
  }
}
grid.addEventListener("animationend", (e) => e.target.classList.remove("rise"));
filters.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  filter = b.dataset.filter;
  for (const x of filters.children) if (x.dataset.filter) x.setAttribute("aria-pressed", String(x.dataset.filter === filter));
  slideInk(ink, b);
  rise();
});
window.addEventListener("resize", () => slideInk(ink, filters.querySelector('[aria-pressed="true"]'), false));

window.Shop = {
  // the page is shown (resolves once the first posters are drawn) or hidden; opening: the site opened on it
  enter({ opening = false } = {}) {
    if (!built) { built = build(); if (opening) rise(); }
    requestAnimationFrame(() => slideInk(ink, filters.querySelector('[aria-pressed="true"]'), false));
    return built;
  },
  settled() { arrived(); },
  leave() {},
};
})();
