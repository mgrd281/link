import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

import { bearer } from "@/lib/server/user";

/**
 * Who may run a maintenance route (`/api/maintenance/*`): a caller whose bearer token is one of two
 * server secrets.
 *  - `MAINTENANCE_SECRET`: manual calls, e2e runs and, later, the database's own scheduler.
 *  - `CRON_SECRET`: Vercel Cron sends `Authorization: Bearer <CRON_SECRET>` with its GET when the
 *    project has this variable (it may equal MAINTENANCE_SECRET).
 * A route may name one more secret: `/api/maintenance/bookings` and `/api/maintenance/booking-calendars`
 * take `BOOKING_WORKER_SECRET`, the token pg_cron's `worker_call` sends from Vault (B5-R8). pg_net keeps
 * each queued request, its Authorization header included, in tables Supabase lets `anon` read; a
 * leak of that token must open the bookings' own jobs only, never the other maintenance routes.
 * A secret counts only when it is set and not empty, so an empty or missing one never lets anyone
 * in. Tokens are compared in constant time over their SHA-256 digests (same length whatever was
 * sent), and the environment is read on every call. A route answers 404 when this says no, as if
 * it did not exist (ADR 0097).
 */
const SECRETS = ["MAINTENANCE_SECRET", "CRON_SECRET"] as const;

/** The secrets one route may add to the two above. */
export type RouteSecret = "BOOKING_WORKER_SECRET";

const digest = (value: string) => createHash("sha256").update(value).digest();

export function maintenanceAllowed(request: Request, also: readonly RouteSecret[] = []): boolean {
  const token = bearer(request);
  if (!token) return false;
  const given = digest(token);
  let allowed = false;
  // Every set secret is compared, whichever matches first, so the time taken does not say which one did.
  for (const name of [...SECRETS, ...also]) {
    const secret = process.env[name] ?? "";
    if (secret !== "" && timingSafeEqual(given, digest(secret))) allowed = true;
  }
  return allowed;
}
