import { hasImage, type Profile } from "@linkyo/blocks";
import { tokens } from "@linkyo/tokens";
import type { ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import { cn, Icon } from "@linkyo/ui";
import { Hash, Languages, Mail, MapPin, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Name } from "@/features/directions/poster/hero";
import { pageSide, pressable } from "@/features/directions/poster/styles";
import { MediaImage, Monogram } from "@/features/directions/shared/creator-kit";
import { ltrIslands } from "@/features/directions/shared/ltr-islands";
import { deskSizes } from "@/features/directions/shared/platforms";

import { kitDate, languageList, type KitLocale } from "./format";
import { Headline } from "./headline";
import { PrintButton } from "./print-button";
import type { CoverView } from "./view";

const px = (n: number): string => `${String(n)}px`;

/** The kit's primary button: the page's accent, its own corners. */
export const kitPrimaryButton =
  "inline-flex min-h-control-xl items-center justify-center gap-2 rounded-creator-button bg-creator-accent px-6 text-body font-semibold text-creator-accent-fg";

/**
 * The kit's cover (ADR 0095), in reading order: the avatar beside the kicker ("Media kit · As of November 2026",
 * on paper with the kit's address), the name (the page's own `Name`, unchanged), the role, the introduction, one
 * line of facts, the availability chip, the page's headline numbers, and from layout.prose the two actions. From
 * layout.work the words take seven of the canvas's twelve columns and a 4:5 portrait the last four. Paper keeps
 * the avatar and the words, without the portrait and the buttons.
 */
export function KitCover({
  profile,
  theme,
  cover,
  locale,
  enquiry,
  printAddress,
  verifiedExample,
}: {
  profile: Profile;
  theme: ResolvedCreatorTheme;
  cover: CoverView;
  locale: KitLocale;
  enquiry: string | null;
  printAddress: string | undefined;
  verifiedExample: boolean;
}) {
  const t = useTranslations("mediaKit");
  const rtl = locale === "ar";
  const date = cover.asOf ? kitDate(cover.asOf, locale, "monthYear") : null;
  const portrait = hasImage(profile.hero) ? profile.hero : hasImage(profile.avatar) ? profile.avatar : null;
  // Each fact carries its own mark (a pin, a hash, the languages glyph) instead of a separator between facts: a
  // wrapped line then starts with a mark, never with a stray " · ". Topics keep their dots, each bound to the word
  // before it (a no-break space), so no line of them starts with one either.
  const facts: { key: string; label: string; icon: LucideIcon; body: ReactNode }[] = [];
  if (cover.facts.location) facts.push({ key: "location", label: t("facts.location"), icon: MapPin, body: <span dir="auto">{cover.facts.location}</span> });
  if (cover.facts.topics.length > 0) facts.push({ key: "topics", label: t("facts.topics"), icon: Hash, body: <span dir="auto">{cover.facts.topics.join("\u00A0· ")}</span> });
  if (cover.facts.languages.length > 0) facts.push({ key: "languages", label: t("facts.languages"), icon: Languages, body: languageList(cover.facts.languages, locale) });

  return (
    <header className="grid min-w-0 grid-cols-1 gap-8 @work:grid-cols-12 @work:gap-x-6">
      <div className="grid min-w-0 content-start gap-5 @prose:gap-6 @work:col-span-7 @work:self-end print:gap-3">
        <div className="flex min-w-0 items-center gap-4 print:gap-6">
          <span className="relative size-avatar-lg shrink-0 overflow-hidden rounded-full bg-creator-surface-2 @prose:size-avatar-xl @work:hidden print:size-avatar-lg">
            {hasImage(profile.avatar) ? <MediaImage src={profile.avatar.src} focal={profile.avatar.focal} alt="" sizes={px(tokens.size.avatarXl)} /> : <Monogram name={profile.displayName} className="text-h3" />}
          </span>
          <p className="min-w-0 text-caption font-semibold tracking-wide text-creator-fg-muted uppercase rtl:tracking-normal rtl:normal-case">
            {date ? t("kicker", { date }) : t("label")}
            {printAddress ? (
              <span className="hidden print:inline">
                {" · "}
                <bdi dir="ltr" className="normal-case">
                  {printAddress}
                </bdi>
              </span>
            ) : null}
          </p>
        </div>
        <div className="grid min-w-0 gap-3">
          {/* The page's own name, its markup unchanged; on paper one size, set by this wrapper. */}
          <div className="min-w-0 print:*:text-display-sm print:*:leading-tight">
            <Name profile={profile} isRtl={rtl} theme={theme} desk example={verifiedExample} />
          </div>
          {profile.tagline?.trim() ? (
            <p dir="auto" className={cn(pageSide, "text-small font-semibold tracking-wide text-balance uppercase rtl:tracking-normal rtl:normal-case")}>
              {ltrIslands(profile.tagline)}
            </p>
          ) : null}
        </div>
        {cover.intro.trim() ? (
          <p dir="auto" className={cn(pageSide, "max-w-prose text-body-lg text-pretty @work:text-h3 @work:leading-snug @work:font-regular print:text-body")}>
            {ltrIslands(cover.intro)}
          </p>
        ) : null}
        {facts.length > 0 ? (
          <ul className="flex flex-wrap items-start gap-x-5 gap-y-1 text-small text-creator-fg-muted">
            {facts.map((fact) => (
              <li key={fact.key} className="flex min-w-0 items-start gap-1">
                {/* The glyph sits on the first line's middle (the small text's line box), however the fact wraps. */}
                <span aria-hidden className="flex h-lh shrink-0 items-center">
                  <Icon icon={fact.icon} size="sm" />
                </span>
                <span className="min-w-0">
                  <span className="sr-only">{`${fact.label}: `}</span>
                  {fact.body}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {cover.status ? (
          <p className="inline-flex h-control-sm w-fit max-w-full items-center rounded-full bg-creator-spot px-3 text-small font-semibold text-creator-spot-fg print-exact">
            <span className="sr-only">{`${t("facts.availability")}: `}</span>
            <span dir="auto" className="truncate">
              {cover.status}
            </span>
          </p>
        ) : null}
        <Headline items={cover.headline} theme={theme} rtl={rtl} />
        {/* Phones have the enquiry in the bar and both actions in the contact panel: the cover stays the facts. */}
        <div className="hidden @prose:flex @prose:flex-row @prose:flex-wrap @prose:gap-3 print:hidden">
          {enquiry ? (
            <a href={enquiry} data-kit-enquiry="cover" className={cn(kitPrimaryButton, pressable)}>
              <Icon icon={Mail} size="sm" className="shrink-0" />
              {t("contact.write")}
            </a>
          ) : null}
          <PrintButton />
        </div>
      </div>
      {portrait ? (
        <div className="relative hidden aspect-portrait overflow-hidden rounded-creator-card bg-creator-surface-2 @work:col-span-4 @work:col-start-9 @work:block print:hidden">
          <MediaImage src={portrait.src} focal={portrait.focal} alt={portrait.alt} sizes={deskSizes.kitPortrait} />
        </div>
      ) : null}
    </header>
  );
}
