/* Riordan Residues engine, shared by every page: exact power series and the formula parser, triangles mod m, the
   shapes they fold into, colours, palettes and presets, drawing patterns and posters, and checks on saved settings. */
"use strict";

/* ===================== small helpers ===================== */
// get key from an LRU cache that keeps `limit` entries, making the value with make() when it's missing
function cached(cache, key, limit, make) {
  if (cache.has(key)) { const v = cache.get(key); cache.delete(key); cache.set(key, v); return v; }
  const v = make();
  cache.set(key, v);
  if (cache.size > limit) cache.delete(cache.keys().next().value);
  return v;
}
// The page's CSS zoom (1.25 on wide screens) times the device pixel ratio: canvases size their pixels by it to stay sharp
const pageZoom = () => parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
const screenScale = () => pageZoom() * (window.devicePixelRatio || 1);
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
// a break for the page's other work that, unlike nextFrame, also comes while a page change is being prepared
const pause = () => new Promise((r) => setTimeout(r, 0));
// Move the sliding pill behind a row of tabs or filters to sit under el (its box has 4px of padding)
function slideInk(ink, el, animate = true) {
  if (!el || !el.offsetWidth) return;
  if (!animate) ink.style.transition = "none";
  ink.style.width = `${el.offsetWidth}px`;
  ink.style.transform = `translate(${el.offsetLeft}px, ${el.offsetTop - 4}px)`;
  if (!animate) { void ink.offsetWidth; ink.style.transition = ""; }
}

/* ===================== exact power series (BigInt fractions) ===================== */
// A series is { n, d }, coefficient i being n[i] / d[i] in lowest terms. MARGIN extra terms absorb the shift when
// a division cancels powers of z.
const MARGIN = 12;
const err = (msg) => Object.assign(new Error(msg), { user: true });       // a message meant for the customer
// Exact fractions can grow without end (1/√(1 − 6z) is all fractions), so the arithmetic loops check a deadline and
// no formula can freeze the page. The first PROBE terms are worked out first: most mistakes show up there at once.
const PROBE = 40, PROBE_MS = 400, BUDGET_MS = 1500;
let deadline = Infinity;
const tick = () => { if (Date.now() > deadline) throw err("Too heavy to compute. Try something simpler."); };
const gcd = (a, b) => { if (a < 0n) a = -a; if (b < 0n) b = -b; while (b) { const t = a % b; a = b; b = t; } return a; };
const mk = (P) => ({ n: new Array(P).fill(0n), d: new Array(P).fill(1n) });
function norm(s, i) {
  let n = s.n[i], d = s.d[i];
  if (n === 0n) { s.d[i] = 1n; return; }
  if (d === 1n) return;
  if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n, d);
  s.n[i] = n / g; s.d[i] = d / g;
}
function cst(P, n, d = 1n) { const s = mk(P); s.n[0] = n; s.d[0] = d; norm(s, 0); return s; }
function lcmDen(s) { let L = 1n; for (const d of s.d) if (d !== 1n) L = L / gcd(L, d) * d; return L; }
const ints = (s, L) => s.n.map((n, i) => L === 1n ? n : n * (L / s.d[i]));
function fromInts(A, L) { const s = mk(A.length); for (let i = 0; i < A.length; i++) { tick(); s.n[i] = A[i]; s.d[i] = L; norm(s, i); } return s; }
const nz = (A) => { const r = []; for (let i = 0; i < A.length; i++) if (A[i] !== 0n) r.push(i); return r; };

function add(a, b, sign = 1n) {
  const P = a.n.length, s = mk(P);
  for (let i = 0; i < P; i++) {
    tick();
    const bn = sign === 1n ? b.n[i] : -b.n[i];
    if (a.d[i] === b.d[i]) { s.n[i] = a.n[i] + bn; s.d[i] = a.d[i]; }
    else { s.n[i] = a.n[i] * b.d[i] + bn * a.d[i]; s.d[i] = a.d[i] * b.d[i]; }
    norm(s, i);
  }
  return s;
}
const neg = (a) => ({ n: a.n.map((x) => -x), d: a.d.slice() });
function mul(a, b) {
  const P = a.n.length, La = lcmDen(a), Lb = lcmDen(b), A = ints(a, La), B = ints(b, Lb);
  const ia = nz(A), ib = nz(B), C = new Array(P).fill(0n);
  for (const i of ia) { tick(); const Ai = A[i]; for (const j of ib) { const k = i + j; if (k >= P) break; C[k] += Ai * B[j]; } }
  return fromInts(C, La * Lb);
}
function inv(a) {
  const P = a.n.length;
  if (a.n[0] === 0n) throw err("Can't divide by a series that starts at zero.");
  const L = lcmDen(a), A = ints(a, L), c = A[0], ia = nz(A).filter((i) => i > 0);
  if (c === 1n || c === -1n) {
    const B = new Array(P).fill(0n); B[0] = c;
    for (let n = 1; n < P; n++) { tick(); let s = 0n; for (const k of ia) { if (k > n) break; s += A[k] * B[n - k]; } B[n] = -c * s; }
    return fromInts(B.map((x) => x * L), 1n);
  }
  const cp = [1n]; for (let i = 1; i <= P; i++) cp.push(cp[i - 1] * c);
  const B = new Array(P).fill(0n); B[0] = 1n;
  for (let n = 1; n < P; n++) { tick(); let s = 0n; for (const k of ia) { if (k > n) break; s += A[k] * B[n - k] * cp[k - 1]; } B[n] = -s; }
  const s = mk(P); for (let n = 0; n < P; n++) { tick(); s.n[n] = B[n] * L; s.d[n] = cp[n + 1]; norm(s, n); }
  return s;
}
const val = (s) => s.n.findIndex((x) => x !== 0n);
function shiftDown(s, v) { const P = s.n.length, r = mk(P); for (let i = v; i < P; i++) { r.n[i - v] = s.n[i]; r.d[i - v] = s.d[i]; } return r; }
function div(a, b) {
  const vb = val(b);
  if (vb < 0) throw err("Division by zero.");
  const va = val(a);
  if (va < 0) return mk(a.n.length);
  if (va < vb) throw err("That division leaves a negative power of z.");
  if (vb > MARGIN) throw err("Too many factors of z cancel in one division.");
  return mul(shiftDown(a, vb), inv(shiftDown(b, vb)));
}
function sqrtS(a) {
  const P = a.n.length;
  if (a.n[0] !== a.d[0]) throw err("√( ) needs a constant term of 1, like √(1 − 4z).");
  const L = lcmDen(a), Q = ints(a, L).map((x) => x * L), two = 2n * L;
  const pw = [1n]; for (let i = 1; i < 2 * P; i++) pw.push(pw[i - 1] * two);
  const S = new Array(P).fill(0n); S[0] = L;
  for (let n = 1; n < P; n++) {
    tick();
    let s = 0n; const h = n >> 1;
    for (let k = 1; k <= h; k++) s += (2 * k === n ? 1n : 2n) * S[k] * S[n - k];
    S[n] = pw[2 * n - 2] * Q[n] - s;
  }
  const r = mk(P); r.n[0] = 1n;
  for (let n = 1; n < P; n++) { tick(); r.n[n] = S[n]; r.d[n] = pw[2 * n - 1] * L; norm(r, n); }
  return r;
}
function powInt(a, k) {
  if (Math.abs(k) > 2000) throw err("That power is too large.");
  if (k < 0) return inv(powInt(a, -k));
  let r = cst(a.n.length, 1n), base = a;
  while (k > 0) { if (k & 1) r = mul(r, base); k >>= 1; if (k) base = mul(base, base); }
  return r;
}

