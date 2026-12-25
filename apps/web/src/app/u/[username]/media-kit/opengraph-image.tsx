import { isKitOn } from "@linkyo/blocks/media-kit";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";

import { loadCreatorView } from "@/features/creator/page-language";
import { kitCard } from "@/features/media-kit/card";
import { OG_SIZE } from "@/features/share/og-meta";
import { shownKitAddress } from "@/features/custom-domains/page-address";

/**
 * The link preview of a creator's media kit (ADR 0095): the kit's own card in the page's look, dated as the kit is,
 * with up to three of its figures and its address. Only while the kit is public: a page that is not found, paused,
 * or whose kit is off or hidden has no card ("not found"). The kit's metadata names this card itself, with its own
 * alt (./page.tsx, `kitCardImage`); this `alt` is only the fallback Next keeps for the file.
 */
export const size = OG_SIZE;
export const contentType = "image/jpeg";
export const alt = "Linkyo";
// Kept like the page, as the page's own card is (../opengraph-image.tsx).
export const revalidate = 60;
export function generateStaticParams(): { username: string }[] {
  return [];
}

export default async function Image({ params }: { params: Promise<{ username: string }> }) {
  // The kit's card in the language its key names (ADR 0124).
  const view = await loadCreatorView((await params).username);
  const found = view && !view.moved ? view.found : null;
  // Answered, never thrown (../opengraph-image.tsx).
  if (!found || found.paused || !isKitOn(found.page.profile)) return new Response(null, { status: 404 });
  const theme = resolveCreatorTheme(found.theme, { rtlScript: found.page.profile.locale === "ar" });
  return kitCard({ page: found.page, theme, address: shownKitAddress(found.page.profile.username, found.domain), updatedAt: found.updatedAt });
}
