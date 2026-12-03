"use client";

import dynamic from "next/dynamic";

/*
 * The dashboard's drawings of the page's QR code on computers (ADR 0101). The encoder (`uqr`), `qrModules` and the
 * box's view come in their own chunk (desktop-qr-inner.tsx), loaded when Settings › Sichtbarkeit's preview or "View my
 * page"'s box first renders, so no first load carries them (ADR 0008 §4, spec §11). This file is the only way in:
 * nothing else imports desktop-qr-inner.tsx (desktop-qr-imports.test.ts). Drawn in the browser only (`ssr: false`):
 * the code holds the address the dashboard runs at (`dashboardOrigin`).
 */

/**
 * Settings › Sichtbarkeit's preview of the box, in the page's look and language. While its chunk loads, a square the
 * size of the code in the page's second surface (no animation). Its parent sets the page's theme (`themeStyle`), so
 * the square's colour resolves.
 */
export const DesktopQrPreview = dynamic(() => import("./desktop-qr-inner").then((module) => module.DesktopQrPreviewInner), {
  ssr: false,
  loading: () => <div className="size-32 bg-creator-surface-2" />,
});

/**
 * "View my page"'s box (spec §3.3), placed as on the public page. Nothing while its chunk loads: the box is hidden on
 * phones and tablets, and beside the page or at its end it takes no room before it is drawn.
 */
export const OwnerDesktopQr = dynamic(() => import("./desktop-qr-inner").then((module) => module.OwnerDesktopQrInner), { ssr: false });

/** The origin the dashboard runs at, for the codes it draws: empty on the server, which never draws them (`ssr: false`). */
export const dashboardOrigin = (): string => (typeof window === "undefined" ? "" : window.location.origin);
