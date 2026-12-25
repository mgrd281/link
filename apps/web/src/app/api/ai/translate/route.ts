import { createPlanCaller, translateRequest } from "@/features/ai/server/claude";
import { aiConfigured } from "@/features/ai/server/config";
import { createLimitsClient } from "@/features/ai/server/limits-client";
import { translatePage } from "@/features/ai/server/translate";
import { translateRequestSchema } from "@/features/ai/translate-request";
import { ipForLog, requestPlace } from "@/lib/request-context";
import { ipHash } from "@/lib/server/ip-hash";
import { requireUser } from "@/lib/server/user";

export const runtime = "nodejs";
export const maxDuration = 120;

const json = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * An AI suggestion for the texts of one language of the owner's page (ADR 0124): `{ from, to, texts: [{ key, text,
 * max }] }` in, `{ ok: true, suggestions: [{ key, text }], left }` or `{ ok: false, error }` out. 404 while the AI is
 * off (no key, AI_ENABLED unset, or the demo), 401 without a session, 400 for a bad body; a refused reservation or a
 * failed call is a 200 with `ok: false` and the run's code (nothing is used up then). Nothing is stored on the page.
 */
export async function POST(request: Request) {
  if (!aiConfigured()) return json({ ok: false, error: "notFound" }, 404);
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;

  const parsed = translateRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ ok: false, error: "invalid" }, 400);

  const result = await translatePage(
    { account: signedIn.user.id, ipHash: ipHash(ipForLog(requestPlace(request.headers))), ...parsed.data },
    { limits: createLimitsClient(), claude: createPlanCaller(undefined, translateRequest) },
  );
  return json(result);
}
