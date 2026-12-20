import Stripe from "stripe";
import { supportHandler } from "../../server/handlers.mjs";

export default (req) => supportHandler({ stripe: new Stripe(process.env.STRIPE_SECRET_KEY), site: process.env.URL, owner: process.env.OWNER_NAME })(req);
export const config = { path: "/api/support" };
