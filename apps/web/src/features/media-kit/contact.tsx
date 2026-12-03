import { cn, Icon } from "@linkyo/ui";
import { ArrowUpRight, Mail } from "lucide-react";
import { useTranslations } from "next-intl";

import { textLink } from "@/features/directions/poster/portfolio-sections";
import { displayStyle, pageSide, pressable } from "@/features/directions/poster/styles";
import { CopyButton } from "@/features/directions/shared/copy-button";
import { LinkIconGlyph } from "@/features/directions/shared/link-icons";

import { kitPrimaryButton } from "./cover";
import { PrintButton } from "./print-button";
import { kitHeadingId } from "./section";
import type { ContactView } from "./view";

/**
 * The contact panel (ADR 0095), the kit's one fill step: "Work with {name}", the agency and the reply time, the
 * business e-mail as text with a copy button (a laptop without a mail program opens nothing from a mailto link),
 * then "Write an enquiry" (a pre-written e-mail in the page's language), "Save as PDF" with its hint, and the
 * contact block's own way in when it is not an e-mail (a calendar). Without an address the panel keeps its title,
 * that way in and the PDF; the owner sees a placeholder line instead. From layout.work the words take six columns
 * and the actions the last five, the two buttons side by side. On paper: a hairline frame, the e-mail as text, no
 * buttons.
 */
export function KitContact({ contact, name, enquiry, inDashboard }: { contact: ContactView; name: string; enquiry: string | null; inDashboard: boolean }) {
  const t = useTranslations("mediaKit");
  const id = kitHeadingId("contact", inDashboard);
  const email = enquiry ? contact.email : null;
  return (
    <section
      id={inDashboard ? undefined : "contact"}
      aria-labelledby={id}
      className="grid grid-cols-1 justify-items-start gap-6 rounded-creator-card bg-creator-surface-2 p-6 @prose:p-10 @work:grid-cols-12 @work:gap-x-6 @work:p-12 print:break-inside-avoid print:gap-2 print:border print:border-creator-line-strong print:bg-transparent print:p-4"
    >
      <div className="grid w-full min-w-0 content-start gap-3 @work:col-span-6">
        <h2 id={id} dir="auto" className={cn(pageSide, "font-creator-display text-h1 leading-tight text-balance break-words hyphens-auto @work:text-display-sm print:text-h3")} style={displayStyle}>
          {t("contact.title", { name })}
        </h2>
        {contact.via ? (
          <p dir="auto" className={cn(pageSide, "text-body font-semibold")}>
            {t("contact.via", { agency: contact.via })}
          </p>
        ) : null}
        {contact.reply ? (
          <p dir="auto" className={cn(pageSide, "text-small text-creator-fg-muted")}>
            {contact.reply}
          </p>
        ) : null}
        {email ? (
          <p className="mt-3 flex min-w-0 flex-wrap items-center gap-2 print:mt-1">
            <span className="sr-only">{`${t("contact.email")}: `}</span>
            <bdi dir="ltr" className="min-w-0 text-title font-semibold break-all">
              {email}
            </bdi>
            <CopyButton
              value={email}
              label={t("contact.copy")}
              announce={t("contact.copied")}
              className="grid size-touch-target shrink-0 place-items-center rounded-creator-button border border-creator-line-strong text-creator-fg hover:bg-creator-line [@media(scripting:none)]:hidden print:hidden"
            />
          </p>
        ) : contact.emailPlaceholder ? (
          <p data-kit-placeholder className="mt-3 rounded-creator-card border border-dashed border-creator-line-strong px-4 py-3 text-small text-creator-fg-muted print:hidden">
            {t("fill.owner")}
          </p>
        ) : null}
      </div>
      {/* On the wide canvas the two buttons share the actions' five columns in one row, flush with its edges (each on
          a row of its own when their labels need more), and the column sits at the panel's foot: the title and the
          address against a row of actions. On paper the buttons are gone: without the contact block's own way in,
          nothing of this column prints. */}
      <div
        className={cn(
          "grid w-full min-w-0 content-start justify-items-stretch gap-3 @prose:w-auto @prose:justify-items-start @work:col-span-5 @work:col-start-8 @work:w-full @work:self-end @work:justify-items-stretch",
          contact.action ? undefined : "print:hidden",
        )}
      >
        <div className="flex w-full flex-col gap-3 @prose:w-auto @prose:flex-row @prose:flex-wrap @work:w-full print:hidden">
          {enquiry ? (
            <a href={enquiry} data-kit-enquiry="contact" className={cn(kitPrimaryButton, pressable, "@work:flex-1 @work:px-4 @work:whitespace-nowrap")}>
              <Icon icon={Mail} size="sm" className="shrink-0" />
              {t("contact.write")}
            </a>
          ) : null}
          <PrintButton className="@work:flex-1 @work:px-4 @work:whitespace-nowrap" />
        </div>
        {/* The hint goes wherever "Save as PDF" goes: not without script, not on paper, not in the iPhone app. */}
        <p data-app-hide className="text-caption text-creator-fg-muted [@media(scripting:none)]:hidden print:hidden">
          {t("pdf.hint")}
        </p>
        {contact.action ? (
          <a href={contact.action.url} className={cn("inline-flex min-h-touch-target max-w-full items-center gap-2 text-small print:min-h-0", textLink)}>
            {contact.action.icon ? <LinkIconGlyph icon={contact.action.icon} size="sm" className="shrink-0" /> : null}
            <span dir="auto" className="min-w-0 break-words">
              {contact.action.label}
            </span>
            <Icon icon={ArrowUpRight} size="sm" className="shrink-0 print:hidden" />
          </a>
        ) : null}
      </div>
    </section>
  );
}
