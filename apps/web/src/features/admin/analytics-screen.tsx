"use client";

import { KpiTile } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import type { CSSProperties } from "react";

import { Panel, Screen } from "@/features/app/plain-screen";

import { bdi, isolate } from "./bidi";
import { CohortGrid, ColumnChart, RankedBars } from "./charts";
import { CustomersGate, KpiSkeleton } from "./customers/gate";
import { useAnalytics } from "./customers/queries";
import { foldShares, REST, type Share } from "./customers/stats";
import { DemoNote, FiguresWithheld } from "./customers/ui";
import { tileGrid } from "./fits";
import { count, country, percent } from "./format";
import { HiddenScreen } from "./hidden-screen";
import { LoadingTimes } from "./loading-times";
import { useAdmin } from "./session";

const TILES = tileGrid(4);

/** Growth, activation, retention and who the customers are: the numbers behind product decisions. */
export function AdminAnalyticsScreen({ vitals = false }: { vitals?: boolean }) {
  const t = useTranslations("admin.analytics");
  const { can } = useAdmin();
  return can("analytics.view") ? <Analytics vitals={vitals} /> : <HiddenScreen title={t("title")} />;
}

function Analytics({ vitals }: { vitals: boolean }) {
  const t = useTranslations("admin.analytics");
  const tc = useTranslations("admin.customers");
  const tk = useTranslations("app.welcome.kinds");
  const locale = useLocale();
  const { role } = useAdmin();
  const { value, ready, failed, withheld, viewsMeasured, viewsFailed } = useAnalytics();
  const unknown = tc("unknownCountry");
  // Everything past the top entries folds into REST, never into a value such as the page kind "other".
  const label = (key: string, map: (key: string) => string) => (key === REST ? t("rest") : map(key));
  const breakdown = (counts: readonly Share[], map: (key: string) => string, top = 6) => foldShares(counts, top).map((share) => ({ key: share.key, label: label(share.key, map), value: share.value }));
  // Never a 0 where nothing was measured or read: a dash, and under it why.
  const noViews = viewsFailed ? tc("viewsFailed") : t("kpi.notMeasured");

  return (
    <Screen title={t("title")} lead={t("lead")} wide>
      {ready && withheld(role) ? (
        <FiguresWithheld />
      ) : (
        <CustomersGate ready={ready} failed={failed} skeleton={<KpiSkeleton labels={[t("kpi.views"), t("kpi.clicks"), t("kpi.ctr"), t("kpi.visitedPages")]} className={TILES} />}>
          {() => {
            if (!value) return null;
            // Page visits and clicks are those of the last 30 days: the demo's sample numbers, or real accounts' once they are measured.
            const { customers, funnel: steps, views, clicks, visited } = value;
            const asShare = (part: number) => percent(part / (customers || 1), locale);
            return (
              <>
                <section aria-labelledby="a-pages-title" className="grid grid-cols-1 gap-3">
                  <h2 id="a-pages-title" className="text-title">
                    {t("pages")}
                  </h2>
                  <dl data-kpis className={TILES}>
                    <KpiTile label={t("kpi.views")} value={viewsMeasured ? count(views, locale) : "–"} footer={viewsMeasured ? t("kpi.window", { days: 30 }) : noViews} />
                    <KpiTile label={t("kpi.clicks")} value={viewsMeasured ? count(clicks, locale) : "–"} footer={viewsMeasured ? t("kpi.window", { days: 30 }) : noViews} />
                    <KpiTile label={t("kpi.ctr")} value={viewsMeasured && views > 0 ? percent(clicks / views, locale) : "–"} footer={viewsMeasured ? t.rich("kpi.ctrHint", { bdi }) : noViews} />
                    <KpiTile label={t("kpi.visitedPages")} value={viewsMeasured ? count(visited, locale) : "–"} footer={viewsMeasured ? t("kpi.window", { days: 30 }) : noViews} />
                  </dl>
                </section>
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <Panel title={t("weekly")} id="weekly-title">
                    <ColumnChart points={value.weeks} label={t("weekly")} format={(value) => count(value, locale)} />
                  </Panel>
                  <Panel title={t.markup("funnel", { bdi: isolate })} id="funnel-title">
                    <ol className="grid grid-cols-1 gap-3">
                      {steps.map((step, index) => {
                        const first = Math.max(1, steps[0]?.value ?? 0);
                        const before = steps[index - 1]?.value;
                        return (
                          <li key={step.key} className="grid grid-cols-1 gap-1">
                            <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-small">
                              <span>{t.rich(`steps.${step.key}`, { bdi, count: 3 })}</span>
                              <span className="text-fg-secondary tabular-nums">
                                {count(step.value, locale)} · {percent(step.value / first, locale)}
                                {before ? <span className="text-fg-tertiary"> ({t("ofPrevious", { share: percent(step.value / before, locale) })})</span> : null}
                              </span>
                            </div>
                            <span aria-hidden className="block h-3 overflow-hidden rounded-full bg-canvas-muted">
                              <span className="block h-full w-(--w) rounded-full bg-link" style={{ "--w": `${(step.value / first) * 100}%` } as CSSProperties} />
                            </span>
                          </li>
                        );
                      })}
                    </ol>
                    <p className="text-caption text-fg-tertiary">{t("funnelNote")}</p>
                    {/* Visits are no step: "On Pro" must not hang on a number real accounts do not measure yet. */}
                    <p data-visits className="text-small text-fg-secondary">
                      {viewsMeasured ? t.rich("visited", { count: count(visited, locale), bdi }) : viewsFailed ? noViews : t.rich("visitedNotMeasured", { bdi })}
                    </p>
                  </Panel>
                </div>

                <Panel title={t("retention")} id="retention-title">
                  <CohortGrid rows={value.cohorts} label={t("retention")} />
                  <p className="text-caption text-fg-tertiary">{t("retentionNote")}</p>
                </Panel>

                <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
                  <Panel title={t("countries")} id="a-countries-title">
                    <RankedBars label={t("countries")} items={breakdown(value.countries, (key) => country(key === "unknown" ? "" : key, locale, unknown), 8)} format={asShare} />
                  </Panel>
                  <Panel title={t("kinds")} id="a-kinds-title">
                    <RankedBars label={t("kinds")} items={breakdown(value.kinds, (key) => (tk.has(`${key}.label`) ? tk(`${key}.label`) : key), 8)} format={asShare} />
                  </Panel>
                  <Panel title={t("templates")} id="a-templates-title">
                    <RankedBars label={t("templates")} items={breakdown(value.templates, (key) => (key === "none" ? t("none") : key === "other" ? tk("other.label") : key.charAt(0).toUpperCase() + key.slice(1)))} format={asShare} />
                  </Panel>
                  <Panel title={t("systems")} id="a-systems-title">
                    <RankedBars label={t("systems")} items={breakdown(value.systems, (key) => key)} format={asShare} />
                  </Panel>
                  <Panel title={t("languages")} id="a-languages-title">
                    <RankedBars
                      label={t("languages")}
                      items={breakdown(value.languages, (key) => new Intl.DisplayNames([locale], { type: "language" }).of(key) ?? key)}
                      format={asShare}
                    />
                  </Panel>
                  <Panel title={t("browsers")} id="a-browsers-title">
                    <RankedBars label={t("browsers")} items={breakdown(value.browsers, (key) => key)} format={asShare} />
                  </Panel>
                </div>
                <DemoNote />
              </>
            );
          }}
        </CustomersGate>
      )}
      {/* Its own numbers: it does not wait for the customers' figures, and a role without them sees it too. */}
      {vitals ? <LoadingTimes /> : null}
    </Screen>
  );
}
