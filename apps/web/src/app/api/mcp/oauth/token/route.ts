import { ACCESS_SECONDS, mcpOrigin, REFRESH_SECONDS, resourceUrl } from "@/features/mcp/config";
import { gate, NO_STORE, oauthError, OPEN_CORS, preflight, readBody, readForm } from "@/features/mcp/server/http";
import { addressKey, rateLimit } from "@/features/mcp/server/limits";
import { newAccessToken, newRefreshToken, normalizeResource, s256, sha256Hex, VERIFIER } from "@/features/mcp/server/oauth";
import { exchangeCode, refreshTokens, type TokenGrant } from "@/features/mcp/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const perAddress = rateLimit({ name: "mcp-token", max: 60, windowMs: 60 * 1000 });

/**
 * The token endpoint (ADR 0126): authorization_code with the PKCE verifier, and refresh_token, which rotates (a used
 * refresh token used again ends the connection). Public clients only: a client secret is refused. Tokens are bound
 * to the MCP endpoint (the resource) and stored only as hashes; the answer is never cached.
 */
export async function POST(request: Request) {
  const off = gate();
  if (off) return off;
  if (!perAddress.take(addressKey(request)).ok) return oauthError("slow_down", "Too many requests. Try again in a minute.", 429, { "Retry-After": "60" });
  if (request.headers.get("authorization")) return oauthError("invalid_client", "Public clients only: no client authentication.", 401);
  const body = await readBody(request, 8 * 1024);
  if (!body.ok) return oauthError("invalid_request", "The body is too large.", body.status);
  const form = readForm(body.text, request.headers.get("content-type"));
  if (!form) return oauthError("invalid_request", "Send the parameters form-encoded, each once.");
  const clientId = form.get("client_id");
  if (!clientId) return oauthError("invalid_client", "client_id is required.", 401);
  if (form.has("client_secret")) return oauthError("invalid_client", "Public clients only: no client secret.", 401);
  const resource = resourceUrl(mcpOrigin(request));
  const target = form.get("resource");
  if (target !== undefined && normalizeResource(target) !== resource) return oauthError("invalid_target", `The only resource is ${resource}.`);

  const access = newAccessToken();
  const refresh = newRefreshToken();
  let grant: TokenGrant;
  switch (form.get("grant_type")) {
    case "authorization_code": {
      const code = form.get("code");
      const verifier = form.get("code_verifier");
      const redirectUri = form.get("redirect_uri");
      if (!code || !redirectUri) return oauthError("invalid_request", "code and redirect_uri are required.");
      if (!verifier || !VERIFIER.test(verifier)) return oauthError("invalid_grant", "A valid code_verifier is required (PKCE).");
      grant = await exchangeCode({
        codeHash: sha256Hex(code),
        clientId,
        redirectUri,
        challenge: s256(verifier),
        resource,
        accessHash: sha256Hex(access),
        refreshHash: sha256Hex(refresh),
        accessSeconds: ACCESS_SECONDS,
        refreshSeconds: REFRESH_SECONDS,
      });
      break;
    }
    case "refresh_token": {
      const old = form.get("refresh_token");
      if (!old) return oauthError("invalid_request", "refresh_token is required.");
      grant = await refreshTokens({
        refreshHash: sha256Hex(old),
        clientId,
        resource,
        accessHash: sha256Hex(access),
        newRefreshHash: sha256Hex(refresh),
        accessSeconds: ACCESS_SECONDS,
        refreshSeconds: REFRESH_SECONDS,
      });
      break;
    }
    default:
      return oauthError("unsupported_grant_type", "Supported: authorization_code, refresh_token.");
  }
  if (!grant.ok) return oauthError("invalid_grant", "The code or refresh token is not valid (expired, used, revoked, or for another client).");
  return Response.json(
    { access_token: access, token_type: "Bearer", expires_in: ACCESS_SECONDS, refresh_token: refresh, scope: grant.scopes.join(" ") },
    { headers: { ...NO_STORE, ...OPEN_CORS } },
  );
}

export function OPTIONS() {
  return preflight();
}
