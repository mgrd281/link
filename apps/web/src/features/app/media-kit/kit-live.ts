import type { Block, BlockOf, Profile } from "@linkyo/blocks";
import { isKitOn } from "@linkyo/blocks/rules";

/*
 * Whether brands can open the kit now, and what of the page leads to it (ADR 0095). The dashboard calls a kit
 * "Public" and hands out its address only then: a link that answers "not found" is never handed out.
 */

/**
 * Brands can open the kit: switched on, the page not paused (`isKitOn`, the public routes' own rule) and not hidden
 * by the team (`my_moderation()`, which the database applies too).
 */
export const kitLive = (profile: Pick<Profile, "mediaKit" | "visibility">, hidden: boolean): boolean => isKitOn(profile) && !hidden;

/** The page's buttons to the kit (`url`): those visitors see, and those switched off on the page. */
export function kitButtons(blocks: readonly Block[], url: string): { shown: BlockOf<"link">[]; hidden: BlockOf<"link">[] } {
  const links = blocks.filter((block): block is BlockOf<"link"> => block.type === "link" && block.url === url);
  return { shown: links.filter((block) => block.visible), hidden: links.filter((block) => !block.visible) };
}
