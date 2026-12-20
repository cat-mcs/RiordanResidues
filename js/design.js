/* Design: pick a pattern, see its triangle, choose a shape, detail (or exact rows), wedges, variation and colours;
   Advanced holds your own formula. Every change can be undone. Exposes window.Design. */
(() => {
"use strict";

const $ = (id) => document.getElementById(id);
const MAXR = 512;                                      // series are computed once to this many rows and sliced
const MAXMOD = 51;                                     // the variations: mod 2 to 51
const DETAIL = { bold: 32, balanced: 81, fine: 243 };  // target rows for each Detail level
const FEATURED = ["catalan", "pascal", "motzkin", "schroder", "fibonacci", "central-binomial"];
const DEFAULT = { preset: "catalan", g: "(1-sqrt(1-4z))/(2z)", f: "", bell: true, layout: "mandala", detail: "balanced", rows: 81, sectors: 6,
                  palette: "paper", custom: null, fps: 1, m: 3, triView: "numbers" };

/* ---------- state ---------- */
const isPalette = (id) => PALETTES.some((p) => p.id === id);
function cleanState(s) {                               // see "saved settings" in engine.js
  const out = { ...DEFAULT };
  if (!s || typeof s !== "object") return out;
  if (isFormula(s.g) && isFormula(s.f) && typeof s.bell === "boolean")
    Object.assign(out, { g: s.g, f: s.f, bell: s.bell, preset: s.preset === "custom" || presetById(s.preset) ? s.preset : "custom" });
  if (LAYOUTS.includes(s.layout)) out.layout = s.layout;
  if (s.detail === null || Object.keys(DETAIL).includes(s.detail)) out.detail = s.detail;
  if (isInt(s.rows, 8, MAXR)) out.rows = s.rows; else if (out.detail === null) out.detail = DEFAULT.detail;
  if (isInt(s.sectors, 2, 12)) out.sectors = s.sectors;
  if (isPalette(s.palette)) out.palette = s.palette;
  const colours = cleanColours(s.custom);
  if (colours) {
    out.custom = { base: isPalette(s.custom.base) ? s.custom.base : DEFAULT.palette, ...colours };
    if (s.palette === "custom") out.palette = "custom";
  }
  if (isPalette(s.lastPalette)) out.lastPalette = s.lastPalette;
  if (s.fps === 1 || s.fps === 2.5) out.fps = s.fps;
  if (Number.isFinite(s.m)) out.m = Math.min(MAXMOD, Math.max(2, Math.round(s.m)));
  if (s.triView === "numbers" || s.triView === "residues") out.triView = s.triView;
  return out;
}
let st = cleanState(readSaved("design"));
// series: the array on screen; good: the formula it came from (one being typed may not work yet)
let series = null, good = null, started = false, active = false, arriving = false, playing = false;
const canvas = $("art"), ctx = canvas.getContext("2d");
let B = 800;                                           // the big view's size in device pixels

/* ---------- undo, redo, reset ---------- */
// Every saved change is a step in the history (changes within 0.4 s are one step). Steps compare only what the
// customer chose: the variation on screen, the triangle view and bookkeeping never make a step that undoes nothing.
// Each entry is the whole state, so undoing Reset or a design opened from elsewhere brings back its variation too.
const SNAP_KEYS = [...Object.keys(DEFAULT).filter((k) => k !== "m" && k !== "triView"), "base", "bg", "kind", "colors", "text"];
const snapOf = (state) => JSON.stringify(state, SNAP_KEYS);
const hist = { past: [], future: [], cur: JSON.stringify(st) };
let commitTimer = 0;
function flushCommit() {
  clearTimeout(commitTimer);
  if (snapOf(st) !== snapOf(JSON.parse(hist.cur))) {
    hist.past.push(hist.cur); if (hist.past.length > 60) hist.past.shift();
    hist.future = [];
  }
  hist.cur = JSON.stringify(st);
  syncHistory();
}
function save() { writeSaved("design", st); clearTimeout(commitTimer); commitTimer = setTimeout(flushCommit, 400); }
function syncHistory() { $("undo").disabled = !hist.past.length; $("redo").disabled = !hist.future.length; }
function restore(s) { st = { ...DEFAULT, ...JSON.parse(s), triView: st.triView }; writeSaved("design", st); setPlaying(false); syncControls(); recompute(); syncHistory(); }
function undo() { flushCommit(); if (!hist.past.length) return; hist.future.push(hist.cur); hist.cur = hist.past.pop(); restore(hist.cur); }
function redo() { flushCommit(); if (!hist.future.length) return; hist.past.push(hist.cur); hist.cur = hist.future.pop(); restore(hist.cur); }
function reset() { flushCommit(); st = { ...DEFAULT }; save(); flushCommit(); setPlaying(false); syncControls(); recompute(); }

/* ---------- rows ---------- */
// Detail picks the power of m nearest its target (within a factor of 1.6), as that finishes the blocks of
// self-similar arrays such as Pascal's mod a prime; otherwise the target itself.
function detailRows(m, level) {
  const target = DETAIL[level];
  let best = null;
  for (let p = m; p <= MAXR; p *= m) if (p >= 16 && (!best || Math.abs(Math.log(p / target)) < Math.abs(Math.log(best / target)))) best = p;
  return best && Math.max(best, target) / Math.min(best, target) <= 1.6 ? best : target;
}
const rowsFor = (m) => (st.detail ? detailRows(m, st.detail) : st.rows);
const tris = new Map();
const triFor = (ser, m, N) => cached(tris, `${ser.key}|${m}|${N}`, 120, () => triangleMod({ g: ser.g, f: ser.f, N }, m));
// big numbers in short: 1.23e45
const fmt = (x) => { const s = x.toString(), minus = s[0] === "-", d = minus ? s.slice(1) : s; return (minus ? "−" : "") + (d.length > 9 ? `${d[0]}.${d.slice(1, 3)}e${d.length - 1}` : d); };

/* ---------- colours: presets never change; editing one makes your own copy, "Yours" ---------- */
const customPal = () => ({ ...paletteById(st.custom.base), ...st.custom, id: "custom", name: "Custom" });
const palette = () => (st.palette === "custom" && st.custom ? customPal() : paletteById(st.palette));
function startCustom(fromId) {
  const b = paletteById(fromId);
  st.custom = { base: b.id, bg: b.bg, kind: b.kind, colors: b.colors.slice(), text: b.text };
  st.palette = "custom";
}
function fillChip(chip, p) {
  chip.style.background = p.bg; chip.textContent = "";
  for (const c of residueColours(p, 6).slice(1, p.kind === "single" ? 2 : 5)) { const i = document.createElement("i"); i.style.background = `rgb(${c.join(",")})`; chip.append(i); }
}
const palBox = $("palettes");
function swatch(id, name, pal) {
  const b = document.createElement("button");
  b.type = "button"; b.dataset.pal = id; b.id = `pal-${id}`; b.title = name; b.setAttribute("aria-label", `${name} colours`);
  const chip = document.createElement("span"); chip.className = "chip"; fillChip(chip, pal);
  b.append(chip, document.createTextNode(name));
  return b;
}
for (const p of PALETTES) palBox.append(swatch(p.id, p.name, p));
let yours = null;
function syncPalette() {
  if (st.palette !== "custom") st.lastPalette = st.palette;
  if (st.custom) {
    if (!yours) { yours = swatch("custom", "Yours", customPal()); yours.classList.add("yours"); palBox.append(yours); }
    fillChip(yours.querySelector(".chip"), customPal());
  } else if (yours) { yours.remove(); yours = null; }
  for (const b of palBox.children) b.setAttribute("aria-pressed", String(b.dataset.pal === st.palette));
}
// The colour of residue r at the variation on screen. One ink stays one ink; a gradient keeps its two ends (residue 1
// low, m − 1 high); otherwise each residue gets its own colour.
function setResidue(r, hex) {
  if (st.palette !== "custom" || !st.custom) startCustom(st.palette);
  const m = st.m, ed = st.custom, L = ed.colors.length;
  if (r === 0) { ed.bg = hex; return; }
  if (ed.kind === "single") { ed.colors = [hex]; return; }
  if (ed.kind === "ramp") { if (r === m - 1) ed.colors[L - 1] = hex; else if (r === 1) ed.colors[0] = hex; return; }
  if (r > L) {                                         // past the list: write out every residue's colour first
    const now = residueColours(customPal(), m).slice(1).map(rgbHex);
    ed.colors = Array.from({ length: Math.max(L, m - 1) }, (_, i) => (i < m - 1 ? now[i] : ed.colors[i]));
  }
  ed.colors[r - 1] = hex;
}

/* ---------- patterns: six cards and a list of the rest ---------- */
const presetSel = $("preset");
for (const p of [...PRESETS].sort((x, y) => x.name.localeCompare(y.name))) presetSel.append(new Option(p.name, p.id));
// "More patterns…" heads the list (a label, not a choice). "Your formula" joins the end only while a formula from
// Advanced is in use; it's added and removed, never hidden, as Safari shows hidden options anyway.
const moreOption = new Option("More patterns…", "more"); moreOption.disabled = true; presetSel.prepend(moreOption);
const ownOption = new Option("Your formula", "custom");
const cardBox = $("patternCards");
for (const id of FEATURED) {
  const p = presetById(id), b = document.createElement("button"), px = Math.round(110 * screenScale());
  b.type = "button"; b.className = "pcard"; b.dataset.preset = id; b.id = `card-${id}`; b.title = p.name;
  b.innerHTML = `<canvas width="${px}" height="${px}" aria-hidden="true"></canvas><strong></strong>`;
  b.querySelector("strong").textContent = p.name;
  cardBox.append(b);
}
// Previews are redrawn a little at a time so the page stays smooth: those in view in slices of about 8 ms per frame,
// the rest only when the browser is idle. jobs: [draw, inBackground]. A newer run of the same kind stops the older.
const runs = {};
// (Safari has no idle callback: there each one waits only for the page's other work, a task at a time)
const whenIdle = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 150 }) : setTimeout(r, 0)));
async function inSlices(kind, jobs) {
  const my = runs[kind] = (runs[kind] || 0) + 1;
  let t0 = performance.now();
  for (const [job, background] of jobs) {
    if (background || performance.now() - t0 > 8) {
      await (background ? whenIdle() : nextFrame());
      if (runs[kind] !== my) return;
      t0 = performance.now();
    }
    try { job(); } catch (e) {}                        // one that can't be drawn doesn't stop the rest
  }
}
// Each card is its pattern as it would look now (variation, rows, shape, wedges, colours), redrawn when one of those
// changes.
let cardsKey = "";
function drawCards() {
  const m = st.m, N = rowsFor(m), pal = palette(), key = `${m}|${N}|${st.layout}|${st.sectors}|${JSON.stringify(pal)}`;
  if (key === cardsKey) return;
  cardsKey = key;
  const cols = residueColours(pal, m);
  inSlices("cards", [...cardBox.children].map((b) => [() => {
    const c = b.querySelector("canvas"), ser = seriesFor({ ...presetFormula(presetById(b.dataset.preset)), rows: MAXR });
    drawPattern(c.getContext("2d"), c.width, triFor(ser, m, N), N, m, st.layout, st.sectors, cols, { maxRef: 1024 });
  }, !active]));
}
function choosePreset(id) {
  const p = presetById(id); if (!p) return;
  Object.assign(st, { preset: id, g: p.g, bell: !p.f, f: p.f || st.f });
  setPlaying(false); syncControls(); save(); recompute();
}

