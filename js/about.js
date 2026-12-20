/* About: the words are in index.html; this draws its Pascal's triangle figure. Exposes window.About. */
(() => {
"use strict";

const $ = (id) => document.getElementById(id);
// Pascal's triangle three ways: its first rows, the same rows mod 2, and 64 rows of them drawn, all
// from the site's own engine
const pascal = presetById("pascal"), ser = seriesFor({ ...presetFormula(pascal), rows: 64 }), rows = exactRows(ser, 9);
const fill = (box, show) => box.replaceChildren(...rows.map((row) => {
  const r = document.createElement("div");
  for (const v of row) { const c = document.createElement("span"); const t = show(v); c.textContent = t.text; if (t.on) c.className = "on"; r.append(c); }
  return r;
}));
fill($("pascalNumbers"), (v) => ({ text: String(v) }));
fill($("pascalMod"), (v) => ({ text: String(v % 2n), on: v % 2n === 1n }));
// the 64 rows in the same little squares as the arrays beside it, 1s dark and 0s pale
// sized to stand as tall as the nine-row arrays beside it
const c = $("pascalCanvas"), T = triangleMod(ser, 2), N = 64, tall = $("pascalMod").offsetHeight || 222, gap = 0.6, cell = (tall + gap) / N - gap, size = tall, k = screenScale();
c.style.width = c.style.height = `${size}px`; c.width = c.height = Math.round(size * k);
const x = c.getContext("2d"), css = getComputedStyle(document.documentElement);
x.scale(k, k);
for (let n = 0; n < N; n++) for (let j = 0; j <= n; j++) {
  x.fillStyle = T[n * N + j] ? css.getPropertyValue("--navy") : css.getPropertyValue("--panel");
  x.beginPath(); x.roundRect(j * (cell + gap), n * (cell + gap), cell, cell, 0.8); x.fill();
}

window.About = { enter() {}, settled() {}, leave() {} };
})();