/* ===================== the formula parser ===================== */
// Series in z (x and t work too) with + − * / ^, √( ), and C, M, S for the Catalan, Motzkin and large Schröder series.
// C(2z) is C at 2z; zC is z times C. It also reads formulas the way posters print them: √, ½, −, ·, ², ³, ⁴.
const VARS = new Set(["z", "x", "t"]);
const NAMES = {
  C: "(1 - sqrt(1 - 4z)) / (2z)",
  M: "(1 - z - sqrt(1 - 2z - 3z^2)) / (2z^2)",
  S: "(1 - z - sqrt(1 - 6z + z^2)) / (2z)",
};
function parse(src) {
  const s = String(src).replace(/[−–—]/g, "-").replace(/[×·⋅]/g, "*").replace(/\*\*/g, "^").replace(/²/g, "^2").replace(/³/g, "^3").replace(/⁴/g, "^4")
    .replace(/√/g, "sqrt").replace(/½/g, "(1/2)");
  if (!s.trim()) throw err("Enter a formula.");
  if (s.length > 200) throw err("Too long: keep it under 200 characters.");
  let depth = 0;
  for (const ch of s) { if (ch === "(" && ++depth > 20) throw err("Too many brackets inside each other."); if (ch === ")") depth--; }
  const toks = [], re = /\s*(?:(\d+(?:\.\d+)?)|([A-Za-z_]\w*)|([-+*/^()]))/y;
  while (re.lastIndex < s.length) {
    const at = re.lastIndex, m = re.exec(s);
    if (!m) { const rest = s.slice(at).trim(); if (!rest) break; throw err(`I can't read “${rest[0]}”.`); }
    if (m[1]) toks.push({ k: "num", v: m[1] });
    // "zC^2" is z·C^2: run-together single-letter names are split, so a power binds to the last one only
    else if (m[2]) for (const id of m[2].length > 1 && /^[zxtCMS]+$/.test(m[2]) ? m[2] : [m[2]]) toks.push({ k: "id", v: id });
    else toks.push({ k: "op", v: m[3] });
  }
  let p = 0;
  const peek = () => toks[p], next = () => toks[p++];
  const isOp = (t, v) => t && t.k === "op" && t.v === v;
  const expect = (v) => { const t = next(); if (!isOp(t, v)) throw err(`Expected “${v}”${t ? ` before “${t.v}”` : " at the end"}.`); };
  const starts = (t) => t && (t.k === "num" || t.k === "id" || isOp(t, "("));
  function expr() { let l = term(); while (isOp(peek(), "+") || isOp(peek(), "-")) { const op = next().v; l = { t: "bin", op, l, r: term() }; } return l; }
  function term() {
    let l = unary();
    for (;;) {
      const t = peek();
      if (isOp(t, "*") || isOp(t, "/")) { next(); l = { t: "bin", op: t.v, l, r: unary() }; }
      else if (starts(t)) l = { t: "bin", op: "*", l, r: power() };      // juxtaposition multiplies: 2z, z(1+z)
      else break;
    }
    return l;
  }
  function unary() { if (isOp(peek(), "-")) { next(); return { t: "neg", e: unary() }; } if (isOp(peek(), "+")) { next(); return unary(); } return power(); }
  function power() { const b = primary(); if (isOp(peek(), "^")) { next(); return { t: "pow", b, e: unary() }; } return b; }
  function bracketed() { next(); const a = expr(); expect(")"); return a; }
  function primary() {
    const t = next();
    if (!t) throw err("The formula ends too early.");
    if (t.k === "num") return { t: "num", v: t.v };
    if (isOp(t, "(")) { const e = expr(); expect(")"); return e; }
    if (t.k !== "id") throw err(`Unexpected “${t.v}”.`);
    if (t.v === "sqrt") { if (!isOp(peek(), "(")) throw err("√ needs brackets, like √(1 − 4z)."); return { t: "sqrt", a: bracketed() }; }
    if (NAMES[t.v]) return isOp(peek(), "(") ? { t: "compose", id: t.v, a: bracketed() } : { t: "name", id: t.v };
    if (VARS.has(t.v)) return { t: "var" };
    throw err(`I don't know “${t.v}”. Use z and √( ).`);
  }
  const ast = expr();
  if (p < toks.length) throw err(`Unexpected “${toks[p].v}”.`);
  return ast;
}
function evaluate(ast, P, cache) {
  switch (ast.t) {
    case "num": { const [i, f = ""] = ast.v.split("."); return cst(P, BigInt(i + f), 10n ** BigInt(f.length)); }
    case "var": { const s = mk(P); if (P > 1) s.n[1] = 1n; return s; }
    case "name": return cache[ast.id] || (cache[ast.id] = evaluate(parse(NAMES[ast.id]), P, cache));
    case "compose": {                                  // C(c·z^k): the argument must be a single term, k >= 1
      const base = evaluate({ t: "name", id: ast.id }, P, cache), h = evaluate(ast.a, P, cache);
      const terms = nz(h.n);
      if (terms.length !== 1 || terms[0] < 1) throw err(`${ast.id}(…) only takes z, 2z, z² and the like. To multiply, write ${ast.id}*(…).`);
      const k = terms[0], out = mk(P);
      let pn = 1n, pd = 1n;
      for (let j = 0; j * k < P; j++) { out.n[j * k] = base.n[j] * pn; out.d[j * k] = base.d[j] * pd; norm(out, j * k); pn *= h.n[k]; pd *= h.d[k]; }
      return out;
    }
    case "sqrt": return sqrtS(evaluate(ast.a, P, cache));
    case "neg": return neg(evaluate(ast.e, P, cache));
    case "bin": {
      const a = evaluate(ast.l, P, cache), b = evaluate(ast.r, P, cache);
      return ast.op === "+" ? add(a, b) : ast.op === "-" ? add(a, b, -1n) : ast.op === "*" ? mul(a, b) : div(a, b);
    }
    case "pow": {
      const b = evaluate(ast.b, P, cache), e = evaluate(ast.e, P, cache);
      if (e.n.some((x, i) => i > 0 && x !== 0n)) throw err("Powers must be numbers, like ^2 or ^(-1/2).");
      const num = Number(e.n[0]), den = e.d[0];
      if (den === 1n) return powInt(b, num);
      if (den === 2n) return powInt(sqrtS(b), num);
      throw err("Only whole and half powers work, like ^3 or ^½.");
    }
  }
  throw err("Something in that formula isn't supported.");
}
// The first N coefficients of g and f (f = z·g for a Bell array), as BigInts, or a customer-readable error
function computeSeries(gSrc, fSrc, bell, N) {
  const t0 = Date.now();
  try {
    if (N > PROBE) { deadline = t0 + PROBE_MS; seriesTo(gSrc, fSrc, bell, PROBE); }
    deadline = t0 + BUDGET_MS;
    const s = seriesTo(gSrc, fSrc, bell, N);
    if (s.g.every((x) => x === 0n)) throw err("g is zero: nothing to draw.");
    return s;
  } finally { deadline = Infinity; }
}
const superscript = (i) => String(i).replace(/\d/g, (c) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[c]);
function seriesTo(gSrc, fSrc, bell, N) {
  const P = N + MARGIN, cache = {};
  const g = evaluate(parse(gSrc), P, cache);
  const f = bell ? mul(evaluate({ t: "var" }, P, cache), g) : evaluate(parse(fSrc), P, cache);
  for (const [name, s] of [["g", g], ["f", f]]) {
    for (let i = 0; i < N; i++) if (s.d[i] !== 1n) throw err(`${name} has a fraction at z${superscript(i)} (${s.n[i]}/${s.d[i]}). Only whole numbers work.`);
  }
  if (f.n[0] !== 0n) throw err(`f must start at z, but its constant term is ${f.n[0]}.`);
  return { g: g.n.slice(0, N), f: f.n.slice(0, N), N };
}
// A design's series to d.rows terms, cached. Its key names the array whatever the row count.
const seriesCache = new Map();
function seriesFor(d) {
  const key = `${d.g}|${d.bell ? "bell" : d.f}`;
  return cached(seriesCache, `${key}|${d.rows}`, 40, () => ({ ...computeSeries(d.g, d.f, d.bell, d.rows), key }));
}

