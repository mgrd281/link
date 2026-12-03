import type { SiteState } from "../pricing";

/** The groups of /funktionen, in reading order. */
export type FeatureGroup = "page" | "portfolio" | "design" | "statistics" | "privacy";

/**
 * The points a group of /funktionen lists, as message keys under `sitePages.features` (`count`: the length of the
 * group's `points` array). A point that follows a switch of the build has a key of its own, so the arrays keep their
 * indices: manual publishing ends the page group's points while it ships (`state.publishing`, ADR 0098).
 */
export function featurePoints(group: FeatureGroup, count: number, state: Pick<SiteState, "publishing">): string[] {
  const points = Array.from({ length: count }, (_, index) => `groups.${group}.points.${String(index)}`);
  return group === "page" && state.publishing ? [...points, "publishing"] : points;
}
