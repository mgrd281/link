import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { notFound } from "next/navigation";

import { loadCreatorView } from "@/features/creator/page-language";
import { cardPage } from "@/features/creator/public-page";
import { OG_SIZE, ogCard } from "@/features/share/og-card";
import { shownPageAddress } from "@/features/custom-domains/page-address";

/**
 * The link preview of a creator's page: their photo, name, line and address in their own template. The
 * owner's search title and description (Settings › Sichtbarkeit) take the name's and the line's place;
 * a paused page shows its name and photo only. The page's metadata names this card itself, with what it
 * shows as its alt (../page.tsx, `creatorCardImage`); this `alt` is only the fallback Next keeps for the file.
 */
export const size = OG_SIZE;
export const contentType = "image/jpeg";
export const alt = "Linkyo";
export const revalidate = 60;

export default async function Image({ params }: { params: Promise<{ username: string }> }) {
  // "mila" in the main language, "mila~en" in a translation (ADR 0124, `cardKey`): the card of the language shown.
  const view = await loadCreatorView((await params).username);
  if (!view || view.moved) notFound();
  const { found } = view;
  const theme = resolveCreatorTheme(found.theme, { rtlScript: found.page.profile.locale === "ar" });
  return ogCard({ page: cardPage(found), theme, address: shownPageAddress(view.username, found.domain) });
}