/* ---------- controls ---------- */
const pressed = (box, attr, value) => { for (const b of box.children) b.setAttribute("aria-pressed", String(b.dataset[attr] === String(value))); };
function syncControls() {
  const custom = st.preset === "custom";
  if (custom !== ownOption.isConnected) custom ? presetSel.append(ownOption) : ownOption.remove();
  presetSel.value = FEATURED.includes(st.preset) ? "more" : st.preset;     // "More patterns…" while a card is chosen
  pressed(cardBox, "preset", st.preset);
  $("g").value = st.g;
  $("bell").checked = st.bell;
  $("f").value = st.bell ? "z·g" : st.f;
  $("f").disabled = st.bell;
  pressed($("layouts"), "layout", st.layout);
  pressed($("detail"), "detail", st.detail);
  $("wedgesrow").hidden = st.layout !== "mandala";
  $("sectors").value = st.sectors; if (document.activeElement !== $("wedgesnum")) $("wedgesnum").value = 2 * st.sectors;
  pressed($("speed"), "fps", st.fps);
  syncPalette();
}
function setStatus(msg, isErr) { const s = $("status"); s.textContent = msg; s.classList.toggle("err", !!isErr); }

// The series is computed once per array, to MAXR rows. A formula that can't be computed leaves the last good pattern
// on screen and says what's wrong; a saved one that can't be drawn at all opens on Catalan instead.
function recompute() {
  try {
    series = seriesFor({ g: st.g, f: st.f, bell: st.bell, rows: MAXR });
  } catch (e) {
    if (!series && !(st.g === DEFAULT.g && st.bell)) {
      Object.assign(st, { preset: DEFAULT.preset, g: DEFAULT.g, f: DEFAULT.f, bell: DEFAULT.bell });
      hist.cur = JSON.stringify(st); save(); syncControls(); return recompute();
    }
    setStatus((e.user ? e.message : "Couldn't compute that. Check the brackets and powers.") + (series ? " Showing the last one that worked." : ""), true);
    return;
  }
  const show = (name, arr) => `<b>${name}</b> = ${arr.slice(0, 7).map(fmt).join(", ")}, …`;
  $("coeffs").innerHTML = show("g", series.g) + "<br>" + show("f", series.f);
  buildTri(exactRows(series, 7));
  good = { preset: st.preset, g: st.g, f: st.f, bell: st.bell };
  setStatus("");
  draw();
}
let recomputeTimer = 0;
const recomputeSoon = () => { clearTimeout(recomputeTimer); recomputeTimer = setTimeout(recompute, 350); };

