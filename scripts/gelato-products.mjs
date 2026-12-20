// Lists Gelato's poster products of the shop's size, to find GELATO_PRODUCT_UID.
// Run: GELATO_API_KEY=… node --experimental-fetch scripts/gelato-products.mjs
const key = process.env.GELATO_API_KEY;
if (!key) { console.error("Set GELATO_API_KEY first (Gelato dashboard → Developer → API keys)."); process.exit(1); }
const api = async (path, body) => {
  const res = await fetch(`https://product.gelatoapis.com/v3/${path}`, {
    method: body ? "POST" : "GET", headers: { "X-API-KEY": key, "Content-Type": "application/json" }, body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json();
};
const catalogs = (await api("catalogs")).data || [];
const posters = catalogs.map((c) => c.catalogUid).filter((id) => /poster/i.test(id));
console.log("poster catalogues:", posters.join(", ") || "(none found; all catalogues: " + catalogs.map((c) => c.catalogUid).join(", ") + ")");
for (const catalog of posters) {
  for (let offset = 0; ; offset += 100) {
    const { products = [] } = await api(`catalogs/${catalog}/products:search`, { limit: 100, offset });
    for (const p of products) if (/150x200/.test(p.productUid)) console.log(`${catalog}  ${p.productUid}\n    ${JSON.stringify(p.attributes || {})}`);
    if (products.length < 100) break;
  }
}
console.log("\nPick the semi-gloss (coated) one in portrait (…_ver) and set it as GELATO_PRODUCT_UID.");