/* ===================== the triangle ===================== */
// Column 0 is g; column j is column j − 1 times f. triangleMod gives the N × N lower triangle mod m (row n, entry k
// at n·N + k); exactRows the first R rows as BigInts.
function triangleMod(series, m) {
  const { g, f, N } = series, M = BigInt(m);
  const gm = new Float64Array(N), fm = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    let r = g[i] % M; if (r < 0n) r += M; gm[i] = Number(r);
    r = f[i] % M; if (r < 0n) r += M; fm[i] = Number(r);
  }
  const fq = []; for (let q = 1; q < N; q++) if (fm[q] !== 0) fq.push(q);
  const T = new Uint16Array(N * N);
  let prev = gm, cur = new Float64Array(N);
  for (let n = 0; n < N; n++) T[n * N] = prev[n];
  for (let j = 1; j < N; j++) {
    cur.fill(0);
    for (let n = j; n < N; n++) {
      let s = 0; const lim = n - j + 1;
      for (let t = 0; t < fq.length; t++) { const q = fq[t]; if (q > lim) break; s += prev[n - q] * fm[q]; }
      const v = s % m; cur[n] = v; T[n * N + j] = v;
    }
    const tmp = prev; prev = cur; cur = tmp;
  }
  return T;
}
function exactRows(series, R) {
  const { g, f } = series;
  const cols = [g.slice(0, R)];
  for (let j = 1; j < R; j++) {
    const col = cols[j - 1], c = new Array(R).fill(0n);
    for (let n = 0; n < R; n++) { let s = 0n; for (let i = 0; i <= n; i++) s += col[i] * f[n - i]; c[n] = s; }
    cols.push(c);
  }
  return Array.from({ length: R }, (_, n) => cols.slice(0, n + 1).map((c) => c[n]));
}