/* ---------- variations ---------- */
// Every thumbnail follows the design: after a change, those in view are redrawn at once and the rest, outwards from
// them, while the browser is idle, so the whole strip is up to date before you scroll along it.
const varBox = $("variations");
for (let m = 2; m <= MAXMOD; m++) {
  const b = document.createElement("button"), px = Math.round(64 * screenScale());
  b.type = "button"; b.className = "var"; b.dataset.m = m; b.id = `var-${m}`; b.setAttribute("aria-label", `Mod ${m}`);
  b.innerHTML = `<canvas width="${px}" height="${px}" aria-hidden="true"></canvas><span>mod ${m}</span>`;
  varBox.append(b);
}
function drawThumbs() {
  if (!series) return;
  const ser = series, pal = palette(), key = `${ser.key}|${st.layout}|${st.sectors}|${st.detail}|${st.rows}|${JSON.stringify(pal)}`;
  const box = varBox.getBoundingClientRect(), mid = box.left + box.width / 2;
  const away = (b) => { if (!box.width) return 1e9 + Math.abs(+b.dataset.m - st.m); const r = b.getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - mid); };
  const todo = [...varBox.children].filter((b) => b.dataset.drawn !== key).map((b) => [away(b), b]).sort((x, y) => x[0] - y[0]);
  inSlices("thumbs", todo.map(([d, b]) => [() => {
    const m = +b.dataset.m, N = rowsFor(m), c = b.querySelector("canvas");
    drawPattern(c.getContext("2d"), c.width, triFor(ser, m, N), N, m, st.layout, st.sectors, residueColours(pal, m), { maxRef: 1024 });
    b.dataset.drawn = key;
  }, !(d < box.width / 2 + 80)]));                     // in view (or nearly), or in the background
}
function goTo(m) { st.m = Math.min(MAXMOD, Math.max(2, m)); draw(); }
const step = (d) => goTo(st.m + d > MAXMOD ? 2 : st.m + d);          // forward loops after 51; back stops at 2
let lastDrag = 0, settleTimer = 0, previewTimer = 0, scrollTimer = 0;
const dragging = () => { lastDrag = performance.now(); };
function schedulePreviews() {                          // cards and thumbnails wait until a slider has been still a moment,
  clearTimeout(previewTimer);                          // and until the page has finished arriving
  if (arriving) return;
  previewTimer = setTimeout(() => { drawThumbs(); drawCards(); }, performance.now() - lastDrag < 250 ? 260 : 60);
}
varBox.addEventListener("wheel", (e) => {              // a mouse wheel over the strip scrolls it sideways
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && varBox.scrollWidth > varBox.clientWidth) { varBox.scrollLeft += e.deltaY; e.preventDefault(); }
}, { passive: false });
varBox.addEventListener("scroll", () => { clearTimeout(scrollTimer); scrollTimer = setTimeout(drawThumbs, 80); }, { passive: true });   // what's in view next

