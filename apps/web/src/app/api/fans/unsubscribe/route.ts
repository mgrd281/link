import { FAN_ROUTE_LIMITS } from "@/features/fans/limits";
import { linkButton } from "@/features/fans/server/link-button";
import { MINUTE, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIMIT = rateLimit({ name: "fans-unsubscribe", max: FAN_ROUTE_LIMITS.links, windowMs: 60 * MINUTE });

/**
 * The unsubscribe page's button (ADR 0122): the address leaves the list and is deleted at once, then back to the page,
 * which now says so. A plain form post (no JavaScript, no sign-in); never depends on the fan list's switch. Too many
 * tries from one place lead back to the page too, which says how long to wait (`linkButton`).
 */
export const POST = linkButton("unsubscribe", LIMIT);
