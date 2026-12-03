import type { Profile } from "@linkyo/blocks";
import type { DrawnLayout } from "@linkyo/tokens/creator";

import { canvasDesktop } from "@/features/directions/poster/desk";

/*
 * The QR code of a creator page on computers (ADR 0101): where the box stands and whether it shows. Pure on
 * purpose: no "use client" and no hooks, so the creator routes' server component (desktop-qr-box.tsx) and the
 * dashboard's previews read the same rules. Every class list is a whole literal, for the Tailwind scanner.
 */

/**
 * Where the box stands on a computer: beside the narrow column from lg (`column`), at the page's end below 2xl and
 * beside the wide canvas from 2xl (`work`), or at the page's end at every width (`full`).
 */
export type DesktopQrFit = "column" | "work" | "full";

/**
 * The fit of a page's box. A project page always uses the wide canvas (project-page.tsx), so it is a `work` page.
 * Signposts (Laufbahn: bleed hero and ink bands from edge to edge) and the full canvas (Leuchttisch: pictures up to
 * layout.wall) leave no free room beside the page at any common width. The wide canvas and the canvas desktop pilot
 * (ADR 0093, drawn only with a photo) take layout.work. Every other page is the narrow column.
 */
export function desktopQrFit(layout: DrawnLayout, facts: { photo: boolean; project: boolean }): DesktopQrFit {
  if (facts.project) return "work";
  if (layout.headings === "signpost" || layout.canvas === "full") return "full";
  if (layout.canvas === "wide" || (canvasDesktop(layout) && facts.photo)) return "work";
  return "column";
}

/** Whether the page shows its box on computers (Settings › Sichtbarkeit): on unless switched off. */
export function desktopQrShown(profile: Pick<Profile, "visibility">): boolean {
  return profile.visibility?.desktopQr !== false;
}

/**
 * The box's place and visibility per fit (spec §2.2). Display and visibility are separate properties and no print
 * variant touches `display`, so no two variants compete: `hidden` everywhere, `block` only on screens (`not-print:`)
 * from lg with a fine primary pointer (a mouse or trackpad; tablets and phones never). A fixed box steps aside on
 * windows 480 px tall or less (`short:invisible`); the in-flow band covers nothing, so it stays.
 */
export const DESKTOP_QR_SHOWN = {
  // Beside the narrow column from lg.
  column: "fixed top-24 layer-raised hidden not-print:lg:pointer-fine:block short:invisible",
  // At the page's end from lg; beside the wide canvas from 2xl.
  work: "hidden not-print:lg:pointer-fine:block bg-creator-bg px-creator-gutter pt-4 2xl:fixed 2xl:top-24 2xl:layer-raised 2xl:bg-transparent 2xl:p-0 2xl:short:invisible",
  // At the page's end from lg, never beside it.
  full: "hidden not-print:lg:pointer-fine:block bg-creator-bg px-creator-gutter pt-4",
} as const satisfies Record<DesktopQrFit, string>;

/**
 * The physical side of a fixed box, from the page's language: the inline end of the page (right in German and
 * English, left in Arabic). Physical rather than `end-6`, because in "View my page" the document's direction is the
 * dashboard's, not the page's.
 */
export const DESKTOP_QR_SIDE = {
  column: { ltr: "right-6", rtl: "left-6" },
  work: { ltr: "2xl:right-6", rtl: "2xl:left-6" },
  full: { ltr: "", rtl: "" },
} as const satisfies Record<DesktopQrFit, { ltr: string; rtl: string }>;

/**
 * The in-flow band's foot (`work` and `full` only; `2xl:p-0` clears it for the fixed `work` box): room for Linkyo's
 * dock on /p pages, as the renderer's footer keeps it (`dock`), else the page's usual end (`plain`).
 */
export const DESKTOP_QR_FOOT = { plain: "pb-16", dock: "pb-24" } as const;

export type DesktopQrFoot = keyof typeof DESKTOP_QR_FOOT;

/**
 * The box's title id. Underscores, which no project slug can hold (`PROJECT_SLUG`), so no project card
 * (`id={project.slug}`) can share it.
 */
export const DESKTOP_QR_TITLE_ID = "desktop_qr_title";

/**
 * What the box of an example page or a prepared preview under /p holds: its own address, with no `?src=qr` marker
 * (examples are never counted).
 */
export function exampleQrUrl(origin: string, locale: Profile["locale"], slug: string, project?: string): string {
  return `${origin}/${locale}/p/${slug}${project ? `/${project}` : ""}`;
}

/** The address as people read it in the code's label: host and path, no scheme, no query, no trailing slash. */
export function desktopQrAddress(url: string): string {
  const { host, pathname } = new URL(url);
  return `${host}${pathname}`.replace(/\/+$/, "");
}
