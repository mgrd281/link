import type { MediaKitCollab, MediaKitReach, Page } from "@linkyo/blocks";
import { suggestCollabs, suggestReach } from "@linkyo/blocks/media-kit";

/*
 * What "Take from my page" adds to the kit (ADR 0095): what the page already says, never more. Accounts come from
 * its social profiles, without a number (only the creator types those); collaborations from its brands blocks and
 * the projects that name a client, never a confidential one. Each gets an id of its own; nothing the kit lists
 * already is added twice, and never more than the kit holds.
 */

type KitPage = Pick<Page, "profile" | "blocks">;

/** The accounts the page's profiles add, without numbers. */
export const seedReach = (page: KitPage, makeId: () => string, now: Date = new Date()): MediaKitReach[] => suggestReach(page, now).map((suggestion) => ({ id: makeId(), ...suggestion }));

/** The collaborations the page names: a brand and what it was, the project's first year where there is one. */
export const seedCollabs = (page: KitPage, makeId: () => string, now: Date = new Date()): MediaKitCollab[] => suggestCollabs(page, now).map((suggestion) => ({ id: makeId(), ...suggestion }));
