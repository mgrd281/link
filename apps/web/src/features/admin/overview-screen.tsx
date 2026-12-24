"use client";

import { Avatar, Button, cn, draftIcon, Icon, icons, type KpiDelta, KpiTile, launchedIcon, personOffIcon, Segmented, Skeleton } from "@linkyo/ui";
import { type LucideIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Panel, Screen } from "@/features/app/plain-screen";
import { useNow } from "@/features/directions/poster/live-island";
import { Link } from "@/i18n/navigation";
import { paymentsEnabled } from "@/lib/flags";
import { supabaseEnabled } from "@/lib/supabase/config";
import { touchSegmented } from "@/lib/touch";

import { useActivity } from "./activity/use-activity";
import { ActivityList } from "./activity-screen";
import { bdi, isolate } from "./bidi";
import { ColumnChart, RankedBars } from "./charts";
import { ClientErrors } from "./client-errors";
import { CustomersGate, KpiSkeleton, useRefresh } from "./customers/gate";
import { TRIAL_DAYS } from "./customers/model";
import { useFigures } from "./customers/queries";
import { foldShares, REST } from "./customers/stats";
import { revenueFrom } from "./customers/trends";
import { DemoNote, FiguresWithheld, PlanBadge, StatusBadges } from "./customers/ui";
import { useCreatorRows, usePublished } from "./data";
import { tileGrid } from "./fits";
import { count, country, money, percent, signed, signedMoney, signedPoints, timeAgo } from "./format";
import { moneyShown } from "./money-shown";
import { LoadFailed } from "./orders/load";
import { useOrderMoney } from "./orders/money";
import { countOf, dueOrders, useQueues, waitingContract, type Queue } from "./queues";
import { useAdmin } from "./session";
import { SystemCard } from "./system/card";

const RANGES = ["7", "30", "90"] as const;
/** How many countries and devices have a bar of their own. */
const BARS = 6;
/** How many months the money goes back. */
const MONTHS = 6;
/** Orders due within this many hours are listed under "Needs a look". */
const DUE_HOURS = 24;

/** One thing the team may have to look at. */
interface Look {
  key: string;
  icon: LucideIcon;
  label: string;
  /** How many wait, that it is still being read or that it could not be; null where there is no such thing for this role. */
  value: number | "loading" | "failed" | null;
  href: string;
  tone: "danger" | "warning" | "neutral";
}

/** What a queue says about itself: a number only once it has been read. */
const waitingIn = <T,>(queue: Queue<T>, count: (data: T) => number): Look["value"] => (queue.status === "off" ? null : queue.status === "ready" ? count(queue.data) : queue.status);

const TILE = {
  danger: "bg-danger-subtle text-danger-strong",
  warning: "bg-warning-subtle text-warning-strong",
  neutral: "bg-canvas-muted text-fg-secondary",
};

/**
 * "Braucht Aufmerksamkeit": only what waits, with its number, and what nobody could read, as that. While something is
 * still being read it never says that nothing waits.
 */