/* ---------- drawing ---------- */
let drawQueued = false;
function requestDraw() { if (drawQueued) return; drawQueued = true; requestAnimationFrame(() => { drawQueued = false; draw(); }); }
function draw() {
  if (!series) return;
  const m = st.m, N = rowsFor(m), cols = residueColours(palette(), m), quick = performance.now() - lastDrag < 250;
  drawPattern(ctx, B, triFor(series, m, N), N, m, st.layout, st.sectors, cols, { maxRef: quick ? B : 2600, smooth: !quick });
  if (quick) { clearTimeout(settleTimer); settleTimer = setTimeout(requestDraw, 260); }   // full quality once still
  const mi = $("modnum");
  if (document.activeElement !== mi) mi.value = m;
  mi.style.width = `${String(mi.value || m).length + 0.4}ch`;
  pressed(varBox, "m", m);
  const sel = $(`var-${m}`), r = sel.getBoundingClientRect(), box = varBox.getBoundingClientRect();
  if (box.width && (r.left < box.left || r.right > box.right)) sel.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  if (document.activeElement !== $("rowsnum")) { $("rowsnum").value = N; $("rows").value = N; }
  updateLegend(cols, m);
  updateTri(m, cols);
  schedulePreviews();
}

/* ---------- the triangle, coloured like the pattern ---------- */
let triRows = [];
function buildTri(rows) {
  triRows = rows;
  $("tri").replaceChildren(...rows.map((row) => {
    const r = document.createElement("div"); r.className = "tri-row";
    for (const _ of row) { const c = document.createElement("span"); c.className = "tri-cell"; r.append(c); }
    return r;
  }));
}
function updateTri(m, cols) {
  const box = $("tri"), M = BigInt(m), showMod = st.triView === "residues";
  $("tvMod").textContent = m;
  pressed($("triView"), "view", st.triView);
  const ink = cols.map((c) => { const hex = rgbHex(c); return contrast(hex, "#FFFFFF") >= contrast(hex, "#14161B") ? "#FFFFFF" : "#14161B"; });
  triRows.forEach((row, n) => row.forEach((v, k) => {
    let res = v % M; if (res < 0n) res += M;
    const r = Number(res), cell = box.children[n].children[k];
    cell.textContent = showMod ? String(r) : fmt(v);
    cell.style.backgroundColor = rgbHex(cols[r]); cell.style.color = ink[r];
    cell.title = `Row ${n}, entry ${k}: ${v} → ${r} mod ${m}`;
  }));
  const pr = presetById(st.preset);
  $("triNote").innerHTML = `<span>Coloured mod <b>${m}</b>.</span>` +
    (pr && pr.oeis ? `<a class="oeis" href="https://oeis.org/${pr.oeis}" target="_blank" rel="noopener" title="The ${pr.name} triangle in the OEIS">OEIS ${pr.oeis} ↗</a>` : "");
}
// The colour strip: a segment per residue, 0 (the background) to m − 1, each a colour picker. A gradient can only be
// changed at its two ends; one ink (Paper) is just two boxes, the background and the ink.
function updateLegend(cols, m) {
  const kind = palette().kind, ramp = kind === "ramp", single = kind === "single", key = `${m}|${kind}`;
  const editable = (r) => !ramp || r === 0 || r === 1 || r === m - 1;
  const lg = $("legend");
  let strip = lg.firstElementChild;
  if (!strip || strip.dataset.key !== key) {
    strip = document.createElement("div"); strip.className = "legend-strip"; strip.dataset.key = key;
    const bar = document.createElement("div"); bar.className = "bar";
    for (const r of single ? [0, 1] : Array.from({ length: m }, (_, r) => r)) {
      const cell = document.createElement("label"), inp = document.createElement("input");
      cell.className = editable(r) ? "cell" : "cell fixed"; inp.type = "color"; inp.dataset.r = r; inp.id = `res-${r}`;
      if (!editable(r)) { inp.disabled = true; inp.tabIndex = -1; }
      inp.setAttribute("aria-label", r === 0 ? "Background colour" : single ? "Ink colour" : `Colour for remainder ${r}`);
      cell.append(inp); bar.append(cell);
    }
    const ends = document.createElement("div"); ends.className = "ends";
    ends.innerHTML = single
      ? `<span>background</span><span class="hint">Click either colour to change it</span><span>ink</span>`
      : `<span>0</span><span class="hint">${ramp ? "Click either end to change it" : "Click a colour to change it"}</span><span>${m - 1}</span>`;
    strip.append(bar, ends); lg.replaceChildren(strip);
  }
  for (const cell of strip.querySelectorAll(".cell")) {
    const inp = cell.firstChild, r = +inp.dataset.r, hex = rgbHex(cols[r]);
    const what = r === 0 ? "Background" : single ? `Ink, for remainders 1–${m - 1}` : !ramp ? `Remainder ${r}`
      : r === m - 1 ? `Remainder ${r}, high end` : r === 1 ? `Remainder ${r}, low end` : `Remainder ${r}, blended`;
    cell.style.background = hex; cell.title = `${what} · ${hex.toUpperCase()}`;
    if (document.activeElement !== inp && inp.value !== hex) inp.value = hex;
  }
}
function resize() {
  const w = $("frame").clientWidth;
  if (!w) return;
  const z = pageZoom(), maxH = Math.max(280, window.innerHeight / z - (window.innerWidth / z > 920 ? 400 : 220));
  const size = Math.max(240, Math.min(w, maxH, 820));
  canvas.style.width = canvas.style.height = `${size}px`;
  const nb = Math.min(2000, Math.round(size * screenScale()));
  if (nb !== B || canvas.width !== nb) { B = canvas.width = canvas.height = nb; draw(); }
}
new ResizeObserver(resize).observe($("frame"));
window.addEventListener("resize", resize);

