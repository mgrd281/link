import "server-only";

import type { Profile } from "@linkyo/blocks";
import { connection } from "next/server";
import { cache } from "react";
import { z } from "zod";

// The Google Maps listing for chilimassage, Wexstraße 36, Hamburg (see CHILI_REVIEWS_URL).
const placeId = "ChIJOcyAQEqPsUcRuBueLc0rllc";
const text = z.string().trim().min(1);
const googleLink = z.url({ protocol: /^https$/, hostname: /^(?:(?:www|maps)\.)?google\.com$/ });
const review = z.object({
  name: text,
  rating: z.number().int().min(1).max(5),
  authorAttribution: z.object({ displayName: text, uri: googleLink.optional() }),
  originalText: z.object({ text, languageCode: z.string().optional() }),
  googleMapsUri: googleLink.optional(),
  relativePublishTimeDescription: z.string().optional(),
});
const place = z.object({
  id: z.literal(placeId),
  rating: z.number().min(1).max(5),
  userRatingCount: z.number().int().positive(),
  reviews: z.array(z.unknown()).default([]),
  attributions: z.array(z.object({ provider: text, providerUri: z.url({ protocol: /^https$/ }).optional() })).default([]),
});

interface GoogleRating {
  source: "snapshot" | "places";
  score: number;
  count: number;
  reviews: z.infer<typeof review>[];
  attributions: z.infer<typeof place>["attributions"];
}

// The supplied Maps screenshot contains the aggregate only. Never fill gaps with booking-site reviews.
const snapshot: GoogleRating = { source: "snapshot", score: 4.9, count: 58, reviews: [], attributions: [] };

// The hero and the reviews share the same result and make at most one Places request per page render.
export const chiliGoogleReviews = cache(async (locale: Profile["locale"]): Promise<GoogleRating> => {
  const key = process.env.CHILI_GOOGLE_PLACES_API_KEY?.trim();
  if (!key) return snapshot;

  // Make a paid call only on explicit opt-in, at request time. No build-time fetch or persistent copy.
  await connection();
  try {
    const response = await fetch(`https://places.googleapis.com/v1/places/${placeId}?languageCode=${locale}`, {
      headers: {
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "id,rating,userRatingCount,reviews,attributions",
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) return snapshot;
    const result = place.safeParse(await response.json());
    if (!result.success) return snapshot;
    const { rating, userRatingCount, reviews, attributions } = result.data;
    const entries = reviews.flatMap((entry) => {
      const parsed = review.safeParse(entry);
      return parsed.success ? [parsed.data] : [];
    });
    return { source: "places", score: rating, count: userRatingCount, reviews: entries.slice(0, 3), attributions };
  } catch {
    return snapshot;
  }
});
