import { creatorFooterLinks, type CreatorFooterLink, type CreatorFooterLinks, type CreatorLanguageLinks } from "@/features/directions/shared/footer-links";
import { findLook } from "@/features/examples/looks";
import { siteUrl } from "@/lib/site-url";

import type { Preview } from "./registry";

/**
 * What "Made with Linkyo" under a prepared, concept or example page starts (audit item 43, ADR 0094):
 * the page's kind (an example's own, else the gallery's for that page: Elijah Buchan's is "store") and,
 * only when the gallery knows the page's look (features/examples/looks.ts, `findLook`), that look. A
 * template id such as "atelier" is no look. Server only: looks.ts carries every gallery look.
 */
export function previewCredit(slug: string, preview: Pick<Preview, "sample">): { kind?: string; look?: string } {
  const look = preview.sample?.look ?? slug;
  const known = findLook(look);
  const kind = preview.sample?.kind ?? known?.kind;
  return { ...(kind ? { kind } : {}), ...(known ? { look } : {}) };
}

/**
 * The footer of a page under `/<locale>/p/<slug>` (audit item 44): the same real destinations as a
 * creator's own page at /u (app/u/[username]/page.tsx), on Linkyo's own site, with this page's address
 * (`path`: a project page's "/<project>") for the report form. No imprint: a prepared page has none
 * until its creator gives their legal details at the handover. `kit`: the page's media kit, as
 * `kitFooterLink` found it (never on a concept page, which has no kit). `languages`: the switcher of an example in
 * several languages (ADR 0124).
 */
export function previewFooterLinks({
  slug,
  preview,
  locale,
  path = "",
  kit,
  languages,
}: {
  slug: string;
  preview: Pick<Preview, "sample">;
  locale: string;
  path?: string | undefined;
  kit?: CreatorFooterLink | undefined;
  languages?: CreatorLanguageLinks | undefined;
}): CreatorFooterLinks {
  const site = siteUrl().origin;
  return creatorFooterLinks({ site, locale, address: `${site}/${locale}/p/${slug}${path}`, from: slug, ...previewCredit(slug, preview), kit, languages });
}
