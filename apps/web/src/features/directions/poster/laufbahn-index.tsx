"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { bridgeAvailable } from "@/features/app-mode/bridge";

/*
 * Laufbahn's islands (programme phase L): the only code of a Laufbahn page that runs in the browser, loaded through
 * `./signposted-bar.tsx`. Like every creator page's island they take their class lists and icons from the server
 * (`classes`, `icons`), so they carry no class merging, no icon kit and no design tokens into the visitor's browser
 * (ADR 0008); `./laufbahn-bar.tsx` and `./laufbahn.tsx` join them.
 */

/** A section as the index lists it. */
export interface IndexEntry {
  anchor: string;
  title: string;
}

/** Where reading happens: a section is being read once its start has passed this share of the screen's height. */
const READING_LINE = 0.35;

/** Keys that scroll the page: after a jump, the visitor's own scrolling hands the mark back to the reading line. */
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

/**
 * The section being read (its index in `entries`), or null before the observer has looked (the
 * server's HTML claims no section): found by an IntersectionObserver on a thin band at a third of the
 * screen (no scroll handler), and the last one once the end of the content (`[data-lb-end]`) is on
 * screen. Above the first section: the first one (`top: "first"`, an index that always marks where
 * the reader is headed) or none (the app bar, which names a section only once it is being read).
 *
 * A jump names its section: after a link to a section (the contents sheet, the index, the hero's
 * "Anschreiben lesen"), the back button or an address with a section's hash, that section is the
 * current one until the visitor scrolls on their own (wheel, touch, a scroll key, the scroll bar). On
 * a tall screen a short section lands at the top with the next one already past the reading line;
 * the bar and the sheet still name the one the visitor chose. A jump made while the page was still
 * loading counts too, though the router's first history write took its hash (`landed` below).
 */
export function useCurrentSection(entries: readonly IndexEntry[], top: "first" | "none" = "first"): number | null {
  const [current, setCurrent] = useState<number | null>(null);
  useEffect(() => {
    const sections = entries.map((entry) => document.getElementById(entry.anchor)).filter((section): section is HTMLElement => section !== null);
    const end = document.querySelector("[data-lb-end]");
    if (sections.length === 0) return;
    let atEnd = false;
    // The section a jump landed on, until the visitor scrolls.
    let jumped: number | null = null;
    const decide = () => {
      if (jumped !== null) return;
      const line = window.innerHeight * READING_LINE;
      const passed = sections.findLastIndex((section) => section.getBoundingClientRect().top <= line);
      setCurrent(atEnd ? sections.length - 1 : passed >= 0 ? passed : top === "first" ? 0 : null);
    };
    const jumpTo = (hash: string) => {
      let id = hash.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch {
        // A malformed escape: the hash as written.
      }
      const index = hash.startsWith("#") ? sections.findIndex((section) => section.id === id) : -1;
      if (index < 0) return;
      jumped = index;
      setCurrent(index);
    };
    // Scrolling of the visitor's own: the reading line decides again, from the scroll it starts on.
    const again = () => decide();
    const scrolled = () => {
      if (jumped === null) return;
      jumped = null;
      window.addEventListener("scroll", again, { passive: true, once: true });
    };
    const keyed = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && (event.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName));
      if (SCROLL_KEYS.has(event.key) && !typing) scrolled();
    };
    // The scroll bar: a press on the page's root (nothing of the page is under the pointer).
    const pressed = (event: PointerEvent) => {
      if (event.target === document.documentElement) scrolled();
    };
    const followed = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href^='#']") : null;
      if (link && !event.defaultPrevented) jumpTo(link.getAttribute("href") ?? "");
    };
    const hashed = () => jumpTo(window.location.hash);
    // A link followed while the page was still loading (the router has made its first state from the address without a
    // hash, and has not yet written its first history entry) leaves the page where the jump put it, with the hash gone:
    // Next's first history write replaces the jump's entry with that address. The section whose top stands at the
    // document's scroll padding plus its own scroll margin (within a pixel) is the one jumped to: it is marked, and its
    // hash goes back into the address (a plain replaceState, which the router takes over as its own).
    const landed = () => {
      if (window.scrollY <= 0) return;
      const padding = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      const index = sections.findIndex((section) => Math.abs(section.getBoundingClientRect().top - padding - (parseFloat(getComputedStyle(section).scrollMarginTop) || 0)) <= 1);
      const section = sections[index];
      if (!section) return;
      jumped = index;
      setCurrent(index);
      window.history.replaceState(null, "", `#${encodeURIComponent(section.id)}`);
    };
    document.addEventListener("click", followed);
    window.addEventListener("hashchange", hashed);
    window.addEventListener("wheel", scrolled, { passive: true });
    window.addEventListener("touchmove", scrolled, { passive: true });
    window.addEventListener("keydown", keyed);
    window.addEventListener("pointerdown", pressed);
    // A band one percent tall that ends at the reading line: a section's top enters it just as it passes
    // the line going down (so `decide` already counts it as read) and leaves it just as it goes back
    // below the line going up. A band that began at the line reported the entry while the top was still
    // a hair below it, and nothing more until the section had been read: the bar named the one before.
    const at = READING_LINE * 100;
    const band = new IntersectionObserver(decide, { rootMargin: `-${String(at - 1)}% 0% -${String(100 - at)}% 0%` });
    for (const section of sections) band.observe(section);
    const tail = new IntersectionObserver((seen) => {
      // On a busy page one call can carry several entries, oldest first: the last one is how it is now.
      for (const entry of seen) atEnd = entry.isIntersecting;
      decide();
    });
    if (end) tail.observe(end);
    // An address with a section's hash (a shared link, a reload) lands there: that section first.
    if (window.location.hash) jumpTo(window.location.hash);
    else landed();
    decide();
    return () => {
      band.disconnect();
      tail.disconnect();
      document.removeEventListener("click", followed);
      window.removeEventListener("hashchange", hashed);
      window.removeEventListener("wheel", scrolled);
      window.removeEventListener("touchmove", scrolled);
      window.removeEventListener("keydown", keyed);
      window.removeEventListener("pointerdown", pressed);
      window.removeEventListener("scroll", again);
    };
  }, [entries, top]);
  return current;
}

