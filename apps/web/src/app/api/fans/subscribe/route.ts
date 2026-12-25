import { deliver } from "@/features/admin/mail";
import { loadPublicPage } from "@/features/creator/public-page";
import { FAN_MAX_BODY, FAN_ROUTE_LIMITS } from "@/features/fans/limits";
import { cleanFanEmail } from "@/features/fans/email";
import { fanListEnabled } from "@/features/fans/server/config";
import { bodyFields, crossSite, isFormPost, seeOther } from "@/features/fans/server/route-kit";
import { signUpInput, subscribe, type SignUpAnswer } from "@/features/fans/server/subscribe";
import { fanTranslator } from "@/features/fans/server/translator";
import { backPath, type SignUpState } from "@/features/fans/states";
import { addressKey, MINUTE, rateLimit, retryHeaders, valueKey } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { readBody } from "@/lib/server/read-body";
import { siteUrl } from "@/lib/site-url";
import { serviceSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The first layer of limits (ADR 0090, in memory per instance; ADR 0122's table): sign-ups from one client address,
 * on one page and of one e-mail address per hour. The database counts new addresses per page and hour for every
 * instance together (FAN_PAGE_HOURLY), and the resend gap per address.
 */
const ADDRESS_LIMIT = rateLimit({ name: "fans-address", max: FAN_ROUTE_LIMITS.address, windowMs: 60 * MINUTE });
const PAGE_LIMIT = rateLimit({ name: "fans-page", max: FAN_ROUTE_LIMITS.page, windowMs: 60 * MINUTE });
const EMAIL_LIMIT = rateLimit({ name: "fans-email", max: FAN_ROUTE_LIMITS.email, windowMs: 60 * MINUTE });

const STATUS: Record<SignUpState, number> = { sent: 200, sample: 200, invalid: 400, full: 409, busy: 409, unavailable: 409, limited: 429, failed: 500 };

/**
 * A visitor signs up to a creator's fan list (ADR 0122). Takes the page's plain form (no JavaScript: answered with a
 * 303 to /<locale>/fans/sent, which says what happened) or the form island's JSON (answered `{ state }`). No cookie,
 * nothing stored about the visitor's address (the limits' keys are in-memory HMACs), the typed e-mail address never
 * logged. A sample form (examples, previews) answers "sample" and stores nothing.
 */
export async function POST(request: Request) {
  const form = isFormPost(request);
  const answer = (result: SignUpAnswer, back: string | null, headers: Record<string, string> = {}) => {
    if (form) return seeOther(`/${result.locale}/fans/sent?state=${result.state}${back ? `&back=${encodeURIComponent(back)}` : ""}`);
    return Response.json({ state: result.state }, { status: STATUS[result.state], headers: { "Cache-Control": "no-store", ...headers } });
  };
  if (crossSite(request)) return Response.json({ state: "unavailable" }, { status: 403, headers: { "Cache-Control": "no-store" } });

  const byAddress = ADDRESS_LIMIT.take(addressKey(requestPlace(request.headers).ip));
  // Read (at most FAN_MAX_BODY) even when refused, so the answer speaks the page's language and leads back to it.
  const text = await readBody(request, FAN_MAX_BODY);
  const read = bodyFields(text ?? "", form);
  const input = signUpInput(read);
  const back = backPath(read("back"));
  if (!byAddress.ok) return answer({ state: "limited", locale: input.locale }, back, retryHeaders(byAddress));
  if (text === null) return answer({ state: "invalid", locale: input.locale }, back);

  if (!input.sample) {
    const byPage = PAGE_LIMIT.take(input.page ? valueKey("fan-page", input.page) : null);
    if (!byPage.ok) return answer({ state: "limited", locale: input.locale }, back, retryHeaders(byPage));
    const email = cleanFanEmail(input.email);
    const byEmail = EMAIL_LIMIT.take(email ? valueKey("email", email) : null);
    if (!byEmail.ok) return answer({ state: "limited", locale: input.locale }, back, retryHeaders(byEmail));
  }

  const result = await subscribe(input, {
    enabled: fanListEnabled,
    loadPage: loadPublicPage,
    rpc: (args) => serviceSupabase().rpc("fan_subscribe", args),
    translator: fanTranslator,
    deliver: (message) => deliver(message, "fan_confirm_mail_failed"),
    origin: () => siteUrl().origin,
    log: (line) => console.error(JSON.stringify(line)),
  });
  return answer(result, back);
}