function Attention({ looks, reading, className }: { looks: readonly Look[]; reading: boolean; className: string }) {
  const t = useTranslations("admin.overview");
  const tCrash = useTranslations("app.crash");
  const { busy: again, refresh } = useRefresh();
  const rows = looks.filter(({ value }) => value === "failed" || (typeof value === "number" && value > 0));
  const busy = reading || looks.some(({ value }) => value === "loading");
  /** What could not be read is asked for again from here, not only with the next move. */
  const failed = again || looks.some(({ value }) => value === "failed");
  return (
    <Panel title={t("attention")} id="attention-title" className={className}>
      {rows.length === 0 && !busy ? (
        <p className="flex items-center gap-2 text-small text-fg-secondary">
          <Icon icon={icons.success} size="sm" />
          {t("nothingWaiting")}
        </p>
      ) : (
        <ul data-needs-look aria-busy={busy || undefined} className="grid grid-cols-1 gap-1">
          {rows.map(({ key, icon, label, value, href, tone }) => (
            <li key={key}>
              <Link href={href} className="flex min-h-touch-target items-center gap-3 rounded-md px-2 py-2 transition-colors duration-micro hover:bg-hover focus-visible:focus-ring">
                <span className={cn("grid size-control-sm shrink-0 place-items-center rounded-md", TILE[value === "failed" ? "neutral" : tone])}>
                  <Icon icon={icon} size="sm" />
                </span>
                <span className="min-w-0 flex-1 text-small wrap-anywhere">{label}</span>
                {value === "failed" ? <span className="text-caption text-fg-secondary">{t("queueFailed")}</span> : null}
                <span className="text-body font-semibold tabular-nums">{value === "failed" ? "–" : value}</span>
                <Icon icon={icons.forward} size="sm" className="text-fg-tertiary" />
              </Link>
            </li>
          ))}
          {rows.length === 0
            ? [0, 1].map((row) => (
                <li key={row}>
                  <Skeleton className="h-control-md rounded-md" />
                </li>
              ))
            : null}
        </ul>
      )}
      {failed ? (
        <Button size="sm" icon={icons.refresh} loading={again} onClick={() => void refresh()} className="justify-self-start">
          {tCrash("retry")}
        </Button>
      ) : null}
    </Panel>
  );
}