/**
 * The section index beside the sections (Laufbahn, ADR 0069): words only, chips that wrap in the
 * reading column on tablets, a sticky list in the first three columns of the wide canvas, the
 * section being read marked (`aria-current`, a filled row). Plain anchor links that work without
 * this script (and then mark nothing: a mark that cannot follow the reader would be wrong). Phones
 * have no row of chips: the app bar's title opens the same list as a sheet (SectionSwitcher).
 */
export function IndexList({
  entries,
  className,
  classes,
}: {
  entries: readonly IndexEntry[];
  className: string;
  /** Joined on the server (`indexListClasses` in laufbahn.tsx): a chip's link and its title. */
  classes: { link: string; title: string };
}): ReactNode {
  const current = useCurrentSection(entries);
  return (
    <ol className={className}>
      {entries.map((entry, index) => (
        <li key={entry.anchor} className="min-w-0">
          <a href={`#${entry.anchor}`} aria-current={index === current ? "true" : undefined} className={classes.link}>
            <span dir="auto" className={classes.title}>
              {entry.title}
            </span>
          </a>
        </li>
      ))}
    </ol>
  );
}

/**
 * When the app bar shows (Laufbahn), as an app's navigation bar does: once the large name has passed
 * under it, and not before. An IntersectionObserver on the name (`[data-lb-name]`, else the hero)
 * sets `data-lb-shown` on the bar; the bar then fades in over a short, fixed time (lb-bar), so it is
 * never caught half visible when the page stops, and it never slides with the scroll. Renders nothing
 * of its own. Without this script the bar stays away: the page has everything it needs without it.
 */
