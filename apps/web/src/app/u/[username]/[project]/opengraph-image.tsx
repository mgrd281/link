import { resolveCreatorTheme } from "@linkyo/tokens/creator";

import { loadPublicPage } from "@/features/creator/public-page";
import { findProject } from "@/features/directions/poster/project-page";
import { OG_SIZE, ogProjectCard } from "@/features/share/og-card";
import { pageAddress } from "@/lib/page-url";

/** The link preview of a project: its cover (or its result, or its title) in the page's own template. */
export const size = OG_SIZE;
export const contentType = "image/jpeg";
export const alt = "Linkyo";
// Kept like the page, as the page's own card is (../opengraph-image.tsx).
export const revalidate = 60;
export function generateStaticParams(): { username: string; project: string }[] {
  return [];
}

export default async function Image({ params }: { params: Promise<{ username: string; project: string }> }) {
  const { username, project: slug } = await params;
  const found = await loadPublicPage(username);
  const lookup = found ? findProject(found.page, slug) : null;
  // Answered, never thrown (../opengraph-image.tsx).
  if (!found || lookup?.kind !== "found") return new Response(null, { status: 404 });
  const theme = resolveCreatorTheme(found.theme, { rtlScript: found.page.profile.locale === "ar" });
  return ogProjectCard({ page: found.page, project: lookup.project, theme, address: `${pageAddress(username)}/${lookup.project.slug}`, kept: true });
}
