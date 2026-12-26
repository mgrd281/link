import { getTranslations } from "next-intl/server";

import { mcpOrigin, resourceUrl } from "@/features/mcp/config";
import { gate, NO_STORE } from "@/features/mcp/server/http";
import { addressKey, rateLimit } from "@/features/mcp/server/limits";
import { readAuthorize, redirectWith } from "@/features/mcp/server/oauth";
import { createRequest, findClient } from "@/features/mcp/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LOCALES = ["de", "en", "ar"] as const;
type Locale = (typeof LOCALES)[number];

const perAddress = rateLimit({ name: "mcp-authorize", max: 30, windowMs: 60 * 60 * 1000 });

/** The language of the consent screen: the client's ui_locales, else the browser's, else German. */
function localeOf(request: Request, params: URLSearchParams): Locale {
  const wanted = [...(params.get("ui_locales") ?? "").split(" "), ...(request.headers.get("accept-language") ?? "").split(",").map((part) => part.split(";")[0] ?? "")];
  for (const tag of wanted) {
    const language = tag.trim().toLowerCase().split("-")[0];
    const found = LOCALES.find((locale) => locale === language);
    if (found) return found;
  }
  return "de";
}

/** An answer in the browser, for a request we must not send back to its address (unknown client or address). */
async function page(locale: Locale, key: "invalid" | "busy", status: number): Promise<Response> {
  const t = await getTranslations({ locale, namespace: "app.assistants.authorize" });
  const html = `<!doctype html><html lang="${locale}" dir="${locale === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Linkyo</title></head><body><h1>${t("title")}</h1><p>${t(key)}</p></body></html>`;
  return new Response(html, { status, headers: { ...NO_STORE, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'", "X-Frame-Options": "DENY" } });
}

/**
 * The authorization endpoint (OAuth 2.1 with PKCE S256, RFC 8707 resource; ADR 0126). A valid request is stored for
 * an hour (ADR 0144: time to sign up and get Pro) and the browser goes to the consent screen in the dashboard, where the
 * creator signs in or up if needed and allows or denies. Errors go back to the client's registered address (with state and iss), except when the client or
 * the address is unknown: never redirect there.
 */
export async function GET(request: Request) {
  const off = gate();
  if (off) return off;
  const url = new URL(request.url);
  const params = url.searchParams;
  const locale = localeOf(request, params);
  if (!perAddress.take(addressKey(request)).ok) return page(locale, "busy", 429);
  const origin = mcpOrigin(request);
  const clientId = params.get("client_id") ?? "";
  const client = clientId ? await findClient(clientId) : null;
  const verdict = readAuthorize(params, client, resourceUrl(origin));
  if (verdict.kind === "page") return page(locale, "invalid", 400);
  if (verdict.kind === "redirect") {
    const target = redirectWith(verdict.redirectUri, { error: verdict.error, error_description: verdict.description, state: verdict.state, iss: origin });
    return new Response(null, { status: 303, headers: { ...NO_STORE, Location: target } });
  }
  const id = await createRequest(verdict.request);
  return new Response(null, { status: 303, headers: { ...NO_STORE, Location: `${origin}/${locale}/app/connect/${id}` } });
}