/* ---------- playback ---------- */
const PLAY = '<path d="M4 2.5l10 5.5-10 5.5z"/>', PAUSE = '<path d="M3.5 2.5h3.2v11H3.5zM9.3 2.5h3.2v11H9.3z"/>';
let last = 0;
function setPlaying(v) {
  if (v === playing) return;
  playing = v;
  $("playicon").innerHTML = v ? PAUSE : PLAY;
  $("play").setAttribute("aria-label", v ? "Pause" : "Play through the variations");
  if (v) { last = performance.now(); requestAnimationFrame(play); } else save();    // the variation you pause on is kept
}
function play(now) {
  if (!playing) return;
  if (now - last >= 1000 / st.fps) { last = now; step(1); }
  requestAnimationFrame(play);
}

/* ---------- events ---------- */
const onButton = (id, fn) => $(id).addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) fn(b); });
$("play").addEventListener("click", () => setPlaying(!playing));
varBox.addEventListener("click", (e) => { const b = e.target.closest(".var"); if (!b) return; setPlaying(false); goTo(+b.dataset.m); save(); });
// the big MOD number can be typed into: any modulus from 2 to 51
const modnum = $("modnum");
modnum.addEventListener("input", () => {
  const v = +modnum.value;
  modnum.style.width = `${modnum.value.length + 0.4}ch`;
  if (modnum.value !== "" && Number.isInteger(v) && v >= 2 && v <= MAXMOD) { setPlaying(false); goTo(v); save(); }
});
modnum.addEventListener("change", () => { goTo(Math.round(+modnum.value) || st.m); modnum.value = st.m; save(); });
$("undo").addEventListener("click", undo);
$("redo").addEventListener("click", redo);
$("reset").addEventListener("click", reset);
document.addEventListener("keydown", (e) => {
  if (!active) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !e.target.closest("input, textarea")) {
    e.preventDefault(); if (e.shiftKey) redo(); else undo(); return;
  }
  if (e.target.closest("input, select, textarea, button, summary")) return;
  if (e.key === " ") { e.preventDefault(); setPlaying(!playing); }
  else if (e.key === "ArrowRight" || e.key === "ArrowLeft") { setPlaying(false); step(e.key === "ArrowRight" ? 1 : -1); save(); }
});
cardBox.addEventListener("click", (e) => { const b = e.target.closest(".pcard"); if (b) choosePreset(b.dataset.preset); });
presetSel.addEventListener("change", () => choosePreset(presetSel.value));
onButton("triView", (b) => { st.triView = b.dataset.view; save(); requestDraw(); });
onButton("layouts", (b) => { st.layout = b.dataset.layout; syncControls(); save(); requestDraw(); });
onButton("detail", (b) => { st.detail = b.dataset.detail; syncControls(); save(); draw(); });
onButton("palettes", (b) => { st.palette = b.dataset.pal; save(); syncPalette(); requestDraw(); });
onButton("speed", (b) => { st.fps = +b.dataset.fps; syncControls(); save(); });
$("legend").addEventListener("pointerdown", (e) => { if (e.target.closest("input")) setPlaying(false); });
$("legend").addEventListener("input", (e) => {
  const inp = e.target.closest('input[type="color"]'); if (!inp) return;
  setPlaying(false); setResidue(+inp.dataset.r, inp.value);
  save(); syncPalette(); requestDraw();
});
$("toPoster").addEventListener("click", () => { setPlaying(false); window.App.openPoster(api.design()); });

