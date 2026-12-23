import { Badge, Card, cn, Icon, icons } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";
import Image, { type StaticImageData } from "next/image";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { Link } from "@/i18n/navigation";
import { sitePath } from "@/i18n/pathnames";

import { phoneSizes } from "../assets";
import { EXAMPLE_SHOTS } from "../examples";
import { AnalyticsCard, Languages, ReadableColors } from "../features";
import { SECTION_TITLE } from "../headings";
import { PROJECT_SHOTS } from "../portfolio/shots";
import { FinalCta } from "../final-cta";
import { plannedLines, pricingValues } from "../pricing";
import { siteState } from "../site-state";
import { FEATURE_GROUP_IDS, featureGroups, featurePoints, type FeatureGroup } from "./feature-points";
import { SITE_NUMBERS } from "./numbers";
import { SitePage, SiteSection, standaloneLink } from "./site-page";
import { bdi } from "./text";

/** Each group's glyph and where it leads (its place and its anchor: feature-points.ts). */
const GROUPS: Record<FeatureGroup, { icon: LucideIcon; href: string; points: boolean }> = {
  page: { icon: icons.page, href: "/templates", points: true },
  // The gallery with its category "Terminbuchung" chosen: the example pages whose booking flow can be tried.
  bookings: { icon: icons.booking, href: "/templates?category=bookings#gallery", points: true },
  portfolio: { icon: icons.portfolio, href: "/portfolio", points: true },
  design: { icon: icons.design, href: "/templates", points: true },
  statistics: { icon: icons.analytics, href: "/sicherheit#statistik", points: true },
  // Privacy shows its facts beside it instead of points.
  privacy: { icon: icons.security, href: "/sicherheit", points: false },
};

/** The privacy group's facts, as a creator page shows them when it opens (asserted by e2e/creator-privacy-app.spec.ts). */
const FACTS = ["cookies", "trackers", "embeds", "hosting"] as const;

/** The list of what is not there yet: /preise links to it, so its anchor is never renamed. The one place that has it. */
const PLANNED_ID = "geplant";
const ANCHOR_CLASS =
  "inline-flex min-h-touch-target items-center gap-2 rounded-full bg-canvas-muted px-4 text-small font-semibold text-fg transition-colors duration-micro hover:bg-hover focus-visible:focus-ring active:bg-pressed";

/** A phone around a capture of a real page: an ink bezel and a rounded screen (as on /portfolio). */
function Phone({ shot, alt }: { shot: StaticImageData; alt: string }) {
  return (
    <span className="mx-auto block w-3/5 max-w-preview-compact rounded-xl border border-line-strong bg-ink p-2 sm:w-1/2 lg:w-3/5">
      <span className="relative isolate block aspect-phone overflow-hidden rounded-lg bg-canvas-muted">
        <Image src={shot} alt={alt} fill sizes={phoneSizes.side} placeholder="blur" className="object-cover object-top" />
      </span>
    </span>
  );
}

/**
 * /funktionen: what a creator gets today, in groups (the page, portfolio, design, statistics, privacy; appointment
 * booking after the page while bookings are live, `featureGroups`). Each shows the thing itself: a real page captured from the product, the live theme engine,
 * the analytics card with its sample numbers, or what a creator page does when it opens; and each leads
 * on (to the gallery, the Portfolio page or the security page). Where creator pages are not counted,
 * the statistics group says it is planned instead of claiming it; manual publishing is a point of the
 * page group only where the build has it (`featurePoints`).
 */
