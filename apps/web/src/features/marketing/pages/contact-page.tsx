import { Card, cn, Icon, icons } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { ContactForm } from "@/features/contact/contact-form";
import { contactFormOpen } from "@/features/contact/open";
import { COMPANY, legalLinksVisible } from "@/features/legal/company";
import { Link } from "@/i18n/navigation";
import { sitePath } from "@/i18n/pathnames";

import { isLegalPromise, LEGAL_PROMISE_MARKER } from "./review";
import { SitePage, standaloneLink } from "./site-page";
import { bdi } from "./text";

function ContactCard({ icon, title, children, className }: { icon: LucideIcon; title: string; children: ReactNode; className?: string }) {
  return (
    <Card as="article" tone="muted" size="lg" className={cn("grid content-start justify-items-start gap-3 md:p-8", className)}>
      <span aria-hidden className="grid size-control-md place-items-center rounded-full bg-tinted text-tinted-fg">
        <Icon icon={icon} size="md" />
      </span>
      <h2 className="text-h3 text-balance">{title}</h2>
      {children}
    </Card>
  );
}

/**
 * /kontakt: the one contact there is, the e-mail address in COMPANY (the single place for it), as a
 * mailto link; the help pages first; the report form (/melden) for content; and the Impressum for who
 * runs Linkyo.
 * The form comes first while it can be sent (`contactFormOpen`, D3.9: e-mail really goes out and the privacy policy
 * covers it), the address stays beside it; without it the page is the address, as before. No phone number here, no
 * hours or answer times. The Impressum is linked only where the footer links it too (company
 * data complete, `legalLinksVisible`).
 */
export async function ContactPage({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: "sitePages.contact" });
  const common = await getTranslations({ locale, namespace: "sitePages.common" });
  const email = COMPANY.email.includes("[") ? null : COMPANY.email;
  const open = contactFormOpen();
  return (
    <SitePage icon={icons.email} eyebrow={t("eyebrow")} title={t("title")} lead={t(open ? "leadForm" : "lead")}>
      <div className="mx-auto grid w-full max-w-content gap-4 px-5 md:grid-cols-2 md:px-10">
        {open && email ? (
          <Card as="section" tone="elevated" size="lg" aria-labelledby="contact-form-title" className="grid content-start gap-6 md:col-span-2 md:p-10">
            <h2 id="contact-form-title" className="text-h3">
              {t("form.title")}
            </h2>
            <ContactForm contact={email} policy={legalLinksVisible ? `/${locale}/datenschutz` : null} marker={isLegalPromise("contact", "form.privacy") ? LEGAL_PROMISE_MARKER : null} />
          </Card>
        ) : null}
        <Card as="article" tone="elevated" size="lg" className="grid content-start justify-items-start gap-3 md:col-span-2 md:p-10">
          <h2 className="text-h3">{t(open ? "email.titleBeside" : "email.title")}</h2>
          <p className="text-body text-pretty text-fg-secondary">{t.rich("email.lead", { bdi })}</p>
          {email ? (
            <a href={`mailto:${email}`} data-contact-email className={cn(standaloneLink, "max-w-full text-body-lg sm:text-h3")}>
              <Icon icon={icons.email} size="lg" className="shrink-0" />
              {/* An address reads left to right, also inside an Arabic page; a long one may break. */}
              <bdi className="min-w-0 break-all">{email}</bdi>
            </a>
          ) : (
            <p className="text-body text-fg-secondary">{t("email.missing")}</p>
          )}
        </Card>
        <ContactCard icon={icons.help} title={t("help.title")}>
          <p className="text-body text-pretty text-fg-secondary">{t("help.body")}</p>
          <Link href={sitePath(locale, "/hilfe")} className={standaloneLink}>
            {t("help.action")}
            <Icon icon={icons.next} size="sm" />
          </Link>
        </ContactCard>
        {legalLinksVisible ? (
          <ContactCard icon={icons.warning} title={t("report.title")}>
            <p className="text-body text-pretty text-fg-secondary">{t("report.body")}</p>
            <a href={`/${locale}/melden`} className={standaloneLink}>
              {t("report.action")}
              <Icon icon={icons.next} size="sm" />
            </a>
          </ContactCard>
        ) : null}
        {legalLinksVisible ? (
          <ContactCard icon={icons.document} title={t("imprint.title")} className="md:col-span-2">
            <p className="max-w-prose text-body text-pretty text-fg-secondary">{t.rich("imprint.body", { bdi })}</p>
            <a href={`/${locale}/impressum`} className={standaloneLink}>
              {common("imprint")}
              <Icon icon={icons.next} size="sm" />
            </a>
          </ContactCard>
        ) : null}
      </div>
    </SitePage>
  );
}