export function BarReveal(): ReactNode {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const bar = marker.current?.closest<HTMLElement>(".poster-bar");
    const name = document.querySelector("[data-lb-name]") ?? document.querySelector(".poster-hero-timeline");
    if (!bar || !name) return;
    const height = bar.getBoundingClientRect().height;
    const watch = new IntersectionObserver(
      (entries) => {
        // Gone above the bar's foot (not merely below the screen, as it may be on a short screen); the last entry counts.
        for (const entry of entries) bar.toggleAttribute("data-lb-shown", !entry.isIntersecting && entry.boundingClientRect.top < height);
      },
      { rootMargin: `-${String(Math.round(height))}px 0% 0% 0%` },
    );
    watch.observe(name);
    return () => watch.disconnect();
  }, []);
  return <span ref={marker} hidden />;
}

/**
 * The app bar's title on a signposted page (Laufbahn, on ink), as in a native app: the owner's name
 * and, once a section is being read, that section under it in the secondary white, with a chevron.
 * Pressed, it opens the contents as a sheet (a native modal dialog: focus moves in and stays, Escape
 * and a tap outside close it, focus returns to the title): every section a full-width row of 56 px,
 * the one being read marked with a check and in bold. Choosing one closes the sheet and goes to the
 * section's address, so the page glides there (unless the visitor prefers less motion), the back
 * button returns. A page that offers its
 * documents lists them as a second group: each row downloads its PDF directly.
 */
/** The section switcher's class lists, joined on the server (`switcherClasses` in laufbahn-bar.tsx). */
export interface SwitcherClasses {
  /** The owner's name in the bar's title. */
  name: string;
  /** The section being read, under the name. */
  section: string;
  /** A section's row in the sheet. */
  sectionRow: string;
  /** A row's words. */
  rowTitle: string;
  /** A document's row in the sheet. */
  documentRow: string;
}

/** The section switcher's icons, drawn on the server (`switcherIcons` in laufbahn-bar.tsx). */
export interface SwitcherIcons {
  /** After the title: the contents open from here. */
  chevron: ReactNode;
  /** The sheet's close button. */
  close: ReactNode;
  /** The section being read, at the end of its row. */
  check: ReactNode;
  /** A PDF's row: a download. */
  download: ReactNode;
  /** The owner's own file's row: a link to it. */
  file: ReactNode;
}

