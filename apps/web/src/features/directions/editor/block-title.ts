import type { Block, BlockType } from "@linkyo/blocks";

/**
 * What a block is called in a sentence and a row: its own title, else its type. A module of its own: every dashboard
 * screen names blocks (site-context.tsx), and only the editor's need the rest of the editor's hooks (ADR 0008).
 */
export function blockTitle(block: Block, typeLabel: (type: BlockType) => string): string {
  switch (block.type) {
    case "socials":
    case "divider":
      return typeLabel(block.type);
    case "image":
      return block.image.alt || typeLabel("image");
    case "text":
      // Its first words, never half of one.
      return block.text.length > 48 ? `${block.text.slice(0, 48).replace(/\s+\S*$/, "")}…` : block.text;
    case "live":
      return block.title ?? block.channel;
    case "gallery":
    case "events":
    case "shorts":
    case "brands":
    case "booking":
      return block.title ?? typeLabel(block.type);
    case "about":
    case "tools":
    case "timeline":
    case "quotes":
      return block.title ?? typeLabel(block.type);
    default:
      return block.title;
  }
}