/* ===================== shapes: where each cell of the picture comes from ===================== */
// A map is { w, h, idx, neg }: idx[i] is the triangle entry (n·N + k) shown at pixel or cell i, −1 for none; on tiles,
// neg[i] marks cells whose residue is negated. Mandala maps are per pixel; the others are per cell, scaled up to draw.
const TILES_ACROSS = 2;                              // tiles: tile widths across the square (a tile centre at each corner)
const polars = new Map();                            // distance (0 to 1 at the edge) and angle of every pixel, per size
const getPolar = (B) => cached(polars, B, 5, () => {
  const rad = new Float32Array(B * B), ang = new Float32Array(B * B), h = (B - 1) / 2, TAU = 2 * Math.PI;
  for (let y = 0; y < B; y++) {
    const dy = y - h;
    for (let x = 0; x < B; x++) {
      const dx = x - h, i = y * B + x;
      rad[i] = Math.hypot(dx, dy) / h;
      let t = Math.atan2(dy, dx); if (t < 0) t += TAU; ang[i] = t;
    }
  }
  return { rad, ang };
});
function buildMap(layout, N, B, sectors) {
  const at = (r, c) => r * N + c;
  if (layout === "mandala") {
    const { rad, ang } = getPolar(B), idx = new Int32Array(B * B), perWedge = sectors / Math.PI;
    for (let i = 0; i < idx.length; i++) {
      const r = (rad[i] * N) | 0;                      // N rings of equal width exactly fill the radius
      if (r >= N) { idx[i] = -1; continue; }
      const u = ang[i] * perWedge, w = u | 0;          // position in wedges; odd wedges are mirrored
      const frac = (w & 1) ? w + 1 - u : u - w;
      idx[i] = r * N + ((frac * r + 0.5) | 0);
    }
    return { w: B, h: B, idx };
  }
  if (layout === "triangle" || layout === "square") {
    const idx = new Int32Array(N * N);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) idx[r * N + c] = layout === "square" ? at(Math.max(r, c), Math.min(r, c)) : c <= r ? at(r, c) : -1;
    return { w: N, h: N, idx };
  }
  if (layout === "quilt") {                          // the square, mirrored into all four corners
    const W = 2 * N, idx = new Int32Array(W * W);
    for (let y = 0; y < W; y++) { const r0 = y < N ? N - 1 - y : y - N;
      for (let x = 0; x < W; x++) { const c0 = x < N ? N - 1 - x : x - N; idx[y * W + x] = at(Math.max(r0, c0), Math.min(r0, c0)); } }
    return { w: W, h: W, idx };
  }
  if (layout === "diamond") {
    const W = 2 * N - 1, idx = new Int32Array(W * W);
    for (let y = 0; y < W; y++) { const r = y < N ? y : 2 * N - 2 - y;
      for (let x = 0; x < W; x++) { const c = Math.abs(x - (N - 1)); idx[y * W + x] = c <= r ? at(r, c) : -1; } }
    return { w: W, h: W, idx };
  }
  // tiles: diamonds edge to edge, alternate ones negated. Every diamond uses all N rows (radius N − 1) and the square
  // always shows TILES_ACROSS tile widths, so the rows set the detail, not the number of tiles
  const R = N - 1, R2 = 2 * R, W = TILES_ACROSS * R2;
  const idx = new Int32Array(W * W), neg = new Uint8Array(W * W);
  const mod = (a, b) => ((a % b) + b) % b;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const X = x + R, Y = y + R, a = X + Y, b = X - Y;
    const ta = Math.floor((a + R) / R2), tb = Math.floor((b + R) / R2);
    const a0 = mod(a + R, R2) - R, b0 = mod(b + R, R2) - R;
    const dx = (a0 + b0) / 2, dy = (a0 - b0) / 2, row = R - Math.abs(dy), c = Math.abs(dx);
    const i = y * W + x;
    idx[i] = c <= row ? at(row, c) : -1;
    neg[i] = (ta + tb) & 1;
  }
  return { w: W, h: W, idx, neg };
}
// Pixels across a pattern needs for every cell to be at least two pixels; any fewer and drawing it directly samples
// the cells and makes moiré.
function neededSize(layout, N, sectors) {
  if (layout === "mandala") return Math.ceil(Math.max(4 * N, 4 * sectors * N / Math.PI));
  return 2 * { triangle: N, square: N, quilt: 2 * N, diamond: 2 * N - 1, tiles: TILES_ACROSS * 2 * (N - 1) }[layout];
}
const maps = new Map(), bigMaps = new Map();          // maps of over a million cells take ~20 MB each: two are kept
function mapFor(layout, N, size, sectors) {
  const mandala = layout === "mandala", side = mandala ? size : neededSize(layout, N, sectors) / 2;
  const key = mandala ? `${N}|${size}|${sectors}` : `${layout}|${N}`;
  return cached(side * side > 1e6 ? bigMaps : maps, key, side * side > 1e6 ? 2 : 30, () => buildMap(layout, N, size, sectors));
}

/* ===================== drawing a pattern ===================== */
// Shrink a square canvas onto dctx at size × size, halving step by step with smoothing so fine detail is averaged
// (one big downscale samples it and leaves moiré).
const shrinkBuf = [document.createElement("canvas"), document.createElement("canvas")];
function shrinkInto(src, dctx, size) {
  let cur = src, w = src.width, i = 0;
  while (w / 2 >= size * 1.0001 && w > 2) {
    const nw = Math.max(size, Math.round(w / 2)), c = shrinkBuf[i++ % 2];
    c.width = c.height = nw;
    const x = c.getContext("2d"); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high";
    x.drawImage(cur, 0, 0, nw, nw); cur = c; w = nw;
  }
  dctx.save(); dctx.imageSmoothingEnabled = true; dctx.imageSmoothingQuality = "high";
  dctx.clearRect(0, 0, size, size); dctx.drawImage(cur, 0, 0, size, size); dctx.restore();
}
const cellCanvas = document.createElement("canvas"), cellCtx = cellCanvas.getContext("2d");
const bigCanvas = document.createElement("canvas"), bigCtx = bigCanvas.getContext("2d");
// Draw triangle T (N rows, mod m) in a shape on dctx at size × size, residue r in colour cols[r] ([r, g, b]); with
// bg false (posters), residue 0 and the space around the shape stay transparent. A pattern whose cells would be under
// two pixels is drawn larger (previews: up to maxRef across) and shrunk, so small views are true miniatures. smooth
// (the big view): always drawn at least twice as large, cells a whole number of pixels, then shrunk, as posters are,
// so curves are clean and every cell is the same size.
function drawPattern(dctx, size, T, N, m, layout, sectors, cols, { bg = true, maxRef = 2600, smooth = false } = {}) {
  const lut = new Uint32Array(cols.map(pack)), none = bg ? lut[0] : 0;
  if (!bg) lut[0] = 0;
  const pixels = (map) => {                          // the map's pixels, coloured
    const img = new ImageData(map.w, map.h), u = new Uint32Array(img.data.buffer), I = map.idx, NG = map.neg;
    for (let i = 0; i < I.length; i++) {
      const v = I[i];
      if (v < 0) { u[i] = none; continue; }
      let r = T[v]; if (NG && NG[i] && r) r = m - r;
      u[i] = lut[r];
    }
    return img;
  };
  const need = neededSize(layout, N, sectors);
  if (layout === "mandala") {                        // mapped per pixel, at the size it's drawn
    if (need <= size && !smooth) { dctx.putImageData(pixels(mapFor(layout, N, size, sectors)), 0, 0); return; }
    const ref = Math.min(maxRef, Math.max(size * 2, Math.ceil(need / 256) * 256));
    bigCanvas.width = bigCanvas.height = ref;
    bigCtx.putImageData(pixels(mapFor(layout, N, ref, sectors)), 0, 0);
    shrinkInto(bigCanvas, dctx, size);
    return;
  }
  const map = mapFor(layout, N, 0, sectors), w = map.w;   // one pixel per cell
  cellCanvas.width = cellCanvas.height = w;
  cellCtx.putImageData(pixels(map), 0, 0);
  if (smooth) {                                      // whole-number cells, at least twice the size, then shrunk
    const k = Math.max(Math.ceil(size / w), Math.min(Math.ceil(2 * size / w), Math.floor(maxRef / w)));
    bigCanvas.width = bigCanvas.height = w * k;
    bigCtx.imageSmoothingEnabled = false; bigCtx.drawImage(cellCanvas, 0, 0, w * k, w * k);
    shrinkInto(bigCanvas, dctx, size);
    return;
  }
  if (need <= size) {                                // cells of two pixels or more: scale up crisply
    dctx.imageSmoothingEnabled = false;
    dctx.clearRect(0, 0, size, size); dctx.drawImage(cellCanvas, 0, 0, w, w, 0, 0, size, size);
    return;
  }
  // enlarge, then shrink with averaging: a poster by a whole number (even cells), a preview to a round size
  const big = bg ? Math.min(maxRef, Math.max(size * 2, Math.ceil(need / 256) * 256)) : w * Math.ceil(2 * size / w);
  bigCanvas.width = bigCanvas.height = big;
  bigCtx.imageSmoothingEnabled = false; bigCtx.drawImage(cellCanvas, 0, 0, big, big);
  shrinkInto(bigCanvas, dctx, size);
}

