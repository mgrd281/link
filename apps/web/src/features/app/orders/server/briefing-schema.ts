import "server-only";

import * as z from "zod";

import { MAX_LINKS, MAX_PHOTOS } from "../briefing-rules";

/**
 * The briefing as the route takes it: the same limits, and the same refusal of an empty one (neither
 * a link nor a wish) as the form. The form is not the only way to reach the route, and a sent
 * briefing is locked for good.
 */
export const briefingSchema = z
  .object({
    links: z.array(z.string().trim().min(1).max(500)).max(MAX_LINKS),
    photos: z.array(z.string().min(1).max(300)).max(MAX_PHOTOS),
    wishes: z.string().trim().max(2000),
    pageLocale: z.enum(["de", "en", "ar"]),
  })
  .refine((value) => value.links.length > 0 || value.wishes.length > 0);