/** The whole business at a glance: customers, revenue, growth, where people are, what needs a look. */
export function OverviewScreen() {
  const t = useTranslations("admin.overview");
  const tc = useTranslations("admin.customers");
  const ts = useTranslations("admin.security");
  const tNav = useTranslations("admin.nav");
  const tTeam = useTranslations("admin.team");
  const ui = useTranslations("ui");
  const locale = useLocale();
  const { db, me, can, role, prepared, preparedOld } = useAdmin();
  const [rangeKey, setRange] = useState<(typeof RANGES)[number]>("30");
  // `now` is the figures' own: 0 until they are read. Everything else takes this browser's clock.
  const { value, now, ready, failed, busy, withheld, viewsMeasured, viewsFailed } = useFigures({ range: Number(rangeKey), months: MONTHS });
  const clock = useNow();
  const queues = useQueues();
  /** Money has a place here: Linkyo takes payments (or this is the demo), and the role may see them. */
  const sells = moneyShown && can("billing.view");
  const loading = !ready && !failed;
  /** The customers' numbers, where they may be drawn. */
  const figures = ready && !withheld(role) ? value : null;
  // The range control stays once there were figures: a range that could not be read leaves the way back to the others.
  const [seen, setSeen] = useState(false);
  if (ready && !seen) setSeen(true);
  /** The range the numbers are of: those of the one before stay until the chosen one is read. */
  const range = figures?.signups.length ?? Number(rangeKey);
  const published = usePublished(db.token);
  const rows = useCreatorRows(db, published);
  // Page-service orders as money: only where they can exist (real accounts with payments).
  const orderMoney = useOrderMoney(paymentsEnabled && supabaseEnabled && can("orders.view") && sells, now);
  const revenue = figures && revenueFrom(figures, orderMoney.status === "ready" ? orderMoney.data : [], now);
  const devices = foldShares(figures?.devices ?? [], BARS);
  // Not listed (an error): a dash, never a 0 that reads like a count. The team's own pages count once they are read, too.
  const unlisted = (failure: boolean) => (failure ? "–" : "…");
  const unread = prepared === "failed" || prepared === "loading" ? unlisted(prepared === "failed") : null;
  const pagesCount = (status: "draft" | "ready") => unread ?? rows.filter((row) => row.status === status).length;
  // Every page somebody can open by its link, a draft that changes it beside it or not.
  const online = Object.values(db.drafts).filter((draft) => draft.server?.online).length;
  const live = unread ?? (published.status === "ready" ? count(published.pages.length + online, locale) : unlisted(published.status === "error"));
  const unknown = tc("unknownCountry");

  /** The chip of a KPI tile: an arrow, the signed change and the direction in words (never colour alone). */
  const delta = (change: number, text: string, context: string, good: KpiDelta["good"] = "up"): KpiDelta => ({
    change,
    text,
    label: ui(change > 0 ? "kpi.up" : change < 0 ? "kpi.down" : "kpi.flat"),
    context,
    good,
  });
  const vsStart = t("kpi.vsStart", { days: range });
  const vsPrevious = t("kpi.vsPrevious", { days: range });
  const trendLabel = t("kpi.trend", { days: range });
  const revenueFooter =
    orderMoney.status === "off"
      ? t.markup("kpi.revenueSubscriptions", { bdi: isolate })
      : orderMoney.status === "ready"
        ? t.markup("kpi.revenueHint", { bdi: isolate })
        : orderMoney.status === "loading"
          ? t("kpi.revenueOrdersLoading")
          : t.markup("kpi.revenueOrdersFailed", { bdi: isolate });

  // As many as the badge of the navigation counts. What is due nobody can say before this browser's clock is known.
  const openOrders = waitingIn(queues.orders, (list) => list.length);
  const due = clock === null && queues.orders.status === "ready" ? "loading" : waitingIn(queues.orders, (list) => dueOrders(list, new Date(clock ?? 0)).length);
  // What waits for the team (A-17). Orders, withdrawals and reports have deadlines and are read apart from the customers,
  // so they stand here whatever happened to those; a row counted from customers only with the figures.
  const looks: Look[] = [
    {
      key: "reports",
      icon: icons.reports,
      label: t("reportsWaiting"),
      value: waitingIn(queues.reports, (data) => data.open),
      href: "/admin/reports",
      tone: countOf(queues.reports, (data) => data.overdue) ? "danger" : "warning",
    },
    { key: "contracts", icon: icons.undo, label: t("contractsWaiting"), value: waitingIn(queues.contracts, (list) => list.filter(waitingContract).length), href: "/admin/orders?tab=contracts", tone: "danger" },
    {
      key: "orders",
      icon: icons.orders,
      // Where nothing is due yet, what is open still waits, more quietly.
      ...(due === 0 ? { label: t("ordersOpen"), value: openOrders, tone: "neutral" } : { label: t("ordersDue", { hours: DUE_HOURS }), value: due, tone: "warning" }),
      href: "/admin/orders",
    },
    {
      key: "verifications",
      icon: icons.verified,
      label: t("verificationsWaiting"),
      value: waitingIn(queues.referrals, (data) => data.verifications + data.held),
      // To the tab where something stands.
      href: countOf(queues.referrals, (data) => data.verifications) === 0 && countOf(queues.referrals, (data) => data.held) ? "/admin/referrals?tab=held" : "/admin/referrals",
      tone: "warning",
    },
    // Also with the figures from before above: who waits by now is not known.
    { key: "customers", icon: icons.customers, label: tNav("customers"), value: failed && can("customers.view") ? "failed" : null, href: "/admin/customers", tone: "neutral" },
    { key: "pastDue", icon: icons.warning, label: t("pastDue"), value: sells && figures ? figures.numbers.pastDue : null, href: "/admin/subscriptions?status=past_due", tone: "danger" },
    { key: "risky", icon: icons.security, label: t("risky"), value: can("security.view") && figures ? figures.risky : null, href: "/admin/security?filter=risky", tone: "warning" },
    {
      key: "trials",
      icon: icons.booking,
      label: t("trialsEnding", { days: TRIAL_DAYS }),
      // The team gives trials by hand, without payments too; the subscriptions' screen is only there with them.
      value: can("billing.view") && figures ? figures.trialsEnding : null,
      href: moneyShown ? "/admin/subscriptions?status=trialing" : "/admin/customers?status=trialing",
      tone: "warning",
    },
    { key: "suspended", icon: personOffIcon, label: t("suspended"), value: can("customers.view") && figures ? figures.numbers.suspended : null, href: "/admin/customers?status=suspended", tone: "neutral" },
  ];
  /** A role nothing can ever wait for (an editor without payments) has no such panel. */
  const attends = can("customers.view") || Object.values(queues).some((queue: Queue<unknown>) => queue.status !== "off");

  const views = viewsMeasured || viewsFailed;
  const tiles = [
    t("kpi.customers"),
    t("kpi.new", { days: range }),
    ...(sells ? [t("kpi.revenue"), t.markup("kpi.mrrShort", { bdi: isolate }), t("kpi.paying"), t.markup("kpi.conversion", { bdi: isolate }), t("kpi.churn", { days: range })] : []),
    t("kpi.active"),
    ...(views ? [t("kpi.views")] : []),
  ];

  const log = useActivity({ rows: 4 });
  // This browser's own entries stand between the database's, and an old one hands over more than was asked for.
  const latest = log.events.slice(0, 4);
  // Prepared pages and the team's latest work: needs no customer data, so it shows for every role.
  const teamWork = (
    <Panel
      title={t("teamWork")}
      id="team-work-title"
      action={
        <Link href="/admin/activity" className="inline-flex min-h-touch-target items-center gap-1 rounded-sm text-small font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring">
          {t("allActivity")}
          <Icon icon={icons.forward} size="sm" />
        </Link>
      }
    >
      {/* Three beside each other only where "Veröffentlicht" fits its tile; before that, one line each. */}
      <div className="@container">
        <dl className="grid grid-cols-1 gap-2 @preview:grid-cols-3">
          {(
            [
              ["published", launchedIcon, live],
              ["ready", icons.success, pagesCount("ready")],
              ["drafts", draftIcon, pagesCount("draft")],
            ] as const
          ).map(([key, icon, value]) => (
            <div key={key} className="flex items-center justify-between gap-2 rounded-md bg-canvas-muted p-3 @preview:grid @preview:justify-stretch @preview:gap-1">
              <dt className="flex min-w-0 items-center gap-1 text-caption text-fg-secondary">
                <Icon icon={icon} size="sm" className="shrink-0" />
                <span className="min-w-0 wrap-anywhere">{t(key)}</span>
              </dt>
              <dd className="text-h3 tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {prepared === "device" ? <p className="text-caption text-fg-secondary">{t("draftsHere")}</p> : null}
      {preparedOld ? <p className="text-caption text-fg-secondary">{tTeam("stale")}</p> : null}
      {log.status === "loading" ? (
        <div aria-busy className="grid grid-cols-1 gap-3">
          {[0, 1, 2].map((line) => (
            <Skeleton key={line} className="h-control-md rounded-md" />
          ))}
        </div>
      ) : log.status === "failed" ? (
        <LoadFailed onRetry={log.reload} />
      ) : latest.length > 0 ? (
        <ActivityList events={latest} now={clock} />
      ) : (
        <p className="text-small text-fg-secondary">{t("noActivity")}</p>
      )}
    </Panel>
  );

  const newestShown = can("customers.view") && (loading || figures !== null);

  // The greeting isolates the name, so a Latin name keeps its own direction in Arabic (A-23).
  const firstName = me.name.split(" ")[0] ?? me.name;

  return (
    <Screen
      title={t("title", { name: isolate(firstName) })}
      lead={t(sells ? "lead" : "leadPlain")}
      wide
      actions={
        can("pages.create") ? (
          <Button asChild variant="primary" icon={icons.add}>
            <Link href="/admin/creators">{t("newPage")}</Link>
          </Button>
        ) : null
      }
    >
      {/* The owner's; it needs no customers. "View as" another role takes it away. */}
      {role === "owner" ? <SystemCard /> : null}
      {ready && !figures ? (
        <FiguresWithheld />
      ) : (
        <>
          {/* Outside the gate: it stands, and keeps the focus, while the figures come. */}
          {ready || loading || seen ? (
            <Segmented
              label={t("range")}
              value={rangeKey}
              onValueChange={setRange}
              className={cn("justify-self-start", touchSegmented)}
              options={RANGES.map((days) => ({ value: days, label: t("days", { days: Number(days) }) }))}
            />
          ) : null}
          <CustomersGate ready={ready} failed={failed} skeleton={<KpiSkeleton labels={tiles} className={tileGrid(tiles.length)} />}>
            {() => {
              if (!figures || !revenue) return null;
              const { numbers, trends } = figures;
              return (
                <dl data-kpis aria-busy={busy || undefined} className={tileGrid(tiles.length)}>
                  <KpiTile
                    label={t("kpi.customers")}
                    value={count(trends.customers.value, locale)}
                    delta={delta(trends.customers.change, signed(trends.customers.change, locale), vsStart)}
                    trend={trends.customers.series}
                    trendLabel={trendLabel}
                    footer={t("kpi.customersHint", { active: count(numbers.active7, locale) })}
                  />
                  <KpiTile
                    label={t("kpi.new", { days: range })}
                    value={count(trends.newCustomers.value, locale)}
                    delta={delta(trends.newCustomers.change, signed(trends.newCustomers.change, locale), vsPrevious)}
                    trend={trends.newCustomers.series}
                    trendLabel={trendLabel}
                    footer={t("kpi.newHint", { perDay: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(trends.newCustomers.value / range) })}
                  />
                  {sells ? (
                    <>
                      <KpiTile
                        label={t("kpi.revenue")}
                        value={money(revenue.value, locale)}
                        delta={delta(revenue.change, signedMoney(revenue.change, locale), t("kpi.vsLastMonth"))}
                        trend={revenue.series}
                        trendLabel={t("kpi.trendMonths", { months: revenue.series.length })}
                        footer={<span data-revenue-orders={orderMoney.status}>{revenueFooter}</span>}
                      />
                      <KpiTile
                        label={t.markup("kpi.mrrShort", { bdi: isolate })}
                        value={money(trends.mrr.value, locale)}
                        delta={delta(trends.mrr.change, signedMoney(trends.mrr.change, locale), vsStart)}
                        trend={trends.mrr.series}
                        trendLabel={trendLabel}
                        footer={t("kpi.mrrHint", { arr: money(trends.mrr.value * 12, locale) })}
                      />
                      <KpiTile
                        label={t("kpi.paying")}
                        value={count(trends.paying.value, locale)}
                        delta={delta(trends.paying.change, signed(trends.paying.change, locale), vsStart)}
                        trend={trends.paying.series}
                        trendLabel={trendLabel}
                        footer={t("kpi.payingHint", { trialing: numbers.trialing })}
                      />
                      <KpiTile
                        label={t.markup("kpi.conversion", { bdi: isolate })}
                        value={percent(trends.conversion.value, locale)}
                        // The chip holds the figure alone (it runs left to right); the unit goes with the words.
                        delta={delta(trends.conversion.change, signedPoints(trends.conversion.change, locale), t("kpi.pointsContext", { context: vsStart }))}
                        trend={trends.conversion.series}
                        trendLabel={trendLabel}
                        footer={t.rich("kpi.conversionHint", { bdi })}
                      />
                      <KpiTile
                        label={t("kpi.churn", { days: range })}
                        value={percent(trends.churn.value, locale)}
                        // Fewer cancellations are the good news here.
                        delta={delta(trends.churn.change, signedPoints(trends.churn.change, locale), t("kpi.pointsContext", { context: vsPrevious }), "down")}
                        footer={t("kpi.churnHint")}
                      />
                    </>
                  ) : null}
                  {/* Only the last sign-in is on record, so last week's "active" cannot be known: no trend, rather than a made-up one. */}
                  <KpiTile
                    label={t("kpi.active")}
                    value={count(numbers.active7, locale)}
                    footer={t("kpi.activeHint", { share: percent(numbers.customers ? numbers.active7 / numbers.customers : 0, locale) })}
                  />
                  {/* Only where views are counted; a count that could not be read is no 0 and no "not measured". */}
                  {views ? (
                    <KpiTile
                      label={t("kpi.views")}
                      value={viewsMeasured ? count(numbers.views, locale) : "–"}
                      footer={viewsMeasured ? t("kpi.viewsHint", { days: 30 }) : tc("viewsFailed")}
                    />
                  ) : null}
                </dl>
              );
            }}
          </CustomersGate>
        </>
      )}

      {attends || loading || figures ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {attends ? <Attention looks={looks} reading={loading && can("customers.view")} className={loading || figures ? "lg:col-span-1" : "lg:col-span-3"} /> : null}
          {loading || figures ? (
            <Panel title={t("signupsTitle")} id="signups-title" className={attends ? "lg:col-span-2" : "lg:col-span-3"}>
              {figures ? <ColumnChart points={figures.signups} label={t("signupsTitle")} format={(value) => count(value, locale)} /> : <Skeleton className="h-(--container-menu) rounded-sm" />}
            </Panel>
          ) : null}
        </div>
      ) : null}

      {figures ? (
        <div className={cn("grid grid-cols-1 gap-6", sells ? "lg:grid-cols-4" : "lg:grid-cols-2")}>
          {sells ? (
            <Panel title={t("mrrTitle")} id="mrr-title" className="lg:col-span-2">
              <ColumnChart points={figures.mrrMonths} label={t("mrrTitle")} format={(value) => money(value, locale)} dateStyle="month" />
            </Panel>
          ) : null}
          <Panel title={t("countries")} id="countries-title">
            <RankedBars
              label={t("countries")}
              items={foldShares(figures.countries, BARS).map((share) => ({
                key: share.key,
                label: share.key === REST ? t("rest") : country(share.key === "unknown" ? "" : share.key, locale, unknown),
                value: share.value,
              }))}
              format={(value) => count(value, locale)}
            />
          </Panel>
          <Panel title={t("devices")} id="devices-title">
            <RankedBars
              label={t("devices")}
              items={devices.map((share) => ({
                key: share.key,
                label: ts(`devices.${share.key as "mobile" | "tablet" | "desktop"}`),
                value: share.value,
              }))}
              format={(value) =>
                percent(
                  value /
                    Math.max(
                      1,
                      devices.reduce((sum, share) => sum + share.value, 0),
                    ),
                  locale,
                )
              }
            />
          </Panel>
        </div>
      ) : null}

      {/* The newest customers are people: only for roles that may see customers. */}
      <div className={cn("grid grid-cols-1 gap-6", newestShown && "lg:grid-cols-2")}>
        {newestShown ? (
          <Panel
            title={t("newest")}
            id="newest-title"
            action={
              <Link href="/admin/customers" className="inline-flex min-h-touch-target items-center gap-1 rounded-sm text-small font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring">
                {t("allCustomers")}
                <Icon icon={icons.forward} size="sm" />
              </Link>
            }
          >
            {figures ? (
              <ul className="grid grid-cols-1 gap-1">
                {figures.newest.map((customer) => (
                  <li key={customer.id}>
                    <Link href={`/admin/customers/${customer.id}`} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2 py-2 hover:bg-hover focus-visible:focus-ring">
                      {/* The person keeps a line's words together; badges without room beside them go below. */}
                      <span className="flex min-w-0 grow items-center gap-3">
                        <Avatar name={customer.name} size="sm" />
                        <span className="grid min-w-0 grow">
                          <bdi className="text-left text-small font-medium wrap-anywhere [[dir=rtl]_&]:text-right">{customer.name}</bdi>
                          <span className="text-caption text-pretty text-fg-tertiary">
                            {country(customer.country, locale, unknown)} · {timeAgo(customer.createdAt, now, locale)}
                          </span>
                        </span>
                      </span>
                      <span className="ms-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                        <PlanBadge customer={customer} />
                        <StatusBadges customer={customer} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div aria-busy className="grid grid-cols-1 gap-1">
                {[0, 1, 2, 3, 4].map((line) => (
                  <Skeleton key={line} className="h-control-lg rounded-md" />
                ))}
              </div>
            )}
          </Panel>
        ) : null}
        {teamWork}
      </div>
      {figures ? <DemoNote /> : null}
      <ClientErrors />
    </Screen>
  );
}
