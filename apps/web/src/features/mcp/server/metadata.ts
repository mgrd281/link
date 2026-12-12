import "server-only";

import { MCP_SCOPES, mcpOrigin, resourceUrl } from "../config";
import { gate, OPEN_CORS } from "./http";

/**
 * The discovery documents (ADR 0126): the MCP endpoint's protected-resource metadata (RFC 9728) and our authorization
 * server's metadata (RFC 8414). The issuer is our origin, so its metadata sits at /.well-known/oauth-authorization-server.
 */

export function protectedResource(origin: string) {
  return {
    resource: resourceUrl(origin),
    authorization_servers: [origin],
    scopes_supported: [...MCP_SCOPES],
    bearer_methods_supported: ["header"],
    resource_name: "Linkyo",
    resource_documentation: `${origin}/de/hilfe#ki-assistenten`,
  };
}

export function authorizationServer(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/api/mcp/oauth/authorize`,
    token_endpoint: `${origin}/api/mcp/oauth/token`,
    registration_endpoint: `${origin}/api/mcp/oauth/register`,
    revocation_endpoint: `${origin}/api/mcp/oauth/revoke`,
    scopes_supported: [...MCP_SCOPES],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    authorization_response_iss_parameter_supported: true,
    client_id_metadata_document_supported: false,
    ui_locales_supported: ["de", "en", "ar"],
  };
}

/** A discovery document as answered: switched off is 404, the demo 503, else JSON any origin may read. */
export function metadataResponse(request: Request, build: (origin: string) => Record<string, unknown>): Response {
  const off = gate();
  if (off) return off;
  return Response.json(build(mcpOrigin(request)), { headers: { ...OPEN_CORS, "Cache-Control": "public, max-age=300" } });
}
