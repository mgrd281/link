import { preflight } from "@/features/mcp/server/http";
import { metadataResponse, protectedResource } from "@/features/mcp/server/metadata";

export const dynamic = "force-dynamic";

/** RFC 9728 for the resource /api/mcp (the path inserted after the well-known part); the 401's WWW-Authenticate names it. ADR 0126. */
export function GET(request: Request) {
  return metadataResponse(request, protectedResource);
}

export function OPTIONS() {
  return preflight();
}
