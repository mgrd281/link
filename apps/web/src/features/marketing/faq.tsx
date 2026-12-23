import { Icon, icons } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { sitePath } from "@/i18n/pathnames";

import { SECTION_TITLE } from "./headings";
import { standaloneLink } from "./pages/site-page";
import { bdi } from "./pages/text";
import { faqQuestions, type FaqMore, type SiteState } from "./pricing";
import { Shell } from "./section";

/** Where an answer goes on, in words that exist already: the prices, or a help article by its own title. */
function MoreLink({ more }: { more: FaqMore }) {
  const t = useTranslations();
  const locale = useLocale();
  const to = "article" in more ? `/hilfe#${more.article}` : more.page;
  return (
    <Link href={sitePath(locale, to)} data-faq-more className={standaloneLink}>
      {"article" in more ? t.rich(`help.articles.${more.article}.title`, { bdi }) : t("marketing.pricing.all")}
      <Icon icon={icons.next} size="sm" />
    </Link>
  );
}

/**
 * Questions as a calm list: hairlines between them, a round button that turns into a cross, and the answer that opens
 * smoothly in place (where the browser can animate it; it simply opens elsewhere). Five at most (`FAQ_KEYS`), each with
 * the way on; the first answer follows the build. Under the title, the way to the help pages.
 */
export function Faq({ state }: { state: SiteState }) {
  const t = useTranslations("marketing");
  const locale = useLocale();
  return (
    <Shell wide id="faq" labelledBy="faq-title" className="grid grid-cols-1 gap-8 py-12 md:py-24 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-16">
      <header className="mk-reveal grid content-start justify-items-start gap-3 lg:sticky lg:top-24 lg:self-start">
        <h2 id="faq-title" className={SECTION_TITLE}>
          {t("faq.title")}
        </h2>
        <p className="text-body-lg text-pretty text-fg-secondary">{t("faq.lead")}</p>
        <Link href={sitePath(locale, "/hilfe")} className={standaloneLink}>
          <Icon icon={icons.help} size="md" />
          {t("faq.more")}
          <Icon icon={icons.next} size="sm" />
        </Link>
      </header>
      <div className="divide-y divide-line border-y border-line">
        {faqQuestions(state, locale as "de" | "en" | "ar").map(({ key, q, a, more }) => (
          <details key={key} data-faq={key} className="group mk-faq">
            <summary className="-mx-3 flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 rounded-md px-3 py-4 text-body-lg font-semibold text-balance outline-none transition-colors duration-micro focus-visible:focus-ring active:bg-pressed [&::-webkit-details-marker]:hidden">
              <span className="min-w-0">{t.rich(q.key, { ...q.values, bdi })}</span>
              <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-canvas-muted text-fg-secondary transition-[rotate,background-color,color] duration-standard ease-standard group-open:rotate-45 group-open:bg-primary group-open:text-primary-fg motion-reduce:transition-none">
                <Icon icon={icons.add} size="sm" />
              </span>
            </summary>
            <div className="grid max-w-prose justify-items-start gap-1 pe-12 pb-4">
              <p className="text-body text-pretty text-fg-secondary">{t.rich(a.key, { ...a.values, bdi })}</p>
              <MoreLink more={more} />
            </div>
          </details>
        ))}
      </div>
    </Shell>
  );
}
