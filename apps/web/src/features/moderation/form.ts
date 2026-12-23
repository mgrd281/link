import * as z from "zod";

import { BARE_ADDRESS, pageFromInput } from "./page-input";
import { ANONYMOUS_CATEGORIES, LIMITS, REPORT_CATEGORIES, type ReportCategory } from "./types";

export { pageFromInput } from "./page-input";

/**
 * The public report form's rules, shared by the form in the browser and its route on the server, so
 * both refuse the same things the database refuses (`submit_report`).
 */

/** The exact address, when what was typed is a web address, with https:// or without (kept with the report), else null. */
export function urlFromInput(input: string): string | null {
  const typed = input.trim();
  const text = typed.replace(BARE_ADDRESS, "https://$&");
  if (!/^https?:\/\//i.test(text) || text.length > LIMITS.url.max) return null;
  try {
    const url = new URL(text);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString().slice(0, LIMITS.url.max) : null;
  } catch {
    return null;
  }
}

export const mayBeAnonymous = (category: ReportCategory | ""): boolean => category !== "" && ANONYMOUS_CATEGORIES.includes(category);

const trimmed = (max: number) => z.string().max(max * 2).transform((value) => value.trim());

/** What the form sends (`POST /api/reports`). */
export const reportInputSchema = z
  .object({
    page: trimmed(LIMITS.url.max),
    category: z.enum(REPORT_CATEGORIES),
    explanation: trimmed(LIMITS.explanation.max),
    name: trimmed(LIMITS.name.max).optional().default(""),
    email: trimmed(LIMITS.email.max).optional().default(""),
    goodFaith: z.boolean(),
    locale: z.enum(["de", "en", "ar"]).optional().default("de"),
  })
  .strict();

export type ReportInput = z.input<typeof reportInputSchema>;

/** The fields that are wrong, in the form's order (empty: the report can be sent). */
export type ReportField = "page" | "category" | "explanation" | "name" | "email" | "goodFaith";

const isEmail = (value: string) => value.length <= LIMITS.email.max && z.email().safeParse(value).success;

/** Checks a filled-in form as the database will (`submit_report`); answers the fields that are wrong. */
export function reportProblems(input: { page: string; category: ReportCategory | ""; explanation: string; name: string; email: string; goodFaith: boolean }): ReportField[] {
  const problems: ReportField[] = [];
  if (pageFromInput(input.page) === null) problems.push("page");
  if (input.category === "") problems.push("category");
  const words = input.explanation.trim().length;
  if (words < LIMITS.explanation.min || words > LIMITS.explanation.max) problems.push("explanation");
  const anonymous = mayBeAnonymous(input.category);
  const name = input.name.trim();
  if ((name === "" && !anonymous) || (name !== "" && (name.length < LIMITS.name.min || name.length > LIMITS.name.max))) problems.push("name");
  const email = input.email.trim();
  if ((email === "" && !anonymous) || (email !== "" && !isEmail(email))) problems.push("email");
  if (!input.goodFaith) problems.push("goodFaith");
  return problems;
}
