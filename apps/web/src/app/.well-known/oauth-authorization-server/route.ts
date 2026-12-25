import { preflight } from "@/features/mcp/server/http";
import { authorizationServer, metadataResponse } from "@/features/mcp/server/metadata";

export const dynamic = "force-dynamic";

/** RFC 8414: our authorization server for AI assistants (ADR 0126). */
export function GET(request: Request) {
  return metadataResponse(request, authorizationServer);
}

export function OPTIONS() {
  return preflight();
}
