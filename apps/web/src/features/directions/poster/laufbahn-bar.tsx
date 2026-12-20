import type { BlockOf, Page } from "@linkyo/blocks";
import { cn, Icon } from "@linkyo/ui";
import { Check, ChevronDown, Download, FileText, Share, X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { DocumentsView } from "@/features/documents/offer";

import { initials, LinkGlyph } from "../shared/creator-kit";
import { linkGlyph } from "../shared/link-icons";
import { aiText } from "./hero";
import { keepCounts } from "./laufbahn-content";
import type { IndexEntry, SwitcherClasses, SwitcherIcons } from "./laufbahn-index";
import { ShareButtonIsland } from "./share-island";
// Laufbahn's islands load with Laufbahn's pages only (a client module that splits them off, ADR 0008); the bar
// itself is a server component (programme phase L).
import { AppDownloads, BarReveal, SectionSwitcher } from "./signposted-bar";
import { pageSide } from "./styles";

type Profile = Page["profile"];
type Primary = BlockOf<"contact">["primary"];

/** A document the bar and the contents sheet offer: its address, file name, visible words and accessible names. */
export interface DocumentLink {
  /** "application": both in one file, offered in the contents sheet only (the bar and the Kontakt band keep to the two documents). */
  kind: "cv" | "letter" | "application";
  href: string;
  /** The `download` file name; absent for the owner's own file (another site's address). */
  filename?: string | undefined;
  label: string;
  /** A row's visible words ("Lebenslauf · PDF", "Beides in einer Datei · 2 Seiten"). */
  row: string;
  /** The bar's name for it ("Lebenslauf herunterladen (PDF)"): its pill shows the document's word alone. */
  name: string;
  /** A row's name ("Lebenslauf · PDF herunterladen"): it starts with the row's visible words (WCAG 2.5.3) and ends "(PDF)" for both in one file. */
  rowName: string;
  own?: boolean;
}

/** The documents a page offers, as links with their words (the bar's pills, the sheet's rows, the Kontakt band's rows). */
export function useDocumentLinks(documents: DocumentsView | null, ownCv: { href: string; label: string | null } | null): DocumentLink[] {
  const t = useTranslations("creator");
  const links: DocumentLink[] = [];
  if (documents?.cv) {
    links.push({
      kind: "cv",
      href: documents.cv.href,
      filename: documents.cv.filename,
      label: t("laufbahn.cv"),
      row: t("laufbahn.pdfRow", { document: t("laufbahn.cv") }),
      name: t("laufbahn.downloadShort", { document: t("laufbahn.cvInSentence") }),
      rowName: t("laufbahn.pdfRowName", { document: t("laufbahn.cvInSentence") }),
    });
  } else if (ownCv) {
    const label = ownCv.label ?? t("laufbahn.cv");
    links.push({ kind: "cv", href: ownCv.href, label, row: label, name: label, rowName: label, own: true });
  }
  if (documents?.letter) {
    links.push({
      kind: "letter",
      href: documents.letter.href,
      filename: documents.letter.filename,
      label: t("laufbahn.letter"),
      row: t("laufbahn.pdfRow", { document: t("laufbahn.letter") }),
      name: t("laufbahn.downloadShort", { document: t("laufbahn.letterInSentence") }),
      rowName: t("laufbahn.pdfRowName", { document: t("laufbahn.letterInSentence") }),
    });
  }
  if (documents?.application) {
    const pages = documents.application.pages;
    links.push({
      kind: "application",
      href: documents.application.href,
      filename: documents.application.filename,
      // "2 Seiten" stays together, and the dot ends a line (keepCounts), as in the Unterlagen section.
      label: keepCounts(t("laufbahn.application", { pages })),
      row: keepCounts(t("laufbahn.application", { pages })),
      name: t("laufbahn.applicationName", { pages }),
      rowName: t("laufbahn.applicationName", { pages }),
    });
  }
  return links;
}

/** The two documents on their own (the bar's pills, the Kontakt band's rows): both in one file is the contents sheet's and the Unterlagen section's. */
export const singleDocuments = (links: readonly DocumentLink[]): DocumentLink[] => links.filter((link) => link.kind !== "application");

/** A row of the contents sheet (a section or a document). */
const SHEET_ROW =
  "flex min-h-control-xl items-center justify-between gap-3 px-4 text-body text-creator-fg transition-colors duration-micro hover:bg-creator-bg focus-visible:focus-ring motion-reduce:transition-none";

/** The section switcher's class lists, joined here so its island carries no class merging (ADR 0008, programme phase L). */
const SWITCHER_CLASSES: SwitcherClasses = {
  name: cn(pageSide, "truncate text-small leading-snug font-semibold text-white"),
  section: cn(pageSide, "truncate text-caption lb-ink-muted"),
  sectionRow: cn(SHEET_ROW, "font-medium aria-[current=true]:font-bold"),
  rowTitle: cn(pageSide, "min-w-0 text-pretty"),
  documentRow: cn(SHEET_ROW, "font-semibold"),
};

/** The section switcher's icons, drawn here so its island carries no icon kit (ADR 0008, programme phase L). */
function switcherIcons(): SwitcherIcons {
  return {
    chevron: <Icon icon={ChevronDown} size="sm" className="shrink-0 lb-ink-muted transition-colors duration-micro group-hover:text-white motion-reduce:transition-none" />,
    close: <Icon icon={X} size="md" />,
    check: <Icon icon={Check} size="md" className="shrink-0 text-creator-accent-text" />,
    download: <Icon icon={Download} size="md" className="shrink-0 text-creator-accent-text" />,
    file: <Icon icon={FileText} size="md" className="shrink-0 text-creator-accent-text" />,
  };
}

/** A round control on ink, 44 px. */
const round = "grid size-touch-target shrink-0 place-items-center rounded-full transition-colors duration-micro focus-visible:focus-ring-inverse motion-reduce:transition-none";
/** A soft fill on ink, a little lighter under the pointer (an overlay in the text's own colour). */
const soft =
  "relative isolate bg-hover-inverse text-white after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:bg-current after:opacity-0 after:transition-opacity after:duration-micro hover:after:opacity-hover";

/** The primary action's icon: the owner's choice, else what its address says (mail, phone, a platform). */
function PrimaryGlyph({ primary }: { primary: Primary }): ReactNode {
  return <LinkGlyph glyph={linkGlyph(primary.url, primary.icon)} size="md" className="shrink-0" />;
}

/**
 * Laufbahn's app bar (ADR 0069 round 6): ink like the head and the browser's top, a hairline at its
 * foot, absent while the name is on screen and fading in once it has passed under it (BarReveal,
 * lb-bar); with reduced motion it simply appears. Its row stands on the canvas on wide screens.
 *
 * Start: the initials, then the name over the section being read, which opens the contents (with the
 * documents as a second group). End, on phones: fixed round buttons, so a long label never squeezes
 * the title: the CV as a download (Share where the page offers no CV), then the primary action filled
 * in white. On the wide canvas: the documents as soft pills, the primary action as a white pill with
 * its label, and one round Share; never a second Share.
 */
export function DossierBar({
  profile,
  primary,
  primaryBlock,
  sections,
  documents,
}: {
  profile: Profile;
  primary: Primary | null | undefined;
  /** The id of the contact block the primary action comes from (its block mark). */
  primaryBlock?: string | undefined;
  sections: readonly IndexEntry[];
  /** The documents the page offers (useDocumentLinks). */
  documents: readonly DocumentLink[];
}): ReactNode {
  const cv = documents.find((link) => link.kind === "cv");
  const pdfs = singleDocuments(documents);
  return (
    <div className="pointer-events-none sticky top-0 layer-sticky h-0">
      <div className="poster-bar lb-bar lb-ground pointer-events-auto relative border-b border-hover-inverse text-white">
        <div className="flex h-control-xl items-center gap-3 ps-creator-gutter pe-2 @work:mx-auto @work:box-content @work:h-16 @work:max-w-work @work:px-creator-gutter">
          <span aria-hidden className="grid size-avatar-sm shrink-0 place-items-center rounded-full bg-white text-caption font-bold text-ink">
            {initials(profile.displayName)}
          </span>
          {sections.length > 1 ? (
            <SectionSwitcher
              entries={sections}
              name={profile.displayName}
              ai={aiText(profile, "displayName")}
              documents={documents}
              classes={SWITCHER_CLASSES}
              icons={switcherIcons()}
            />
          ) : (
            <p dir="auto" className={cn(pageSide, "min-w-0 flex-1 truncate text-small font-semibold")} {...aiText(profile, "displayName")}>
              {profile.displayName}
            </p>
          )}
          <div className="flex shrink-0 items-center gap-2">
            {/* Phones: the CV as one round download. */}
            {cv ? (
              <a href={cv.href} download={cv.filename} data-app-download={cv.own ? undefined : ""} aria-label={cv.name} className={cn(round, soft, "@work:hidden")}>
                <Icon icon={cv.own ? FileText : Download} size="md" />
              </a>
            ) : null}
            {/* The wide canvas: each document as a soft pill. */}
            {pdfs.map((link) => (
              <a
                key={link.href}
                href={link.href}
                download={link.filename}
                data-app-download={link.own ? undefined : ""}
                aria-label={link.own ? undefined : link.name}
                className={cn(
                  "hidden min-h-control-md items-center gap-2 rounded-full px-4 text-small font-semibold transition-colors duration-micro focus-visible:focus-ring-inverse motion-reduce:transition-none @work:inline-flex",
                  soft,
                )}
              >
                <Icon icon={link.own ? FileText : Download} size="sm" className="shrink-0" />
                <span dir="auto">{link.label}</span>
              </a>
            ))}
            {primary ? (
              // Phones: the action's icon in a round white button, named by its whole label; the wide canvas: a white pill with its label.
              <a
                href={primary.url}
                data-bar-action
                data-block={primaryBlock}
                className="inline-flex min-h-touch-target min-w-touch-target shrink-0 items-center justify-center gap-2 rounded-full bg-white text-small font-semibold text-ink transition-[scale] duration-micro focus-visible:focus-ring-inverse active:scale-pressed motion-reduce:transition-none motion-reduce:active:scale-none @work:max-w-[var(--container-menu)] @work:px-4"
              >
                <PrimaryGlyph primary={primary} />
                <span dir="auto" className="@max-work:sr-only @work:truncate">
                  {primary.label}
                </span>
              </a>
            ) : null}
            {/* One Share: on phones only where there is no CV to download; always on the wide canvas. */}
            <ShareButtonIsland
              title={profile.displayName}
              className={cn(round, soft, cv ? "hidden @work:grid" : undefined)}
              icons={{ share: <Icon icon={Share} size="md" />, copied: <Icon icon={Check} size="md" /> }}
            />
          </div>
          <BarReveal />
          {/* Inside the iPhone app a press on any of the page's PDFs hands it to the app. */}
          {documents.some((link) => !link.own) ? <AppDownloads /> : null}
        </div>
      </div>
    </div>
  );
}