export async function FeaturesPage({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: "sitePages.features" });
  const state = await siteState();
  const groups = featureGroups(state).map((key) => ({ key, id: FEATURE_GROUP_IDS[key], ...GROUPS[key] }));
  const project = PROJECT_SHOTS["ronja-feldkamp"];
  const later = plannedLines(state).flatMap(({ plan, lines }) => lines.map((line) => ({ key: line.key, pro: plan === "pro" })));
  const m = await getTranslations({ locale, namespace: "marketing" });
  const pictures: Record<FeatureGroup, ReactNode> = {
    page: <Phone shot={EXAMPLE_SHOTS["juno-kade"]} alt={t("groups.page.picture")} />,
    bookings: <Phone shot={EXAMPLE_SHOTS["moritz-albrecht"]} alt={t("groups.bookings.picture")} />,
    portfolio: project ? <Phone shot={project.image} alt={t("groups.portfolio.picture")} /> : null,
    design: (
      <div className="grid w-full max-w-prose gap-6">
        <ReadableColors />
        <Languages />
      </div>
    ),
    statistics: <AnalyticsCard />,
    privacy: (
      <Card as="figure" tone="elevated" size="lg" className="grid w-full max-w-prose gap-4 p-5 sm:p-6">
        <figcaption className="text-small font-semibold">{t("groups.privacy.caption")}</figcaption>
        <dl className="divide-y divide-line">
          {FACTS.map((fact) => (
            <div key={fact} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
              <dt className="text-body text-fg-secondary">{t(`groups.privacy.facts.${fact}.label`)}</dt>
              <dd className="text-body font-semibold">{t(`groups.privacy.facts.${fact}.value`)}</dd>
            </div>
          ))}
        </dl>
      </Card>
    ),
  };
  return (
    <SitePage current="features" icon={icons.features} eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")}>
      <nav aria-label={t("nav")} className="mx-auto w-full max-w-content px-5 md:px-10">
        <ul className="flex flex-wrap gap-2">
          {groups.map((group) => (
            <li key={group.key}>
              <a
                href={`#${group.id}`}
                className={ANCHOR_CLASS}
              >
                <Icon icon={group.icon} size="sm" className="text-link" />
                {t(`groups.${group.key}.title`)}
              </a>
            </li>
          ))}
          {later.length > 0 ? (
            <li>
              <a href={`#${PLANNED_ID}`} className={ANCHOR_CLASS}>
                <Icon icon={icons.event} size="sm" className="text-link" />
                {t("later.title")}
              </a>
            </li>
          ) : null}
        </ul>
      </nav>
      <div className="mx-auto grid w-full max-w-content gap-4 px-5 pt-8 md:px-10 md:pt-12">
        {groups.map((group, index) => {
          const points = group.points ? featurePoints(group.key, (t.raw(`groups.${group.key}.points`) as unknown[]).length, state) : null;
          const planned = group.key === "statistics" && !state.statistics;
          return (
            <Card
              as="section"
              tone="muted"
              size="lg"
              key={group.key}
              id={group.id}
              aria-labelledby={`${group.id}-title`}
              className="mk-reveal grid scroll-mt-24 items-center gap-8 overflow-hidden md:p-10 lg:grid-cols-2 lg:gap-12"
            >
              <div className={cn("grid content-start justify-items-start gap-4", index % 2 === 1 && "lg:order-last")}>
                <span aria-hidden className="grid size-control-md place-items-center rounded-full bg-tinted text-tinted-fg">
                  <Icon icon={group.icon} size="md" />
                </span>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <h2 id={`${group.id}-title`} className={SECTION_TITLE}>
                    {t(`groups.${group.key}.title`)}
                  </h2>
                  {planned ? <Badge tone="outline">{t("planned")}</Badge> : null}
                </div>
                <p className="max-w-prose text-body-lg text-pretty text-fg-secondary">{t.rich(`groups.${group.key}.lead`, { ...SITE_NUMBERS, bdi })}</p>
                {points ? (
                  <ul className="grid gap-2">
                    {points.map((point) => (
                      <li key={point} className="flex items-start gap-3 text-body">
                        <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-selected text-selected-fg">
                          <Icon icon={icons.confirm} size="sm" />
                        </span>
                        <span className="min-w-0">{t.rich(point, { ...SITE_NUMBERS, bdi })}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <Link href={sitePath(locale, group.href)} className={standaloneLink}>
                  {t(`groups.${group.key}.action`)}
                  <Icon icon={icons.next} size="sm" />
                </Link>
              </div>
              <div className="grid min-w-0 justify-items-center">{pictures[group.key]}</div>
            </Card>
          );
        })}
      </div>
      {later.length > 0 ? (
        <SiteSection id={PLANNED_ID} title={t("later.title")} lead={t("later.lead")} className="pt-12 md:pt-24">
          <ul className="grid max-w-prose divide-y divide-line border-y border-line">
            {later.map((line) => (
              <li key={line.key} data-planned={line.key.split(".").at(-1)} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-4 text-body">
                <span className="min-w-0">{m.rich(line.key, { ...pricingValues(locale as "de" | "en" | "ar"), bdi })}</span>
                {line.pro ? <span className="text-small text-fg-secondary">{t.rich("later.pro", { bdi })}</span> : null}
              </li>
            ))}
          </ul>
        </SiteSection>
      ) : null}
      <div className="pt-12 md:pt-24">
        <FinalCta />
      </div>
    </SitePage>
  );
}
