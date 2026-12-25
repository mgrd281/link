import type { PageLanguage } from "@linkyo/blocks/translations";

import type { AiErrorCode } from "../events";
import { INPUT_TOKENS_ESTIMATE, WORST_INPUT_USD_PER_MTOK, WORST_OUTPUT_USD_PER_MTOK } from "../limits";
import { redactContacts } from "./bundle";
import { ClaudeCallError, MODEL, type PlanCaller } from "./claude";
import type { LimitsClient } from "./limits-client";
import { readTranslateAnswer, translateContent, TRANSLATE_PROMPT_VERSION, TRANSLATIONS_SCHEMA_VERSION, type TranslateText } from "./translate-prompt";

/**
 * The AI translation of one language of a page (ADR 0124): a suggestion for the texts the owner has not translated
 * yet. It counts as one AI draft (the same quota, budget and run log as a page draft, route "dashboard"), and it
 * stores nothing on the page: the dashboard shows the suggestion, and only what the owner takes goes into their
 * working copy. Nothing is published.
 *
 * Every e-mail address and phone number is replaced before the texts leave (`redactContacts`), and put back into the
 * suggestion here, in order; a suggestion whose placeholders do not match is left out rather than guessed.
 */

/** One text to translate: `key` is the dashboard's own name for it and never reaches the model. */
export interface TranslateRequestText {
  key: string;
  text: string;
  max: number;
}

export interface TranslateInput {
  account: string;
  ipHash: string;
  from: PageLanguage;
  to: PageLanguage;
  texts: readonly TranslateRequestText[];
}

export type TranslateErrorCode = Exclude<AiErrorCode, "refused" | "nothing" | "invalid"> | "empty";

export type TranslateResult =
  | { ok: true; suggestions: { key: string; text: string }[]; left: number | null }
  | { ok: false; error: TranslateErrorCode };

export interface TranslateDeps {
  limits: Pick<LimitsClient, "reserve" | "settle" | "disable">;
  claude: PlanCaller;
  /** How long the call may take (tests shorten it). */
  timeoutMs?: number;
  now?: () => number;
}

/** The answer's cap: the texts of one page fit easily (at most 20,000 characters go in). */
export const TRANSLATE_MAX_TOKENS = 16_000;
export const TRANSLATE_TIMEOUT_MS = 110_000;
/** What one translation may cost at most (its output cap and the input estimate, at the worst prices). */
export const TRANSLATE_WORST_MICROS = Math.ceil(TRANSLATE_MAX_TOKENS * WORST_OUTPUT_USD_PER_MTOK + INPUT_TOKENS_ESTIMATE * WORST_INPUT_USD_PER_MTOK);

const PLACEHOLDER = /\[(E-Mail|Telefon)\]/g;

/** A suggestion with the contacts of its original put back, in order; null when its placeholders do not match. */
export function restoreContacts(text: string, found: { emails: readonly string[]; phones: readonly string[] }): string | null {
  const seen = { emails: 0, phones: 0 };
  const restored = text.replace(PLACEHOLDER, (_match, kind: string) => {
    const list = kind === "E-Mail" ? "emails" : "phones";
    const value = found[list][seen[list]];
    seen[list] += 1;
    return value ?? "";
  });
  return seen.emails === found.emails.length && seen.phones === found.phones.length ? restored : null;
}

export async function translatePage(input: TranslateInput, deps: TranslateDeps): Promise<TranslateResult> {
  const now = deps.now ?? Date.now;
  const started = now();
  // Numbered for the model, redacted, with what was taken out kept for the way back.
  const asked = input.texts.map((text, index) => {
    const found = { emails: [] as string[], phones: [] as string[] };
    const redacted = redactContacts(text.text, found);
    return { key: text.key, found, max: text.max, model: { id: `F${String(index + 1)}`, text: redacted, max: text.max } satisfies TranslateText };
  });

  let reservation;
  try {
    reservation = await deps.limits.reserve({
      account: input.account,
      ipHash: input.ipHash,
      route: "dashboard",
      worstMicros: TRANSLATE_WORST_MICROS,
      promptVersion: TRANSLATE_PROMPT_VERSION,
      schemaVersion: TRANSLATIONS_SCHEMA_VERSION,
    });
  } catch {
    return { ok: false, error: "server" };
  }
  if (!reservation.ok) return { ok: false, error: reservation.reason === "ip" ? "limit" : reservation.reason };
  const run = reservation.id;

  const settle = async (status: "succeeded" | "failed", counted: boolean, costMicros: number, details: Parameters<LimitsClient["settle"]>[0]["details"]) => {
    try {
      await deps.limits.settle({ run, status, counted, costMicros, details: { ...details, ms_total: now() - started }, draft: null });
    } catch {
      // The clean-up settles a run that stays open; the owner still gets the suggestion.
    }
  };

  const began = now();
  let result;
  try {
    result = await deps.claude.call({
      effort: "low",
      maxTokens: TRANSLATE_MAX_TOKENS,
      content: translateContent(input.from, input.to, asked.map((text) => text.model)),
      signal: AbortSignal.timeout(deps.timeoutMs ?? TRANSLATE_TIMEOUT_MS),
    });
  } catch (error) {
    const mapped = error instanceof ClaudeCallError ? error : new ClaudeCallError("server", false, "unknown");
    // A time-out may have run (and cost) unseen: booked at its worst; a refused request produced nothing.
    const code = mapped.code === "aborted" ? "timeout" : mapped.code;
    const cost = code === "timeout" ? TRANSLATE_WORST_MICROS : 0;
    await settle("failed", false, cost, { calls: 1, model: MODEL, effort: "low", error_code: code, ms_model: now() - began });
    if (mapped.spendLimit) {
      try {
        await deps.limits.disable("spend limit");
      } catch {
        // The team sees the spend limit at Anthropic as well.
      }
    }
    return { ok: false, error: code };
  }

  const answers = readTranslateAnswer(result.text, asked.map((text) => text.model));
  const suggestions = asked.flatMap(({ key, found, max, model }) => {
    const answer = answers.get(model.id);
    const restored = answer === undefined ? null : restoreContacts(answer, found);
    return restored !== null && Array.from(restored).length <= max ? [{ key, text: restored }] : [];
  });
  const counted = suggestions.length > 0;
  await settle(counted ? "succeeded" : "failed", counted, result.costMicros, {
    calls: 1,
    model: MODEL,
    served_by: result.model,
    effort: "low",
    stop_reason: result.stopReason,
    ...(counted ? {} : { error_code: "invalid" as const }),
    blocks: suggestions.length,
    ms_model: now() - began,
    input_tokens: result.usage.input,
    cache_read_tokens: result.usage.cacheRead,
    cache_write_tokens: result.usage.cacheWrite,
    output_tokens: result.usage.output,
  });
  if (!counted) return { ok: false, error: "empty" };
  return { ok: true, suggestions, left: reservation.left === null ? null : Math.max(0, reservation.left - 1) };
}
