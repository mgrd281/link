import { preflight } from "@/features/mcp/server/http";
import { metadataResponse, protectedResource } from "@/features/mcp/server/metadata";

export const dynamic = "force-dynamic";

/** RFC 9728 at the root (clients that do not insert the resource's path look here). ADR 0126. */
export function GET(request: Request) {
  return metadataResponse(request, protectedResource);
}

export function OPTIONS() {
  return preflight();
}
