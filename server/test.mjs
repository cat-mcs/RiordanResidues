// The shop's server, end to end, with stand-ins for Stripe's API and Gelato (Stripe's own library still checks the
// webhook signatures). Run: npm test
import Stripe from "stripe";
import { readOrder, packOrder, unpackOrder, checkoutParams, gelatoOrder } from "./order.mjs";
import { checkoutHandler, webhookHandler, printFileHandler, sign } from "./handlers.mjs";
import { engine, printSize } from "./render.mjs";

let passed = 0, failed = 0;
const check = (name, ok, detail = "") => { ok ? passed++ : failed++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : `  [${detail}]`}`); };
const throws = (f) => { try { f(); return false; } catch (e) { return true; } };
const pngSize = (b) => [b.readUInt32BE(16), b.readUInt32BE(20)];

const paper = { id: "paper", name: "Paper", bg: "#FFFFFF", kind: "single", colors: ["#1D2B53"], text: "#1D2B53" };
const design = { preset: "catalan", g: "C", f: "zC", bell: true, layout: "mandala", rows: 81, sectors: 6, m: 3, palette: paper };
const input = { design, title: "Catalan Rose", subtitle: "Catalan numbers · mod 3", maths: true };

// what can be ordered
check("a design from the page can be ordered", !throws(() => readOrder(input)));
check("a damaged design can't", throws(() => readOrder({ ...input, design: { ...design, layout: "blob" } })));
check("a formula that can't be drawn can't", throws(() => readOrder({ ...input, design: { ...design, g: "1/sqrt(1-6z)" } })));
check("words are trimmed to their limits", readOrder({ ...input, title: "x".repeat(99) }).title.length === 40);

// it travels in Stripe's metadata, and comes back the same
const busy = { ...design, g: "(1+z-sqrt(1-6z+z^2))/(4z)".padEnd(200, " "), bell: false, f: "z".padEnd(200, " "), layout: "tiles", rows: 512, sectors: 12, m: 51,
  palette: { bg: "#0D0820", kind: "cat", text: "#2DE2E6", colors: Array.from({ length: 64 }, (_, i) => `#${(i * 260000 + 0x123456).toString(16).slice(-6).toUpperCase()}`) } };
for (const [name, d] of [["a preset", design], ["the busiest possible design", busy]]) {
  const order = readOrder({ ...input, design: d }), meta = packOrder(order);
  check(`${name}: every metadata value fits Stripe's 500 characters`, Object.values(meta).every((v) => v.length <= 500), Object.entries(meta).map(([k, v]) => `${k} ${v.length}`).join(", "));
  check(`${name}: comes back exactly as ordered`, JSON.stringify(unpackOrder(meta)) === JSON.stringify(order));
}

// the checkout
const params = checkoutParams(readOrder(input), "https://shop.example");
const line = params.line_items[0].price_data;
check("checkout: one poster at the shop's price and currency", line.unit_amount === engine.SHOP.price * 100 && line.currency === engine.SHOP.currency.toLowerCase() && params.line_items[0].quantity === 1);
check("checkout: named for the poster", line.product_data.name === `Catalan Rose · ${engine.SHOP.product}`, line.product_data.name);
check("checkout: asks for a delivery address in the shop's countries", JSON.stringify(params.shipping_address_collection.allowed_countries) === JSON.stringify(engine.SHOP.countries));
check("checkout: returns to the poster page", params.success_url === "https://shop.example/?order=thanks#poster" && params.cancel_url === "https://shop.example/#poster");

let created = null;
const fakeStripe = { checkout: { sessions: { create: async (p) => { created = p; return { url: "https://checkout.stripe.com/c/pay/cs_test_1" }; } } } };
const handle = checkoutHandler({ stripe: fakeStripe, site: "https://shop.example" });
const post = (body) => handle(new Request("https://shop.example/api/checkout", { method: "POST", body: JSON.stringify(body) }));
let res = await post(input);
check("POST /api/checkout gives the Stripe page to go to", res.status === 200 && (await res.json()).url.startsWith("https://checkout.stripe.com/") && created.metadata.g === "C");
res = await post({ ...input, design: { ...design, m: 999 } });
check("a bad design gets a 400 and a reason, and no checkout", res.status === 400 && (await res.json()).error.length > 0);
res = await handle(new Request("https://shop.example/api/checkout"));
check("GET /api/checkout is refused", res.status === 405);

