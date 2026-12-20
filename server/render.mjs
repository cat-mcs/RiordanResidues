// Draws a poster's print file on the server with the site's own engine (js/engine.js), so the print matches the page.
import { createCanvas, GlobalFonts, ImageData } from "@napi-rs/canvas";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// the site's folder: beside this file in the project, the working directory once deployed as a function
const ROOT = [resolve(dirname(fileURLToPath(import.meta.url)), ".."), process.env.LAMBDA_TASK_ROOT, process.cwd()]
  .find((dir) => dir && existsSync(resolve(dir, "js/engine.js")));
const here = (path) => resolve(ROOT, path);
for (const f of ["Figtree-Light", "Figtree-Regular", "Figtree-SemiBold", "IBMPlexMono-Medium"]) GlobalFonts.registerFromPath(here(`fonts/${f}.ttf`));

// engine.js is a browser script: it runs here as one function, handed just enough of a browser. (Not in a vm sandbox:
// V8 runs its maths over 20 times slower there.)
const browser = { document: { createElement: () => createCanvas(1, 1) }, requestAnimationFrame: (f) => setImmediate(() => f(performance.now())),
                  getComputedStyle: () => ({ zoom: "1" }), window: {}, localStorage: null, ImageData };
export const engine = new Function(...Object.keys(browser), `${readFileSync(here("js/engine.js"), "utf8")}
  return { SHOP, cleanDesign, seriesFor, renderMotif, drawPoster, posterSpec, motifSide };`)(...Object.values(browser));
const { SHOP, renderMotif, drawPoster, posterSpec, motifSide } = engine;

const px = (mm) => Math.round(mm / 25.4 * SHOP.dpi);
export const printSize = { width: px(SHOP.widthMm), height: px(SHOP.heightMm), bleed: px(SHOP.bleedMm) };

// order: { design, title, subtitle, maths } (see order.mjs). The print file: the poster at SHOP.dpi with its
// background carried into the bleed, as { type, bytes }. PNG, unless that's over 4 MB (the busiest designs at high
// moduli), when it's a top-quality JPEG instead: a server function's reply is limited to about that, and at 300 dpi
// on paper the two are indistinguishable.
export async function renderPrint({ design, title, subtitle, maths }) {
  const { width: W, height: H, bleed: b } = printSize;
  const canvas = createCanvas(W + 2 * b, H + 2 * b), ctx = canvas.getContext("2d");
  ctx.fillStyle = design.palette.bg; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(b, b);
  drawPoster(ctx, W, H, posterSpec(design, title, subtitle, maths), await renderMotif(design, motifSide(W)));
  const png = await canvas.encode("png");
  return png.length <= 4e6 ? { type: "image/png", bytes: png } : { type: "image/jpeg", bytes: await canvas.encode("jpeg", 97) };
}
