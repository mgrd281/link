import "server-only";

import { addressKey as keyOf, rateLimit } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";

/**
 * The OAuth endpoints' first-layer limits per client address (lib/rate-limit.ts, ADR 0090): in this instance's
 * memory, keyed by an HMAC of the address. The database caps (registrations a day, calls per connection) are the
 * second layer.
 */
export { rateLimit };

export const addressKey = (request: Request): string | null => keyOf(requestPlace(request.headers).ip);

export const HOUR_LIMIT_HEADERS = (retryAfter: number): Record<string, string> => ({ "Retry-After": String(retryAfter) });
