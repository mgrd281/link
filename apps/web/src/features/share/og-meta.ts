/**
 * What a page's metadata says about its link preview card (`og-card.tsx` draws it), without the card's
 * drawing code, so a page's metadata can name the card cheaply. The card is a fixed 1200 × 630 canvas.
 */
export const OG_SIZE = { width: 1200, height: 630 } as const;

/** The card's longest line in its description: the card itself shows about two lines of it. */
const MAX_LINE = 140;

/**
 * The card's text alternative (og:image:alt and twitter:image:alt, audit item 42, ADR 0094): what the
 * card shows, "{name}, {line}", the line being the tagline, else the bio, as on the card (`ogCard`).
 * Arabic pages join with the Arabic comma. Without a line, the name alone; never "Linkyo".
 */
export function ogImageAlt(profile: { displayName: string; tagline?: string | undefined; bio?: string | undefined; locale: string }): string {
  const name = profile.displayName.trim();
  const full = (profile.tagline ?? profile.bio ?? "").trim().replace(/\s+/gu, " ");
  const line = full.length > MAX_LINE ? `${full.slice(0, MAX_LINE - 1).trimEnd()}…` : full;
  if (!line) return name;
  return `${name}${profile.locale === "ar" ? "، " : ", "}${line}`;
}

/**
 * A creator page's card as its metadata names it: the card's address (`/…/opengraph-image`, served by
 * the route's own opengraph-image.tsx), its size and type, and `ogImageAlt`. Naming it in the page's
 * metadata is the only way to give the card an alt per page: Next's `alt` export is one fixed text.
 */
export function creatorCardImage(url: string, profile: Parameters<typeof ogImageAlt>[0]) {
  return { url, ...OG_SIZE, type: "image/jpeg", alt: ogImageAlt(profile) };
}

/**
 * A project page's card as its metadata names it: the address of the project route's own `opengraph-image` under the
 * page's card key (ADR 0124: the main language's plain key, a translation's `<name>~<lang>`, never a visitor's ranking),
 * and the project's title as its alt.
 */
export function projectCardImage(url: string, alt: string) {
  return { url, ...OG_SIZE, type: "image/jpeg", alt };
}

/**
 * A media kit's card as its metadata names it (ADR 0095): the card's address (the kit route's own
 * `opengraph-image`), its size and type, and the alt the kit's words give it ("Elijah Buchan's media kit",
 * `mediaKit.meta.imageAlt`).
 */
export function kitCardImage(url: string, alt: string) {
  return { url, ...OG_SIZE, type: "image/jpeg", alt };
}
