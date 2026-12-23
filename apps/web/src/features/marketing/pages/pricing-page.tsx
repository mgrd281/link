import { Button, Icon, icons } from "@linkyo/ui";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { FREE_DRAFTS } from "@/features/ai/limits";
import { Link } from "@/i18n/navigation";
import { sitePath } from "@/i18n/pathnames";

import { FinalCta } from "../final-cta";
import { billingQuestions, comparisonRows, pricingPlans, pricingValues, type ComparisonRow, type MessageRef, type SiteState } from "../pricing";
import { FreeCard, LaterBadge } from "../pricing-summary";
import { container } from "../section";
import { SitePage, SiteSection, standaloneLink } from "./site-page";
import { bdi } from "./text";

const CELL = "py-4 text-center align-middle text-small sm:text-body";

/**
 * /preise: Free, which everybody has; Free and Pro as a table; the page service; and the questions about paying and
 * cancelling. Every price and limit comes from the code that charges it (`pricingValues`). While payments are off nothing
 * here can be bought: Pro and the page service say "Kommt später" and lead nowhere. What is only planned is on
 * /funktionen. The table never scrolls sideways: its two plan columns are 64 px on a phone, 128 px from 640 px.
 */
export async function PricingPage({ locale, state, structuredData }: { locale: "de" | "en" | "ar"; state: SiteState; structuredData?: ReactNode }) {
  const t = await getTranslations({ locale, namespace: "sitePages.pricing" });
  const m = await getTranslations({ locale, namespace: "marketing" });
  const values = pricingValues(locale);
  const rich = ({ key, values: own }: MessageRef) => m.rich(key, { ...own, bdi });
  const service = pricingPlans(state).find((plan) => plan.id === "service");
  const mark = (has: ComparisonRow["free"]) =>
    has === "once" ? (
      <span className="block text-small">{t.rich("compare.once", { count: FREE_DRAFTS, bdi })}</span>
    ) : (
      <>
        {has ? <Icon icon={icons.confirm} size="md" className="mx-auto text-link" /> : <span aria-hidden className="text-fg-tertiary">–</span>}
        <span className="sr-only">{t(has ? "compare.included" : "compare.excluded")}</span>
      </>
    );
  return (
    <SitePage current="pricing" icon={icons.plan} eyebrow={t("eyebrow")} title={t("title")} lead={t.rich(state.payments ? "leadPaid" : "lead", { bdi })}>
      <div className={container()}>
        <FreeCard state={state} heading="h2" className="mx-0" />
      </div>
      <SiteSection id="vergleich" title={t.rich("compare.title", { bdi })}>
        <div className="grid w-full max-w-column-wide justify-items-start gap-4">
          <table className="w-full table-fixed border-collapse text-body">
            <caption className="sr-only">{t.rich("compare.caption", { bdi })}</caption>
            <colgroup>
              <col />
              <col className="w-16 sm:w-32" />
              <col className="w-16 sm:w-32" />
            </colgroup>
            <thead>
              <tr className="border-b border-line-strong">
                <th scope="col" className="py-3 pe-3 text-start text-small font-semibold text-fg-secondary">
                  {t("compare.feature")}
                </th>
                <th scope="col" className="py-3 text-center font-semibold">
                  <bdi>{m("pricing.free.name")}</bdi>
                </th>
                <th scope="col" className="py-3 text-center font-semibold">
                  <span className="grid justify-items-center gap-1">
                    <bdi>{m("pricing.pro.name")}</bdi>
                    {/* On a phone the page's sentence has just said it. */}
                    {state.payments ? null : <LaterBadge className="hidden sm:inline-flex" />}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              <tr>
                <th scope="row" className="py-4 pe-3 text-start font-medium">
                  {t("compare.price")}
                </th>
                <td className={`${CELL} tabular-nums`}>{m("pricing.free.price")}</td>
                <td className={`${CELL} tabular-nums`}>{t.rich("compare.month", { ...values, bdi })}</td>
              </tr>
              {comparisonRows(state).map((row) => (
                <tr key={row.key} data-row={row.key.split(".").at(-1)}>
                  <th scope="row" className="py-4 pe-3 text-start font-medium text-pretty wrap-break-word">
                    {m.rich(row.key, { ...values, bdi })}
                  </th>
                  <td className={CELL}>{mark(row.free)}</td>
                  <td className={CELL}>{mark(row.pro)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {state.payments ? (
            <Button asChild variant="primary" size="cta" className="w-full tight:control-wrap sm:w-auto">
              <Link href="/checkout/pro">{m("pricing.proLive.cta")}</Link>
            </Button>
          ) : null}
          <Link href={sitePath(locale, "/funktionen#geplant")} className={standaloneLink}>
            {t("compare.plannedLink")}
            <Icon icon={icons.next} size="sm" />
          </Link>
        </div>
      </SiteSection>
      <SiteSection id="seitenservice" title={t("service.title")} lead={t("service.lead")}>
        <div className="grid max-w-column-wide justify-items-start gap-4" data-plan="service">
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-h3 tabular-nums">{m.rich("pricing.service.from", { ...values, bdi })}</span>
            <span className="text-body text-fg-secondary">{m("pricing.service.once")}</span>
            {state.payments ? null : <LaterBadge className="self-center" />}
          </p>
          <ul className="grid gap-3">
            {(service?.lines ?? []).map((line) => (
              <li key={line.key} className="text-body text-pretty">
                {m.rich(line.key, { ...values, bdi })}
              </li>
            ))}
          </ul>
          {state.payments ? (
            <Button asChild variant="tinted" size="lg">
              <Link href="/service">{m("pricing.service.cta")}</Link>
            </Button>
          ) : null}
        </div>
      </SiteSection>
      <SiteSection id="fragen" title={m("pricing.billing.title")}>
        <dl className="grid gap-x-10 gap-y-6 md:grid-cols-2">
          {billingQuestions(state, locale).map(({ q, a }) => (
            <div key={q.key} className="grid content-start gap-1">
              <dt className="text-body font-semibold text-balance">{rich(q)}</dt>
              <dd className="text-body text-pretty text-fg-secondary">{rich(a)}</dd>
            </div>
          ))}
        </dl>
      </SiteSection>
      {structuredData}
      <div className="pt-12 md:pt-24">
        <FinalCta />
      </div>
    </SitePage>
  );
}
