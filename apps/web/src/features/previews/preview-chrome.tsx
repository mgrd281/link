import type { ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import { cn, Icon, LogoGlyph } from "@linkyo/ui";
import { CalendarDays, Check, Eye, Globe, Info, Languages } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { isPreviewFlow, previewFlowHref } from "@/features/bookings/previews";
import { LinkyoDock } from "@/features/directions/shared/dock";
import { bookingsEnabled } from "@/lib/flags";
import { localePath } from "@/lib/locale-path";

import { labelInFlow } from "./label-flow";
import type { Preview } from "./registry";

/** Each language in its own name, so people find theirs whatever the page is in. */
const LANGUAGE_NAMES: Record<string, string> = { de: "Deutsch", en: "English", ar: "العربية" };

/**
 * The label's round buttons (language, more): 24 px to the eye, so the label stays a small line over the photo.
 * An invisible extension makes each a 44 px target on a touch screen (10 px on every side), and 32 px with a
 * mouse (4 px), so the target is never smaller than the old 32 px button.
 */
const pillButton =
  "relative size-icon-lg text-fg-secondary hover:bg-hover hover:text-fg focus-visible:focus-ring grid place-items-center rounded-full before:absolute before:inset-[calc((var(--spacing-icon-lg)_-_var(--spacing-control-sm))_/_2)] pointer-coarse:before:inset-[calc((var(--spacing-icon-lg)_-_var(--spacing-touch-target))_/_2)]";

/** What an example page is an example of: its gallery category, or else its kind of page. */
export async function sampleLabel(locale: string, sample: { kind: string; category?: string | undefined }): Promise<string> {
  if (sample.category && sample.kind !== "journalist") return (await getTranslations({ locale, namespace: "examples.categories" }))(sample.category);
  return (await getTranslations({ locale, namespace: "app.welcome.kinds" }))(`${sample.kind}.label`);
}

export interface PreviewChrome {
  /** The label laid over the top of a classic hero (the renderer places it). */
  overlay: ReactNode;
  /**
   * The label in the page's flow, above the page, for the portfolio heroes (`labelInFlow`): laid over
   * them it would cover the round avatar, the plate's corner or the name. Null otherwise.
   */
  above: ReactNode;
  /** The label for a project page, which places it in its flow right under its bar. */
  badge: ReactNode;
  /** Linkyo's bar at the bottom, with the way to an own page. */
  dock: ReactNode;
}

/**
 * Linkyo's own chrome on a prepared, concept or example page and on its project pages: the label
 * ("Example · Photography") with its language menu and its info popover, and the dock. Linkyo's
 * look (dark, Geist, Linkyo Teal), clearly apart from the creator's design. An example page with
 * projects says in its popover whose photographs it shows (a portfolio presents pictures as work).
 */
export async function previewChrome({
  preview,
  page,
  slug,
  locale,
  theme,
  compact = false,
  path = "",
}: {
  preview: Preview;
  page: { profile: { displayName: string; verified?: boolean | undefined }; blocks: readonly { type: string }[] };
  slug: string;
  locale: string;
  theme: ResolvedCreatorTheme;
  /** What follows "/p/<slug>" in the language menu's links (a project page's "/<project>"). */
  path?: string | undefined;
  /** A studio masthead already names the business. Keep the full label inside the info popover. */
  compact?: boolean;
}): Promise<PreviewChrome> {
  // The person's own page (an application page sent to an employer): no Linkyo label, no Linkyo bar.
  if (preview.bare) return { overlay: undefined, above: null, badge: null, dock: null };
  const t = await getTranslations({ locale, namespace: "preview" });
  const name = preview.name[locale as "de" | "en" | "ar"] ?? page.profile.displayName;
  const sample = preview.sample;
  const kind = sample ? await sampleLabel(locale, sample) : "";
  const concept = preview.concept;
  const label = sample ? t("sampleBadge", { kind }) : concept ? t("conceptBadge", { name }) : t("badge", { name });
  const portfolio = page.blocks.some((block) => block.type === "project");
  const notes = sample
    ? [t("sampleNote", { name, kind }), ...(portfolio && sample.credit ? [t(sample.drawings ? "samplePicturesDrawn" : "samplePictures"), t("photoCredit", { credit: sample.credit })] : [])]
    : concept
      ? [t("conceptNote", { name }), concept.credit ? t("photoCredit", { credit: concept.credit }) : null].filter(Boolean)
      : [preview.fromOwner ? t("ownNote", { name }) : t("note"), page.profile.verified ? t("verifiedNote", { name }) : null, page.blocks.some((block) => block.type === "live") ? t("liveNote") : null].filter(Boolean);
  // Pages that exist in several languages get a language menu next to the label.
  const languages = Object.keys(preview.pages);
  const claim = concept ? "/signup" : sample ? `/signup?kind=${sample.kind}${sample.look ? `&look=${sample.look}` : ""}` : `/signup?name=${preview.username}${preview.invite ? `&invite=${slug}` : ""}`;

  const badge = (
    // Linkyo's own chrome (not the creator's theme): dark, Geist, Linkyo Teal.
    <aside data-theme="dark" data-preview-badge aria-label={t("label")} className="border-line bg-surface text-caption text-fg flex items-center gap-2 rounded-full border py-0.5 ps-0.5 pe-1 font-sans">
      {compact ? null : (
        <>
          <span className="size-icon-lg bg-primary text-primary-fg grid place-items-center rounded-full">
            <LogoGlyph className="size-icon-xs" />
          </span>
          <span className="font-semibold">{label}</span>
        </>
      )}
      {languages.length > 1 ? (
        <>
          <button
            type="button"
            popoverTarget="preview-language"
            aria-label={compact ? `${t("languageMenu")} · ${locale.toUpperCase()}` : t("languageMenu")}
            className={pillButton}
          >
            <Icon icon={compact ? Globe : Languages} size="sm" />
            {compact ? <span>{locale.toUpperCase()}</span> : null}
          </button>
          <div
            id="preview-language"
            popover="auto"
            className="border-line bg-surface-elevated text-small text-fg backdrop:bg-scrim inset-x-4 top-16 bottom-auto m-0 mx-auto w-auto max-w-preview rounded-xl border p-2 text-start font-sans"
          >
            <p className="text-caption text-fg-secondary px-3 py-2 font-semibold">{t("language")}</p>
            <ul className="grid gap-1">
              {languages.map((language) => (
                <li key={language}>
                  {/* A plain link (the same address the router's link renders): the page carries no router link code for it (ADR 0008). */}
                  <a
                    href={localePath(`/p/${slug}${path}`, language)}
                    hrefLang={language}
                    lang={language}
                    aria-current={language === locale ? "page" : undefined}
                    className="h-control-md hover:bg-hover focus-visible:focus-ring aria-[current=page]:text-link flex items-center justify-between gap-3 rounded-md px-3 font-medium"
                  >
                    {LANGUAGE_NAMES[language] ?? language}
                    {language === locale ? <Icon icon={Check} size="sm" /> : null}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : null}
      {/* After the language button the two sit 12 px apart on a touch screen (8 otherwise), so that their 6 px extensions meet without overlapping. */}
      <button type="button" popoverTarget="preview-info" aria-label={t("more")} className={cn(pillButton, languages.length > 1 && "pointer-coarse:ms-3")}>
        {compact ? <span>{t("previewBadge")}</span> : null}
        <Icon icon={Info} size="sm" />
      </button>
      <div
        id="preview-info"
        popover="auto"
        className="max-w-preview border-line bg-surface-elevated text-small text-fg backdrop:bg-scrim inset-x-4 top-16 bottom-auto m-0 mx-auto w-auto rounded-xl border p-4 text-start font-sans"
      >
        <p className="flex items-center gap-2 font-semibold">
          <Icon icon={Eye} size="sm" className="text-link" />
          {label}
        </p>
        <p className="text-fg-secondary mt-2">{notes.join(" ")}</p>
        {/* A real business's booking preview (features/bookings/previews.ts): reached from Linkyo's note alone, so
            every booking link among his own blocks still leads to his booking site. Only while bookings are on. */}
        {bookingsEnabled && isPreviewFlow(slug) ? (
          <a
            href={previewFlowHref(slug, locale)}
            data-preview-booking=""
            className="text-link hover:text-fg focus-visible:focus-ring duration-micro mt-2 inline-flex min-h-touch-target items-center gap-2 rounded-md font-semibold transition-colors motion-reduce:transition-none"
          >
            <Icon icon={CalendarDays} size="sm" />
            {t("bookingPreview")}
          </a>
        ) : null}
      </div>
    </aside>
  );

  const dock = preview.noClaim ? null : (
    <LinkyoDock
      title={sample || concept ? t("sampleDockTitle") : t("dockTitle")}
      cta={sample || concept ? t("sampleDockCta") : t("dockCta")}
      href={claim}
      closeLabel={t("dockClose")}
    />
  );

  const inFlow = labelInFlow(theme.layout.hero);
  return {
    overlay: inFlow ? undefined : badge,
    above: inFlow ? (
      <div dir={locale === "ar" ? "rtl" : "ltr"} className="flex justify-center px-4 pt-3">
        {badge}
      </div>
    ) : null,
    badge,
    dock,
  };
}
