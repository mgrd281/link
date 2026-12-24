import type { CreatorThemeConfig } from "@linkyo/tokens/creator";
import { isTemplate } from "@linkyo/tokens/creator/templates";

import { isKind, STARTERS, type CreatorKind } from "@/features/app/kinds";
import { findLook } from "@/features/examples/looks";

import { readTryDraft } from "../try-draft";

/** What the sign-up address names: `?kind=`, `?look=`, `?template=&accent=` (the accent without its #). */
export interface Asked {
  kind: string;
  look: string;
  template: string;
  accent: string;
}
export interface Start {
  kind: CreatorKind;
  theme: CreatorThemeConfig;
  /** It is an example's look: the form says so. */
  example: boolean;
}

/**
 * What the new page starts from: an example's look, the look tried on the home page, or a kind's own. Null when nothing
 * known is named. Loaded only when the address names something (./signup-form.tsx): it knows every example and every kind.
 */
export function startFrom({ kind, look, template, accent }: Asked): Start | null {
  const found = findLook(look);
  if (found) return { kind: found.kind, theme: found.theme, example: true };
  const tried = isTemplate(template) ? { template, ...(accent.length === 6 ? { accent: `#${accent}` } : {}) } : null;
  // From the playground the whole look waits in the draft (page color, type, buttons); the address has its template and accent.
  if (isKind(kind)) return { kind, theme: tried ? (readTryDraft()?.theme ?? tried) : STARTERS[kind].theme, example: false };
  return tried ? { kind: "other", theme: readTryDraft()?.theme ?? tried, example: false } : null;
}
