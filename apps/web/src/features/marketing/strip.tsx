import { Button, Icon, icons } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";

import { EXAMPLES } from "@/features/examples/catalog";
import { LOOKS, PEOPLE_LOOKS } from "@/features/examples/looks";

import { phoneSizes } from "./assets";
import { DriftScroller } from "./drift-scroller";
import { EXAMPLE_SHOTS, STRIP, type ExampleShot } from "./examples";
import { IntentLink } from "./intent-link";
import { Picture } from "./picture";
import { source } from "./picture-source";
import { container } from "./section";
import { SectionHeader } from "./section-header";

const nameOf = (slug: ExampleShot) => EXAMPLES[slug]?.profile.displayName ?? slug;
const pageHref = (slug: ExampleShot) => `/${LOOKS[slug].locale}/p/${slug}`;

/**
 * Example pages in one row, the first six in the visitor's language. On wide screens the row slides along as the page
 * scrolls, from the first card on (it has no motion of its own, so there is nothing to pause); on phones it is a row to
 * swipe, card by card.
 * It grows to full size as it scrolls in; reduced motion keeps it still. With keyboard focus inside
 * (`:focus-visible`, never a mouse press, which would move the card from under the pointer), the row stops sliding
 * and scrolls instead (unmasked), so the focused card is always in view; once focus leaves, it scrolls back to its start.
 */
export function Templates() {
  const t = useTranslations("marketing.templates");
  const tExamples = useTranslations("examples");
  const locale = useLocale() as keyof typeof STRIP;
  return (
    <section id="templates" aria-labelledby="templates-title" className="scroll-mt-24 overflow-clip py-12 md:py-24">
      <div className={container(true)}>
        <SectionHeader id="templates-title" title={t("title")} lead={t("lead")} center />
      </div>
      <DriftScroller className="mk-zoom mk-drift-view mk-no-scrollbar mt-10 snap-x snap-mandatory scroll-px-5 overflow-x-auto md:mt-12 md:snap-none md:overflow-x-hidden md:mask-x-from-90% md:mask-x-to-100% md:has-[:focus-visible]:overflow-x-auto md:has-[:focus-visible]:mask-none">
        <ul aria-label={t("label")} className="mk-drift flex w-max gap-4 px-5 py-4 md:px-10">
          {STRIP[locale].map((slug) => (
            <li key={slug} className="w-[min(62vw,var(--container-menu))] shrink-0 snap-start">
              <a
                href={pageHref(slug)}
                aria-label={t("open", { name: nameOf(slug) })}
                className="group block overflow-hidden rounded-xl border border-line bg-surface transition-[translate,scale] duration-standard ease-standard hover:-translate-y-1 focus-visible:focus-ring active:scale-pressed active:duration-micro motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-none"
              >
                {/* The card's own colour shows until its picture is there (no blurred preview in the page). */}
                <span className="relative block aspect-short">
                  <Picture
                    src={source(EXAMPLE_SHOTS[slug])}
                    alt=""
                    fill
                    sizes={phoneSizes.rail}
                    className="object-cover object-top transition-transform duration-slow ease-standard group-hover:scale-lift motion-reduce:transition-none"
                  />
                </span>
              </a>
            </li>
          ))}
        </ul>
      </DriftScroller>
      <div className="mt-10 grid px-5 sm:flex sm:justify-center">
        {/* Narrow phones: less room at the sides, then a second line; the German words are wider than a 320 px window. */}
        <Button asChild variant="primary" size="cta" className="group min-w-0 px-4 text-center whitespace-normal tight:control-wrap sm:px-6">
          <IntentLink href="/templates">
            {tExamples("seeAll", { count: Object.keys(LOOKS).length + Object.keys(PEOPLE_LOOKS).length })}
            <Icon icon={icons.forward} size="md" className="transition-transform duration-micro group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
          </IntentLink>
        </Button>
      </div>
    </section>
  );
}
