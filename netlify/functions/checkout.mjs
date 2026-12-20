import Stripe from "stripe";
import { checkoutHandler } from "../../server/handlers.mjs";

export default (req) => checkoutHandler({ stripe: new Stripe(process.env.STRIPE_SECRET_KEY), site: process.env.URL })(req);
export const config = { path: "/api/checkout" };
