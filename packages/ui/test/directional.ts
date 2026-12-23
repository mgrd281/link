// eslint-disable-next-line no-restricted-imports -- looks the glyphs up by name; draws nothing
import * as lucide from "lucide-react";

import { DIRECTIONAL } from "../src/icons";

/**
 * lucide's glyphs that point along the line of text. `DIRECTIONAL` holds those of them that the product draws. One name
 * per glyph: lucide exports most under several (`AlignLeft` is `TextAlignStart`), so they are compared as components.
 */
export const LUCIDE_DIRECTIONAL = [
  "ArrowLeft", "ArrowRight", "ArrowUpLeft", "ArrowUpRight", "ArrowDownLeft", "ArrowDownRight", "ArrowBigLeft",
  "ArrowBigRight", "ArrowLeftToLine", "ArrowRightToLine", "MoveLeft", "MoveRight", "ChevronLeft", "ChevronRight",
  "ChevronsLeft", "ChevronsRight", "ChevronFirst", "ChevronLast", "CircleArrowLeft", "CircleArrowRight",
  "CircleChevronLeft", "CircleChevronRight", "CornerDownLeft", "CornerDownRight", "CornerUpLeft", "CornerUpRight",
  "Undo", "Undo2", "Redo", "Redo2", "LogIn", "LogOut", "Send", "SendHorizontal", "Reply", "ReplyAll", "Forward",
  "ExternalLink", "SquareArrowOutUpRight", "List", "ListOrdered", "ListChecks", "ListTodo", "TextAlignStart",
  "TextAlignEnd", "IndentIncrease", "IndentDecrease", "PanelLeft", "PanelLeftOpen", "PanelLeftClose", "PanelRight",
  "PanelRightOpen", "PanelRightClose", "TrendingUp", "TrendingDown",
] as const;

/** Drawn, with a direction in the name, and never mirrored. */
export const NOT_MIRRORED = [
  // A player's keys run with the time of the recording, in every language.
  "SkipBack", "SkipForward",
  // Points both ways.
  "ArrowLeftRight",
  // A drawing of a page, not of a direction.
  "PanelsTopLeft",
] as const;

export const glyph = (name: string) => (lucide as unknown as Record<string, lucide.LucideIcon | undefined>)[name];
export const KNOWN: ReadonlySet<unknown> = new Set(LUCIDE_DIRECTIONAL.map(glyph));
const STILL: ReadonlySet<unknown> = new Set(NOT_MIRRORED.map(glyph));
/** A direction along the line of text in a glyph's name. */
const POINTS = /Left|Right|Forward|Reply|Indent|Outdent|Undo|Redo|LogIn|LogOut|Tree|(?:Back|Start|End)(?![a-z])/;

/** What is wrong with drawing this glyph of lucide's, by any of its names; null when Arabic is taken care of. */
export function unsettled(name: string): string | null {
  const Glyph = glyph(name);
  if (!Glyph || DIRECTIONAL.has(Glyph) || STILL.has(Glyph)) return null;
  if (KNOWN.has(Glyph)) return "points along the line of text and is missing in DIRECTIONAL (src/icons.ts)";
  if (POINTS.test(name) || POINTS.test(Glyph.displayName ?? "")) return "has a direction in its name: put it into LUCIDE_DIRECTIONAL and DIRECTIONAL, or into NOT_MIRRORED";
  return null;
}