/* ---------- Advanced ---------- */
// Your own formula. Editing it makes it yours; picking a pattern goes back to a preset. A whole pair "(g, f)", as a
// poster prints it, fills both boxes (and turns Bell off); a pasted "g(z) = …" loses its label.
function splitPair(s) {
  s = s.trim();
  if (s[0] !== "(" || s.at(-1) !== ")") return null;
  let depth = 0, comma = -1;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")") { if (--depth === 0 && i < s.length - 1) return null; }
    else if (s[i] === "," && depth === 1) { if (comma >= 0) return null; comma = i; }
  }
  return comma > 0 ? [s.slice(1, comma).trim(), s.slice(comma + 1, -1).trim()] : null;
}
const unlabel = (s) => s.trim().replace(/^(\(\s*g\s*,\s*f\s*\)|[gf]\s*(\(\s*z\s*\))?)\s*=\s*/, "");
function setFormula(name, value) {
  const pair = splitPair(value);
  if (pair) { st.g = pair[0]; st.f = pair[1]; st.bell = false; } else st[name] = value;
  // typed exactly as a pattern's own formula (C, with Bell on), it is that pattern, with its name
  const same = PRESETS.find((p) => p.g === st.g.trim() && (p.f ? !st.bell && p.f === st.f.trim() : st.bell));
  st.preset = same ? same.id : "custom"; syncControls(); save(); recomputeSoon();
}
for (const name of ["g", "f"]) {
  const box = $(name);
  box.addEventListener("input", () => setFormula(name, box.value));
  box.addEventListener("paste", (e) => {
    const raw = e.clipboardData.getData("text"), text = unlabel(raw);
    if (text === raw.trim() && !splitPair(text)) return;               // nothing to tidy: an ordinary paste
    e.preventDefault();
    if (splitPair(text)) return setFormula(name, text);
    box.setRangeText(text, box.selectionStart, box.selectionEnd, "end");
    setFormula(name, box.value);
  });
}
$("bell").addEventListener("change", (e) => {
  st.bell = e.target.checked;
  if (!st.bell) st.f = `z(${st.g})`;                  // switching Bell off keeps the same array, ready to edit
  else st.preset = "custom";
  syncControls(); save(); recompute();
});
// Exact rows (they override Detail) and mandala wedges, by slider or typed; a typed value is tidied when you leave it
const clampInt = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(v)));
function setRows(v) { dragging(); st.rows = v; st.detail = null; syncControls(); save(); requestDraw(); }
function setWedges(n) { st.sectors = n / 2; $("sectors").value = st.sectors; $("wedgesnum").value = n; save(); requestDraw(); }
$("rows").addEventListener("input", (e) => { $("rowsnum").value = e.target.value; setRows(+e.target.value); });
$("rowsnum").addEventListener("input", (e) => { const v = +e.target.value; if (e.target.value !== "" && Number.isInteger(v) && v >= 8 && v <= MAXR) setRows(v); });
$("rowsnum").addEventListener("change", (e) => { const v = clampInt(+e.target.value || rowsFor(st.m), 8, MAXR); e.target.value = v; setRows(v); });
$("sectors").addEventListener("input", (e) => { dragging(); setWedges(2 * +e.target.value); });
$("wedgesnum").addEventListener("input", (e) => { const v = +e.target.value; if (e.target.value !== "" && v >= 4 && v <= 24 && v % 2 === 0) setWedges(v); });
$("wedgesnum").addEventListener("change", (e) => setWedges(2 * clampInt((+e.target.value || 2 * st.sectors) / 2, 2, 12)));
for (const id of ["modnum", "rowsnum", "wedgesnum"]) $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") e.target.blur(); });

