"use client";

import type { Profile } from "@linkyo/blocks";
import { NextIntlClientProvider, useTimeZone, useTranslations } from "next-intl";
import { createContext, useContext, type ReactNode } from "react";

import type { KitSectionKey } from "@/features/media-kit/view";

import type { KitMessages } from "./kit-messages";

/*
 * The kit speaks the page's language in the dashboard (ADR 0095). These parts carry its words there; they read no
 * dashboard state, so the preview's test renders them as they are.
 */

/** The kit's words in every language, from the route (`kitMessages`), for the screen's parts that speak the page's language. */
export const KitMessagesContext = createContext<KitMessages | null>(null);

export function useKitMessages(): KitMessages {
  const messages = useContext(KitMessagesContext);
  if (!messages) throw new Error("the media kit's words are missing (KitMessagesContext)");
  return messages;
}

export type PageWords = ReturnType<typeof useTranslations<"mediaKit">>;

function Words({ children }: { children: (words: PageWords) => ReactNode }) {
  const words = useTranslations("mediaKit");
  return children(words);
}

/**
 * The kit's own words in the page's language, for the editor's lines that quote the kit (the enquiry's subject, the
 * footer link's words): `children` gets them and returns what to draw. Only strings should leave it: what it draws
 * stands under the page's language (a dashboard link inside would take the page's language too).
 */
export function PageWordsOf({ locale, children }: { locale: Profile["locale"]; children: (words: PageWords) => ReactNode }) {
  return (
    <KitWords locale={locale}>
      <Words>{children}</Words>
    </KitWords>
  );
}

/**
 * The page's words inside a sentence of the dashboard's (a message's `<page>` tag, through `t.rich`): marked with the
 * page's language, so a screen reader reads them in its voice (WCAG 3.1.2), and with its direction, which also keeps
 * them apart from the sentence around them ("ملف إعلامي" in a German line, "ab 1.200 €" in an Arabic one).
 */
export const pagePart =
  (locale: Profile["locale"]) =>
  (chunks: ReactNode): ReactNode => (
    <span lang={locale} dir={locale === "ar" ? "rtl" : "ltr"}>
      {chunks}
    </span>
  );

/**
 * The kit speaks the page's language, not the dashboard's: a German dashboard previews an Arabic page's kit in
 * Arabic. Its words come from the route in every language; the dashboard's time zone stays.
 */
export function KitWords({ locale, children }: { locale: Profile["locale"]; children: ReactNode }) {
  const messages = useKitMessages();
  const timeZone = useTimeZone();
  return (
    <NextIntlClientProvider locale={locale} messages={messages[locale]} {...(timeZone ? { timeZone } : {})}>
      {children}
    </NextIntlClientProvider>
  );
}

/**
 * A part of the kit the preview should show: the one being edited (a section by its key, the contact panel), or
 * the cover at the top (`null`: the introduction). A new object asks again.
 */
export interface KitFocus {
  section: KitSectionKey | "contact" | null;
}

/** The heading id the kit's renderer gives a part in the dashboard (`kitHeadingId(key, true)`, kept equal by a test). */
export const previewHeadingId = (section: NonNullable<KitFocus["section"]>): string => `mkp-${section}-title`;
