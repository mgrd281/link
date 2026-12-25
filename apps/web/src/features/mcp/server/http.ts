import "server-only";

import { supabaseEnabled } from "@/lib/supabase/config";

import { MAX_BODY_BYTES, mcpEnabled } from "../config";

/**
 * The HTTP side every MCP and OAuth endpoint shares (ADR 0126): the switch, the demo, answers that are never cached,
 * CORS without credentials, and bodies read with a size cap.
 */

export const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;

/**
 * CORS for the OAuth endpoints and metadata: any origin may call them from a browser, never with credentials (no
 * cookie is read anywhere in this feature; codes and tokens are not ambient).
 */
export const OPEN_CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version",
  "Access-Control-Max-Age": "600",
} as const;

/**
 * What answers while the feature cannot run: 404 with the switch off (the endpoints do not exist), 503 in the demo
 * (no accounts: an assistant cannot connect to the sample page). Null when the feature runs.
 */
export function gate(): Response | null {
  if (!mcpEnabled()) return new Response("Not found", { status: 404, headers: NO_STORE });
  if (!supabaseEnabled) {
    return Response.json(
      { error: "temporarily_unavailable", error_description: "Linkyo's AI assistant connection needs a real Linkyo account; this is the demo." },
      { status: 503, headers: { ...NO_STORE, ...OPEN_CORS } },
    );
  }
  return null;
}

/** An OAuth error answer (RFC 6749 5.2 shape). */
export const oauthError = (error: string, description: string, status = 400, headers: Record<string, string> = {}): Response =>
  Response.json({ error, error_description: description }, { status, headers: { ...NO_STORE, ...OPEN_CORS, ...headers } });

/** The preflight answer for the OAuth endpoints. */
export const preflight = (): Response => new Response(null, { status: 204, headers: OPEN_CORS });

export type Body = { ok: true; text: string } | { ok: false; status: 413 | 400 };

/** The body as text, at most `max` bytes (a longer one is refused before it is all read). */
export async function readBody(request: Request, max: number = MAX_BODY_BYTES): Promise<Body> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > max) return { ok: false, status: 413 };
  if (!request.body) return { ok: true, text: "" };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return { ok: false, status: 413 };
    }
    chunks.push(value);
  }
  try {
    return { ok: true, text: new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)) };
  } catch {
    return { ok: false, status: 400 };
  }
}

/** Form fields (application/x-www-form-urlencoded, as OAuth clients send) or a flat JSON object, as strings. */
export function readForm(text: string, contentType: string | null): Map<string, string> | null {
  const type = (contentType ?? "").split(";")[0]?.trim().toLowerCase();
  if (type === "application/json") {
    try {
      const value: unknown = JSON.parse(text);
      if (!value || typeof value !== "object" || Array.isArray(value)) return null;
      return new Map(Object.entries(value).flatMap(([key, field]) => (typeof field === "string" ? [[key, field] as const] : [])));
    } catch {
      return null;
    }
  }
  if (type !== "application/x-www-form-urlencoded") return null;
  const params = new URLSearchParams(text);
  const fields = new Map<string, string>();
  for (const [key, value] of params) {
    // A parameter given twice is a malformed request (RFC 6749 3.1).
    if (fields.has(key)) return null;
    fields.set(key, value);
  }
  return fields;
}
