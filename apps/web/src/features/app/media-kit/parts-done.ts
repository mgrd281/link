import type { Page } from "@linkyo/blocks";
import { kitChecklist, kitReadiness } from "@linkyo/blocks/media-kit";

import { NAV_ANCHORS } from "../routes";

/*
 * Which parts of the media kit are done (ADR 0095, D5): the phone's overview says it part by part, and the editor
 * folds away there what was done when it opened. "Done" is what the kit itself reads, never a score.
 */

/** The kit's parts after its status, in the kit's own order; the keys of their words in `app.mediaKit.sections`. */
export const KIT_PARTS = ["intro", "reach", "audience", "collabs", "work", "offer", "contact"] as const;
export type KitPart = (typeof KIT_PARTS)[number];

/** Each part's heading: what the section panel, an address (`#kit-reach`) and the overview lead to. */
export const PART_ANCHORS: Readonly<Record<KitPart, string>> = {
  intro: NAV_ANCHORS.kitIntro,
  reach: NAV_ANCHORS.kitReach,
  audience: NAV_ANCHORS.kitAudience,
  collabs: NAV_ANCHORS.kitCollabs,
  work: NAV_ANCHORS.kitWork,
  offer: NAV_ANCHORS.kitOffer,
  contact: NAV_ANCHORS.kitContact,
};

/**
 * The introduction is done with a few lines, a topic or a language; the contact once brands have an address to write
 * to (the page's own counts, as in the kit); the rest as "What brands look for" says it.
 */
export function partsDone(doc: Pick<Page, "profile" | "blocks">, now: Date = new Date()): Readonly<Record<KitPart, boolean>> {
  const kit = doc.profile.mediaKit;
  return {
    ...kitChecklist(doc, now),
    intro: Boolean(kit?.intro) || Boolean(kit?.topics?.length) || Boolean(kit?.languages?.length),
    contact: kitReadiness(doc, now).email,
  };
}

/** The parts a phone folds away when the editor opens: the finished ones, but never the part the address names. */
export function foldedAtOpen(done: Readonly<Record<KitPart, boolean>>, hash: string): ReadonlySet<KitPart> {
  return new Set(KIT_PARTS.filter((part) => done[part] && hash !== `#${PART_ANCHORS[part]}`));
}
