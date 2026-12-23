import { Button, Icon, icons } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";

import { exampleFlowHref } from "@/features/bookings/examples";
import { Link } from "@/i18n/navigation";
import { sitePath } from "@/i18n/pathnames";

import { phoneSizes } from "./assets";
import { EXAMPLE_SHOTS } from "./examples";
import { bdi } from "./pages/text";
import { Picture } from "./picture";
import { source } from "./picture-source";
import type { SiteState } from "./pricing";
import { standaloneLink } from "./pages/site-page";
import { Shell } from "./section";
import { SectionHeader } from "./section-header";

/** The example whose booking flow the button opens: the page's own language where there is one (features/bookings/examples.ts). */
const EXAMPLE = { de: "moritz-albrecht", en: "coach-yara", ar: "coach-yara" } as const;

/**
 * Bookings on the home page (programme D3.3): only while they are live (`siteState().bookings`), else nothing of it is in
 * the page. The sentence and two points are /funktionen's own, so the two pages cannot say different things; the button
 * opens the real flow of an example page, which books nothing. Open columns with a hairline above, no tinted panel.
 */
export function Bookings({ state }: { state: SiteState }) {
  const t = useTranslations("marketing.bookings");
  const group = useTranslations("sitePages.features.groups.bookings");
  const locale = useLocale() as keyof typeof EXAMPLE;
  if (!state.bookings) return null;
  const slug = EXAMPLE[locale];
  return (
    <Shell wide id="bookings" labelledBy="bookings-title" className="py-12 md:py-24">
      <div className="grid grid-cols-1 items-center gap-10 border-t border-line pt-10 md:pt-16 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-16">
        <div className="mk-reveal grid justify-items-start gap-6">
          <SectionHeader id="bookings-title" title={t("title")} lead={group.rich("lead", { bdi })} still />
          <ul className="grid gap-3">
            {[group.rich("points.0", { bdi }), group.rich("points.1", { bdi }), t.rich("free", { bdi })].map((point, index) => (
              <li key={index} className="flex items-start gap-3 text-body">
                <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-selected text-selected-fg">
                  <Icon icon={icons.confirm} size="sm" />
                </span>
                <span className="min-w-0">{point}</span>
              </li>
            ))}
          </ul>
          <div className="grid w-full justify-items-start gap-2">
            <Button asChild variant="primary" size="cta" className="w-full tight:control-wrap sm:w-auto">
              {/* A plain link: the flow is a document of its own with its own language. */}
              <a href={exampleFlowHref(slug, locale)}>
                {t("cta")}
                <Icon icon={icons.forward} size="md" />
              </a>
            </Button>
            <p className="text-small text-fg-secondary">{t("note")}</p>
            <Link href={sitePath(locale, "/funktionen#terminbuchung")} className={standaloneLink}>
              {t("more")}
              <Icon icon={icons.next} size="sm" />
            </Link>
          </div>
        </div>
        {/* From 1024 px, beside the words: on a phone the page has shown enough pages by now, and this one cost 400 px. */}
        <span className="relative mx-auto hidden aspect-short w-3/5 max-w-preview-compact overflow-hidden rounded-xl border border-line bg-canvas-muted lg:block">
          <Picture src={source(EXAMPLE_SHOTS[slug])} alt="" fill sizes={phoneSizes.side} className="object-cover object-top" />
        </span>
      </div>
    </Shell>
  );
}
