// The shop's three server functions, as plain request → response handlers. Stripe, Gelato's fetch and the settings
// are passed in, so they can be tested without either account (see test.mjs); netlify/functions wires the real ones.
import { createHmac, timingSafeEqual } from "node:crypto";
import { readOrder, unpackOrder, checkoutParams, supportParams, gelatoOrder, placeGelatoOrder } from "./order.mjs";
import { renderPrint, renderPreview, engine } from "./render.mjs";

const reply = (body, status = 200, type = "text/plain") => new Response(body, { status, headers: { "Content-Type": type } });
const json = (value, status = 200) => reply(JSON.stringify(value), status, "application/json");
// the print file's address carries a signature, so only Gelato (given the address) can fetch it
const sign = (id, secret) => createHmac("sha256", secret).update(id).digest("hex").slice(0, 32);
const signed = (id, sig, secret) => typeof sig === "string" && sig.length === 32 && timingSafeEqual(Buffer.from(sig), Buffer.from(sign(id, secret)));

// POST /api/checkout { design, title, subtitle, maths } → { url } of a Stripe Checkout page for one poster
export function checkoutHandler({ stripe, site }) {
  return async (req) => {
    if (req.method !== "POST") return reply("Use POST.", 405);
    let order;
    try { order = readOrder(await req.json()); } catch (e) { return json({ error: e.message || "That design can't be ordered." }, 400); }
    const session = await stripe.checkout.sessions.create(checkoutParams(order, site || new URL(req.url).origin));
    return json({ url: session.url });
  };
}

// POST /api/support → { url } of a Stripe Checkout page for a coffee (no delivery)
export function supportHandler({ stripe, site, owner }) {
  return async (req) => {
    if (req.method !== "POST") return reply("Use POST.", 405);
    return json({ url: (await stripe.checkout.sessions.create(supportParams(site || new URL(req.url).origin, owner))).url });
  };
}

// POST /api/stripe-webhook (from Stripe): a paid checkout becomes a Gelato order, once. The Gelato order's id is
// written on the payment, so a repeated notification doesn't order the poster twice.
export function webhookHandler({ stripe, env, fetchImpl }) {
  return async (req) => {
    let event;
    try { event = stripe.webhooks.constructEvent(await req.text(), req.headers.get("stripe-signature"), env.STRIPE_WEBHOOK_SECRET); }
    catch (e) { return reply(`Not from Stripe: ${e.message}`, 400); }
    if (event.type !== "checkout.session.completed") return reply("Ignored.");
    const session = event.data.object;
    if (session.payment_status !== "paid") return reply("Not paid yet.");
    if (!session.metadata || !session.metadata.shape) return reply("Thanks: nothing to print.");   // a gift, not a poster
    const payment = await stripe.paymentIntents.retrieve(session.payment_intent);
    if (payment.metadata && payment.metadata.gelato_order) return reply("Already ordered.");
    const fileUrl = `${env.SITE}/api/print-file?session=${session.id}&sig=${sign(session.id, env.PRINT_FILE_SECRET)}`;
    const order = await placeGelatoOrder(gelatoOrder(session, fileUrl, { productUid: env.GELATO_PRODUCT_UID, draft: env.GELATO_ORDER_TYPE !== "order" }),
                                         env.GELATO_API_KEY, fetchImpl);
    await stripe.paymentIntents.update(session.payment_intent, { metadata: { gelato_order: order.id || "placed" } });
    return reply("Ordered.");
  };
}

// GET /api/print-file?session=…&sig=… (from Gelato): the print file of a paid order, drawn from what was paid for
export function printFileHandler({ stripe, env }) {
  return async (req) => {
    const q = new URL(req.url).searchParams, id = q.get("session") || "";
    if (!signed(id, q.get("sig"), env.PRINT_FILE_SECRET)) return reply("Not found.", 404);
    const session = await stripe.checkout.sessions.retrieve(id);
    if (session.payment_status !== "paid") return reply("Not found.", 404);
    const file = await renderPrint(unpackOrder(session.metadata));
    return new Response(file.bytes, { headers: { "Content-Type": file.type, "Cache-Control": "public, max-age=31536000, immutable" } });
  };
}
// GET /api/preview?… (a shared link's query) → that poster's link preview, or the site's own if it can't be drawn
export function previewHandler() {
  return async (req) => {
    const url = new URL(req.url), poster = engine.cleanPoster(engine.fromLink(url.searchParams));
    try {
      if (!poster) throw new Error("Not a poster.");
      return new Response(await renderPreview(poster), { headers: { "Content-Type": "image/jpeg",
        "Cache-Control": "public, max-age=31536000, immutable", "Netlify-CDN-Cache-Control": "public, durable, max-age=31536000, immutable" } });
    } catch (e) { return Response.redirect(`${url.origin}/preview.jpg`, 302); }
  };
}
export { sign };
