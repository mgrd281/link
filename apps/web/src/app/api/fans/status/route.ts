import { fanListEnabled } from "@/features/fans/server/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Whether creator pages take sign-ups now (ADR 0122): the dashboard's Add sheet and editor ask before they offer the
 * sign-up block or call it visible. A server switch, no account data: no sign-in needed.
 */
export function GET() {
  return Response.json({ available: fanListEnabled() }, { headers: { "Cache-Control": "no-store" } });
}
