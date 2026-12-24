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
import { useMemo, useState } from "react";

import { Screen } from "@/features/app/plain-screen";
import { useMediaQuery } from "@/features/app/use-media-query";
import { Link } from "@/i18n/navigation";
import { haptic } from "@/lib/haptics";

import { useConsoleActions } from "./actions";
import { bdi, isolate } from "./bidi";
import { CustomersGate } from "./customers/gate";
import { hasProForLife, monthlyRevenue, PLANS, SORTS, STATUSES, type Customer, type Plan, type Sort, type Status } from "./customers/model";
import { useCustomersExport, useCustomersPage } from "./customers/queries";
import { customersCsv } from "./customers/stats";
import { DemoNote, PlanBadge, RewardsFailed, RowName, StatusBadges } from "./customers/ui";
import { EmailText } from "./email-text";
import { WRAPS } from "./fits";
import { count, country, date, money, timeAgo } from "./format";
import { HiddenScreen } from "./hidden-screen";
import { STEP_UP_CANCELLED } from "./mfa/step-up";
import { moneyShown } from "./money-shown";
import { focusLine, Pager, useGivenPages } from "./pager";
import { useAdmin } from "./session";
import { countryCode, oneOf, pageNumber, someOf, useSearchText, useUrlState } from "./url-state";

/** `/admin/customers?plan=pro&status=past_due,suspended&country=DE&sort=lastSeen&page=2&q=1`; `q` says only that somebody searched. */
const FIELDS = { plan: someOf(PLANS), status: someOf(STATUSES), country: countryCode, sort: oneOf(SORTS, "newest"), page: pageNumber };

