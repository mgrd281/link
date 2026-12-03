import "server-only";

import type { Page } from "@linkyo/blocks";
import { isKitOn } from "@linkyo/blocks/media-kit";
import { MEDIA_KIT_SEGMENT } from "@linkyo/blocks/rules";
import { getTranslations } from "next-intl/server";

import type { CreatorFooterLink } from "@/features/directions/shared/footer-links";

/**
 * The way into a creator's media kit from their page (ADR 0095): "Media kit for brands" in the page's footer, on the
 * page itself and on its project pages. Only while the kit is public (switched on, the page not paused) and its owner
 * keeps the link (`footerLink`, absent: kept). A switched-off or hidden kit never reaches this far: `public_page()`
 * and `toPublicPage` leave it out, so a page shows no way to a kit that would answer "not found".
 *
 * Server only, and its words are drawn on the server: the footer is server HTML, so the main page gains no script and
 * no message (ADR 0008). `base` is where the page lives ("/mila", "/en/p/mila"); `locale` the page's language.
 */
export async function kitFooterLink({ page, base, locale }: { page: Page; base: string; locale: string }): Promise<CreatorFooterLink | undefined> {
  const { profile } = page;
  if (!isKitOn(profile) || profile.mediaKit?.footerLink === false) return undefined;
  const t = await getTranslations({ locale, namespace: "mediaKit" });
  return { href: `${base}/${MEDIA_KIT_SEGMENT}`, label: t("footerLink") };
}
