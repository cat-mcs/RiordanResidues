/* Poster: a design on the page with its name, description and maths, then Buy, which goes to a Stripe checkout for
   the one poster on sale (SHOP in engine.js), and Share, a link to it. The design itself is chosen in Design; this page only sets the words.
   Exposes window.Poster. */
(() => {
"use strict";

const $ = (id) => document.getElementById(id);
const price = new Intl.NumberFormat("en-IE", { style: "currency", currency: SHOP.currency, minimumFractionDigits: 0 }).format(SHOP.price);
const FALLBACK = { preset: "catalan", g: "(1-sqrt(1-4z))/(2z)", f: "", bell: true, layout: "mandala", rows: 64, sectors: 6, m: 2, palette: { ...paletteById("paper") } };

/* ---------- state ---------- */
// A saved or shared poster, field by field: a design that doesn't fit (or words that aren't words) gets the default.
function cleanPoster(o) {
  const design = o && cleanDesign(o.design);
  if (!design) return null;
  const p = { design, title: "", subtitle: "", edited: {}, showTitle: true, showSub: true, showMaths: true };
  for (const [k, max] of [["title", 40], ["subtitle", 60]]) if (typeof o[k] === "string") p[k] = o[k].slice(0, max);
  if (o.edited && typeof o.edited === "object") p.edited = { title: o.edited.title === true, subtitle: o.edited.subtitle === true };
  for (const k of ["showTitle", "showSub", "showMaths"]) if (typeof o[k] === "boolean") p[k] = o[k];
  return p;
}
// Share puts the poster in the link: the pattern and palette by name when they're the site's own, otherwise written
// out; the name and description only if edited; h, the hidden lines (n name, d description, m maths). For example
// ?p=catalan&l=mandala&r=81&s=6&m=3&c=paper. A link opens its poster here, which is saved, as the address loses its
// query once the page is open (app.js). What a link holds is checked like a saved poster (cleanPoster).
const sameColours = (a, b) => [a.kind, a.bg, a.text || "", ...a.colors].join().toLowerCase() === [b.kind, b.bg, b.text || "", ...b.colors].join().toLowerCase();
function toLink({ design: d, title, subtitle, edited, showTitle, showSub, showMaths }) {
  const q = new URLSearchParams(), pre = presetById(d.preset), pal = PALETTES.find((x) => x.id === d.palette.id), c = d.palette;
  if (pre && pre.g === d.g && d.bell === !pre.f && (d.bell || pre.f === d.f)) q.set("p", pre.id);
  else { q.set("g", d.g); if (!d.bell) q.set("f", d.f); }
  for (const [k, v] of [["l", d.layout], ["r", d.rows], ["s", d.sectors], ["m", d.m]]) q.set(k, v);
  q.set("c", pal && sameColours(pal, c) ? pal.id : [c.kind, c.bg, c.text || "", ...c.colors].join(".").replace(/#/g, ""));
  if (edited.title) q.set("n", title);
  if (edited.subtitle) q.set("d", subtitle);
  const hide = (showTitle ? "" : "n") + (showSub ? "" : "d") + (showMaths ? "" : "m");
  if (hide) q.set("h", hide);
  return q.toString();
}
function fromLink(q) {
  if (!q.has("l")) return null;
  const pre = presetById(q.get("p")), c = q.get("c") || "", pal = PALETTES.find((x) => x.id === c), h = q.get("h") || "";
  const [kind, bg, text, ...colors] = c.split(".").map((v, i) => (i ? `#${v}` : v));
  return {
    design: { preset: pre ? pre.id : "custom", ...(pre ? presetFormula(pre) : { g: q.get("g"), f: q.get("f") || "", bell: !q.has("f") }),
              layout: q.get("l"), rows: +q.get("r"), sectors: +q.get("s"), m: +q.get("m"), palette: pal ? { ...pal } : { kind, bg, text, colors } },
    title: q.get("n") || "", subtitle: q.get("d") || "", edited: { title: q.has("n"), subtitle: q.has("d") },
    showTitle: !h.includes("n"), showSub: !h.includes("d"), showMaths: !h.includes("m"),
  };
}
const linked = cleanPoster(fromLink(new URLSearchParams(location.search)));
let ps = linked || cleanPoster(readSaved("poster")) || { design: FALLBACK, title: "", subtitle: "", edited: {}, showTitle: true, showSub: true, showMaths: true };
const save = () => writeSaved("poster", ps);
if (linked) save();
let active = false, fellBack = false;
// a note under Buy: thanks after an order, or why checkout didn't open. Any change to the poster clears it.
let note = new URLSearchParams(location.search).get("order") === "thanks"
  ? { title: "Thank you!", text: "Your poster is on its way to the printer. Your receipt is in your email." } : null;

/* ---------- words and controls ---------- */
// Unedited words follow the design; the maths is always written from it and can only be shown or hidden.
function fillWords() {
  const auto = { title: defaultTitle(ps.design), subtitle: `${familyFor(ps.design)} · mod ${ps.design.m}` };
  for (const k of ["title", "subtitle"]) if (!ps.edited[k] || !ps[k]) ps[k] = auto[k];
}
$("pProduct").textContent = `${SHOP.product} · ${SHOP.paper} · delivery included`;
function syncControls() {
  for (const [id, k] of [["pTitle", "title"], ["pSub", "subtitle"]]) if (document.activeElement !== $(id)) $(id).value = ps[k];
  $("pMaths").checked = ps.showMaths;
  $("pShowTitle").checked = ps.showTitle; $("pTitle").disabled = !ps.showTitle;   // a hidden line keeps its words, greyed
  $("pShowSub").checked = ps.showSub; $("pSub").disabled = !ps.showSub;
  $("pResetWords").hidden = !(ps.edited.title || ps.edited.subtitle);
  $("pBuyLabel").textContent = `Buy · ${price}`;
  $("pOrder").hidden = !note;
  if (note) { $("pOrderTitle").textContent = note.title; $("pOrderNote").textContent = note.text; $("pOrder").classList.toggle("err", !!note.err); }
}

/* ---------- the preview ---------- */
const canvas = $("posterCanvas"), ctx = canvas.getContext("2d"), frame = $("posterFrame");
let motifCache = { key: "", canvas: null }, token = 0;
const motifKey = (d, side) => JSON.stringify([d.g, d.bell ? "" : d.f, d.bell, d.layout, d.rows, d.sectors, d.m, d.palette.kind, d.palette.colors, side]);
function sizeCanvas() {
  const cssW = frame.clientWidth || 420, W = Math.min(2400, Math.round(cssW * Math.min(3, screenScale()))), H = Math.round(W * SHOP.heightMm / SHOP.widthMm);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  frame.style.aspectRatio = `${SHOP.widthMm} / ${SHOP.heightMm}`;
  frame.style.setProperty("--ratio", (SHOP.widthMm / SHOP.heightMm).toFixed(4));
}
// Draws the poster, at once when its pattern is already drawn at this size; resolves once it's on the page (when a
// newer render takes over, once that one is). A saved design that can't be drawn gives way to the default poster.
let latest = null;
const render = (opts) => (latest = paint(opts));
async function paint({ flash = false } = {}) {
  if (!active) return;
  sizeCanvas();
  const my = ++token, W = canvas.width, H = canvas.height, side = motifSide(W), key = motifKey(ps.design, side);
  let motif = motifCache.key === key ? motifCache.canvas : null;
  if (!motif) {
    const spinner = setTimeout(() => { if (my === token) $("posterBusy").hidden = false; }, 140);
    try {
      await loadPosterFonts();
      motif = await renderMotif(ps.design, side);
    } catch (e) {
      clearTimeout(spinner); $("posterBusy").hidden = true;
      if (!fellBack) { fellBack = true; ps.design = FALLBACK; ps.edited = {}; fillWords(); save(); syncControls(); return render(); }
      $("pStatus").textContent = e.user ? e.message : "This design couldn't be drawn.";
      $("pStatus").classList.add("err");
      return;
    }
    clearTimeout(spinner);
    if (my !== token) return latest;
    motifCache = { key, canvas: motif };
  }
  $("posterBusy").hidden = true;
  $("pStatus").textContent = ""; $("pStatus").classList.remove("err");
  drawPoster(ctx, W, H, posterSpec(ps.design, ps.showTitle ? ps.title : "", ps.showSub ? ps.subtitle : "", ps.showMaths), motif);
  if (flash) { frame.classList.remove("flash"); void frame.offsetWidth; frame.classList.add("flash"); }
}
let renderQueued = false;
const requestRender = (opts) => { if (renderQueued) return; renderQueued = true; requestAnimationFrame(() => { renderQueued = false; render(opts); }); };
new ResizeObserver(() => requestRender()).observe(frame);

/* ---------- events ---------- */
function changed(opts) { note = null; save(); syncControls(); requestRender(opts); }
$("pMaths").addEventListener("change", (e) => { ps.showMaths = e.target.checked; changed(); });
$("pShowTitle").addEventListener("change", (e) => { ps.showTitle = e.target.checked; changed(); });
$("pShowSub").addEventListener("change", (e) => { ps.showSub = e.target.checked; changed(); });
for (const [id, k] of [["pTitle", "title"], ["pSub", "subtitle"]]) {
  $(id).addEventListener("input", (e) => { ps[k] = e.target.value; ps.edited[k] = true; changed(); });
}
$("pResetWords").addEventListener("click", () => { ps.edited = {}; fillWords(); changed(); });
$("pEdit").addEventListener("click", (e) => { e.preventDefault(); window.App.openDesign(api.design()); });
// Buy: the shop's server (server/handlers.mjs) checks the poster and returns a Stripe checkout page to go to. After
// payment Stripe comes back here with ?order=thanks.
$("pBuy").addEventListener("click", async () => {
  const buy = $("pBuy");
  note = null; syncControls();
  buy.disabled = true; $("pBuyLabel").textContent = "Opening checkout…";
  try {
    if (location.protocol === "file:") throw new TypeError("no server");   // opened from the folder: there's no shop server
    const res = await fetch("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ design: ps.design, title: ps.showTitle ? ps.title : "", subtitle: ps.showSub ? ps.subtitle : "", maths: ps.showMaths }) });
    const reply = await res.json().catch(() => ({}));
    if (!res.ok || !reply.url) throw new Error(reply.error || "Checkout didn't open. Please try again in a moment.");
    location.href = reply.url;
  } catch (e) {
    note = { title: "Checkout isn't open", text: e instanceof TypeError ? "It isn't available on this copy of the site." : e.message, err: true };
    buy.disabled = false; syncControls();
  }
});

// Share: a link to this poster, through the share sheet on phones, otherwise copied
$("pShare").addEventListener("click", async () => {
  const url = `${location.origin}${location.pathname}?${toLink(ps)}#poster`;
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) return await navigator.share({ title: ps.title, url });
    await navigator.clipboard.writeText(url);
    $("pShareLabel").textContent = "Link copied";
    setTimeout(() => { $("pShareLabel").textContent = "Share"; }, 2000);
  } catch (e) {}                                       // the share sheet was closed, or there's no clipboard here
});

/* ---------- the page ---------- */
const api = {
  // start a poster from a design (from Design or the shop); a given title is kept
  load(d, { title } = {}) {
    ps.design = JSON.parse(JSON.stringify(d));
    ps.edited = {}; note = null;
    fillWords();
    if (title) { ps.title = title; ps.edited.title = true; }
    save(); syncControls();
    if (active) requestRender({ flash: true });
  },
  design: () => JSON.parse(JSON.stringify(ps.design)),
  // the page is shown (resolves once the poster is drawn) or hidden
  enter() { active = true; syncControls(); return render(); },
  settled() {},
  leave() { active = false; },
};
window.Poster = api;
fillWords();
syncControls();
})();
