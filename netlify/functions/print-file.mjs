import Stripe from "stripe";
import { printFileHandler } from "../../server/handlers.mjs";

export default (req) => printFileHandler({ stripe: new Stripe(process.env.STRIPE_SECRET_KEY), env: process.env })(req);
export const config = { path: "/api/print-file" };
