"use client";

import { Avatar, Badge, DataList, Icon, icons, KpiTile, recurringIcon } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";

import { Panel, Screen } from "@/features/app/plain-screen";
import { Link } from "@/i18n/navigation";

import { bdi, isolate } from "./bidi";
import { ColumnChart } from "./charts";
import { CustomersGate, KpiSkeleton } from "./customers/gate";
import { monthlyRevenue, PLAN_PRICE, SUBSCRIPTION_STATUSES, subscriptionSource, type Customer } from "./customers/model";
import { useCustomersPage, useFigures } from "./customers/queries";
import { DemoNote, RewardsFailed, RowName, StatusBadges } from "./customers/ui";
import { FilterSegments } from "./filter-segments";
import { tileGrid } from "./fits";
import { count, date, money, percent, signed, signedMoney } from "./format";
import { HiddenScreen } from "./hidden-screen";
import { moneyShown } from "./money-shown";
import { Pager, useGivenPages } from "./pager";
import { useAdmin } from "./session";
import { oneOf, pageNumber, useUrlState } from "./url-state";

const FILTERS = ["all", ...SUBSCRIPTION_STATUSES] as const;
/** `/admin/subscriptions?status=past_due&page=2`. */
const FIELDS = { status: oneOf(FILTERS, "all"), page: pageNumber };
const TILES = tileGrid(4);
/** The trends of this screen compare with 30 days ago; the chart goes back a year. */
const RANGE = 30;
const MONTHS = 12;

/** Where the plan comes from: Stripe (paid) or the team (free of charge). */
function SourceBadge({ customer }: { customer: Customer }) {
  const tSource = useTranslations("admin.customer.sources");
  const source = subscriptionSource(customer);
  return source ? (
    <Badge size="sm" tone={source === "stripe" ? "primary" : "outline"} data-source={source}>
      {tSource.rich(source, { bdi })}
    </Badge>
  ) : (
    "–"
  );
}

/** Revenue and every Pro plan (paid through Stripe or given by the team): what comes in, what's at risk. */
export function SubscriptionsScreen() {
  const t = useTranslations("admin.subscriptions");
  const { can } = useAdmin();
  if (!can("billing.view")) return <HiddenScreen title={t("title")} />;
  // Whatever the role: before Linkyo takes payments there are no subscriptions.
  return moneyShown ? <Subscriptions /> : <HiddenScreen title={t("title")} lead={t.rich("noPayments", { bdi })} />;
}

