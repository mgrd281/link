import type { SiteState } from "../pricing";

/** The groups of /funktionen in reading order, each with its anchor on the page (never renamed: links and scripts/check-bookings-live.mjs name them). */
export const FEATURE_GROUP_IDS = {
  page: "seite",
  bookings: "terminbuchung",
  portfolio: "portfolio",
  design: "design",
  statistics: "statistik",
  privacy: "datenschutz",
} as const;
export type FeatureGroup = keyof typeof FEATURE_GROUP_IDS;

/** The groups this build shows: "Terminbuchung" only while bookings are live (ADR 0110 §16), the others always. */
export const featureGroups = (state: Pick<SiteState, "bookings">): FeatureGroup[] => (Object.keys(FEATURE_GROUP_IDS) as FeatureGroup[]).filter((group) => group !== "bookings" || state.bookings);

/**
 * The points a group of /funktionen lists, as message keys under `sitePages.features` (`count`: the length of the
 * group's `points` array). A point that follows a switch of the build has a key of its own, so the arrays keep their
 * indices: manual publishing ends the page group's points while it ships (`state.publishing`, ADR 0098).
 */
export function featurePoints(group: FeatureGroup, count: number, state: Pick<SiteState, "publishing">): string[] {
  const points = Array.from({ length: count }, (_, index) => `groups.${group}.points.${String(index)}`);
  return group === "page" && state.publishing ? [...points, "publishing"] : points;
}