/* ---------- the page ---------- */
// Nothing is computed until the page is first wanted: when it's opened, or when the browser is next idle.
function start() {
  if (started) return;
  started = true;
  syncControls(); syncHistory(); resize(); recompute();
}
const api = {
  // the design on screen, colours resolved
  design() {
    const on = good || st;
    return { preset: on.preset, g: on.g, f: on.f, bell: on.bell, layout: st.layout, rows: rowsFor(st.m), sectors: st.sectors, m: st.m, palette: { ...palette() } };
  },
  // show a design from another page, paused on its variation; undo brings back what was here
  load(d) {
    flushCommit();
    Object.assign(st, { preset: d.preset, g: d.g, f: d.f || st.f, bell: d.bell, layout: d.layout, sectors: d.sectors, m: d.m });
    const level = Object.keys(DETAIL).find((L) => detailRows(d.m, L) === d.rows);
    if (level) st.detail = level; else { st.detail = null; st.rows = d.rows; }
    if (isPalette(d.palette.id)) st.palette = d.palette.id;
    else { st.custom = { base: d.palette.base || st.lastPalette || "paper", ...cleanColours(d.palette) }; st.palette = "custom"; }
    setPlaying(false); save(); flushCommit();
    if (started) { syncControls(); recompute(); } else start();
  },
  // the page is shown (drawn by the time this returns) or hidden
  enter() { active = arriving = true; start(); resize(); },
  settled() { arriving = false; schedulePreviews(); },
  leave() { active = arriving = false; setPlaying(false); },
};
window.Design = api;
(window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(start);
})();
