import { gate, NO_STORE, oauthError, OPEN_CORS, preflight, readBody, readForm } from "@/features/mcp/server/http";
import { addressKey, rateLimit } from "@/features/mcp/server/limits";
import { sha256Hex } from "@/features/mcp/server/oauth";
import { revokeToken } from "@/features/mcp/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const perAddress = rateLimit({ name: "mcp-revoke", max: 60, windowMs: 60 * 1000 });

/** RFC 7009 (ADR 0126): an assistant gives a token back; the tokens made with it go too. Always 200, known or not. */
export async function POST(request: Request) {
  const off = gate();
  if (off) return off;
  if (!perAddress.take(addressKey(request)).ok) return oauthError("slow_down", "Too many requests. Try again in a minute.", 429, { "Retry-After": "60" });
  const body = await readBody(request, 8 * 1024);
  if (!body.ok) return oauthError("invalid_request", "The body is too large.", body.status);
  const form = readForm(body.text, request.headers.get("content-type"));
  const token = form?.get("token");
  const clientId = form?.get("client_id");
  if (!token) return oauthError("invalid_request", "token is required.");
  if (!clientId) return oauthError("invalid_client", "client_id is required.", 401);
  await revokeToken(sha256Hex(token), clientId);
  return new Response(null, { status: 200, headers: { ...NO_STORE, ...OPEN_CORS } });
}

export function OPTIONS() {
  return preflight();
}
