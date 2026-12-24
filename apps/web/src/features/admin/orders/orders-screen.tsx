"use client";

import { Badge, Card, Icon, icons, Segmented, Skeleton, Tabs } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Screen } from "@/features/app/plain-screen";
import { Link } from "@/i18n/navigation";

import { EmailText } from "../email-text";
import { Pager, stepped } from "../pager";
import { useAdmin } from "../session";
import { oneOf, pageNumber, useUrlState } from "../url-state";

import { AiSwitch } from "./ai-switch";
import { ContractsPanel, SlaBadge } from "./contracts-panel";
import { LoadFailed, useLoad } from "./load";
import { loadQueue, type OrderPackage, type OrderScope, type OrderStatus, type QueueOrder } from "./orders-data";

const SCOPES = ["open", "mine", "delivered", "all"] as const satisfies readonly OrderScope[];
/** `/admin/orders?scope=mine&page=2`, `/admin/orders?tab=contracts`. */
const FIELDS = { tab: oneOf(["orders", "contracts"], "orders"), scope: oneOf(SCOPES, "open"), page: pageNumber };
const PAGE_SIZE = 25;
const LIST_ID = "orders-list";

/** The clock the chips count from; it moves once a minute. */
export function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export function StatusBadge({ status }: { status: OrderStatus }) {
  const t = useTranslations("orders.status");
  const tone = status === "delivered" || status === "completed" ? "success" : status === "refunded" || status === "withdrawn" ? "neutral" : status === "revision_requested" ? "warning" : "primary";
  return (
    <Badge size="sm" tone={tone}>
      {t(status)}
    </Badge>
  );
}

export function PackageBadge({ value }: { value: OrderPackage }) {
  const t = useTranslations("orders.package");
  return (
    <Badge size="sm" tone={value === "premium" ? "primary" : "outline"}>
      {t(value)}
    </Badge>
  );
}

/** The withdrawal chip that replaces the due chip while a withdrawal waits for a decision. */
export function WithdrawalBadge() {
  const t = useTranslations("admin.orders");
  return (
    <Badge size="sm" tone="danger" data-withdrawal-pending>
      <Icon icon={icons.error} size="sm" />
      {t("withdrawalPending")}
    </Badge>
  );
}

function DueCell({ order, now }: { order: QueueOrder; now: Date }) {
  if (order.withdrawalPending) return <WithdrawalBadge />;
  const open = !["delivered", "completed", "refunded", "withdrawn"].includes(order.status);
  if (!order.due || !open) return <span className="text-fg-tertiary">–</span>;
  return <SlaBadge due={order.due} now={now} />;
}

function Customer({ order }: { order: QueueOrder }) {
  return (
    <span className="grid min-w-0">
      {order.customer.username ? (
        <span dir="ltr" className="text-start font-medium wrap-anywhere rtl:text-end">
          @{order.customer.username}
        </span>
      ) : null}
      <span dir="ltr" className="text-start text-caption wrap-anywhere text-fg-secondary rtl:text-end">
        <EmailText>{order.customer.email}</EmailText>
      </span>
    </span>
  );
}

