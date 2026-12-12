import { PAGE_LANGUAGES, TRANSLATION_LIMITS } from "@linkyo/blocks/translations";
import { z } from "zod";

/**
 * The AI translation's request (ADR 0124), as the browser sends it to `POST /api/ai/translate`: the page's main
 * language, the language to suggest texts in, and the texts still empty there, each with the dashboard's key for it
 * and its field's maximum. One request carries one page's texts comfortably; the dashboard sends at most this much.
 */

export const TRANSLATE_TEXTS_MAX = 200;
export const TRANSLATE_CHARACTERS_MAX = 20_000;

const language = z.enum(PAGE_LANGUAGES);

export const translateRequestSchema = z
  .object({
    from: language,
    to: language,
    texts: z
      .array(
        z.object({
          key: z.string().min(1).max(120),
          text: z.string().trim().min(1).max(TRANSLATION_LIMITS.text),
          max: z.number().int().min(1).max(TRANSLATION_LIMITS.text),
        }),
      )
      .min(1)
      .max(TRANSLATE_TEXTS_MAX),
  })
  .refine((body) => body.from !== body.to, { path: ["to"] })
  .refine((body) => new Set(body.texts.map((text) => text.key)).size === body.texts.length, { path: ["texts"] })
  .refine((body) => body.texts.reduce((sum, text) => sum + text.text.length, 0) <= TRANSLATE_CHARACTERS_MAX, { path: ["texts"] });
export type TranslateRequest = z.infer<typeof translateRequestSchema>;

/** The route's answer: suggestions by key, or the run's code (`empty`: the answer held nothing usable). */
export type TranslateAnswer =
  | { ok: true; suggestions: { key: string; text: string }[]; left: number | null }
  | { ok: false; error: "quota" | "busy" | "budget" | "limit" | "failures" | "timeout" | "server" | "disabled" | "empty" | "invalid" | "notFound" | "unauthorized" };
