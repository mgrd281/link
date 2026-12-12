import { allowedOrigins, MCP_PROTOCOL_VERSIONS, MCP_SCOPES, mcpOrigin, RESOURCE_METADATA_PATH, resourceUrl } from "@/features/mcp/config";
import { gate, NO_STORE, readBody } from "@/features/mcp/server/http";
import { sha256Hex } from "@/features/mcp/server/oauth";
import { handleMessage, INVALID_REQUEST, PARSE_ERROR, rpcError } from "@/features/mcp/server/rpc";
import { accessFor, dbStore } from "@/features/mcp/server/store";
import { callLimit, TOOLS, type ToolContext } from "@/features/mcp/server/tools";
import { bearer } from "@/lib/server/user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The MCP endpoint (ADR 0126): Streamable HTTP, stateless. POST carries one JSON-RPC message and gets JSON back (or
 * one server-sent event when the client accepts only those). Only a bearer token from our authorization server opens
 * it: cookies are never read, so a page in a browser cannot use a creator's session here. A browser's Origin must be
 * an assistant's (MCP's DNS-rebinding rule).
 */

function corsFor(request: Request): Record<string, string> {
  const origin = request.headers.get("origin");
  if (!origin || !allowedOrigins().includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, MCP-Protocol-Version",
    "Access-Control-Expose-Headers": "WWW-Authenticate",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

/** A browser page from anywhere else: refused before anything is read. */
const foreignOrigin = (request: Request): boolean => {
  const origin = request.headers.get("origin");
  return origin !== null && origin !== mcpOrigin(request) && !allowedOrigins().includes(origin);
};

function challenge(request: Request, error?: "invalid_token" | "insufficient_scope"): Response {
  const origin = mcpOrigin(request);
  const parts = [`resource_metadata="${origin}${RESOURCE_METADATA_PATH}"`, `scope="${MCP_SCOPES.join(" ")}"`, ...(error ? [`error="${error}"`] : [])];
  return Response.json(
    { error: error ?? "unauthorized", error_description: "Connect Linkyo in your assistant first (OAuth)." },
    { status: error === "insufficient_scope" ? 403 : 401, headers: { ...NO_STORE, ...corsFor(request), "WWW-Authenticate": `Bearer ${parts.join(", ")}` } },
  );
}

export async function POST(request: Request) {
  const off = gate();
  if (off) return off;
  if (foreignOrigin(request)) return new Response("Forbidden origin", { status: 403, headers: NO_STORE });
  const cors = corsFor(request);
  const version = request.headers.get("mcp-protocol-version");
  if (version !== null && !(MCP_PROTOCOL_VERSIONS as readonly string[]).includes(version)) {
    return Response.json(rpcError(null, INVALID_REQUEST, `Unsupported MCP-Protocol-Version: ${version}`), { status: 400, headers: { ...NO_STORE, ...cors } });
  }

  const token = bearer(request);
  if (!token) return challenge(request);
  const resource = resourceUrl(mcpOrigin(request));
  const access = await accessFor(sha256Hex(token), resource);
  if (!access) return challenge(request, "invalid_token");
  if (!access.scopes.includes("page:read")) return challenge(request, "insufficient_scope");

  const type = (request.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") return new Response("Content-Type must be application/json", { status: 415, headers: { ...NO_STORE, ...cors } });
  const body = await readBody(request);
  if (!body.ok) return Response.json(rpcError(null, INVALID_REQUEST, "The request body is too large or not UTF-8."), { status: body.status, headers: { ...NO_STORE, ...cors } });
  let message: unknown;
  try {
    message = JSON.parse(body.text);
  } catch {
    return Response.json(rpcError(null, PARSE_ERROR, "Parse error"), { status: 400, headers: { ...NO_STORE, ...cors } });
  }
  // Batches left the protocol in 2025-06-18: one message per request.
  if (Array.isArray(message)) return Response.json(rpcError(null, INVALID_REQUEST, "Send one JSON-RPC message per request."), { status: 400, headers: { ...NO_STORE, ...cors } });

  const context: ToolContext = { access, origin: mcpOrigin(request), store: dbStore, now: new Date() };
  const answer = await handleMessage(message, TOOLS, context, () => callLimit(context));
  if (answer === null) return new Response(null, { status: 202, headers: { ...NO_STORE, ...cors } });

  const accept = request.headers.get("accept") ?? "";
  // A client that takes only server-sent events gets the answer as one event.
  if (accept.includes("text/event-stream") && !accept.includes("application/json") && !accept.includes("*/*")) {
    return new Response(`event: message\ndata: ${JSON.stringify(answer)}\n\n`, {
      headers: { ...NO_STORE, ...cors, "Content-Type": "text/event-stream; charset=utf-8" },
    });
  }
  return Response.json(answer, { headers: { ...NO_STORE, ...cors } });
}

/** No stream to open and no session to end: this server is stateless (Streamable HTTP lets it say 405). */
export function GET() {
  const off = gate();
  if (off) return off;
  return new Response("Method not allowed", { status: 405, headers: { ...NO_STORE, Allow: "POST" } });
}

export function DELETE() {
  return GET();
}

export function OPTIONS(request: Request) {
  const off = gate();
  if (off) return off;
  return new Response(null, { status: 204, headers: corsFor(request) });
}
