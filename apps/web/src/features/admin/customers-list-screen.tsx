"use client";

import { tokens } from "@linkyo/tokens";
import {
  type ActiveFilter,
  ActiveFilters,
  Avatar,
  Badge,
  Button,
  DataList,
  EmptyState,
  FilterChip,
  FilterGroup,
  FilterSheet,
  icons,
  Select,
  TextField,
  toast,
} from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { Screen } from "@/features/app/screen";
import { useMediaQuery } from "@/features/app/use-media-query";
import { Link } from "@/i18n/navigation";
import { haptic } from "@/lib/haptics";

import { useConsoleActions } from "./actions";
import { bdi, isolate } from "./bidi";
import { useCustomers } from "./customers/data";
import { CustomersGate } from "./customers/gate";
import { hasProForLife, monthlyRevenue, type Customer } from "./customers/model";
import { customersCsv } from "./customers/stats";
import { DemoNote, PlanBadge, RewardsFailed, RowName, StatusBadges } from "./customers/ui";
import { WRAPS } from "./fits";
import { count, country, date, money, PAGE_SIZE, timeAgo } from "./format";
import { HiddenScreen } from "./hidden-screen";
import { STEP_UP_CANCELLED } from "./mfa/step-up";
import { moneyShown } from "./money-shown";
import { focusLine, Pager, stepped } from "./pager";
import { useAdmin } from "./session";
import { countryCode, oneOf, pageNumber, someOf, useSearchText, useUrlState } from "./url-state";

const STATUSES = ["active", "trialing", "past_due", "canceled", "suspended", "device"] as const;
type Status = (typeof STATUSES)[number];
const PLANS = ["free", "pro"] as const;
type PlanFilter = (typeof PLANS)[number];
/** The orders of the list; by revenue only where the role sees money, by views only where they are measured. */
const SORTS = ["newest", "lastSeen", "revenue", "views"] as const;
type Sort = (typeof SORTS)[number];

/** `/admin/customers?plan=pro&status=past_due,suspended&country=DE&sort=lastSeen&page=2&q=1`; `q` says only that somebody searched. */
const FIELDS = { plan: someOf(PLANS), status: someOf(STATUSES), country: countryCode, sort: oneOf(SORTS, "newest"), page: pageNumber };

/** The line with the number of customers: it stands whatever the filters leave. */
const COUNT_ID = "customers-count";

const matchesStatus = (customer: Customer, status: Status) => {
  if (status === "suspended") return customer.status === "suspended";
  if (status === "device") return customer.source === "device";
  return customer.subscription.status === status;
};

/** Pro for life from invites: a reward beside the plan (the plan stays Free, it is never revenue). */
function ProForLifeBadge({ customer }: { customer: Customer }) {
  const t = useTranslations("admin.customers");
  return hasProForLife(customer) ? (
    <Badge size="sm" tone="outline">
      {t.rich("proForLife", { bdi })}
    </Badge>
  ) : null;
}

/**
 * For roles without `customers.view` (editors): customers and their e-mail addresses stay hidden,
 * also when the address is typed in directly.
 */
export function CustomersHidden() {
  const t = useTranslations("admin.customers");
  return <HiddenScreen title={t("noAccessTitle")} lead={t("noAccessLead")} />;
}

/** Every customer: search, filter, sort, open one; export what you see as CSV (owners and admins, logged). */
export function CustomersListScreen() {
  const { can } = useAdmin();
  return can("customers.view") ? <CustomersList /> : <CustomersHidden />;
}

/** Turns one value on or off in a list; the address keeps them in their own order. */
const toggled = <T,>(chosen: readonly T[], value: T): readonly T[] => (chosen.includes(value) ? chosen.filter((other) => other !== value) : [...chosen, value]);

/**
 * Phones first (A-11): the search stays at the top while the list scrolls, the filters sit behind one
 * button in a sheet (chips for plan and status, a select for the country and the order), the filters
 * that are on show as removable chips, and the customers are readable cards that line up as columns
 * from md. 25 per page. All of it stands in the address, so the way back from a customer leads to the same rows.
 */
