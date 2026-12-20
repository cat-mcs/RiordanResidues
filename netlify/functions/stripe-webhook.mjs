import Stripe from "stripe";
import { webhookHandler } from "../../server/handlers.mjs";

export default (req) => webhookHandler({ stripe: new Stripe(process.env.STRIPE_SECRET_KEY), env: { ...process.env, SITE: process.env.URL } })(req);
export const config = { path: "/api/stripe-webhook" };
