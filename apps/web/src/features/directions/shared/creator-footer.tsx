import { cn, Icon, LogoSymbol } from "@linkyo/ui";
import { FileUser } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { creatorFooterLinks, type CreatorFooterLinks } from "./footer-links";
import { PrivacySettingsLink } from "./privacy";

export type { CreatorFooterLinks };

/**
 * Sticky-free footer: subtle "Made with Linkyo" (removable in Pro) + legal links (DSA "Report"). Pages
 * with embedded players also link to the privacy settings (there are no tracking cookies to manage).
 * Every link is a real destination (./footer-links.ts, ADR 0094): the routes pass the page's own (its
 * address for the report form, the sign-up "Made with Linkyo" starts); without them (the dashboard's
 * previews, the samples) the footer leads to the same pages on the origin it is served from.
 * A page whose media kit is public leads to it first, above "Made with Linkyo" (`links.kit`, ADR 0095):
 * its words arrive with the link, drawn on the server, so no kit message reaches a client bundle. A page in several
 * languages names them above the legal links (`links.languages`, ADR 0124), the same way.
 * `tone="inverse"` (Laufbahn's closing Kontakt band, ADR 0069 round 6): on ink, the words in the
 * secondary white, white under the pointer, and the white focus ring.
 *
 * A module of its own, apart from ./creator-kit.tsx: Laufbahn's client parts read that module (its pictures and
 * glyphs), and whatever it holds rides along in their script; the footer is drawn on the server (ADR 0008, 0095).
 */
export function CreatorFooter({
  className,
  credit = true,
  privacy = false,
  trademarks = false,
  links,
  tone = "default",
}: {
  className?: string | undefined;
  credit?: boolean;
  privacy?: boolean;
  /** The page shows the official App Store and Google Play badges: credit the marks, as Apple and Google ask. */
  trademarks?: boolean;
  /** The page's own destinations (creatorFooterLinks). Without them: the same pages on this origin, in the page's language. */
  links?: CreatorFooterLinks | undefined;
  tone?: "default" | "inverse";
}) {
  const t = useTranslations("creator");
  const locale = useLocale();
  const inverse = tone === "inverse";
  const to = links ?? creatorFooterLinks({ locale });
  const targets = (["imprint", "privacy", "report"] as const).flatMap((key) => {
    const href = to[key];
    return href ? [{ key, href }] : [];
  });
  const link = inverse
    ? "min-h-touch-target hover:text-white focus-visible:focus-ring-inverse inline-flex items-center rounded-xs px-2 transition-colors duration-micro motion-reduce:transition-none"
    : "min-h-touch-target hover:text-creator-fg focus-visible:focus-ring inline-flex items-center rounded-xs px-2";
  // data-credit: the iPhone app hides it in the dashboard's previews (app mode, globals.css).
  const creditLink = credit ? (
    <a
      data-credit
      href={to.credit}
      className={
        inverse
          ? "h-control-sm border-hover-inverse duration-micro hover:bg-hover-inverse focus-visible:focus-ring-inverse inline-flex items-center gap-2 rounded-full border px-3 font-medium text-white transition-colors"
          : "h-control-sm border-creator-line text-creator-fg duration-micro hover:border-creator-line-strong focus-visible:focus-ring inline-flex items-center gap-2 rounded-full border px-3 font-medium transition-colors"
      }
    >
      <LogoSymbol tone="mono" className="size-icon-sm" />
      {t("madeWith")}
    </a>
  ) : null;
  const legal = (
    <nav aria-label={t("menu")} className="flex flex-wrap justify-center gap-x-1">
      {targets.map(({ key, href }) => (
        <a key={key} href={href} className={link}>
          {t(key)}
        </a>
      ))}
      {privacy ? <PrivacySettingsLink className={link} /> : null}
    </nav>
  );
  return (
    <footer
      className={cn(
        inverse ? "text-caption lb-ink-muted grid justify-items-center gap-4 pt-12 pb-10" : "text-caption text-creator-fg-muted grid justify-items-center gap-4 pt-12 pb-10",
        className,
      )}
    >
      {/* The kit's link shares the credit's slot, so a footer without one keeps its place in React's tree (and the
          ids inside it, such as the logo's mask): pages without a kit render exactly as before. */}
      {to.kit ? (
        <>
          <a
            data-kit-link
            href={to.kit.href}
            className={
              inverse
                ? cn(link, "gap-2 text-small font-semibold")
                : "min-h-touch-target text-small text-creator-accent-text duration-micro hover:text-creator-fg focus-visible:focus-ring inline-flex items-center gap-2 rounded-xs px-2 font-semibold transition-colors motion-reduce:transition-none"
            }
          >
            <Icon icon={FileUser} size="sm" className="shrink-0" />
            {to.kit.label}
          </a>
          {creditLink}
        </>
      ) : (
        creditLink
      )}
      {/* The page's languages (ADR 0124): plain links, each in its own language, the one shown marked by weight and
          aria-current. Only on a page with a second language; their words come with the links (server HTML). They share
          the legal links' slot, as the kit shares the credit's: a page in one language renders exactly as before. */}
      {to.languages ? (
        <>
          <nav aria-label={to.languages.label} data-languages="" className="flex flex-wrap justify-center gap-x-1">
            {to.languages.items.map((item) => (
              <a
                key={item.language}
                href={item.href}
                lang={item.language}
                hrefLang={item.language}
                dir={item.language === "ar" ? "rtl" : "ltr"}
                aria-current={item.current}
                className={cn(link, "text-small", item.current ? (inverse ? "font-semibold text-white" : "text-creator-fg font-semibold") : undefined)}
              >
                {item.name}
              </a>
            ))}
          </nav>
          {legal}
        </>
      ) : (
        legal
      )}
      {trademarks ? <p className="max-w-prose text-center text-pretty">{t("trademarks")}</p> : null}
    </footer>
  );
}
