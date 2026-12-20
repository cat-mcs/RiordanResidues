// A shared poster's link (/?l=…, see toLink in js/engine.js) previews that poster: the page's og:image and og:url
// become that poster's, drawn by /api/preview from the same query. Every other request passes straight through.
export default async (req, context) => {
  const url = new URL(req.url);
  if (!url.searchParams.has("l")) return;
  const res = await context.next(), headers = new Headers(res.headers), esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  headers.delete("content-length");
  const html = (await res.text())
    .replace(/(<meta property="og:image" content=")[^"]*/, (_, a) => a + esc(`${url.origin}/api/preview${url.search}`))
    .replace(/(<meta property="og:url" content=")[^"]*/, (_, a) => a + esc(url.href));
  return new Response(html, { status: res.status, headers });
};
export const config = { path: "/" };
