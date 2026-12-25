import { cn, draftTextIcon, Icon, languageIcon } from "@linkyo/ui";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { container } from "@/features/marketing/section";
import { NOINDEX, localeAlternates } from "@/lib/seo";

import type { LegalBlock, LegalDoc } from "./blocks";
import { legalReady } from "./company";
import { legalIsDraft, reviewMarkers } from "./live-guard";
import { PrintButton } from "./print-button";

export type LegalTitle = "imprint" | "privacy" | "terms" | "bookingTerms" | "avv" | "cancellationPolicy";

/** The title in the visitor's language; drafts are never indexed. */
export async function legalMetadata(locale: string, title: LegalTitle, path: string): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: "legal.titles" });
  return { title: t(title), robots: NOINDEX, alternates: localeAlternates(path, locale) };
}

function Block({ block }: { block: LegalBlock }) {
  switch (block.kind) {
    case "h2":
      return (
        <h2 id={block.id} className="text-h3 text-fg scroll-mt-20 pt-6 font-semibold text-balance print:break-after-avoid">
          {block.text}
        </h2>
      );
    case "h3":
      return (
        <h3 id={block.id} className={cn("text-body text-fg pt-2 font-semibold print:break-after-avoid", block.id && "scroll-mt-20")}>
          {block.text}
        </h3>
      );
    case "p":
      return <p className="text-body text-fg-secondary text-pretty">{block.text}</p>;
    case "list":
      return (
        <ul className="text-body text-fg-secondary list-disc space-y-2 ps-6">
          {block.items.map((item) => (
            <li key={item} className="text-pretty">
              {item}
            </li>
          ))}
        </ul>
      );
    case "lines":
      return (
        <p className="text-body text-fg-secondary space-y-1">
          {block.lines.map((line) => (
            <span key={line} className="block">
              {line}
            </span>
          ))}
        </p>
      );
  }
}

const note = "border-line bg-surface text-small text-fg flex items-start gap-3 rounded-lg border p-4 print:bg-transparent";

interface Props {
  locale: string;
  title: LegalTitle;
  doc: LegalDoc;
  /** A sentence above the text that is no part of it: that bookings are not open yet. */
  lead?: string | undefined;
  /** The owner released this text by name (the contract for data processing): it is a draft only while company data is missing or a mark is left. */
  released?: boolean;
  /** A button that prints or saves the text. Every legal page prints without the site's header and footer. */
  print?: boolean;
  /** Where the text this one is a part of stands, and the words of the link there. */
  whole?: { href: string; label: string };
}

/**
 * One of Linkyo's legal pages: the title in the visitor's language, a note that this is a draft
 * (while it is one: company data missing, not released by the owner, or a bracketed mark left; a launch
 * build fails in that state, live-guard.ts), in English and Arabic a note that the German text is
 * the binding one, then the German text itself (marked `lang="de"`, left to right, also inside an
 * Arabic page).
 *
 * The German titles hold words of twenty letters ("Geschäftsbedingungen", "Datenschutzerklärung"), wider
 * than a 360 or 390 px column at the large title size. So the title is a size smaller on phones (as every
 * heading of the website is: `text-h2 md:text-h1`), and it may hyphenate and, as a last resort on the
 * narrowest phones, break inside a word (`wrap-anywhere`) instead of running out of its box and widening
 * the whole page. The text below breaks long words and addresses the same way.
 *
 * Everything stands in block flow, never in a grid: where a printed page ends, Chromium draws the rows of a grid over
 * each other.
 */
export async function LegalPage({ locale, title, doc, lead, released = false, print = false, whole }: Props) {
  const t = await getTranslations({ locale, namespace: "legal" });
  const draft = legalIsDraft({ legalReady, released: released ? "1" : process.env.LEGAL_RELEASED, markers: reviewMarkers([doc]) });
  const foreign = locale !== "de";
  return (
    // The text keeps its reading measure and starts on the logo's line, as every page of the website does.
    // On paper it is ink on white, whichever look the screen has: a dark page's light words would hardly be there.
    <main id="main" className={cn(container(), "print:bg-white print:**:text-ink")}>
      <div className="w-full max-w-prose space-y-6 pt-10 pb-16 md:pt-16 print:pb-0">
      <h1 className="text-h2 md:text-h1 text-fg font-semibold text-balance hyphens-auto wrap-anywhere">{t(`titles.${title}`)}</h1>
      {draft || foreign ? (
        <div className="space-y-3">
          {draft ? (
            <p role="note" className={note}>
              <Icon icon={draftTextIcon} size="sm" className="text-fg-secondary mt-0.5 shrink-0" />
              <span>{t("draft")}</span>
            </p>
          ) : null}
          {foreign ? (
            <p className={note}>
              <Icon icon={languageIcon} size="sm" className="text-fg-secondary mt-0.5 shrink-0" />
              <span>{t("german")}</span>
            </p>
          ) : null}
        </div>
      ) : null}
      {print ? <PrintButton>{t("print")}</PrintButton> : null}
      {whole ? (
        <p className="print:hidden">
          <a href={whole.href} className="inline-flex min-h-touch-target items-center rounded-sm text-body font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring">
            {whole.label}
          </a>
        </p>
      ) : null}
      <div lang="de" dir="ltr" className="space-y-4 text-start wrap-break-word">
        {lead ? <p className="text-body text-fg font-semibold text-pretty">{lead}</p> : null}
        {doc.map((block, index) => (
          <Block key={`${block.kind}-${String(index)}`} block={block} />
        ))}
      </div>
      </div>
    </main>
  );
}