/* ===================== colours ===================== */
const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgbHex = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
const pack = ([r, g, b]) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;     // one RGBA pixel, little-endian
function rgbHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hslRgb([h, s, l]) {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255));
}
function luminance(hex) {
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = hexRgb(hex); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// The colour of each residue 0 to m − 1 as [r, g, b], 0 being the background. "single": every other residue in the one
// ink. "ramp": a gradient from colors[0] (residue 1) to the last colour (m − 1). "cat": a colour per residue, and past
// the end of the list, the list again with shifted hue and lightness.
function residueColours(pal, m) {
  const out = [hexRgb(pal.bg)], stops = pal.colors.map(hexRgb), L = stops.length;
  for (let r = 1; r < m; r++) {
    if (pal.kind === "single") out.push(stops[0]);
    else if (pal.kind === "ramp") {
      const t = (m === 2 ? 1 : (r - 1) / (m - 2)) * (L - 1), s = Math.max(0, Math.min(L - 2, Math.floor(t))), u = t - s;
      const a = stops[s], b = stops[s + 1] || a;
      out.push(a.map((v, i) => Math.round(v + (b[i] - v) * u)));
    } else {
      const base = stops[(r - 1) % L], round = Math.floor((r - 1) / L);
      if (!round) { out.push(base); continue; }
      const [h, s, l] = rgbHsl(base);
      out.push(hslRgb([(h + round * 23) % 360, s, Math.min(.85, Math.max(.2, l + (round % 2 ? .1 : -.1)))]));
    }
  }
  return out;
}

/* ===================== palettes and presets ===================== */
// Five light, five dark. colors[r − 1] inks residue r: residue 1 is usually the most common, so it gets the colour that
// stands out most from the background. text: the colour poster labels use.
const PALETTES = [
  { id: "paper", name: "Paper", tone: "light", bg: "#FFFFFF", kind: "single", text: "#1D2B53", colors: ["#1D2B53"] },
  { id: "delft", name: "Delft", tone: "light", bg: "#FBFCFF", kind: "cat", text: "#1E3F8F",                  // monochromatic blues
    colors: ["#1E3F8F", "#6F9BE0", "#0B1B44", "#A9C2EE", "#2F5FC4", "#4A6AA8", "#8EB0E8", "#183370"] },
  { id: "riso", name: "Riso", tone: "light", bg: "#FFFFFF", kind: "cat", text: "#3D5588",                     // risograph inks
    colors: ["#0078BF", "#FF48B0", "#00A95C", "#FF6C2F", "#765BA7", "#F15060", "#3D5588", "#FFB511"] },
  { id: "terracotta", name: "Terracotta", tone: "light", bg: "#FBF7F1", kind: "cat", text: "#9E3B1F",          // warm earth
    colors: ["#C0532D", "#6B7A3A", "#C9922E", "#5A3A29", "#8FA07A", "#9E3B1F", "#D8B48A", "#4E5A5E"] },
  { id: "ink", name: "Ink", tone: "light", bg: "#FFFFFF", kind: "ramp", text: "#14213D", colors: ["#9AA3B5", "#0E1626"] },
  { id: "midnight", name: "Midnight", tone: "dark", bg: "#122034", kind: "cat", text: "#FF8A1E",              // blue and orange
    colors: ["#5DACFF", "#FF8A1E", "#C4560E", "#FFC46B", "#A8DCFF", "#2F5BEA", "#FFE8C2", "#7C8CFF"] },
  { id: "jewel", name: "Jewel", tone: "dark", bg: "#08080D", kind: "cat", text: "#F0B44A",                    // gemstones
    colors: ["#E04A5F", "#2BB58A", "#4C8DF0", "#F0B44A", "#A77BE0", "#5FD0D0", "#F0A0B8", "#A6CF4F"] },
  { id: "synthwave", name: "Synthwave", tone: "dark", bg: "#0D0820", kind: "cat", text: "#2DE2E6",            // neon
    colors: ["#FF3EA5", "#2DE2E6", "#9D4EDD", "#FF8C42", "#FFE45E", "#3A86FF", "#B8F35A", "#FF8FD8"] },
  { id: "forest", name: "Forest", tone: "dark", bg: "#10221B", kind: "cat", text: "#E9C46A",                  // cream and sage on green
    colors: ["#F2E8CF", "#D9734E", "#A7C4A0", "#E9C46A", "#C08497", "#7FB7BE", "#E8A87C", "#6E9B6B"] },
  { id: "graphite", name: "Graphite", tone: "dark", bg: "#0E0F13", kind: "ramp", text: "#E8E8EE", colors: ["#6A6A78", "#ECECF2"] },
];
const paletteById = (id) => PALETTES.find((p) => p.id === id) || PALETTES[0];

// f omitted: a Bell array, f = z·g. name starts a poster's title; family names column 0 on posters; oeis is the
// triangle's OEIS entry, checked against its first rows (null: not listed).
const PRESETS = [
  { id: "catalan", name: "Catalan", g: "(1-sqrt(1-4z))/(2z)", family: "Catalan numbers", oeis: "A033184" },
  { id: "central-binomial", name: "Central Binomial", g: "1/sqrt(1-4z)", family: "Central binomial coefficients", oeis: "A054335" },
  { id: "motzkin", name: "Motzkin", g: "(1-z-sqrt(1-2z-3z^2))/(2z^2)", family: "Motzkin numbers", oeis: "A064189" },
  { id: "central-trinomial", name: "Central Trinomial", g: "1/sqrt(1-2z-3z^2)", family: "Central trinomial coefficients", oeis: "A111960" },
  { id: "schroder", name: "Schröder", g: "(1-z-sqrt(1-6z+z^2))/(2z)", family: "Large Schröder numbers", oeis: "A080247" },
  { id: "central-delannoy", name: "Central Delannoy", g: "1/sqrt(1-6z+z^2)", family: "Central Delannoy numbers", oeis: null },
  { id: "little-schroder", name: "Little Schröder", g: "(1+z-sqrt(1-6z+z^2))/(4z)", family: "Little Schröder numbers", oeis: "A104219" },
  { id: "riordan", name: "Riordan", g: "(1+z-sqrt(1-2z-3z^2))/(2z(1+z))", family: "Riordan numbers", oeis: "A097609" },
  { id: "fine", name: "Fine", g: "2/(1+2z+sqrt(1-4z))", family: "Fine numbers", oeis: "A065600" },
  { id: "pascal", name: "Pascal", g: "1/(1-z)", family: "Pascal's triangle", oeis: "A007318" },
  { id: "delannoy", name: "Delannoy", g: "1/(1-z)", f: "z(1+z)/(1-z)", family: "Delannoy numbers", oeis: "A008288" },
  { id: "morgan-voyce", name: "Morgan–Voyce", g: "1/(1-z)", f: "z/(1-z)^2", family: "Morgan–Voyce triangle", oeis: "A085478" },
  { id: "ballot", name: "Ballot", g: "(1-sqrt(1-4z))/(2z)", f: "(1-2z-sqrt(1-4z))/(2z)", family: "Catalan ballot numbers", oeis: "A039599" },
  { id: "shapiro", name: "Shapiro", g: "(1-2z-sqrt(1-4z))/(2z^2)", f: "(1-2z-sqrt(1-4z))/(2z)", family: "Shapiro's Catalan triangle", oeis: "A039598" },
  { id: "chebyshev", name: "Chebyshev", g: "1/(1+z^2)", family: "Chebyshev polynomials", oeis: "A049310" },
  { id: "fibonacci", name: "Fibonacci", g: "1/(1-z-z^2)", family: "Fibonacci numbers", oeis: "A037027" },
  { id: "jacobsthal", name: "Jacobsthal", g: "1/(1-z-2z^2)", family: "Jacobsthal numbers", oeis: "A073370" },
  { id: "pell", name: "Pell", g: "1/(1-2z-z^2)", family: "Pell numbers", oeis: "A054456" },
  { id: "tribonacci", name: "Tribonacci", g: "1/(1-z-z^2-z^3)", family: "Tribonacci numbers", oeis: "A104580" },
  { id: "padovan", name: "Padovan", g: "1/(1-z^2-z^3)", family: "Padovan numbers", oeis: "A104578" },
  { id: "compositions", name: "Compositions", g: "(1-z)/(1-2z)", family: "Compositions", oeis: "A105306" },
];
const presetById = (id) => PRESETS.find((p) => p.id === id) || null;
const presetFormula = (p) => ({ g: p.g, f: p.f || "", bell: !p.f });

/* ===================== the shop ===================== */
// The one poster on sale: Gelato's 15 × 20 cm on semi-gloss paper. The page shows it and the server sells and prints it,
// both from here. Print files are 300 dpi with Gelato's 4 mm bleed on every side; price is in whole units of currency.
const SHOP = { product: "15 × 20 cm poster", paper: "semi-gloss paper", widthMm: 150, heightMm: 200, bleedMm: 4, dpi: 300,
               price: 14, currency: "GBP", countries: ["IE", "GB"],
               coffee: 3 };                         // About's "buy me a coffee" link

/* ===================== saved settings ===================== */
// A design: { preset, g, f, bell, layout, rows, sectors, m, palette: { bg, kind, colors, text, ... } }.
// Settings saved in the browser may be from an older version or damaged, so every field is checked and anything that
// doesn't fit gets its default: nothing saved can stop the page from working.
const LAYOUT_NOUN = { mandala: "Mandala", quilt: "Quilt", square: "Square", tiles: "Tiles", diamond: "Diamond", triangle: "Triangle" };   // as the shape buttons say
const LAYOUTS = Object.keys(LAYOUT_NOUN);
const isHex = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isFormula = (v) => typeof v === "string" && v.length <= 200;
// the colour fields of a palette, or null if they don't make one
function cleanColours(p) {
  if (!p || typeof p !== "object" || !isHex(p.bg) || !["single", "ramp", "cat"].includes(p.kind) || !Array.isArray(p.colors) ||
      !p.colors.length || p.colors.length > 64 || !p.colors.every(isHex)) return null;
  const out = { bg: p.bg, kind: p.kind, colors: p.colors.slice() };
  if (isHex(p.text)) out.text = p.text;
  return out;
}
function cleanDesign(d) {
  if (!d || typeof d !== "object" || !isFormula(d.g) || !(d.f == null || isFormula(d.f)) || typeof d.bell !== "boolean" ||
      !LAYOUTS.includes(d.layout) || !isInt(d.rows, 8, 512) || !isInt(d.sectors, 2, 12) || !isInt(d.m, 2, 51)) return null;
  const palette = cleanColours(d.palette);
  if (!palette) return null;
  for (const k of ["id", "name", "base", "tone"]) if (typeof d.palette[k] === "string") palette[k] = d.palette[k];
  return { preset: typeof d.preset === "string" ? d.preset : "custom", g: d.g, f: d.f || "", bell: d.bell, layout: d.layout,
           rows: d.rows, sectors: d.sectors, m: d.m, palette };
}
// Formulas once saved with the shorthand C, M, S (still understood, no longer shown), written out in full
const SHORTHAND = { C: "(1-sqrt(1-4z))/(2z)", M: "(1-z-sqrt(1-2z-3z^2))/(2z^2)", S: "(1-z-sqrt(1-6z+z^2))/(2z)", "C^2": "(1-2z-sqrt(1-4z))/(2z^2)", zC: "(1-sqrt(1-4z))/2", "zC^2": "(1-2z-sqrt(1-4z))/(2z)" };
// Saved under rr-<name>-v4. Version 3 used older ids for some shapes and patterns: they're renamed once, on first read.
const RENAMED = { kaleido: "quilt", quilt: "tiles", "dyck-exc": "catalan", "dyck-bridge": "central-binomial", "motzkin-exc": "motzkin",
  "motzkin-bridge": "central-trinomial", "schroder-exc": "schroder", "schroder-bridge": "central-delannoy", "riordan-numbers": "riordan", halving: "compositions" };
function readSaved(name) {
  try {
    let s = localStorage.getItem(`rr-${name}-v4`);
    if (s === null && (s = localStorage.getItem(`rr-${name}-v3`)) !== null) {
      s = JSON.stringify(JSON.parse(s, (k, v) => (k === "layout" || k === "preset") && RENAMED[v] ? RENAMED[v] : v));
      localStorage.setItem(`rr-${name}-v4`, s);
      localStorage.removeItem(`rr-${name}-v3`);
    }
    return JSON.parse(s, (k, v) => (k === "g" || k === "f") && SHORTHAND[v] ? SHORTHAND[v] : v);
  } catch (e) { return null; }
}
function writeSaved(name, value) { try { localStorage.setItem(`rr-${name}-v4`, JSON.stringify(value)); } catch (e) {} }

/* ===================== shared links ===================== */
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
// query once the page is open (app.js); the server reads links too, to draw their previews (server/render.mjs).
// What a link holds is checked like a saved poster (cleanPoster).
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

/* ===================== words on a poster ===================== */
const familyFor = (d) => (presetById(d.preset) || { family: "Riordan array" }).family;
const defaultTitle = (d) => `${(presetById(d.preset) || { name: "Riordan" }).name} ${LAYOUT_NOUN[d.layout] || "Pattern"}`;   // e.g. Catalan Mandala
const autoWords = (d) => ({ title: defaultTitle(d), subtitle: `${familyFor(d)} · mod ${d.m}` });       // a poster's words until edited
// the pair (g, f) as a poster prints it: √, ½, ², −, ·, and C(z) for C
function prettyExpr(s) {
  return String(s).trim()
    .replace(/\s+/g, "")
    .replace(/sqrt\(/g, "√(")
    .replace(/\^\(?-1\/2\)?/g, "^(−½)").replace(/\^\(?1\/2\)?/g, "^½")
    .replace(/\^2/g, "²").replace(/\^3/g, "³").replace(/\^4/g, "⁴")
    .replace(/\*/g, "·").replace(/-/g, "−")
    .replace(/\b([CMS])\b(?!\()/g, "$1(z)");
}
// z·g, with a z cancelled from g's denominator when it has one: (…)/(2z) → (…)/2, (…)/(2z²) → (…)/(2z); else null
function timesZ(src) {
  const m = String(src).replace(/\s+/g, "").match(/^(\(.*\))\/\((\d*)z(?:\^(\d+))?(\(.*\))?\)$/);
  if (!m) return null;
  const [, top, k, p, rest = ""] = m;
  let depth = 0;                                       // the numerator must be one bracketed group
  for (let i = 0; i < top.length - 1; i++) { depth += top[i] === "(" ? 1 : top[i] === ")" ? -1 : 0; if (depth === 0) return null; }
  const n = (p ? +p : 1) - 1, den = `${k}${n ? (n > 1 ? `z^${n}` : "z") : ""}${rest}`;
  return !den || den === "1" ? top : `${top}/${/^\d+$/.test(den) ? den : `(${den})`}`;
}
function formulaFor(d) {
  const g = prettyExpr(d.g);
  let f;
  if (!d.bell) f = prettyExpr(d.f);
  else if (timesZ(d.g)) f = prettyExpr(timesZ(d.g));
  else if (/^[CMS]\(z\)$/.test(g)) f = `z·${g}`;
  else if (/^\d+\//.test(g)) f = g.replace(/^1?(\d*)\//, "$1z/");     // 1/(…) → z/(…), 2/(…) → 2z/(…)
  else if (g.startsWith("(")) f = `z${g}`;
  else f = `z·(${g})`;
  return `(${g}, ${f})`;
}
// The label colour comes from the artwork and reads at small sizes (contrast 4.5:1 with the background):
//   1. the palette's own text colour, when it's in the artwork at this modulus;
//   2. otherwise the main ink: residue 1 (for a gradient, whichever end reads better);
//   3. if that's too faint, a deeper (or, on dark backgrounds, lighter) shade of it.
function readableShade(hex, bg) {
  const [h, s, l] = rgbHsl(hexRgb(hex)), lightBg = luminance(bg) > 0.4;
  for (let k = 1; k <= 24; k++) {
    const c = rgbHex(hslRgb([h, s, lightBg ? l * (1 - k / 24) : l + (1 - l) * k / 24]));
    if (contrast(c, bg) >= 4.5) return c;
  }
  return lightBg ? "#14161b" : "#ffffff";
}
function posterText(pal, m = 2) {
  const used = residueColours(pal, Math.max(2, m)).slice(1).map(rgbHex);
  const ok = (c) => contrast(c, pal.bg) >= 4.5;
  const own = pal.text && pal.text.toLowerCase();
  if (own && used.includes(own) && ok(own)) return own;
  const main = pal.kind === "ramp" ? [used[0], used[used.length - 1]].sort((x, y) => contrast(y, pal.bg) - contrast(x, pal.bg))[0] : used[0];
  return ok(main) ? main : readableShade(main, pal.bg);
}
// what drawPoster writes on the page for design d
const posterSpec = (d, title, subtitle, maths = true) =>
  ({ title, subtitle, formula: maths ? formulaFor(d) : "", text: posterText(d.palette, d.m), bg: d.palette.bg });

/* ===================== posters ===================== */
// The pattern alone, transparent around it, on a side × side canvas. Mandalas are sampled ss × ss times per pixel so
// their curves come out smooth, pausing for the page every 30 ms; the outer ring ends exactly at the edge.
async function renderMotif(d, side) {
  const series = seriesFor(d), N = series.N, m = d.m, T = triangleMod(series, m), cols = residueColours(d.palette, m);
  const c = document.createElement("canvas"); c.width = c.height = side;
  const x = c.getContext("2d");
  if (d.layout !== "mandala") { drawPattern(x, side, T, N, m, d.layout, d.sectors, cols, { bg: false, maxRef: Infinity }); return c; }
  const ss = Math.min(4, Math.max(2, Math.ceil(neededSize("mandala", N, d.sectors) / side)));
  const img = x.createImageData(side, side), px = img.data;
  const half = side * ss / 2, inv = N / half, perWedge = d.sectors / Math.PI, n2 = ss * ss;     // N equal rings fill the radius
  const R = cols.map((q) => q[0]), G = cols.map((q) => q[1]), Bc = cols.map((q) => q[2]);
  let t0 = performance.now();
  for (let py = 0; py < side; py++) {
    for (let pxi = 0; pxi < side; pxi++) {
      let cnt = 0, rs = 0, gs = 0, bs = 0;
      for (let sy = 0; sy < ss; sy++) {
        const yy = py * ss + sy + 0.5 - half;
        for (let sx = 0; sx < ss; sx++) {
          const xx = pxi * ss + sx + 0.5 - half;
          const r = Math.floor(Math.sqrt(xx * xx + yy * yy) * inv);
          if (r >= N) continue;
          let a = Math.atan2(yy, xx); if (a < 0) a += 2 * Math.PI;
          const u = a * perWedge, w = u | 0, frac = (w & 1) ? w + 1 - u : u - w;     // odd wedges are mirrored
          const v = T[r * N + Math.round(frac * r)];
          if (!v) continue;
          cnt++; rs += R[v]; gs += G[v]; bs += Bc[v];
        }
      }
      if (cnt) { const o = (py * side + pxi) * 4; px[o] = rs / cnt; px[o + 1] = gs / cnt; px[o + 2] = bs / cnt; px[o + 3] = 255 * cnt / n2; }
    }
    if (performance.now() - t0 > 30) { await pause(); t0 = performance.now(); }
  }
  x.putImageData(img, 0, 0);
  return c;
}
// A gallery label on a W × H page: the motif centred, the name and description bottom left, the pair (g, f) bottom
// right in large outer brackets. Sizes scale with the page width (k = W / 2000).
const POSTER_FONTS = { name: "600 {px}px Figtree", sub: "400 {px}px Figtree", mono: "500 {px}px 'IBM Plex Mono'", bracket: "300 {px}px Figtree" };
const font = (key, px) => POSTER_FONTS[key].replace("{px}", Math.round(px));
const motifSide = (W) => Math.round(W * 0.78);
// text with letter spacing, shrunk (to 55% at most) rather than run past avail
function fitTracked(ctx, text, key, px, spacing, x, y, avail) {
  ctx.font = font(key, px);
  const chars = [...text], widths = chars.map((ch) => ctx.measureText(ch).width);
  const w = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);
  const sc = w > avail && w > 0 ? Math.max(0.55, avail / w) : 1;
  if (sc < 1) ctx.font = font(key, px * sc);
  let cx = x;
  for (const ch of chars) { ctx.fillText(ch, cx, y); cx += ctx.measureText(ch).width + spacing * sc; }
}
function drawPoster(ctx, W, H, spec, motif) {
  const k = W / 2000;
  ctx.save();
  ctx.fillStyle = spec.bg; ctx.fillRect(0, 0, W, H);
  if (motif) {
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    const s = motifSide(W);
    ctx.drawImage(motif, Math.round((W - s) / 2), Math.round((H - s) / 2), s, s);
  }
  const left = 150 * k, right = W - 150 * k, base = H - 170 * k;
  // type sized to read on a 15 × 20 cm print: name 58, description 41 and the pair 34 (all per 2000 of page width)
  const NAME = 58 * k, SUB = 41 * k;
  ctx.fillStyle = spec.text; ctx.textAlign = "left";
  // the pair first, right-aligned and at most 56% of the line (a long one is set smaller), so the description knows
  // how much room it has
  const f = (spec.formula || "").trim();
  let pairLeft = right;
  if (f) {
    const inner = f.startsWith("(") && f.endsWith(")") ? f.slice(1, -1) : f;
    const widthAt = (fs) => {
      ctx.font = font("bracket", fs * 2.1); const wl = ctx.measureText("(").width, wr = ctx.measureText(")").width;
      ctx.font = font("mono", fs); const wi = ctx.measureText(inner).width;
      return { wl, wr, wi, gap: fs * 0.25, total: wl + wi + wr + fs * 0.5 };
    };
    let fs = 34 * k, m = widthAt(fs);
    if (m.total > 0.56 * (right - left)) { fs *= 0.56 * (right - left) / m.total; m = widthAt(fs); }
    const x = right - m.total, mid = base - 0.38 * SUB, lift = fs * 0.1;
    pairLeft = x;
    ctx.textBaseline = "middle";
    ctx.font = font("bracket", fs * 2.1); ctx.fillText("(", x, mid - lift);
    ctx.font = font("mono", fs); ctx.fillText(inner, x + m.wl + m.gap, mid);
    ctx.font = font("bracket", fs * 2.1); ctx.fillText(")", x + m.wl + m.gap + m.wi + m.gap, mid - lift);
  }
  ctx.textBaseline = "alphabetic";
  fitTracked(ctx, (spec.title || "").toUpperCase(), "name", NAME, 0.17 * NAME, left, base - 1.55 * NAME, right - left);
  fitTracked(ctx, spec.subtitle || "", "sub", SUB, 0.05 * SUB, left, base, (f ? pairLeft - 40 * k : right) - left);
  ctx.restore();
}
async function loadPosterFonts() {
  if (!document.fonts || !document.fonts.load) return;
  try { await Promise.all([font("name", 40), font("sub", 28), font("mono", 26), font("bracket", 55)].map((f) => document.fonts.load(f, "Aa(1)"))); } catch (e) {}
}
