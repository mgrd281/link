import { mcpOrigin } from "@/features/mcp/config";
import { gate, NO_STORE, readBody } from "@/features/mcp/server/http";
import { newCode, randomId, redirectWith, sha256Hex } from "@/features/mcp/server/oauth";
import { decideRequest, openRequest } from "@/features/mcp/server/store";
import { bearer, requireUser } from "@/lib/server/user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The consent screen's two calls (ADR 0126), signed in with the creator's own session (a bearer token, never a cookie).
 * GET binds the waiting authorization to this account and session and hands the screen a fresh nonce; POST carries
 * the creator's answer with that nonce, from our own pages only, and answers where to send the browser back to:
 * the assistant's registered address with the code (allow) or access_denied (deny), state and iss.
 */

const ID = /^[A-Za-z0-9_-]{32}$/;

/** The Supabase session the token belongs to (its `session_id` claim); the token was checked by requireUser. */
function sessionOf(token: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { session_id?: unknown };
    return typeof payload.session_id === "string" ? payload.session_id : null;
  } catch {
    return null;
  }
}

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const off = gate();
  if (off) return off;
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  const { id } = await params;
  if (!ID.test(id)) return answer({ ok: false, error: "gone" }, 404);
  const nonce = randomId(24);
  const opened = await openRequest(id, signedIn.user.id, sessionOf(bearer(request) ?? ""), sha256Hex(nonce));
  if (!opened) return answer({ ok: false, error: "gone" }, 404);
  let host = "";
  try {
    host = new URL(opened.redirectUri).host;
  } catch {
    return answer({ ok: false, error: "gone" }, 404);
  }
  return answer({ ok: true, clientName: opened.clientName, redirectHost: host, scopes: opened.scopes, connected: opened.connected, pro: opened.pro, nonce });
}

/** Our own page only: the browser says where the request comes from (a cross-site form or script is refused). */
function sameSite(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return false;
  const origin = request.headers.get("origin");
  return origin !== null && (origin === mcpOrigin(request) || origin === new URL(request.url).origin);
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const off = gate();
  if (off) return off;
  if (!sameSite(request)) return answer({ ok: false, error: "forbidden" }, 403);
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  const { id } = await params;
  if (!ID.test(id)) return answer({ ok: false, error: "gone" }, 404);
  const body = await readBody(request, 2 * 1024);
  let input: { decision?: unknown; nonce?: unknown } = {};
  try {
    input = body.ok ? (JSON.parse(body.text) as typeof input) : {};
  } catch {
    input = {};
  }
  if ((input.decision !== "allow" && input.decision !== "deny") || typeof input.nonce !== "string" || input.nonce.length > 100) {
    return answer({ ok: false, error: "invalid" }, 400);
  }
  const allow = input.decision === "allow";
  const code = allow ? newCode() : null;
  const decided = await decideRequest(id, signedIn.user.id, sessionOf(bearer(request) ?? ""), sha256Hex(input.nonce), allow, code ? sha256Hex(code) : null);
  if (!decided) return answer({ ok: false, error: "gone" }, 404);
  // Connecting is part of Pro (ADR 0144); the request waits on while they get it.
  if (decided === "notPro") return answer({ ok: false, error: "notPro" }, 403);
  const iss = mcpOrigin(request);
  const redirect = allow
    ? redirectWith(decided.redirectUri, { code, state: decided.state, iss })
    : redirectWith(decided.redirectUri, { error: "access_denied", state: decided.state, iss });
  return answer({ ok: true, redirect });
}
