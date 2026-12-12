"use client";

import type { TranslateAnswer, TranslateRequest } from "@/features/ai/translate-request";
import { accessToken } from "@/lib/supabase/access-token";

const ERRORS = new Set(["quota", "busy", "budget", "limit", "failures", "timeout", "server", "disabled", "empty", "invalid", "notFound", "unauthorized"]);

/** Reads the route's answer; anything unexpected is a server error. */
export function translateAnswer(body: unknown): TranslateAnswer {
  if (!body || typeof body !== "object") return { ok: false, error: "server" };
  const value = body as Record<string, unknown>;
  if (value.ok === true && Array.isArray(value.suggestions)) {
    const suggestions = value.suggestions.flatMap((entry: unknown) => {
      if (!entry || typeof entry !== "object") return [];
      const { key, text } = entry as Record<string, unknown>;
      return typeof key === "string" && typeof text === "string" ? [{ key, text }] : [];
    });
    return { ok: true, suggestions, left: typeof value.left === "number" ? value.left : null };
  }
  const error = typeof value.error === "string" && ERRORS.has(value.error) ? (value.error as Extract<TranslateAnswer, { ok: false }>["error"]) : "server";
  return { ok: false, error };
}

/** Asks for an AI suggestion (ADR 0124): `POST /api/ai/translate` with the owner's session. Never throws. */
export async function askTranslation(request: TranslateRequest): Promise<TranslateAnswer> {
  try {
    const token = await accessToken();
    if (!token) return { ok: false, error: "unauthorized" };
    const response = await fetch("/api/ai/translate", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(request),
      cache: "no-store",
    });
    // 404: the AI is not set up on this server (the route answers nothing else then).
    if (response.status === 404) return { ok: false, error: "disabled" };
    return translateAnswer(await response.json().catch(() => null));
  } catch {
    return { ok: false, error: "server" };
  }
}