function CustomersList() {
  const t = useTranslations("admin.customers");
  const ui = useTranslations("ui");
  const locale = useLocale();
  const { can } = useAdmin();
  const actions = useConsoleActions();
  const { customers, now, ready, failed, viewsMeasured, viewsFailed, rewards } = useCustomers();
  const billing = moneyShown && can("billing.view");
  const sorts = SORTS.filter((value) => (value === "views" ? viewsMeasured : value === "revenue" ? billing : true));
  const [{ plan: plans, status: statuses, country: place, sort: chosenSort, page }, set] = useUrlState(FIELDS);
  const [query, setQuery] = useSearchText();
  // An order that is not offered here (a link from a colleague who sees money) is the usual one.
  const sort: Sort = sorts.includes(chosenSort) ? chosenSort : "newest";
  const unknown = t("unknownCountry");
  // A card shows what tells customers apart at a glance; from xl the rows are columns, and every one has room.
  const wide = useMediaQuery(`(width >= ${String(tokens.breakpoint.xl / 16)}rem)`);
  // Beside the filter button a phone's field cuts a hint of four words; the field's name says the rest.
  const roomy = useMediaQuery(`(width >= ${String(tokens.breakpoint.sm / 16)}rem)`);

  const countries = useMemo(
    () => [...new Set(customers.map((customer) => customer.country).filter(Boolean))].sort((a, b) => country(a, locale, unknown).localeCompare(country(b, locale, unknown), locale)),
    [customers, locale, unknown],
  );
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = customers.filter(
      (customer) =>
        (plans.length === 0 || plans.includes(customer.subscription.plan)) &&
        (statuses.length === 0 || statuses.some((status) => matchesStatus(customer, status))) &&
        (!place || customer.country === place) &&
        (!needle ||
          customer.name.toLowerCase().includes(needle) ||
          (customer.email ?? "").includes(needle) ||
          customer.username.includes(needle) ||
          customer.logins.some((login) => login.ip.startsWith(needle))),
    );
    const by: Record<Sort, (a: Customer, b: Customer) => number> = {
      newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
      lastSeen: (a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt),
      revenue: (a, b) => monthlyRevenue(b, now) - monthlyRevenue(a, now) || b.createdAt.localeCompare(a.createdAt),
      views: (a, b) => b.usage.views30 - a.usage.views30,
    };
    return list.sort(by[sort]);
  }, [customers, query, plans, statuses, place, sort, now]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const shown = filtered.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);
  // Any change of the filters starts at the first page again; so does typing (`useSearchText`).
  const changed = (patch: Partial<{ plan: readonly PlanFilter[]; status: readonly Status[]; country: string; sort: Sort }>) => set({ ...patch, page: 0 });
  const togglePlan = (plan: PlanFilter) => set((now) => ({ plan: toggled(now.plan, plan), page: 0 }));
  const toggleStatus = (status: Status) => set((now) => ({ status: toggled(now.status, status), page: 0 }));
  const planLabel = (plan: PlanFilter) => (plan === "pro" ? "Pro" : t("plans.free"));
  const clear = () => changed({ plan: [], status: [], country: "" });
  /** The chip under the search that did this is gone with it: the focus goes to the number of what is left. */
  const away = (remove: () => void) => () => {
    remove();
    focusLine(COUNT_ID);
  };
  const active: ActiveFilter[] = [
    ...plans.map((plan) => ({ key: `plan:${plan}`, label: planLabel(plan), onRemove: away(() => togglePlan(plan)) })),
    ...statuses.map((status) => ({ key: `status:${status}`, label: t(`filters.${status}`), onRemove: away(() => toggleStatus(status)) })),
    ...(place ? [{ key: `country:${place}`, label: country(place, locale, unknown), onRemove: away(() => changed({ country: "" })) }] : []),
  ];

  /** Logged first (who exported how many rows); no log, no file. Cells a spreadsheet would run stay text. */
  const exportCsv = async () => {
    const logged = await actions.exported(filtered.length);
    if (logged === STEP_UP_CANCELLED) return;
    if (!logged) {
      toast({ title: t("exportFailed"), tone: "danger" });
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([customersCsv(filtered, now, { views: viewsMeasured })], { type: "text/csv" }));
    link.download = "linkyo-customers.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  return (
    <Screen
      title={t("title")}
      lead={t.rich("lead", { bdi })}
      wide
      actions={
        can("customers.export") ? (
          <Button icon={icons.download} className={WRAPS.md} onClick={() => void exportCsv()} disabled={!ready || failed || !filtered.length}>
            {t.rich("export", { bdi })}
          </Button>
        ) : null
      }
    >
      {/* Flush under the phone's header (top-16) on a solid band; at the top of the window on laptops. */}
      <div data-customer-search className="layer-sticky sticky top-16 -mx-4 -mt-2 grid grid-cols-1 gap-3 bg-canvas px-4 py-2 md:-mx-8 md:px-8 lg:top-0">
        <div className="flex items-end gap-2">
          <TextField
            label={t("search")}
            hideLabel
            icon={icons.search}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={roomy ? t.markup("searchHint", { bdi: isolate }) : t("searchShort")}
            type="search"
            autoComplete="off"
            // 48 px tall to a finger, 40 with a mouse on a laptop.
            size="auto"
            className="min-w-0 flex-1"
          />
          <FilterSheet
            title={ui("filter.title")}
            activeCount={active.length}
            activeLabel={(value) => ui("filter.active", { count: value })}
            resetLabel={ui("filter.reset")}
            doneLabel={ready ? t("showResults", { count: filtered.length }) : ui("filter.done")}
            closeLabel={ui("filter.close")}
            onReset={clear}
            onDragClose={haptic}
            // As tall as the search field beside it (48 px, 40 with a mouse on a laptop).
            className="h-control-lg shrink-0 lg:pointer-fine:h-control-md"
          >
            <FilterGroup legend={t("plan")}>
              {PLANS.map((plan) => (
                <FilterChip key={plan} label={planLabel(plan)} selected={plans.includes(plan)} onToggle={() => togglePlan(plan)} />
              ))}
            </FilterGroup>
            <FilterGroup legend={t("status")}>
              {STATUSES.map((status) => (
                <FilterChip key={status} label={t(`filters.${status}`)} selected={statuses.includes(status)} onToggle={() => toggleStatus(status)} />
              ))}
            </FilterGroup>
            <Select
              label={t("country")}
              value={place}
              onValueChange={(next) => changed({ country: next })}
              placeholder={t("all")}
              options={countries.map((code) => ({ value: code, label: country(code, locale, unknown) }))}
              size="auto"
            />
            <Select label={t("sort")} value={sort} onValueChange={(next) => changed({ sort: next })} options={sorts.map((value) => ({ value, label: t(`sorts.${value}`) }))} size="auto" />
          </FilterSheet>
        </div>
        <ActiveFilters label={ui("filter.activeList")} filters={active} removeLabel={(filter) => ui("filter.remove", { filter })} clearLabel={ui("filter.clear")} onClear={away(clear)} />
      </div>

      <div className="-mt-3 grid grid-cols-1 gap-1">
        <p id={COUNT_ID} tabIndex={-1} role="status" className="scroll-mt-24 text-small text-fg-secondary outline-none">
          {ready ? t("results", { count: filtered.length }) : ""}
          {ready && sort !== "newest" ? <span className="text-fg-tertiary"> · {t(`sorts.${sort}`)}</span> : null}
        </p>
        {/* Once for the whole list: its rows then hold a dash. */}
        {viewsFailed ? <p className="text-small text-fg-secondary">{t("viewsFailed")}</p> : null}
        {rewards === "error" ? <RewardsFailed /> : null}
      </div>

      <CustomersGate ready={ready} failed={failed} skeleton={<DataList label={t("title")} items={[]} columnsFrom="xl" loading loadingRows={5} />}>
        {() =>
          filtered.length === 0 ? (
            <EmptyState framed icon={icons.team} title={t("empty")} />
          ) : (
            <DataList
              label={t("title")}
              linkAs={Link}
              // Laptops: each column as wide as its values (names and addresses whole), the rest shared out.
              sizing="content"
              columnsFrom="xl"
              items={shown.map((customer) => ({
                id: customer.id,
                href: `/admin/customers/${customer.id}`,
                title: <RowName>{customer.name}</RowName>,
                // The address truncates itself, left to right: in Arabic the ellipsis then falls at its end
                // ("mila.k…"), not at the line's end, which would cut off its start ("…ample.com").
                subtitle: customer.email ? (
                  <span dir="ltr" className="block break-words text-start xl:truncate rtl:text-end">
                    {customer.email}
                  </span>
                ) : undefined,
                leading: <Avatar name={customer.name} size="sm" />,
                trailing: (
                  <span className="flex flex-wrap justify-end gap-1">
                    <PlanBadge customer={customer} />
                    <ProForLifeBadge customer={customer} />
                  </span>
                ),
                fields: [
                  { label: t("columns.status"), value: customer.subscription.status || customer.status === "suspended" || customer.source === "device" ? <StatusBadges customer={customer} /> : "–" },
                  // A long country ("Vereinigte Arabische Emirate") takes a second line rather than being cut.
                  { label: t("columns.country"), value: country(customer.country, locale, unknown), wrap: true },
                  ...(wide ? [{ label: t("columns.since"), value: date(customer.createdAt, locale) }] : []),
                  { label: t("columns.lastSeen"), value: timeAgo(customer.lastSeenAt, now, locale) },
                  ...((viewsMeasured || viewsFailed) && (wide || !billing) ? [{ label: t.markup("columns.views", { bdi: isolate }), value: viewsMeasured ? count(customer.usage.views30, locale) : "–", numeric: true }] : []),
                  ...(billing ? [{ label: t.markup("columns.mrr", { bdi: isolate }), value: money(monthlyRevenue(customer, now), locale), numeric: true }] : []),
                ],
              }))}
              footer={
                pages > 1 ? (
                  <Pager label={t("pagination")} page={current} pages={pages} top={COUNT_ID} onStep={(step) => set((now) => ({ page: stepped(now.page, step, pages) }))} />
                ) : null
              }
            />
          )
        }
      </CustomersGate>
      <DemoNote />
    </Screen>
  );
}
