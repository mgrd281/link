import { resolveCreatorTheme } from "@linkyo/tokens/creator";

import { cardPage, loadPublicPage } from "@/features/creator/public-page";
import { OG_SIZE, ogCard } from "@/features/share/og-card";
import { pageAddress } from "@/lib/page-url";

/**
 * The link preview of a creator's page: their photo, name, line and address in their own template. The
 * owner's search title and description (Settings › Sichtbarkeit) take the name's and the line's place;
 * a paused page shows its name and photo only. The page's metadata names this card itself, with what it
 * shows as its alt (../page.tsx, `creatorCardImage`); this `alt` is only the fallback Next keeps for the file.
 */
export const size = OG_SIZE;
export const contentType = "image/jpeg";
export const alt = "Linkyo";
// Drawn on the first request, then kept like the page (page.tsx): a minute, and dropped with it at once where the page is
// (features/creator/revalidate.ts). A card is a photo fetched and a picture drawn, for every service that shows a link.
export const revalidate = 60;
export function generateStaticParams(): { username: string }[] {
  return [];
}

export default async function Image({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const found = await loadPublicPage(username);
  // Answered, never thrown: Next keeps a thrown one for a year and without its address, so neither the minute nor a publish
  // brought the card back.
  if (!found) return new Response(null, { status: 404 });
  const theme = resolveCreatorTheme(found.theme, { rtlScript: found.page.profile.locale === "ar" });
  return ogCard({ page: cardPage(found), theme, address: pageAddress(username), kept: true });
}