// the paid checkout becomes one Gelato order
const env = { STRIPE_WEBHOOK_SECRET: "whsec_test", PRINT_FILE_SECRET: "print-secret", GELATO_API_KEY: "gelato-key", GELATO_PRODUCT_UID: "flat_150x200-mm_test", SITE: "https://shop.example" };
const stripeLib = new Stripe("sk_test_offline");
const session = { id: "cs_test_1", object: "checkout.session", payment_status: "paid", payment_intent: "pi_1", currency: "gbp", metadata: packOrder(readOrder(input)),
  customer_details: { email: "ada@example.com", phone: "+353 1 234 5678", name: "Ada Lovelace" },
  shipping_details: { name: "Ada King Lovelace", address: { line1: "1 Main St", line2: null, city: "Dublin", postal_code: "D01 X2Y3", state: null, country: "IE" } } };
const payments = { pi_1: { metadata: {} } }, gelatoCalls = [];
const fakeStripe2 = { webhooks: stripeLib.webhooks,
  paymentIntents: { retrieve: async (id) => payments[id], update: async (id, p) => { payments[id].metadata = { ...payments[id].metadata, ...p.metadata }; } },
  checkout: { sessions: { retrieve: async (id) => (id === session.id ? session : { payment_status: "unpaid", metadata: {} }) } } };
const fakeGelato = async (url, opts) => { gelatoCalls.push({ url, opts }); return new Response(JSON.stringify({ id: "gelato-order-1" }), { status: 201 }); };
const hook = webhookHandler({ stripe: fakeStripe2, env, fetchImpl: fakeGelato });
const deliver = (event, secret = env.STRIPE_WEBHOOK_SECRET) => {
  const body = JSON.stringify(event);
  return hook(new Request("https://shop.example/api/stripe-webhook", { method: "POST", body,
    headers: { "stripe-signature": stripeLib.webhooks.generateTestHeaderString({ payload: body, secret }) } }));
};
const paid = { id: "evt_1", type: "checkout.session.completed", data: { object: session } };
res = await deliver(paid);
const sent = gelatoCalls[0] && JSON.parse(gelatoCalls[0].opts.body);
check("a paid checkout places a Gelato order", res.status === 200 && gelatoCalls.length === 1 && gelatoCalls[0].url === "https://order.gelatoapis.com/v4/orders");
check("…with the Gelato key", gelatoCalls[0].opts.headers["X-API-KEY"] === "gelato-key");
check("…as a draft to approve, for the 15 × 20 cm product", sent.orderType === "draft" && sent.items[0].productUid === "flat_150x200-mm_test" && sent.items[0].quantity === 1);
check("…with a signed link to its print file", sent.items[0].files[0].url === `https://shop.example/api/print-file?session=cs_test_1&sig=${sign("cs_test_1", "print-secret")}`);
check("…to the customer's address", sent.shippingAddress.firstName === "Ada" && sent.shippingAddress.lastName === "King Lovelace" && sent.shippingAddress.postCode === "D01 X2Y3"
  && sent.shippingAddress.country === "IE" && sent.shippingAddress.email === "ada@example.com", JSON.stringify(sent.shippingAddress));
check("the Gelato order is noted on the payment", payments.pi_1.metadata.gelato_order === "gelato-order-1");
res = await deliver(paid);
check("a repeated notification doesn't order it twice", res.status === 200 && gelatoCalls.length === 1);
res = await deliver(paid, "whsec_wrong");
check("a notification not signed by Stripe is refused", res.status === 400 && gelatoCalls.length === 1);
res = await deliver({ id: "evt_2", type: "checkout.session.expired", data: { object: session } });
check("other notifications are ignored", res.status === 200 && gelatoCalls.length === 1);
check("newer Stripe versions' address field works too", gelatoOrder({ ...session, shipping_details: undefined, collected_information: { shipping_details: session.shipping_details } }, "u", { productUid: "p" }).shippingAddress.city === "Dublin");
check("GELATO_ORDER_TYPE=order places real orders", gelatoOrder(session, "u", { productUid: "p", draft: false }).orderType === "order");