function Subscriptions() {
  const t = useTranslations("admin.subscriptions");
  const to = useTranslations("admin.overview");
  const tc = useTranslations("admin.customers");
  const ui = useTranslations("ui");
  const locale = useLocale();
  const [{ status: filter, page }, set] = useUrlState(FIELDS);
  const { value: figures, ...counted } = useFigures({ range: RANGE, months: MONTHS });
  // Every Pro plan, the newest first.
  const { value: list, now, rewards, proForLife, ...listed } = useCustomersPage({ search: "", plans: ["pro"], statuses: filter === "all" ? [] : [filter], country: "", sort: "started", page });
  const turn = useGivenPages(page, { value: list, ...listed }, set);
  /** Nobody fitted the filter before; that says nothing about the one on its way. */
  const searching = listed.busy && list?.total === 0;
  /** Only the rows of this filter or page could not be read: the figures and the other filters stay, the note is by them. */
  const lost = listed.failed && list?.page !== page;
  const loading = <DataList label={t.markup("list", { bdi: isolate })} items={[]} columnsFrom="xl" loading loadingRows={5} />;
  const vsStart = to("kpi.vsStart", { days: RANGE });
  const word = (change: number) => ui(change > 0 ? "kpi.up" : change < 0 ? "kpi.down" : "kpi.flat");

  return (
    <Screen title={t("title")} lead={t.rich("lead", { bdi })} wide>
      <CustomersGate
        ready={counted.ready && (listed.ready || lost)}
        failed={counted.failed || (listed.failed && !lost)}
        skeleton={
          <>
            <KpiSkeleton labels={[to.markup("kpi.mrrShort", { bdi: isolate }), t("paying"), t("trialing"), t("pastDue")]} className={TILES} />
            {loading}
          </>
        }
      >
        {() => {
          if (!figures) return null;
          const { numbers, trends, states } = figures;
          const arpu = trends.paying.value ? trends.mrr.value / trends.paying.value : 0;
          return (
            <>
              <dl data-kpis className={TILES}>
                <KpiTile
                  label={to.markup("kpi.mrrShort", { bdi: isolate })}
                  value={money(trends.mrr.value, locale)}
                  delta={{ change: trends.mrr.change, text: signedMoney(trends.mrr.change, locale), label: word(trends.mrr.change), context: vsStart }}
                  trend={trends.mrr.series}
                  trendLabel={to("kpi.trend", { days: RANGE })}
                  footer={t("arr", { arr: money(trends.mrr.value * 12, locale) })}
                />
                <KpiTile
                  label={t("paying")}
                  value={count(trends.paying.value, locale)}
                  delta={{ change: trends.paying.change, text: signed(trends.paying.change, locale), label: word(trends.paying.change), context: vsStart }}
                  trend={trends.paying.series}
                  trendLabel={to("kpi.trend", { days: RANGE })}
                  footer={t("arpu", { arpu: money(arpu, locale, true) })}
                />
                {/* Trials and failed payments are states of today: the records hold no history of them, so no trend. */}
                <KpiTile label={t("trialing")} value={count(numbers.trialing, locale)} footer={t.rich("trialingHint", { bdi })} />
                <KpiTile
                  label={t("pastDue")}
                  value={count(numbers.pastDue, locale)}
                  footer={numbers.pastDue ? <span className="font-semibold text-danger-strong">{t("pastDueHint")}</span> : t("pastDueHint")}
                />
              </dl>
              {/* Rewards from the invite program: shown here so nobody adds them in, never part of the numbers above. */}
              <p className="-mt-2 flex items-center gap-2 text-small text-fg-secondary">
                <Icon icon={icons.invite} size="sm" className="shrink-0" />
                <span>{t.rich("proForLife", { count: rewards === "ready" ? count(proForLife, locale) : "–", bdi })}</span>
              </p>
              {rewards === "error" ? <RewardsFailed /> : null}

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <Panel title={t("mrrTitle")} id="mrr-months-title">
                  <ColumnChart points={figures.mrrMonths} label={t("mrrTitle")} format={(value) => money(value, locale)} dateStyle="month" />
                </Panel>
                <Panel title={t("plans")} id="plans-title">
                  <ul className="grid grid-cols-1 gap-2">
                    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border border-line p-3">
                      <span className="grid min-w-0 grow basis-32">
                        <span className="text-small font-semibold">{tc("plans.free")}</span>
                        <span className="text-caption text-fg-secondary">{t("freeHint")}</span>
                      </span>
                      <span className="text-body font-semibold tabular-nums">{money(PLAN_PRICE.free, locale)}</span>
                    </li>
                    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border border-line p-3">
                      <span className="grid min-w-0 grow basis-32">
                        <span className="text-small font-semibold">Pro</span>
                        <span className="text-caption text-fg-secondary">{t("proHint")}</span>
                      </span>
                      <span className="text-body font-semibold tabular-nums">
                        {money(PLAN_PRICE.pro, locale, true)}
                        <span className="text-caption font-regular text-fg-secondary"> / {t("month")}</span>
                      </span>
                    </li>
                  </ul>
                  <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,var(--spacing-24)),1fr))] gap-2">
                    <div className="grid grid-cols-1 gap-1 rounded-md bg-canvas-muted p-3">
                      <dt className="flex items-center gap-1 text-caption text-fg-secondary">
                        <Icon icon={recurringIcon} size="sm" className="shrink-0" />
                        <span className="min-w-0 wrap-anywhere">{t.rich("conversion", { bdi })}</span>
                      </dt>
                      <dd className="text-h3 tabular-nums">{percent(trends.conversion.value, locale)}</dd>
                    </div>
                    <div className="grid grid-cols-1 gap-1 rounded-md bg-canvas-muted p-3">
                      <dt className="flex items-center gap-1 text-caption text-fg-secondary">
                        <Icon icon={icons.decrease} size="sm" className="shrink-0" />
                        <span className="min-w-0 wrap-anywhere">{t.rich("churn", { bdi })}</span>
                      </dt>
                      <dd className="text-h3 tabular-nums">{percent(trends.churn.value, locale)}</dd>
                    </div>
                  </dl>
                </Panel>
              </div>

              <section aria-labelledby="list-title" aria-busy={listed.busy || undefined} className="grid grid-cols-1 gap-4">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h2 id="list-title" tabIndex={-1} className="text-title outline-none">
                    {t.markup("list", { bdi: isolate })}
                  </h2>
                  <span className="text-small text-fg-secondary">{list && !searching ? t("count", { count: list.total }) : ""}</span>
                </div>
                {/* One line; with counts. Wider than a phone in German: it scrolls sideways inside itself, never the page. */}
                <FilterSegments
                  label={t("filter")}
                  value={filter}
                  onValueChange={(next) => set({ status: next, page: 0 })}
                  formatCount={(value) => count(value, locale)}
                  options={FILTERS.map((value) => ({
                    value,
                    label: value === "all" ? tc("all") : tc(`subscription.${value}`),
                    count: states[value === "all" ? "pro" : value],
                  }))}
                />
                <CustomersGate ready={listed.ready} failed={lost} turned skeleton={loading}>
                  {() =>
                    searching || !list ? (
                      loading
                    ) : list.total === 0 ? (
                      <p className="flex items-center gap-2 text-small text-fg-secondary">
                        <Icon icon={icons.billing} size="sm" />
                        {t("empty")}
                      </p>
                    ) : (
                      <DataList
                        label={t.markup("list", { bdi: isolate })}
                        linkAs={Link}
                        // Six values beside a name: as columns only on a laptop, each as wide as its widest value.
                        sizing="content"
                        columnsFrom="xl"
                        items={list.rows.map((customer) => {
                          const sub = customer.subscription;
                          const next = sub.status === "trialing" ? sub.trialEndsAt : sub.status === "canceled" ? undefined : sub.renewsAt;
                          return {
                            id: customer.id,
                            href: `/admin/customers/${customer.id}`,
                            title: <RowName>{customer.name}</RowName>,
                            leading: <Avatar name={customer.name} size="sm" />,
                            trailing: <StatusBadges customer={customer} />,
                            fields: [
                              { label: t.markup("columns.source", { bdi: isolate }), value: <SourceBadge customer={customer} /> },
                              { label: t("columns.since"), value: sub.startedAt ? date(sub.startedAt, locale) : "–" },
                              { label: t("columns.next"), value: next ? date(next, locale) : "–" },
                              { label: t("columns.invoices"), value: count(sub.invoiceCount ?? sub.invoices.length, locale), numeric: true },
                              { label: t("columns.mrr"), value: money(monthlyRevenue(customer, now), locale, true), numeric: true },
                            ],
                          };
                        })}
                        footer={turn.pages > 1 ? <Pager label={tc("pagination")} top="list-title" {...turn} /> : null}
                      />
                    )
                  }
                </CustomersGate>
              </section>
              <p className="flex items-start gap-2 text-caption text-fg-tertiary">
                <Icon icon={icons.info} size="sm" className="mt-0.5 shrink-0" />
                <span>{t.rich("teamNote", { bdi })}</span>
              </p>
              <DemoNote />
            </>
          );
        }}
      </CustomersGate>
    </Screen>
  );
}
