import type { BlockOf } from "@linkyo/blocks";

import { LinkGlyph } from "../shared/creator-kit";
import { linkGlyph, type LinkGlyphChoice } from "../shared/link-icons";

type Primary = NonNullable<BlockOf<"contact">["primary"]>;

/** Where the words take the glyph's place: from the column width (`@prose`), or from 360 px (`@phone`, a short label). */
const HIDDEN_FROM = { prose: "@prose:hidden", phone: "@phone:hidden" } as const;

/**
 * The icon of a bar's action on phones: the icon the owner chose, else what its address says (mail,
 * phone, a platform …). From the column width up (`@prose`) the bar's button shows its label instead,
 * so the glyph is hidden there. Shared by the portfolio's own bar (hero.tsx) and the project page's
 * (project-page.tsx), which both give the action one 44 px button on a phone. The link the profile names
 * for the bar (ADR 0094) has short words, which show from 360 px (`from="phone"`).
 */
export function BarActionGlyph({ primary, from = "prose" }: { primary: Primary; from?: keyof typeof HIDDEN_FROM }) {
  const glyph: LinkGlyphChoice = primary.icon ? { kind: "icon", icon: primary.icon } : linkGlyph(primary.url);
  return <LinkGlyph glyph={glyph} size="md" className={HIDDEN_FROM[from]} />;
}
