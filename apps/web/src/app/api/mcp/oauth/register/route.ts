import { MCP_SCOPES, REGISTRATIONS_PER_DAY } from "@/features/mcp/config";
import { gate, NO_STORE, oauthError, OPEN_CORS, preflight, readBody } from "@/features/mcp/server/http";
import { addressKey, HOUR_LIMIT_HEADERS, rateLimit } from "@/features/mcp/server/limits";
import { newClientId, readRegistration } from "@/features/mcp/server/oauth";
import { dbStore, registerClient } from "@/features/mcp/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const perAddress = rateLimit({ name: "mcp-register", max: 10, windowMs: 60 * 60 * 1000 });

/**
 * Dynamic client registration (RFC 7591, ADR 0126): an assistant registers itself as a public client (no secret) with
 * its redirect addresses. Its name is kept as it gave it, and shown as untrusted text; a logo is never fetched. Ten
 * registrations an hour per address, and a cap a day for everyone.
 */
export async function POST(request: Request) {
  const off = gate();
  if (off) return off;
  const verdict = perAddress.take(addressKey(request));
  if (!verdict.ok) return oauthError("temporarily_unavailable", "Too many registrations. Try again later.", 429, HOUR_LIMIT_HEADERS(verdict.retryAfter));
  const body = await readBody(request, 16 * 1024);
  if (!body.ok) return oauthError("invalid_client_metadata", "The body is too large.", body.status);
  let input: unknown;
  try {
    input = JSON.parse(body.text);
  } catch {
    return oauthError("invalid_client_metadata", "The body must be JSON.");
  }
  const registration = readRegistration(input);
  if (!registration.ok) return oauthError(registration.error, registration.description);
  if (!(await dbStore.take("register:all", 24 * 60 * 60, REGISTRATIONS_PER_DAY))) {
    return oauthError("temporarily_unavailable", "Registrations are paused for today. Try again tomorrow.", 429);
  }
  const clientId = newClientId();
  const registeredAt = await registerClient(clientId, registration.value);
  return Response.json(
    {
      client_id: clientId,
      client_id_issued_at: Math.floor(new Date(registeredAt).getTime() / 1000),
      ...(registration.value.clientName ? { client_name: registration.value.clientName } : {}),
      redirect_uris: registration.value.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: MCP_SCOPES.join(" "),
    },
    { status: 201, headers: { ...NO_STORE, ...OPEN_CORS } },
  );
}

export function OPTIONS() {
  return preflight();
}