export function SectionSwitcher({
  entries,
  name,
  ai,
  documents = [],
  classes,
  icons,
}: {
  entries: readonly IndexEntry[];
  name: string;
  ai?: Record<string, string> | undefined;
  /** The documents (the CV, the cover letter, both in one file) as direct downloads: the sheet's second group. */
  documents?: readonly { href: string; filename?: string | undefined; row: string; rowName: string; own?: boolean | undefined }[] | undefined;
  classes: SwitcherClasses;
  icons: SwitcherIcons;
}): ReactNode {
  const t = useTranslations("creator");
  const sheet = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const groupId = useId();
  const current = useCurrentSection(entries, "none");
  const section = current === null ? undefined : entries[current];

  const open = () => sheet.current?.showModal();
  const close = () => sheet.current?.close();
  // A tap on the backdrop lands on the dialog itself (its content fills the box inside it) and closes
  // the sheet, as on a phone; the keyboard has Escape (the dialog's own) and the close button.
  useEffect(() => {
    const dialog = sheet.current;
    if (!dialog) return;
    const outside = (event: globalThis.MouseEvent) => {
      if (event.target === dialog) dialog.close();
    };
    dialog.addEventListener("click", outside);
    return () => dialog.removeEventListener("click", outside);
  }, []);
  // The sheet closes before the link does its own work (the page is no longer inert by then): the
  // address changes, so :target, the back button and a shared link all follow.
  const go = () => close();

  return (
    <>
      <button
        type="button"
        onClick={open}
        aria-haspopup="dialog"
        className="group flex min-h-touch-target min-w-0 flex-1 items-center gap-1 rounded-xs text-start focus-visible:focus-ring-inverse"
      >
        <span className="grid min-w-0">
          <span dir="auto" className={classes.name} {...ai}>
            {name}
          </span>
          {section ? (
            <span dir="auto" className={classes.section}>
              {section.title}
            </span>
          ) : null}
        </span>
        {icons.chevron}
        <span className="sr-only">{t("laufbahn.openSections")}</span>
      </button>
      <dialog ref={sheet} aria-labelledby={titleId} className="lb-sheet">
        <div className="grid gap-2 px-creator-gutter pt-3 pb-[max(var(--spacing-6),env(safe-area-inset-bottom))]">
          {/* The grabber says "sheet" at a glance, as on iOS; decorative. */}
          <span aria-hidden className="mx-auto h-1 w-10 rounded-full bg-creator-line-strong @prose:hidden" />
          <div className="flex min-h-touch-target items-center justify-between gap-3">
            <h2 id={titleId} className="text-title font-semibold">
              {t("laufbahn.sections")}
            </h2>
            <button
              type="button"
              onClick={close}
              aria-label={t("laufbahn.close")}
              className="grid size-touch-target shrink-0 place-items-center rounded-full bg-creator-surface-2 text-creator-fg transition-colors duration-micro hover:bg-creator-line focus-visible:focus-ring motion-reduce:transition-none"
            >
              {icons.close}
            </button>
          </div>
          <ol className="grid overflow-hidden rounded-creator-card bg-creator-surface">
            {entries.map((entry, index) => (
              <li key={entry.anchor} className="min-w-0 not-first:border-t not-first:border-creator-line">
                <a href={`#${entry.anchor}`} onClick={go} aria-current={index === current ? "true" : undefined} className={classes.sectionRow}>
                  <span dir="auto" className={classes.rowTitle}>
                    {entry.title}
                  </span>
                  {index === current ? icons.check : null}
                </a>
              </li>
            ))}
          </ol>
          {documents.length > 0 ? (
            <>
              <h3 id={groupId} className="mt-3 px-1 text-small font-semibold text-creator-fg-muted">
                {t("laufbahn.documentsGroup")}
              </h3>
              <ul aria-labelledby={groupId} className="grid overflow-hidden rounded-creator-card bg-creator-surface">
                {documents.map((document) => (
                  <li key={document.href} className="min-w-0 not-first:border-t not-first:border-creator-line">
                    <a
                      href={document.href}
                      download={document.filename}
                      data-app-download={document.own ? undefined : ""}
                      onClick={go}
                      aria-label={document.own ? undefined : document.rowName}
                      className={classes.documentRow}
                    >
                      <span dir="auto" className={classes.rowTitle}>
                        {document.row}
                      </span>
                      {document.own ? icons.file : icons.download}
                    </a>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      </dialog>
    </>
  );
}

/** The page's document links (the CV, the letter, both in one file) carry this: `<a download data-app-download>`. */
const APP_DOWNLOAD = "data-app-download";

/**
 * A press on one of the page's document links inside Linkyo's iPhone app (ADR 0087), where the web
 * view performs no `<a download>`: the PDF (our own address) is fetched and handed to the app, which
 * offers to save or share it; should that fail (the bridge's code not loading included), the web view
 * opens the PDF itself. True when the press was taken over. In a browser, or for any other press (a
 * modifier key, another button, another link), false and nothing happens: the link downloads as always.
 */
export function appDocumentPress(event: Pick<MouseEvent, "target" | "defaultPrevented" | "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "preventDefault">): boolean {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !bridgeAvailable()) return false;
  const target = event.target;
  const link = target instanceof Element ? target.closest(`a[${APP_DOWNLOAD}]`) : null;
  if (!(link instanceof HTMLAnchorElement)) return false;
  event.preventDefault();
  const { href, download } = link;
  // Should the hand-off fail (the bridge's chunk does not load after a deploy or offline, the fetch or
  // the post fails), the web view opens the PDF itself: a press is never swallowed.
  void import("@/features/app-mode/bridge-files")
    .then(({ appDownloadFrom }) => appDownloadFrom(href, download || "document.pdf"))
    .catch(() => false)
    .then((sent) => {
      if (!sent) window.location.assign(href);
    });
  return true;
}

/** Hands the page's document downloads to the app inside the app (`appDocumentPress`); renders nothing. */
export function AppDownloads(): null {
  useEffect(() => {
    if (!bridgeAvailable()) return;
    const press = (event: MouseEvent) => {
      appDocumentPress(event);
    };
    document.addEventListener("click", press);
    return () => document.removeEventListener("click", press);
  }, []);
  return null;
}
