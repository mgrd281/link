import "server-only";

import * as z from "zod";

import { LIMITS, REPORT_CATEGORIES } from "../types";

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
