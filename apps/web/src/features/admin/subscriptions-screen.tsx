"use client";

import { Avatar, Badge, DataList, Icon, icons, KpiTile, recurringIcon } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { Panel, Screen } from "@/features/app/screen";
import { Link } from "@/i18n/navigation";

import { bdi, isolate } from "./bidi";
import { ColumnChart } from "./charts";
import { useCustomers } from "./customers/data";
import { CustomersGate, KpiSkeleton } from "./customers/gate";
import { hasProForLife, monthlyRevenue, PLAN_PRICE, SUBSCRIPTION_STATUSES, subscriptionSource, type Customer } from "./customers/model";
import { kpis, mrrByMonth } from "./customers/stats";
import { kpiTrends } from "./customers/trends";
import { DemoNote, RewardsFailed, RowName, StatusBadges } from "./customers/ui";
import { FilterSegments } from "./filter-segments";
import { tileGrid } from "./fits";
import { count, date, money, PAGE_SIZE, percent, signed, signedMoney } from "./format";
import { HiddenScreen } from "./hidden-screen";
import { moneyShown } from "./money-shown";
import { Pager, stepped } from "./pager";
import { useAdmin } from "./session";
import { oneOf, pageNumber, useUrlState } from "./url-state";

const FILTERS = ["all", ...SUBSCRIPTION_STATUSES] as const;
/** `/admin/subscriptions?status=past_due&page=2`. */
const FIELDS = { status: oneOf(FILTERS, "all"), page: pageNumber };
const TILES = tileGrid(4);
/** The trends of this screen compare with 30 days ago. */
const RANGE = 30;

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
  const { customers, now, ready, failed, rewards } = useCustomers();
  const [{ status: filter, page }, set] = useUrlState(FIELDS);
  const numbers = useMemo(() => kpis(customers, now, RANGE), [customers, now]);
  const trends = useMemo(() => kpiTrends(customers, now, RANGE), [customers, now]);
  const months = useMemo(() => mrrByMonth(customers, now, 12), [customers, now]);
  const plans = useMemo(() => customers.filter((customer) => customer.subscription.plan !== "free").sort((a, b) => (b.subscription.startedAt ?? "").localeCompare(a.subscription.startedAt ?? "")), [customers]);
  const paid = useMemo(() => plans.filter((customer) => filter === "all" || customer.subscription.status === filter), [plans, filter]);
  const pages = Math.max(1, Math.ceil(paid.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const shown = paid.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);
  const arpu = numbers.paying ? numbers.mrr / numbers.paying : 0;
  // Rewards from the invite program: shown here so nobody adds them in, never part of the numbers above.
  const proForLife = useMemo(() => customers.filter(hasProForLife).length, [customers]);
  const vsStart = to("kpi.vsStart", { days: RANGE });
  const word = (change: number) => ui(change > 0 ? "kpi.up" : change < 0 ? "kpi.down" : "kpi.flat");

  return (
    <Screen title={t("title")} lead={t.rich("lead", { bdi })} wide>
      <CustomersGate
        ready={ready}
        failed={failed}
        skeleton={
          <>
            <KpiSkeleton labels={[to.markup("kpi.mrrShort", { bdi: isolate }), t("paying"), t("trialing"), t("pastDue")]} className={TILES} />
            <DataList label={t.markup("list", { bdi: isolate })} items={[]} columnsFrom="xl" loading loadingRows={5} />
          </>
        }
      >
        {() => (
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
            <p className="-mt-2 flex items-center gap-2 text-small text-fg-secondary">
              <Icon icon={icons.invite} size="sm" className="shrink-0" />
              <span>{t.rich("proForLife", { count: rewards === "ready" ? count(proForLife, locale) : "–", bdi })}</span>
            </p>
            {rewards === "error" ? <RewardsFailed /> : null}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Panel title={t("mrrTitle")} id="mrr-months-title">
                <ColumnChart points={months} label={t("mrrTitle")} format={(value) => money(value, locale)} dateStyle="month" />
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
                    <dd className="text-h3 tabular-nums">{percent(numbers.conversion, locale)}</dd>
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

            <section aria-labelledby="list-title" className="grid grid-cols-1 gap-4">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 id="list-title" tabIndex={-1} className="text-title outline-none">
                  {t.markup("list", { bdi: isolate })}
                </h2>
                <span className="text-small text-fg-secondary">{t("count", { count: paid.length })}</span>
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
                  count: value === "all" ? plans.length : plans.filter((customer) => customer.subscription.status === value).length,
                }))}
              />
              {paid.length === 0 ? (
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
                  items={shown.map((customer) => {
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
                        { label: t("columns.invoices"), value: count(sub.invoices.length, locale), numeric: true },
                        { label: t("columns.mrr"), value: money(monthlyRevenue(customer, now), locale, true), numeric: true },
                      ],
                    };
                  })}
                  footer={
                    pages > 1 ? (
                      <Pager label={tc("pagination")} page={current} pages={pages} top="list-title" onStep={(step) => set((now) => ({ page: stepped(now.page, step, pages) }))} />
                    ) : null
                  }
                />
              )}
            </section>
            <p className="flex items-start gap-2 text-caption text-fg-tertiary">
              <Icon icon={icons.info} size="sm" className="mt-0.5 shrink-0" />
              <span>{t.rich("teamNote", { bdi })}</span>
            </p>
            <DemoNote />
          </>
        )}
      </CustomersGate>
    </Screen>
  );
}
