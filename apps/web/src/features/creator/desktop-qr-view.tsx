import type { Profile } from "@linkyo/blocks";
import type { ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import type { ReactElement } from "react";

import { themeStyle } from "@/features/creator/theme";
import type { QrModules } from "@/lib/qr";

import { DESKTOP_QR_FOOT, DESKTOP_QR_SHOWN, DESKTOP_QR_SIDE, DESKTOP_QR_TITLE_ID, type DesktopQrFit, type DesktopQrFoot } from "./desktop-qr";

/** The box's three words, in the page's language (`creator.desktopQr`); the label already holds the address. */
export interface DesktopQrWords {
  title: string;
  hint: string;
  label: string;
}

/**
 * The QR code of a creator page on computers (ADR 0101), as one card: the title, the code on white paper and the
 * hint. No directive, no hooks and no server-only import: the creator routes draw it on the server
 * (desktop-qr-box.tsx), the dashboard's previews in the browser.
 *
 * - `page`: the page's box, an `aside` named by its title, placed and shown by the fit's classes (`DESKTOP_QR_SHOWN`,
 *   the physical side from the page's language, and the band's foot on `work` and `full`).
 * - `preview`: the same card in a plain `div` for the dashboard's pane, always shown, with no id and no landmark (an
 *   `aside` inside the dashboard's `main` would not be a top-level landmark).
 *
 * The code is never mirrored (a mirrored code does not scan); its ink is a computed theme colour, never a literal.
 * Flat: a hairline border, no shadow, no underline, no transition.
 */
export function DesktopQrView({
  placement,
  fit,
  foot = "plain",
  locale,
  theme,
  ink,
  modules,
  words,
}: {
  placement: "page" | "preview";
  fit: DesktopQrFit;
  foot?: DesktopQrFoot | undefined;
  locale: Profile["locale"];
  theme: ResolvedCreatorTheme;
  ink: string;
  modules: QrModules;
  words: DesktopQrWords;
}): ReactElement {
  const dir = locale === "ar" ? "rtl" : "ltr";
  const page = placement === "page";
  const card = (
    // data-nosnippet: the box's fixed words stay out of search result snippets of indexable pages.
    <div data-nosnippet="" className="border-creator-line bg-creator-surface font-creator-body text-creator-fg rounded-creator-card mx-auto w-max border p-3 text-start">
      <p id={page ? DESKTOP_QR_TITLE_ID : undefined} className="text-small w-32 leading-snug font-semibold text-balance">
        {words.title}
      </p>
      <div className="rounded-xs mt-2 size-32 overflow-hidden bg-white forced-color-adjust-none">
        <svg className="block size-full" viewBox={`0 0 ${String(modules.size)} ${String(modules.size)}`} shapeRendering="crispEdges" role="img" aria-label={words.label} style={{ fill: ink }}>
          <path d={modules.path} />
        </svg>
      </div>
      <p className="text-caption text-creator-fg-muted mt-2 w-32 text-balance">{words.hint}</p>
    </div>
  );
  if (!page) {
    return (
      <div data-desktop-qr-preview="" lang={locale} dir={dir} style={themeStyle(theme)}>
        {card}
      </div>
    );
  }
  const classes = [DESKTOP_QR_SHOWN[fit], DESKTOP_QR_SIDE[fit][dir], fit === "column" ? "" : DESKTOP_QR_FOOT[foot]].filter(Boolean).join(" ");
  return (
    <aside aria-labelledby={DESKTOP_QR_TITLE_ID} data-desktop-qr={fit} lang={locale} dir={dir} style={themeStyle(theme)} className={classes}>
      {card}
    </aside>
  );
}
