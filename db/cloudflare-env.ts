// Kept in one module so non-Cloudflare builds can replace this binding source.
import { env } from "cloudflare:workers";

export { env };