/** The line with the number of customers: it stands whatever the filters leave. */
const COUNT_ID = "customers-count";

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
  const billing = moneyShown && can("billing.view");
  const [{ plan: plans, status: statuses, country: place, sort: chosenSort, page }, set] = useUrlState(FIELDS);
  const [query, setQuery] = useSearchText();
  // An order that is not offered here (a link from a colleague who sees money) is the usual one.
  const order: Sort = chosenSort === "revenue" && !billing ? "newest" : chosenSort;
  const question = { search: query, plans, statuses, country: place, sort: order };
  const { value, last, now, viewsMeasured, viewsFailed, rewards, ...state } = useCustomersPage({ ...question, page });
  const { ready, failed, busy } = state;
  // Whether views are counted comes with the first answer: until then the order is what the address says.
  const sort: Sort = order === "views" && ready && !viewsMeasured ? "newest" : order;
  const sorts = SORTS.filter((option) => (option === "views" ? viewsMeasured || sort === "views" : option === "revenue" ? billing : true));
  const total = value?.total ?? 0;
  /** Nobody fitted the question before; that says nothing about the one on its way. */
  const searching = busy && total === 0;
  const turn = useGivenPages(page, { value, ...state }, set);
  const readEverybody = useCustomersExport();
  const [exporting, setExporting] = useState(false);
  const unknown = t("unknownCountry");
  // A card shows what tells customers apart at a glance; from xl the rows are columns, and every one has room.
  const wide = useMediaQuery(`(width >= ${String(tokens.breakpoint.xl / 16)}rem)`);
  // Beside the filter button a phone's field cuts a hint of four words; the field's name says the rest.
  const roomy = useMediaQuery(`(width >= ${String(tokens.breakpoint.sm / 16)}rem)`);

  // They are the same whatever was asked, so a filter that could not be read does not take them away; nor the chosen one.
  const countries = useMemo(
    () => [...new Set([...(last?.countries ?? []), ...(place ? [place] : [])])].sort((a, b) => country(a, locale, unknown).localeCompare(country(b, locale, unknown), locale)),
    [last?.countries, place, locale, unknown],
  );
  // Any change of the filters starts at the first page again; so does typing (`useSearchText`).
  const changed = (patch: Partial<{ plan: readonly Plan[]; status: readonly Status[]; country: string; sort: Sort }>) => set({ ...patch, page: 0 });
  const togglePlan = (plan: Plan) => set((now) => ({ plan: toggled(now.plan, plan), page: 0 }));
  const toggleStatus = (status: Status) => set((now) => ({ status: toggled(now.status, status), page: 0 }));
  const planLabel = (plan: Plan) => (plan === "pro" ? "Pro" : t("plans.free"));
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

  /**
   * Everybody the filters leave, all or nobody; then logged (who exported how many rows): no log, no file. Cells a
   * spreadsheet would run stay text.
   */
  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    const everybody = await readEverybody(question);
    setExporting(false);
    if (!everybody) {
      toast({ title: t("exportUnread"), tone: "danger" });
      return;
    }
    const logged = await actions.exported(everybody.rows.length);
    if (logged === STEP_UP_CANCELLED) return;
    if (!logged) {
      toast({ title: t("exportFailed"), tone: "danger" });
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([customersCsv(everybody.rows, everybody.now, { views: everybody.viewsMeasured })], { type: "text/csv" }));
    link.download = "linkyo-customers.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  const loading = <DataList label={t("title")} items={[]} columnsFrom="xl" loading loadingRows={5} />;
  return (
    <Screen
      title={t("title")}
      lead={t.rich("lead", { bdi })}
      wide
      actions={
        can("customers.export") ? (
          <Button icon={icons.download} className={WRAPS.md} onClick={() => void exportCsv()} loading={exporting} disabled={!ready || failed || !total}>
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
            // While another choice is read the number of the one before would be wrong.
            doneLabel={ready && !busy ? t("showResults", { count: total }) : ui("filter.done")}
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
          {ready && !searching ? t("results", { count: total }) : ""}
          {ready && !searching && sort !== "newest" ? <span className="text-fg-tertiary"> · {t(`sorts.${sort}`)}</span> : null}
        </p>
        {/* Once for the whole list: its rows then hold a dash. */}
        {viewsFailed ? <p className="text-small text-fg-secondary">{t("viewsFailed")}</p> : null}
        {rewards === "error" ? <RewardsFailed /> : null}
      </div>

      <CustomersGate ready={ready} failed={failed} turned={value !== null && value.page !== page} skeleton={loading}>
        {() => (
          <div aria-busy={busy || undefined} className="grid min-w-0 grid-cols-1">
            {searching ? (
              loading
            ) : !value || total === 0 ? (
              <EmptyState framed icon={icons.team} title={t("empty")} />
            ) : (
              <DataList
                label={t("title")}
                linkAs={Link}
                // Laptops: each column as wide as its values (names and addresses whole), the rest shared out.
                sizing="content"
                columnsFrom="xl"
                items={value.rows.map((customer) => ({
                  id: customer.id,
                  href: `/admin/customers/${customer.id}`,
                  title: <RowName>{customer.name}</RowName>,
                  // The address truncates itself, left to right: in Arabic the ellipsis then falls at its end
                  // ("mila.k…"), not at the line's end, which would cut off its start ("…ample.com"). In its column it
                  // has no break points: they would make the column as narrow as the address's longest part.
                  subtitle: customer.email ? (
                    <span dir="ltr" className="block wrap-anywhere text-start xl:truncate xl:[&_wbr]:hidden rtl:text-end">
                      <EmailText>{customer.email}</EmailText>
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
                    // "Zahlung fehlgeschlagen" stays whole on the smallest phone: its place is never narrower.
                    { label: t("columns.status"), value: customer.subscription.status || customer.status === "suspended" || customer.source === "device" ? <StatusBadges customer={customer} /> : "–", wrap: true },
                    // A long country ("Vereinigte Arabische Emirate") takes a second line rather than being cut.
                    { label: t("columns.country"), value: country(customer.country, locale, unknown), wrap: true },
                    ...(wide ? [{ label: t("columns.since"), value: date(customer.createdAt, locale) }] : []),
                    { label: t("columns.lastSeen"), value: timeAgo(customer.lastSeenAt, now, locale) },
                    ...((viewsMeasured || viewsFailed) && (wide || !billing) ? [{ label: t.markup("columns.views", { bdi: isolate }), value: viewsMeasured ? count(customer.usage.views30, locale) : "–", numeric: true }] : []),
                    ...(billing ? [{ label: t.markup("columns.mrr", { bdi: isolate }), value: money(monthlyRevenue(customer, now), locale), numeric: true }] : []),
                  ],
                }))}
                footer={turn.pages > 1 ? <Pager label={t("pagination")} top={COUNT_ID} {...turn} /> : null}
              />
            )}
          </div>
        )}
      </CustomersGate>
      <DemoNote />
    </Screen>
  );
}
