import { Icon, icons } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { sitePath } from "@/i18n/pathnames";

import { SECTION_TITLE } from "./headings";
import { bdi } from "./pages/text";
import { faqQuestions, type SiteState } from "./pricing";
import { Shell } from "./section";

/**
 * Questions as a calm list: hairlines between them, a round button that turns into a cross, and the
 * answer that opens smoothly in place (where the browser can animate it; it simply opens elsewhere).
 * The first answer follows the build (`faqQuestions`): it names the cookie-free statistics only where
 * pages are counted, and what Pro holds once it can be bought. Under the title, the way to the help pages.
 */
export function Faq({ state }: { state: SiteState }) {
  const t = useTranslations("marketing");
  const locale = useLocale();
  const items = faqQuestions(state, (t.raw("faq.items") as unknown[]).length);
  return (
    <Shell wide id="faq" labelledBy="faq-title" className="grid grid-cols-1 gap-8 py-12 md:py-24 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-16">
      <header className="mk-reveal grid content-start justify-items-start gap-3 lg:sticky lg:top-24 lg:self-start">
        <h2 id="faq-title" className={SECTION_TITLE}>
          {t("faq.title")}
        </h2>
        <p className="text-body-lg text-pretty text-fg-secondary">{t("faq.lead")}</p>
        <Link
          href={sitePath(locale, "/hilfe")}
          className="-mx-2 inline-flex min-h-touch-target items-center gap-2 rounded-md px-2 text-body font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring active:bg-pressed"
        >
          <Icon icon={icons.help} size="md" />
          {t("faq.more")}
          <Icon icon={icons.next} size="sm" />
        </Link>
      </header>
      <div className="divide-y divide-line border-y border-line">
        {items.map(({ q, a }) => (
          <details key={q.key} className="group mk-faq">
            <summary className="-mx-3 flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 rounded-md px-3 py-4 text-body-lg font-semibold text-balance outline-none transition-colors duration-micro focus-visible:focus-ring active:bg-pressed [&::-webkit-details-marker]:hidden">
              {t.rich(q.key, { bdi })}
              <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-canvas-muted text-fg-secondary transition-[rotate,background-color,color] duration-standard ease-standard group-open:rotate-45 group-open:bg-primary group-open:text-primary-fg motion-reduce:transition-none">
                <Icon icon={icons.add} size="sm" />
              </span>
            </summary>
            <p className="pe-12 pb-5 text-body text-pretty text-fg-secondary">{t.rich(a.key, { bdi })}</p>
          </details>
        ))}
      </div>
    </Shell>
  );
}
