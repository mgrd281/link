import type { Block } from "@linkyo/blocks";
import { BOOKING_ACTION_ID } from "@linkyo/blocks/rules";

/**
 * What a counted click belongs to, in words: the block's own label; the title of the booking button a page gets by itself
 * (ADR 0110 §7), which is no block of the page; or that the block is gone.
 */
export function clickedLabel(key: string, block: Block | undefined, words: { block: (block: Block) => string; booking: () => string; removed: () => string }): string {
  if (block) return words.block(block);
  return key === BOOKING_ACTION_ID ? words.booking() : words.removed();
}
