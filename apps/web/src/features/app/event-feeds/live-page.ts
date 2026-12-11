import type { Block, Page } from "@linkyo/blocks";

import type { Release } from "@/features/account/types";
import { shownPage } from "@/features/publishing/release";

import { blockHiddenIn, pageHiddenIn, type MyModeration } from "../moderation-state";

/**
 * The page visitors get now, as the events sheet's panel needs it to say "your page links to it" only about a show
 * visitors see (ADR 0104, follow-up "An offsale state"; `shownOnPage` in ./feed-panel). Read in `FeedPanelLazy`, in the
 * sheet's chunk, and handed down: the panel's own chunk imports none of the first load's modules, and this one imports
 * only `release.ts` (on the first load already) and the team's decisions (`moderation-state.ts`).
 */
export interface LivePage {
  /**
   * The blocks visitors get: the saved page, or while manual publishing is on what visitors see of its published copy
   * (`shownPage`, ADR 0098: hide wins without a publish), without the blocks the team hid (`hide_block`).
   */
  blocks: readonly Block[];
  /**
   * No visitor gets the page's blocks now: it is paused, the team took it off the web (`unpublish`, `suspend`), or the
   * team's answer is not in yet (unknown counts as hidden, so the panel never claims what may be untrue).
   */
  offline: boolean;
}

/**
 * What public_page() serves of this page, as far as the panel can tell in the browser: `shownPage` (the very rule
 * publishing uses, never a copy of it), then the team's decisions in force, as public_page() applies them (a hidden
 * block is dropped, so the next events block that names the feed holds it; a page taken off the web shows nothing).
 */
export function livePage(working: Page, release: Pick<Release, "page"> | undefined, moderation: MyModeration): LivePage {
  const shown = shownPage(working, release);
  if (shown.profile.visibility?.paused === true || !moderation.known || pageHiddenIn(moderation.answer)) return { blocks: [], offline: true };
  return { blocks: shown.blocks.filter((block) => !blockHiddenIn(moderation.answer, block.id)), offline: false };
}