function Queue({ scope, now, page, onStep }: { scope: OrderScope; now: Date; page: number; onStep: (step: 1 | -1, pages: number) => void }) {
  const t = useTranslations("admin.orders");
  const { state, reload } = useLoad(() => loadQueue(scope), scope);

  if (state.status === "loading") {
    return (
      <div className="grid gap-3" aria-hidden>
        <Skeleton className="h-20 rounded-lg" />
        <Skeleton className="h-20 rounded-lg" />
      </div>
    );
  }
  // Not "no orders in this view": orders near their date may be waiting behind a failed request.
  if (state.status === "failed") return <LoadFailed onRetry={reload} />;
  const pages = Math.max(1, Math.ceil(state.data.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const orders = state.data.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  if (orders.length === 0) {
    return (
      <Card as="p" size="sm" className="flex items-center gap-2 text-small text-fg-secondary">
        <Icon icon={icons.inbox} size="sm" />
        {t("empty")}
      </Card>
    );
  }
  const assignee = (order: QueueOrder) =>
    order.assignee ? (
      <span dir="ltr" className="truncate">
        <EmailText>{order.assignee.label}</EmailText>
      </span>
    ) : (
      <span className="text-fg-tertiary">{t("unassigned")}</span>
    );

  return (
    <>
      <p id={LIST_ID} tabIndex={-1} className="sr-only scroll-mt-20 lg:scroll-mt-4">
        {t(`filters.${scope}`)}
      </p>
      {/* Phones: one card per order. */}
      <ul data-orders-list className="grid gap-3 md:hidden">
        {orders.map((order) => (
          <li key={order.id}>
            <Link
              href={`/admin/orders/${order.id}`}
              data-order={order.number}
              className="grid gap-3 rounded-lg border border-line bg-surface p-4 transition-colors duration-micro hover:bg-hover focus-visible:focus-ring"
            >
              <span className="flex flex-wrap items-center gap-2">
                <bdi className="text-body font-semibold tabular-nums">{order.number}</bdi>
                <PackageBadge value={order.package} />
                <StatusBadge status={order.status} />
              </span>
              <Customer order={order} />
              <span className="flex flex-wrap items-center justify-between gap-2 text-small">
                <DueCell order={order} now={now} />
                <span className="inline-flex min-w-0 items-center gap-1 text-fg-secondary">
                  <Icon icon={icons.account} size="sm" className="shrink-0" />
                  {assignee(order)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {/* From md: a table. */}
      <Card size="none" className="hidden overflow-x-auto md:block" role="region" aria-label={t("title")} tabIndex={0}>
        <table data-orders-table className="w-full text-small">
          <thead className="text-caption text-fg-secondary">
            <tr>
              <th scope="col" className="px-4 py-3 text-start font-medium">
                {t("cols.number")}
              </th>
              <th scope="col" className="px-4 py-3 text-start font-medium">
                {t("cols.package")}
              </th>
              <th scope="col" className="px-4 py-3 text-start font-medium">
                {t("cols.customer")}
              </th>
              <th scope="col" className="px-4 py-3 text-start font-medium">
                {t("cols.status")}
              </th>
              <th scope="col" className="px-4 py-3 text-start font-medium">
                {t("cols.due")}
              </th>
              <th scope="col" className="px-4 py-3 text-start font-medium">
                {t("cols.assignee")}
              </th>
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => (
              <tr key={order.id} data-order={order.number} className="border-t border-line hover:bg-hover">
                <th scope="row" className="px-4 py-3 text-start font-regular">
                  <Link href={`/admin/orders/${order.id}`} className="rounded-xs font-semibold whitespace-nowrap text-link tabular-nums transition-colors duration-micro hover:text-fg focus-visible:focus-ring">
                    <bdi>{order.number}</bdi>
                  </Link>
                </th>
                <td className="px-4 py-3">
                  <PackageBadge value={order.package} />
                </td>
                <td className="px-4 py-3">
                  <Customer order={order} />
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={order.status} />
                </td>
                <td className="px-4 py-3">
                  <DueCell order={order} now={now} />
                </td>
                <td className="px-4 py-3">{assignee(order)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {pages > 1 ? <Pager label={t("pagination")} page={current} pages={pages} top={LIST_ID} onStep={(step) => onStep(step, pages)} /> : null}
    </>
  );
}

/**
 * The page-service queue (`/admin/orders`, teal like the whole team area): orders by deadline with an
 * SLA chip that always has words, withdrawals waiting for a decision first; a second tab with
 * withdrawals and cancellations; the AI switch in the header.
 */
export function OrdersScreen() {
  const t = useTranslations("admin.orders");
  const { can } = useAdmin();
  const [address, set] = useUrlState(FIELDS);
  const now = useMinuteClock();
  const contracts = can("billing.view");
  const tab = contracts ? address.tab : "orders";
  const { scope, page } = address;

  const orders = (
    <div className="grid gap-4">
      <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
        <Segmented
          label={t("tabs.orders")}
          size="sm"
          value={scope}
          onValueChange={(next) => set({ scope: next, page: 0 })}
          className="whitespace-nowrap"
          options={SCOPES.map((value) => ({ value, label: t(`filters.${value}`) }))}
        />
      </div>
      {/* A new filter is a new list (it starts from its skeleton). */}
      <Queue key={scope} scope={scope} now={now} page={page} onStep={(step, pages) => set((place) => ({ page: stepped(place.page, step, pages) }))} />
    </div>
  );

  return (
    <Screen title={t("title")} lead={t("lead")} wide>
      {/* Under the title (not beside it): on a phone the title keeps the full width. */}
      <div className="flex justify-start">
        <AiSwitch />
      </div>
      {/* Who may not see contracts has one list, so no tabs. */}
      {contracts ? (
        <Tabs
          label={t("title")}
          value={tab}
          onValueChange={(next) => set({ tab: next })}
          tabs={[
            { value: "orders", label: t("tabs.orders") },
            { value: "contracts", label: t("tabs.contracts") },
          ]}
          scroll
          className="gap-6"
        >
          {(shown) => (shown === "orders" ? orders : <ContractsPanel now={now} />)}
        </Tabs>
      ) : (
        orders
      )}
    </Screen>
  );
}
