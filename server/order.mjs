// A sale from start to finish: what the customer orders (checked like any saved design), how it travels with the
// payment in Stripe's metadata (at most 500 characters a value), the Stripe checkout for it, and the Gelato order.
import { engine } from "./render.mjs";

const { SHOP, cleanDesign, seriesFor } = engine;
const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// { design, title, subtitle, maths } from the page, or an Error saying why it can't be sold
export function readOrder(input) {
  const design = cleanDesign(input && input.design);
  if (!design) throw new Error("That design can't be ordered.");
  seriesFor(design);                                   // a formula that can't be drawn can't be printed: throws
  const { bg, kind, colors, text: ink } = design.palette;   // only what shows on the print
  design.palette = { bg, kind, colors, ...(ink && { text: ink }) };
  return { design, title: text(input.title, 40), subtitle: text(input.subtitle, 60), maths: input.maths !== false };
}

// Stripe metadata: the formula, the shape and the palette (colours without "#", so even 64 fit), and the words
export function packOrder({ design: d, title, subtitle, maths }) {
  const p = d.palette;
  return {
    g: d.g, f: d.f,
    shape: [d.preset, d.bell ? 1 : 0, d.layout, d.rows, d.sectors, d.m].join("|"),
    palette: [p.kind, p.bg.slice(1), (p.text || "").slice(1), p.colors.map((c) => c.slice(1)).join(",")].join("|"),
    words: JSON.stringify({ title, subtitle, maths }),
  };
}
export function unpackOrder(meta) {
  const [preset, bell, layout, rows, sectors, m] = meta.shape.split("|");
  const [kind, bg, ink, colors] = meta.palette.split("|");
  const palette = { kind, bg: `#${bg}`, colors: colors.split(",").map((c) => `#${c}`), ...(ink && { text: `#${ink}` }) };
  const design = { preset, bell: bell === "1", layout, rows: +rows, sectors: +sectors, m: +m, g: meta.g, f: meta.f, palette };
  return readOrder({ design, ...JSON.parse(meta.words) });
}

// The Stripe Checkout Session for one poster; site is the shop's address, for the pages Stripe returns to
export function checkoutParams(order, site) {
  return {
    mode: "payment",
    line_items: [{
      quantity: 1,
      price_data: {
        currency: SHOP.currency.toLowerCase(), unit_amount: Math.round(SHOP.price * 100),
        product_data: { name: `${order.title || "Riordan Residues"} · ${SHOP.product}`, description: [order.subtitle, SHOP.paper].filter(Boolean).join(" · ") },
      },
    }],
    shipping_address_collection: { allowed_countries: SHOP.countries },
    phone_number_collection: { enabled: true },
    metadata: packOrder(order),
    success_url: `${site}/?order=thanks#poster`,
    cancel_url: `${site}/#poster`,
  };
}

// A Stripe Checkout Session for a coffee (SHOP.coffee) towards the research: nothing to deliver
export function supportParams(site, owner = "") {
  const amount = SHOP.coffee;
  return {
    mode: "payment", submit_type: "donate",
    line_items: [{ quantity: 1, price_data: { currency: SHOP.currency.toLowerCase(), unit_amount: amount * 100,
      product_data: { name: owner ? `A coffee for ${owner.split(" ")[0]}` : "A coffee", description: "Towards a PhD on Riordan arrays. Thank you!" } } }],
    metadata: { kind: "support" },
    success_url: `${site}/?support=thanks#about`,
    cancel_url: `${site}/#about`,
  };
}

// The Gelato order for a paid Checkout Session. draft: it waits in Gelato's dashboard for approval before printing.
export function gelatoOrder(session, fileUrl, { productUid, draft = true }) {
  const ship = session.shipping_details || (session.collected_information || {}).shipping_details;
  const who = session.customer_details || {};
  if (!ship || !ship.address) throw new Error(`Checkout ${session.id} has no delivery address.`);
  const [firstName, ...rest] = (ship.name || who.name || "Customer").trim().split(/\s+/);
  const a = ship.address;
  return {
    orderType: draft ? "draft" : "order",
    orderReferenceId: session.id,
    customerReferenceId: who.email || session.id,
    currency: session.currency.toUpperCase(),
    items: [{ itemReferenceId: `${session.id}-poster`, productUid, files: [{ type: "default", url: fileUrl }], quantity: 1 }],
    shippingAddress: {
      firstName, lastName: rest.join(" ") || firstName,
      addressLine1: a.line1, addressLine2: a.line2 || "", city: a.city, postCode: a.postal_code || "", state: a.state || "",
      country: a.country, email: who.email || "", phone: who.phone || "",
    },
  };
}
export async function placeGelatoOrder(body, apiKey, fetchImpl = fetch) {
  const res = await fetchImpl("https://order.gelatoapis.com/v4/orders", {
    method: "POST", headers: { "Content-Type": "application/json", "X-API-KEY": apiKey }, body: JSON.stringify(body),
  });
  const reply = await res.text();
  if (!res.ok) throw new Error(`Gelato refused the order (${res.status}): ${reply.slice(0, 300)}`);
  return JSON.parse(reply);
}