// a gift towards the research: a checkout with no delivery, and the webhook leaves Gelato alone
import { supportHandler } from "./handlers.mjs";
let gift = null;
const support = supportHandler({ stripe: { checkout: { sessions: { create: async (p) => { gift = p; return { url: "https://checkout.stripe.com/c/pay/cs_gift" }; } } } }, site: "https://shop.example", owner: "Ada Lovelace" });
res = await support(new Request("https://shop.example/api/support", { method: "POST", body: "{}" }));
check("a coffee opens a checkout at the shop's coffee price with nothing to deliver", res.status === 200 && gift.line_items[0].price_data.unit_amount === engine.SHOP.coffee * 100 && !gift.shipping_address_collection && gift.metadata.kind === "support");
check("a coffee is named after the owner", gift.line_items[0].price_data.product_data.name === "A coffee for Ada");
check("a coffee comes back to About with thanks", gift.success_url === "https://shop.example/?support=thanks#about");
res = await deliver({ id: "evt_3", type: "checkout.session.completed", data: { object: { ...session, id: "cs_gift", payment_intent: "pi_2", metadata: { kind: "support" }, shipping_details: null } } });
check("a paid gift places no Gelato order", res.status === 200 && gelatoCalls.length === 1);

// Gelato fetches the print file
const files = printFileHandler({ stripe: fakeStripe2, env });
const t0 = Date.now();
res = await files(new Request(sent.items[0].files[0].url));
const bytes = Buffer.from(await res.arrayBuffer()), ms = Date.now() - t0;
check("the print file is a PNG with the 4 mm bleed at 300 dpi", res.status === 200 && res.headers.get("content-type") === "image/png"
  && JSON.stringify(pngSize(bytes)) === JSON.stringify([printSize.width + 2 * printSize.bleed, printSize.height + 2 * printSize.bleed]), `${res.status} ${pngSize(bytes)}`);
check(`…drawn in time (${ms} ms, under 5 s)`, ms < 5000);
res = await files(new Request("https://shop.example/api/print-file?session=cs_test_1&sig=0000"));
check("without the signature there's no file", res.status === 404);
res = await files(new Request(`https://shop.example/api/print-file?session=cs_unpaid&sig=${sign("cs_unpaid", "print-secret")}`));
check("an unpaid checkout has no file", res.status === 404);


// link previews: a shared link's poster drawn on the server, and the page pointed at it
import { previewHandler } from "./handlers.mjs";
import { loadImage } from "@napi-rs/canvas";
import { readFileSync } from "node:fs";
const preview = previewHandler();
res = await preview(new Request("https://shop.example/api/preview?p=catalan&l=mandala&r=81&s=6&m=3&c=paper&n=Hello"));
const shot = await loadImage(Buffer.from(await res.arrayBuffer()));
check("a shared link's preview is its poster, a 1200 × 630 JPEG", res.status === 200 && res.headers.get("content-type") === "image/jpeg" && shot.width === 1200 && shot.height === 630);
res = await preview(new Request("https://shop.example/api/preview?l=nonsense"));
check("a broken link's preview is the site's own", res.status === 302 && res.headers.get("location") === "https://shop.example/preview.jpg");
const edge = (await import(`data:text/javascript,${encodeURIComponent(readFileSync(new URL("../netlify/edge-functions/share-preview.js", import.meta.url), "utf8"))}`)).default;
const next = async () => new Response('<meta property="og:url" content="https://shop.example/">\n<meta property="og:image" content="https://shop.example/preview.jpg">');
const shared = await (await edge(new Request("https://shop.example/?p=catalan&l=mandala&m=3"), { next })).text();
check("a shared link's page points its preview at that poster", shared.includes('og:image" content="https://shop.example/api/preview?p=catalan&amp;l=mandala&amp;m=3"')
  && shared.includes('og:url" content="https://shop.example/?p=catalan&amp;l=mandala&amp;m=3"'), shared);
check("other pages pass straight through", (await edge(new Request("https://shop.example/"), { next })) === undefined);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
