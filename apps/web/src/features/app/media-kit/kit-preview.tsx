"use client";

import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef, type ReactNode } from "react";

import { themeStyle } from "@/features/creator/theme";
import { pageUrl } from "@/lib/page-url";

import { PhoneFrame, PreviewButton, PreviewColumn } from "../preview";
import { useSite } from "../site-context";

import { KitWords, PageWordsOf, previewHeadingId, type KitFocus, type PageWords } from "./kit-words";

export { KitMessagesContext, KitWords, type KitFocus } from "./kit-words";

// The kit's renderer comes in its own chunk, loaded when a preview first shows: the dashboard's first load does
// not carry it (ADR 0008, the page preview's precedent).
const MediaKitPage = dynamic(() => import("@/features/media-kit/page").then((module) => module.MediaKitPage));

/** Where the owner's full view of the kit lives: outside the shell, exactly as brands see it. */
export const OWNER_KIT_HREF = "/app/preview/media-kit";

/** The kit's own words in the page's language (`PageWordsOf`), for the page this dashboard edits. */
export function PageWords({ children }: { children: (words: PageWords) => ReactNode }) {
  const { doc } = useSite();
  return <PageWordsOf locale={doc.profile.locale}>{children}</PageWordsOf>;
}

/**
 * The owner's kit at phone width, as the dashboard shows it (`mode="owner"`: every part, empty ones as dashed
 * placeholders), with the sheet's draft in it while one is open (`previewPage`). It is a picture, not a second
 * page: inert, so no link leaves the dashboard and no heading joins its outline; the frame scrolls, with the
 * keyboard too. `focus` brings the part being edited into view. Its region has a name of its own, apart from the
 * column's or the dialog's around it. With `hint` (only where an "Open" link sits next to it), screen readers are told
 * the frame is view only and "Open" shows the full view.
 */
export function KitPhone({ className, hint = false, frame, focus }: { className?: string | undefined; hint?: boolean; frame?: "bezel" | "hairline"; focus?: KitFocus | undefined }) {
  const t = useTranslations("app");
  const { previewPage, doc, site, account } = useSite();
  const locale = previewPage.profile.locale;
  const theme = useMemo(() => resolveCreatorTheme(doc.theme, { rtlScript: locale === "ar" }), [doc.theme, locale]);
  const scroller = useRef<HTMLDivElement>(null);
  const hintId = useId();
  useEffect(() => {
    const box = scroller.current;
    if (!box || !focus) return;
    const heading = focus.section ? box.querySelector<HTMLElement>(`#${previewHeadingId(focus.section)}`) : null;
    // A part the kit does not draw (testimonials not chosen yet): the kit stays where it is.
    if (focus.section && !heading) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // The part a little below the kit's own bar (64 px), or the top.
    const top = heading ? heading.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - box.clientHeight / 4 : 0;
    box.scrollTo({ top: Math.max(0, top), behavior: reduced ? "auto" : "smooth" });
  }, [focus]);
  return (
    <PhoneFrame className={className} {...(frame ? { frame } : {})}>
      <div
        ref={scroller}
        data-kit-preview
        style={themeStyle(theme)}
        className="absolute inset-0 overflow-y-auto overscroll-contain bg-creator-bg"
        tabIndex={0}
        role="region"
        aria-label={t("mediaKit.preview.owner")}
        aria-describedby={hint ? hintId : undefined}
      >
        <div inert className="grid min-h-full">
          <KitWords locale={locale}>
            <MediaKitPage page={previewPage} theme={theme} mode="owner" base={pageUrl(account.username)} updatedAt={site.updatedAt} inDashboard />
          </KitWords>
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

/** Wide screens: the kit beside the editor, live, with "Open" leading to the owner's full view. */
export function KitPreviewAside({ focus }: { focus?: KitFocus | undefined }) {
  const t = useTranslations("app.mediaKit.preview");
  return (
    <PreviewColumn label={t("label")} openHref={OWNER_KIT_HREF}>
      {/* The dark bezel of every preview column (the page's on Page, Design and Visibility): one look for both. */}
      <KitPhone hint focus={focus} className="min-h-0 flex-1 max-w-preview-compact xl:max-w-preview" />
    </PreviewColumn>
  );
}

/** Smaller screens: the toolbar's preview button shows the kit full height. */
export function KitPreviewButton({ className }: { className?: string | undefined }) {
  const t = useTranslations("app.mediaKit.preview");
  return (
    <PreviewButton className={className} title={t("label")}>
      <KitPhone className="min-h-0 flex-1" />
    </PreviewButton>
  );
}
