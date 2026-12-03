"use client";

import type { Profile } from "@linkyo/blocks";
import type { CreatorThemeConfig, ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import { NextIntlClientProvider, useTimeZone, useTranslations } from "next-intl";
import { useMemo, type ReactNode } from "react";

import { desktopQrAddress } from "@/features/creator/desktop-qr";
import { DesktopQrView } from "@/features/creator/desktop-qr-view";
import { qrInk, qrModules, type QrModules } from "@/lib/qr";

import type { DesktopQrMessages } from "./desktop-qr-messages";

/*
 * The dashboard's drawings of the page's QR code on computers (ADR 0101). This module carries the encoder (`uqr`
 * through lib/qr.ts) and the box's view, so it is reached only through `next/dynamic` (`ssr: false`) from
 * desktop-qr-lazy.tsx: the dashboard loads it when a preview first renders, never in a first load. Its words speak
 * the page's language, not the dashboard's (`qrMessages` from the route, in every language).
 */

/**
 * The page's words around a part of the box: a provider of the page's language inside the dashboard's, with the
 * dashboard's time zone kept (as the media kit's `KitWords`). A German dashboard draws an Arabic page's box in Arabic.
 */
function PageWords({ locale, messages, children }: { locale: Profile["locale"]; messages: DesktopQrMessages; children: ReactNode }) {
  const timeZone = useTimeZone();
  return (
    <NextIntlClientProvider locale={locale} messages={messages[locale]} {...(timeZone ? { timeZone } : {})}>
      {children}
    </NextIntlClientProvider>
  );
}

/** The code's modules and the address its label reads, or null for a value no code can hold (never a page address). */
function encoded(value: string): { modules: QrModules; address: string } | null {
  try {
    return { modules: qrModules(value), address: desktopQrAddress(value) };
  } catch {
    return null;
  }
}

/** The card as the page draws it, under the page's words (`creator.desktopQr`). */
function PreviewCard({ value, config, theme, locale }: { value: string; config: CreatorThemeConfig; theme: ResolvedCreatorTheme; locale: Profile["locale"] }) {
  const t = useTranslations("creator.desktopQr");
  const code = useMemo(() => encoded(value), [value]);
  const ink = useMemo(() => qrInk(config), [config]);
  if (!code) return null;
  return (
    <DesktopQrView
      placement="preview"
      fit="column"
      locale={locale}
      theme={theme}
      ink={ink}
      modules={code.modules}
      words={{ title: t("title"), hint: t("hint"), label: t("label", { address: code.address }) }}
    />
  );
}

/**
 * Settings › Sichtbarkeit's preview of the box (spec §3.1): the card alone, always shown (`placement="preview"`: a
 * plain `div`, no landmark, no id), in the page's look (`config` for the ink, `theme` for its colours) and language
 * (`pageLocale`, which also gives its `lang` and `dir`). `value` is what the code holds (`previewQrValue`).
 */
export function DesktopQrPreviewInner({
  value,
  config,
  theme,
  pageLocale,
  qrMessages,
}: {
  value: string;
  config: CreatorThemeConfig;
  theme: ResolvedCreatorTheme;
  pageLocale: Profile["locale"];
  qrMessages: DesktopQrMessages;
}) {
  return (
    <PageWords locale={pageLocale} messages={qrMessages}>
      <PreviewCard value={value} config={config} theme={theme} locale={pageLocale} />
    </PageWords>
  );
}
