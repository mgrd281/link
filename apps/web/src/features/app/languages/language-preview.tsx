"use client";

import { LANGUAGE_NAMES, shownPage, type PageLanguage } from "@linkyo/blocks/translations";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { Segmented } from "@linkyo/ui";
import dynamic from "next/dynamic";
import { NextIntlClientProvider, useTimeZone, useTranslations, type AbstractIntlMessages } from "next-intl";
import { useId, useMemo } from "react";

import { themeStyle } from "@/features/creator/theme";
import type { Locale } from "@/i18n/routing";

import { PhoneFrame } from "../phone-frame";
import { PreviewButton, PreviewColumn } from "../preview";
import { useSite } from "../site-context";

// The creator page's renderer comes in its own chunk, loaded when the preview first shows (ADR 0008).
const PosterRenderer = dynamic(() => import("@/features/directions/poster/renderer").then((module) => module.PosterRenderer));

/** The words the page's renderer reads, in every language, from the route: the preview speaks the shown language. */
export type CreatorMessages = Readonly<Record<Locale, AbstractIntlMessages>>;

/**
 * The page in one of its languages (ADR 0124), as visitors see it at that language's address: the translated texts,
 * the rest in the main language, and the page's own words (buttons, dates, the footer) and direction in the shown
 * language. The page inside is inert, as every preview of the dashboard is.
 */
function LanguagePhone({ language, messages, className, hint = false }: { language: PageLanguage; messages: CreatorMessages; className?: string; hint?: boolean }) {
  const t = useTranslations("app");
  const { previewPage, doc } = useSite();
  const timeZone = useTimeZone();
  const page = useMemo(() => shownPage(previewPage, language), [previewPage, language]);
  const locale = page.profile.locale;
  const theme = useMemo(() => resolveCreatorTheme(doc.theme, { rtlScript: locale === "ar" }), [doc.theme, locale]);
  const hintId = useId();
  return (
    <PhoneFrame className={className}>
      <div
        data-language-preview={locale}
        style={themeStyle(theme)}
        className="absolute inset-0 overflow-y-auto overscroll-contain bg-creator-bg"
        tabIndex={0}
        role="region"
        aria-label={t("languages.preview.region", { language: t(`languages.names.${language}`) })}
        aria-describedby={hint ? hintId : undefined}
      >
        <div inert className="grid min-h-full">
          <NextIntlClientProvider locale={locale} messages={messages[locale]} {...(timeZone ? { timeZone } : {})}>
            <PosterRenderer page={page} theme={theme} preview />
          </NextIntlClientProvider>
        </div>
      </div>
      {hint ? (
        <p id={hintId} className="sr-only">
          {t("preview.regionHint")}
        </p>
      ) : null}
    </PhoneFrame>
  );
}

/** Which language the preview shows: the main one or the one being translated (named in their own words). */
function LanguageChooser({ languages, value, onValue }: { languages: readonly PageLanguage[]; value: PageLanguage; onValue: (language: PageLanguage) => void }) {
  const t = useTranslations("app.languages");
  if (languages.length < 2) return null;
  return (
    <Segmented
      size="sm"
      label={t("preview.chooser")}
      value={value}
      onValueChange={onValue}
      options={languages.map((language) => ({ value: language, label: LANGUAGE_NAMES[language], ariaLabel: t(`names.${language}`) }))}
    />
  );
}

interface PreviewProps {
  languages: readonly PageLanguage[];
  shown: PageLanguage;
  onShown: (language: PageLanguage) => void;
  messages: CreatorMessages;
}

/** Wide screens: the page beside the texts, in the language chosen above it. */
export function LanguagePreviewAside({ languages, shown, onShown, messages }: PreviewProps) {
  const t = useTranslations("app.languages");
  const { previewHref } = useSite();
  return (
    <PreviewColumn label={t("preview.label")} openHref={previewHref}>
      <LanguageChooser languages={languages} value={shown} onValue={onShown} />
      <LanguagePhone hint language={shown} messages={messages} className="min-h-0 flex-1 max-w-preview-compact xl:max-w-preview" />
    </PreviewColumn>
  );
}

/** Smaller screens: the toolbar's preview button shows the page full height, with the same choice above it. */
export function LanguagePreviewButton({ className, ...props }: PreviewProps & { className?: string }) {
  const t = useTranslations("app.languages");
  return (
    <PreviewButton className={className} title={t("preview.label")}>
      <div className="mx-auto flex w-full max-w-preview justify-center">
        <LanguageChooser languages={props.languages} value={props.shown} onValue={props.onShown} />
      </div>
      <LanguagePhone language={props.shown} messages={props.messages} className="min-h-0 flex-1" />
    </PreviewButton>
  );
}
