"use client";

import { FEED_PROVIDER_NAMES } from "@linkyo/blocks/rules";
import {
  Badge,
  Button,
  cn,
  ConfirmDialog,
  DataList,
  Icon,
  icons,
  Menu,
  type MenuItem,
  personOffIcon,
  personOnIcon,
  refundIcon,
  removePersonIcon,
  Select,
  Skeleton,
  startOverIcon,
  TabPanel,
  TabsRoot,
  TabStrip,
  toast,
} from "@linkyo/ui";
import { type LucideIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import { TextAreaInput } from "@/features/app/form";
import { Panel, Screen } from "@/features/app/plain-screen";
import { GROUNDS, LIMITS, type Ground } from "@/features/moderation/types";
import { referralTeam, useCustomerReferrals } from "@/features/referrals/team";
import type { CustomerReferrals, ReferralState, RewardKind } from "@/features/referrals/types";
import { Link, useRouter } from "@/i18n/navigation";
import { paymentsEnabled } from "@/lib/flags";
import { pageAddress } from "@/lib/page-url";
import { supabaseEnabled } from "@/lib/supabase/config";

import { useConsoleActions, type Done } from "./actions";
import { useActivity } from "./activity/use-activity";
import { bdi, isolate, isolateLtr } from "./bidi";
import { billingActions, scheduledEnd, type BillingAnswer } from "./billing";
import { useBlockEnds } from "./block-ends";
import { useCancelFuture } from "./bookings/cancel-future";
import { useBookingsHere } from "./bookings/here";
import type { Statement } from "./customer-status";
import { CustomersHidden } from "./customers-list-screen";
import { sessionsOf } from "./customers/data";
import { CustomersGate } from "./customers/gate";
import { DAY, hasProForLife, isPaying, monthlyRevenue, riskFlags, subscriptionSource, type Customer } from "./customers/model";
import type { CustomerPatch } from "./customers/overrides";
import { useBlockedIps, useCustomer } from "./customers/queries";
import { useCustomerTourDates, type TourDates } from "./customers/tour-dates";
import { BlockButton, DemoNote, DeviceLabel, PlanBadge, RiskBadges, StatusBadges } from "./customers/ui";
import { EmailText } from "./email-text";
import { WRAPS } from "./fits";
import { count, date, dateTime, money, timeAgo } from "./format";
import { STEP_UP_CANCELLED, type StepUpCancelled } from "./mfa/step-up";
import { moneyShown } from "./money-shown";
import { LoadFailed } from "./orders/load";
import { focusIfLost } from "./pager";
import { bare, CustomerLink, ProfileLinks, SignalChips, useReasonLabel, WHY_MAX } from "./referrals-screen";
import { Place } from "./security-screen";
import { useAdmin } from "./session";
import type { ActivityEvent } from "./types";
import { lastAddress, oneOf, rememberSearch, useUrlState } from "./url-state";

const TABS = ["overview", "billing", "security", "notes", "invites", "bookings"] as const;
type Tab = (typeof TABS)[number];
/** `/admin/customers/<id>?tab=security`. */
const FIELDS = { tab: oneOf(TABS, "overview") };
const LIST = "/admin/customers";
type Pending =
  | { kind: "suspend" | "cancel" | "stripeCancel" | "stripeResume" | "signoutAll" | "delete" }
  | { kind: "refund"; invoice: string; amount: number }
  | { kind: "block"; ip: string }
  | null;

function TabLoading() {
  const t = useTranslations("admin.customer");
  return (
    <p role="status" className="text-small text-fg-secondary">
      {t("loading")}
    </p>
  );
}

/** The bookings' tab is loaded when someone opens it: most customers have none. */
const AccountBookings = dynamic(() => import("./bookings/account-bookings").then((tab) => tab.AccountBookings), { loading: () => <TabLoading /> });

function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map(([term, value]) => (
        <div key={term} className="grid min-w-0 gap-0.5">
          <dt className="text-caption text-fg-tertiary">{term}</dt>
          <dd className="text-small min-w-0 wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What the log holds about one customer; the blocked addresses belong to nobody. */
const ABOUT_CUSTOMERS = ["customer.%", "referral.%", "reward.%", "verification.%", "moderation.%", "report.%", "booking.%"] as const;

/**
 * The newest of what the team did with one customer, out of the whole log; the older entries stand in Activity. Mounted
 * only on the notes' tab: nobody else asks the log.
 */
function CustomerHistory({ customer, now }: { customer: Customer; now: number }) {
  const t = useTranslations("admin.customer");
  const tActivity = useTranslations("admin.activity");
  const tLog = useTranslations("admin.activity.actions");
  const locale = useLocale();
  const { db } = useAdmin();
  const { status, events, more, partial, old, reload } = useActivity({ about: { id: customer.id, username: customer.username }, kinds: ABOUT_CUSTOMERS, rows: 50 });
  /** This page's own short line; else the log's sentence; an action newer than this build by its name. */
  const describe = (event: ActivityEvent) => {
    const actor = db.members.find((member) => member.email === event.actor)?.name ?? event.actor;
    const key = event.action.replace(".", "_");
    if (t.has(`historyLine.${key}`)) return t.rich(`historyLine.${key}`, { actor, bdi });
    return tLog.has(key) ? tLog.rich(key, { actor, target: event.target, bdi }) : `${actor} · ${event.action} · ${event.target}`;
  };
  return (
    <Panel title={t("history")} id="history-title">
      {old ? <LoadFailed title={tActivity("stale")} onRetry={reload} /> : null}
      {status === "loading" ? (
        <div aria-busy className="grid grid-cols-1 gap-3">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      ) : status === "failed" ? (
        <LoadFailed onRetry={reload} />
      ) : events.length === 0 ? (
        <p className="text-small text-fg-secondary">{partial === null ? t("noHistory") : t("noHistoryRecent", { count: partial })}</p>
      ) : (
        <ul className="grid grid-cols-1 gap-2">
          {events.map((event) => (
            <li key={event.id} className="text-small wrap-anywhere">
              <EmailText>{describe(event)}</EmailText>
              <span className="text-caption text-fg-tertiary block">{timeAgo(event.at, now, locale)}</span>
            </li>
          ))}
        </ul>
      )}
      {/* The log then looks for the customer's name; the name is in no address (url-state.ts). */}
      {status === "ready" && more !== "none" ? (
        <Link
          href="/admin/activity?q=1"
          onClick={() => rememberSearch("/admin/activity", customer.username)}
          className="inline-flex min-h-touch-target items-center gap-1 justify-self-start rounded-sm text-small font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring"
        >
          {t("historyMore")}
          <Icon icon={icons.forward} size="sm" />
        </Link>
      ) : null}
    </Panel>
  );
}

/** 14 more days of trial from its end, or from this moment: what is written down never rests on when the customers were last read. */
function longerTrial({ trialEndsAt, startedAt }: Customer["subscription"]): CustomerPatch {
  const today = Date.now();
  const base = Math.max(today, trialEndsAt ? Date.parse(trialEndsAt) : today);
  return {
    plan: "pro",
    subscriptionStatus: "trialing",
    trialEndsAt: new Date(base + 14 * DAY).toISOString(),
    ...(startedAt ? {} : { startedAt: new Date(today).toISOString() }),
  };
}

/**
 * One customer, everything the team may see and do: page, subscription, devices and sign-ins, notes. Editors see no
 * customers (and no e-mail addresses), also when the address is typed in; nothing is asked for them.
 */
export function CustomerDetailScreen({ id }: { id: string }) {
  const { can } = useAdmin();
  return can("customers.view") ? <CustomerDetail id={id} /> : <CustomersHidden />;
}

function CustomerDetail({ id }: { id: string }) {
  const t = useTranslations("admin.customer");
  const tc = useTranslations("admin.customers");
  const ts = useTranslations("admin.security");
  const tk = useTranslations("app.welcome.kinds");
  const blockEnds = useBlockEnds();
  const locale = useLocale();
  const router = useRouter();
  const { can } = useAdmin();
  const bookingsHere = useBookingsHere();
  const actions = useConsoleActions();
  const { value, now, signedOut, viewsMeasured, viewsFailed, rewards, ...read } = useCustomer(id);
  const { list: blockedIps, ...ips } = useBlockedIps();
  const ready = read.ready && ips.ready;
  const failed = read.failed || ips.failed;
  const customer = value === "none" ? null : value;
  const [address, set] = useUrlState(FIELDS);
  const [pending, setPending] = useState<Pending>(null);
  const [confirmText, setConfirmText] = useState("");
  const [note, setNote] = useState("");
  const noteId = useId();
  const blocked = useMemo(() => new Set(blockedIps.map((entry) => entry.ip)), [blockedIps]);
  // Asked only of a role that may see customers (the table's row-level security says the same).
  const tourDates = useCustomerTourDates(id, can("customers.view"));
  /** Deleted here, and on the way back to the list: this page is no longer about anybody, which is not "not found". */
  const [gone, setGone] = useState(false);
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  // The rows, the filters and the search somebody came from.
  const back = { href: lastAddress(LIST), label: t("back") };
  // Not read, or read before and this one was not there then: that says nothing about whether they exist.
  if (!ready || gone || (failed && !customer)) {
    return (
      // As wide as the page that takes its place, so that nothing moves sideways.
      <Screen title={failed && !gone ? t("loadFailedTitle") : t("loading")} back={back} wide>
        <CustomersGate
          ready={false}
          failed={failed && !gone}
          skeleton={
            <div aria-busy className="grid grid-cols-1 gap-3">
              <Skeleton className="h-control-xl rounded-lg" />
              <Skeleton className="h-control-xl rounded-lg" />
              <Skeleton className="h-control-xl rounded-lg" />
            </div>
          }
        >
          {() => null}
        </CustomersGate>
      </Screen>
    );
  }
  if (!customer) {
    return (
      <Screen title={t("notFound")} lead={t("notFoundLead")}>
        <Button asChild icon={icons.back} className="justify-self-start">
          <Link href={back.href}>{back.label}</Link>
        </Button>
      </Screen>
    );
  }

  const tabs = TABS.filter((key) =>
    key === "billing" ? can("billing.view") : key === "security" ? can("security.view") : key === "invites" ? can("customers.view") : key === "bookings" ? bookingsHere : true,
  );
  // A colleague's link to a tab this role has not opens the first one.
  const tab: Tab = tabs.includes(address.tab) ? address.tab : "overview";
  const setTab = (next: Tab) => set({ tab: next });
  /** Views and clicks: a number only where they were read; else that they were not, or that nobody counts them. */
  const measured = (value: number) => (viewsMeasured ? count(value, locale) : viewsFailed ? tc("viewsFailed") : t("notMeasured"));

  const unknown = tc("unknownCountry");
  const sub = customer.subscription;
  const devices = sessionsOf(customer, signedOut);
  // What may happen to this customer's money, and how: Stripe through our server, the team's own Pro
  // by hand, the demo in this browser.
  const money_ = billingActions(customer, { live: supabaseEnabled, payments: paymentsEnabled, manage: can("billing.manage") });
  const source = subscriptionSource(customer);
  const ends = scheduledEnd(customer);
  /** Runs a console action, then says how it went. */
  const run = async (work: Promise<Done>, message: string) => {
    const done = await work;
    // The member closed the code dialog, or the gate took over: that said it already.
    if (done === STEP_UP_CANCELLED) return;
    toast(done ? { title: message, tone: "success" } : { title: t("toast.failed"), tone: "danger" });
  };
  /** A money action: "done" only once Stripe did it and it is on record; otherwise why not. */
  const runBilling = async (work: Promise<BillingAnswer | StepUpCancelled>, message: (answer: BillingAnswer & { ok: true }) => string, mails: boolean) => {
    const answer = await work;
    if (answer === STEP_UP_CANCELLED) return;
    if (!answer.ok) {
      toast({ title: t.markup(`billingErrors.${answer.error}`, { bdi: isolate }), tone: "danger" });
      return;
    }
    toast({ title: message(answer), tone: "success" });
    if (mails && !answer.mailed) toast({ title: t("toast.notMailed"), tone: "neutral" });
  };
  const kindLabel = (kind: string) => (tk.has(`${kind}.label`) ? tk(`${kind}.label`) : kind);

  const setPlan = (plan: "free" | "pro") =>
    void run(
      actions.subscription(
        customer,
        "plan",
        plan === "pro"
          ? { plan, subscriptionStatus: "active", startedAt: new Date().toISOString(), canceledAt: null }
          : { plan, subscriptionStatus: null, canceledAt: null },
      ),
      t("toast.plan", { plan: plan === "pro" ? "Pro" : tc("plans.free") }),
    );
  const extendTrial = () => void run(actions.subscription(customer, "trial", longerTrial(sub)), t.markup("toast.trial", { bdi: isolate }));
  const resume = () => void run(actions.subscription(customer, "resume", { subscriptionStatus: "active", canceledAt: null }), t("toast.resumed"));
  const toggleVerified = () =>
    void run(actions.verified(customer, !customer.verified), customer.verified ? t("toast.unverified") : t("toast.verified"));
  const signOut = (deviceId: string) => void run(actions.signOut(customer, [deviceId], signedOut), t("toast.signedOut")).then(() => focusIfLost("devices-title"));

  /** Suspends or lets back in. `after`: what becomes of the future bookings, once the suspension is in force. */
  const setStatus = async (statement: Statement | null, after?: () => Promise<void>) => {
    const answer = await actions.status(customer, statement ? "suspended" : "active", statement);
    if (answer === STEP_UP_CANCELLED) return;
    if (!answer.ok) {
      toast({ title: t("toast.failed"), tone: "danger" });
      return;
    }
    toast({ title: statement ? t("toast.suspended") : t("toast.unsuspended"), tone: "success" });
    if (!statement) return;
    // Said only where it is true: real accounts send the statement, the demo sends nothing.
    if (!answer.recorded) toast({ title: t("toast.suspendNotRecorded"), tone: "neutral" });
    else if (supabaseEnabled && !answer.mailed) toast({ title: t("toast.notMailed"), tone: "neutral" });
    await after?.();
  };

  const confirm = () => {
    if (!pending) return;
    if (pending.kind === "suspend") void setStatus(null);
    else if (pending.kind === "cancel") {
      void run(
        actions.subscription(customer, "cancel", { subscriptionStatus: "canceled", canceledAt: new Date().toISOString() }),
        t("toast.canceled"),
      );
    } else if (pending.kind === "stripeCancel") {
      void runBilling(
        actions.stripeSubscription(customer, "cancel"),
        (answer) => (answer.endsAt ? t.markup("toast.cancelScheduled", { date: date(answer.endsAt, locale), bdi: isolate }) : t("toast.canceled")),
        true,
      );
    } else if (pending.kind === "stripeResume") {
      void runBilling(actions.stripeSubscription(customer, "resume"), () => t("toast.resumed"), false);
    } else if (pending.kind === "signoutAll") {
      void run(
        actions.signOut(customer, devices.map((device) => device.deviceId), signedOut),
        t("toast.signedOutAll"),
      );
    } else if (pending.kind === "refund") {
      void runBilling(actions.refund(customer, pending.invoice), () => t("toast.refunded"), money_.refund === "stripe");
    } else if (pending.kind === "block") {
      void run(actions.blockIp(pending.ip, customer.username), t.markup("toast.blocked", { ip: pending.ip, bdi: isolateLtr })).then(() => focusIfLost("signins-title"));
    } else {
      // Before the console reads the customers again, back to the rows somebody came from; who left meanwhile stays there.
      const leave = () => {
        if (!here.current) return;
        setGone(true);
        router.push(lastAddress(LIST));
      };
      void actions.remove(customer, leave).then((removed) => {
        if (removed === STEP_UP_CANCELLED) return;
        toast(removed ? { title: t("toast.deleted"), tone: "success" } : { title: t("toast.failed"), tone: "danger" });
      });
    }
    setPending(null);
    setConfirmText("");
  };

  const menu: MenuItem[] = [
    ...(money_.trial ? [{ label: t.markup("actions.trial", { bdi: isolate }), icon: icons.addToCalendar, onSelect: extendTrial }] : []),
    ...(money_.resume === "stripe"
      ? [{ label: t("actions.resumeStripe"), icon: icons.billing, onSelect: () => setPending({ kind: "stripeResume" }) }]
      : money_.resume
        ? [{ label: t("actions.resume"), icon: icons.billing, onSelect: resume }]
        : []),
    ...(money_.cancel === "stripe"
      ? [{ label: t("actions.cancelStripe"), icon: icons.billing, destructive: true, onSelect: () => setPending({ kind: "stripeCancel" }) }]
      : money_.cancel
        ? [{ label: t("actions.cancel"), icon: icons.billing, destructive: true, onSelect: () => setPending({ kind: "cancel" }) }]
        : []),
    ...(can("customers.manage")
      ? [
          {
            label: customer.verified ? t("actions.unverify") : t("actions.verify"),
            icon: icons.verified,
            onSelect: toggleVerified,
          },
          {
            label: t("actions.signoutAll"),
            icon: icons.signOut,
            onSelect: () => setPending({ kind: "signoutAll" }),
          },
          customer.status === "suspended"
            ? {
                label: t("actions.unsuspend"),
                icon: personOnIcon,
                onSelect: () => setPending({ kind: "suspend" }),
              }
            : {
                label: t("actions.suspend"),
                icon: personOffIcon,
                destructive: true,
                onSelect: () => setPending({ kind: "suspend" }),
              },
        ]
      : []),
    ...(can("customers.delete")
      ? [
          {
            label: t("actions.delete"),
            icon: icons.delete,
            destructive: true,
            onSelect: () => setPending({ kind: "delete" }),
          },
        ]
      : []),
  ];

  // Suspending asks for reasons and has a dialog of its own (SuspendDialog); letting back in only asks.
  const suspending = pending?.kind === "suspend" && customer.status !== "suspended";
  const dialog = pending && !suspending
    ? {
        suspend: {
          title: t("confirm.unsuspendTitle"),
          body: t("confirm.unsuspendBody"),
          label: t("actions.unsuspend"),
          destructive: false,
        },
        cancel: {
          title: t("confirm.cancelTitle"),
          body: t.rich("confirm.cancelBody", { bdi }),
          label: t("actions.cancel"),
          destructive: true,
        },
        stripeCancel: {
          title: t("confirm.cancelStripeTitle"),
          body: t.rich("confirm.cancelStripeBody", { bdi }),
          label: t("actions.cancelStripe"),
          destructive: true,
        },
        stripeResume: {
          title: t("confirm.resumeStripeTitle"),
          body: t.rich("confirm.resumeStripeBody", { bdi }),
          label: t("actions.resumeStripe"),
          destructive: false,
        },
        signoutAll: {
          title: t("confirm.signoutTitle"),
          body: t("confirm.signoutBody", { count: devices.length }),
          label: t("actions.signoutAll"),
          destructive: false,
        },
        refund:
          money_.refund === "stripe"
            ? {
                title: t.markup("confirm.refundStripeTitle", { bdi: isolate }),
                body: t.rich("confirm.refundStripeBody", { amount: money(pending.kind === "refund" ? pending.amount : 0, locale, true), bdi }),
                label: t("actions.refund"),
                destructive: true,
              }
            : {
                title: t("confirm.refundTitle"),
                body: t("confirm.refundBody", { amount: money(pending.kind === "refund" ? pending.amount : 0, locale, true) }),
                label: t("actions.refund"),
                destructive: true,
              },
        block: {
          title: t.markup("confirm.blockTitle", { ip: pending.kind === "block" ? pending.ip : "", bdi: isolateLtr }),
          body: `${t("confirm.blockBody")}${blockEnds}`,
          label: t("actions.block"),
          destructive: true,
        },
        delete: {
          title: t.markup("confirm.deleteTitle", { name: customer.name, bdi: isolate }),
          body: t.rich("confirm.deleteBody", { username: customer.username, bdi }),
          label: t("actions.delete"),
          destructive: true,
        },
      }[pending.kind]
    : null;

  // The header says who, how to reach them and where they stand, and offers the two actions, in as
  // little height as a phone can give it (K4: the first card stood at 443 px of 844): the way back
  // above the name, the addresses under it, then one row with the plan and status chips at its start
  // and the two actions at its end. The initials of an avatar repeated the name.
  return (
    <Screen
      title={customer.name}
      back={back}
      lead={
        <span className="grid gap-2">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {/* An address can be longer than a phone is wide: it breaks rather than widen the page. */}
            {customer.email ? (
              <span dir="ltr" className="wrap-anywhere">
                <EmailText>{customer.email}</EmailText>
              </span>
            ) : null}
            <span dir="ltr" className="wrap-anywhere">{pageAddress(customer.username)}</span>
          </span>
          <span className="flex flex-wrap items-center gap-2">
            <span data-customer-chips className="flex flex-wrap items-center gap-2">
              <PlanBadge customer={customer} />
              {hasProForLife(customer) ? (
                <Badge size="sm" tone="outline">
                  {tc.rich("proForLife", { bdi })}
                </Badge>
              ) : null}
              <StatusBadges customer={customer} />
              {customer.verified ? (
                <Badge size="sm" tone="primary">
                  <Icon icon={icons.verified} size="sm" />
                  {t("verified")}
                </Badge>
              ) : null}
            </span>
            <span className="ms-auto flex flex-wrap items-center gap-2">
              {/* By hand only without a Stripe subscription: the team's Pro is free of charge. */}
              {money_.manualPlan ? (
                <Menu
                  trigger={
                    <Button variant="primary" icon={icons.billing}>
                      {t("actions.plan")}
                    </Button>
                  }
                  items={[
                    { label: tc("plans.free"), onSelect: () => setPlan("free") },
                    { label: t.markup("actions.givePro", { bdi: isolate }), onSelect: () => setPlan("pro") },
                  ]}
                />
              ) : null}
              {menu.length ? (
                <Menu
                  trigger={
                    <Button icon={icons.more} aria-label={t("actions.more")}>
                      {t("actions.more")}
                    </Button>
                  }
                  items={menu}
                />
              ) : null}
            </span>
          </span>
        </span>
      }
      wide
    >
      {/* `ready` here; after a failed refresh the page from before, under a note that says so. */}
      <CustomersGate ready={ready} failed={failed} skeleton={null}>
        {() => (
          <>
            {/* The tabs are wider than a phone: the strip scrolls sideways inside itself, the page never does. */}
            <TabsRoot value={tab} onValueChange={setTab} className="grid min-w-0 grid-cols-1 gap-6">
              <TabStrip
                label={t("tabs.label")}
                onValueChange={setTab}
                scroll
                tabs={tabs.map((value) => ({ value, label: t(`tabs.${value}`) }))}
              />
              <TabPanel key={tab} value={tab}>
                {tab === "overview" ? (
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    <Panel title={t("account")} id="account-title">
                      <Facts
                        items={[
                          [t("facts.country"), <Place key="place" code={customer.country} city={customer.city} unknown={unknown} />],
                          [
                            t("facts.language"),
                            new Intl.DisplayNames([locale], { type: "language" }).of(customer.locale) ??
                              customer.locale,
                          ],
                          [t("facts.since"), date(customer.createdAt, locale)],
                          [t("facts.lastSeen"), timeAgo(customer.lastSeenAt, now, locale)],
                          [
                            t("facts.source"),
                            <span key="origin" data-customer-source={customer.source}>
                              {customer.source === "live" ? t("liveSource") : customer.source === "device" ? tc("thisDevice") : t("sample")}
                            </span>,
                          ],
                          [
                            t("facts.id"),
                            <span key="id" dir="ltr" className="text-caption font-mono">
                              {customer.id}
                            </span>,
                          ],
                        ]}
                      />
                    </Panel>
                    <Panel
                      title={t("page")}
                      id="page-title"
                      action={
                        <Link
                          href={`/p/${customer.username}`}
                          // 20 px to see beside the panel's title, 44 px to a finger.
                          className="text-small text-link focus-visible:focus-ring relative inline-flex items-center gap-1 rounded-sm font-medium hover:text-fg transition-colors duration-micro before:absolute before:inset-x-0 before:-inset-y-3 pointer-fine:before:hidden"
                        >
                          {t("openPage")}
                          <Icon icon={icons.external} size="sm" />
                        </Link>
                      }
                    >
                      <Facts
                        items={[
                          [t("facts.kind"), kindLabel(customer.usage.kind)],
                          [
                            t("facts.template"),
                            customer.usage.template
                              ? customer.usage.template.charAt(0).toUpperCase() + customer.usage.template.slice(1)
                              : "–",
                          ],
                          [t("facts.blocks"), count(customer.usage.blocks, locale)],
                          [t("facts.onboarded"), customer.usage.onboarded ? t("yes") : t("no")],
                          [t.markup("facts.views", { bdi: isolate }), measured(customer.usage.views30)],
                          [t.markup("facts.clicks", { bdi: isolate }), measured(customer.usage.clicks30)],
                          ...(tourDates.status === "off"
                            ? []
                            : ([[t("facts.tourDates"), <TourDatesValue key="tour-dates" state={tourDates} />]] as [string, ReactNode][])),
                        ]}
                      />
                    </Panel>
                  </div>
                ) : null}

                {tab === "billing" ? (
                  <div className="grid grid-cols-1 gap-6">
                    <Panel title={t("subscription")} id="subscription-title">
                      <Facts
                        items={[
                          [t("facts.plan"), sub.plan === "pro" ? "Pro" : tc("plans.free")],
                          [
                            t.markup("facts.planSource", { bdi: isolate }),
                            <span key="source" data-plan-source={source ?? (hasProForLife(customer) ? "reward" : rewards === "error" ? "unread" : "none")}>
                              {source ? t.rich(`sources.${source}`, { bdi }) : hasProForLife(customer) ? t.rich("sources.reward", { bdi }) : rewards === "error" ? t("sources.unread") : "–"}
                            </span>,
                          ],
                          [t("facts.status"), sub.status ? tc(`subscription.${sub.status}`) : "–"],
                          // The tab stays without payments: the plan is given there (moneyShown only leaves the money out).
                          ...(moneyShown ? [[t("facts.mrr"), money(monthlyRevenue(customer, now), locale, true)] satisfies [string, ReactNode]] : []),
                          [t("facts.started"), sub.startedAt ? date(sub.startedAt, locale) : "–"],
                          ends
                            ? [t("facts.endsAt"), <span key="ends" data-ends-at>{date(ends, locale)}</span>]
                            : [
                                t("facts.renews"),
                                sub.renewsAt && sub.status !== "canceled" ? date(sub.renewsAt, locale) : "–",
                              ],
                          [
                            t("facts.trialEnds"),
                            sub.trialEndsAt && sub.status === "trialing" ? date(sub.trialEndsAt, locale) : "–",
                          ],
                          [t("facts.canceled"), sub.canceledAt ? date(sub.canceledAt, locale) : "–"],
                        ]}
                      />
                      {/* "Demo: no money moves" is true only in the demo. */}
                      {supabaseEnabled ? null : <p className="text-caption text-fg-tertiary">{t.rich("billingNote", { bdi })}</p>}
                      {money_.waitingForPayments ? (
                        <p role="note" data-stripe-waiting className="text-small text-fg-secondary">
                          {t.rich("stripeWaiting", { bdi })}
                        </p>
                      ) : supabaseEnabled && source === "stripe" ? (
                        <p className="text-caption text-fg-tertiary">{t.rich("stripeNote", { bdi })}</p>
                      ) : null}
                    </Panel>
                    <Panel title={t("invoices")} id="invoices-title">
                      {sub.invoices.length === 0 ? (
                        <p className="text-small text-fg-secondary">{t("noInvoices")}</p>
                      ) : (
                        <DataList
                          label={t("invoices")}
                          items={[...sub.invoices].reverse().map((invoice) => ({
                            id: invoice.id,
                            title: date(invoice.at, locale),
                            fields: [
                              // The id reads left to right; the cell keeps the page's side (start in Arabic too).
                              { label: t("invoice.number"), value: <span dir="ltr" className="font-mono text-caption">{invoice.id}</span> },
                              {
                                label: t("invoice.status"),
                                value: (
                                  <Badge size="sm" tone={invoice.status === "paid" ? "success" : invoice.status === "failed" ? "danger" : "neutral"}>
                                    {t(`invoice.${invoice.status}`)}
                                  </Badge>
                                ),
                              },
                              { label: t("invoice.amount"), value: money(invoice.amount, locale, true), numeric: true },
                            ],
                            trailing:
                              money_.refund && invoice.status === "paid" ? (
                                <Button size="sm" variant="ghost" icon={refundIcon} onClick={() => setPending({ kind: "refund", invoice: invoice.id, amount: invoice.amount })}>
                                  {t("actions.refund")}
                                </Button>
                              ) : undefined,
                          }))}
                        />
                      )}
                    </Panel>
                  </div>
                ) : null}

                {tab === "security" ? (
                  <div className="grid grid-cols-1 gap-6">
                    <Panel title={t("devices")} id="devices-title">
                      {devices.length === 0 ? (
                        <p className="text-small text-fg-secondary">{t("noDevices")}</p>
                      ) : (
                        <ul className="grid grid-cols-1 gap-2">
                          {devices.map((device) => (
                            <li
                              key={device.deviceId}
                              className="border-line grid grid-cols-1 gap-2 rounded-md border p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                            >
                              <div className="text-small grid min-w-0 grid-cols-1 gap-1 wrap-anywhere">
                                <span className="flex flex-wrap items-center gap-2 font-medium">
                                  <DeviceLabel device={device.device} />
                                  {device.signedOut ? (
                                    <Badge size="sm" tone="neutral">
                                      {t("signedOut")}
                                    </Badge>
                                  ) : null}
                                </span>
                                <span className="text-caption text-fg-secondary">
                                  <span dir="ltr" className="font-mono">
                                    {device.ip}
                                  </span>
                                  {"\u00a0· "}
                                  <Place code={device.country ?? ""} city={device.city} unknown={unknown} />
                                  {"\u00a0· "}
                                  {t("lastUsed", { when: timeAgo(device.lastAt, now, locale) })}
                                  {"\u00a0· "}
                                  {t("signIns", { count: device.signIns })}
                                </span>
                                <span className="text-caption text-fg-tertiary">
                                  {t("deviceId")}:{" "}
                                  <span dir="ltr" className="font-mono">
                                    {device.deviceId}
                                  </span>
                                </span>
                              </div>
                              {can("customers.manage") && !device.signedOut ? (
                                <Button
                                  size="sm"
                                  icon={icons.signOut}
                                  onClick={() => signOut(device.deviceId)}
                                  className={cn(WRAPS.sm, "justify-self-start")}
                                >
                                  {t("actions.signout")}
                                </Button>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      )}
                    </Panel>
                    <Panel title={t.markup("signInLog", { bdi: isolate })} id="signins-title">
                      <DataList
                        label={t.markup("signInLog", { bdi: isolate })}
                        // Laptops: place, device and signature as wide as their values (leftover 4), nothing cut.
                        sizing="content"
                        columnsFrom="xl"
                        items={customer.logins.map((login) => ({
                          id: login.id,
                          // The date and time stay whole (leftover 3): the result sits under it, so only the compact
                          // block button shares its line. Below sm it may wrap: large text would widen the page.
                          title: <span className="sm:whitespace-nowrap">{dateTime(login.at, locale)}</span>,
                          subtitle: (
                            <Badge size="sm" tone={login.result === "success" ? "success" : "danger"}>
                              {ts(`result.${login.result}`)}
                            </Badge>
                          ),
                          trailing:
                            // The glyph with its name and a tooltip.
                            can("security.manage") && login.ip && !blocked.has(login.ip) ? <BlockButton compact ip={login.ip} onBlock={(ip) => setPending({ kind: "block", ip })} /> : null,
                          fields: [
                            { label: ts.markup("columns.ip", { bdi: isolate }), value: <span dir="ltr" data-ip className="font-mono text-caption">{login.ip || "–"}</span> },
                            { label: ts("columns.place"), value: <Place code={login.country ?? ""} city={login.city} unknown={unknown} /> },
                            { label: ts("columns.device"), value: <DeviceLabel device={login.device} /> },
                            { label: ts("columns.signature"), value: <span dir="ltr" className="font-mono text-caption text-fg-secondary">{login.signature ?? "–"}</span> },
                            { label: ts("columns.flags"), value: riskFlags(login, customer.logins, blocked).length ? <RiskBadges flags={riskFlags(login, customer.logins, blocked)} /> : "–" },
                          ],
                        }))}
                      />
                      <p className="text-caption text-fg-tertiary">{ts.rich("retention", { bdi })}</p>
                    </Panel>
                  </div>
                ) : null}

                {tab === "notes" ? (
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    <Panel title={t("notes")} id="notes-title">
                      {can("customers.manage") ? (
                        <form
                          className="grid grid-cols-1 gap-2"
                          onSubmit={(event) => {
                            event.preventDefault();
                            if (!note.trim()) return;
                            void actions.note(customer, note.trim()).then((saved) => {
                              if (saved === STEP_UP_CANCELLED) return;
                              if (saved) setNote("");
                              else toast({ title: t("toast.failed"), tone: "danger" });
                            });
                          }}
                        >
                          <label htmlFor={noteId} className="text-small font-medium">
                            {t("addNote")}
                          </label>
                          <textarea
                            id={noteId}
                            value={note}
                            onChange={(event) => setNote(event.target.value)}
                            rows={3}
                            // Empty it is the page's own direction, so that the hint stands where the writing starts.
                            dir={note ? "auto" : undefined}
                            placeholder={t("notePlaceholder")}
                            className="border-line-input bg-surface-elevated text-body sm:text-small text-fg hover:border-fg-tertiary focus-visible:border-focus focus-visible:focus-field rounded-md border p-3 outline-none"
                          />
                          <Button
                            type="submit"
                            variant="primary"
                            disabled={!note.trim()}
                            className={cn(WRAPS.md, "justify-self-start")}
                          >
                            {t("saveNote")}
                          </Button>
                        </form>
                      ) : null}
                      {customer.notes.length === 0 ? (
                        <p className="text-small text-fg-secondary">{t("noNotes")}</p>
                      ) : (
                        <ul className="grid gap-2">
                          {customer.notes.map((entry) => (
                            <li key={entry.id} className="bg-canvas-muted grid gap-1 rounded-md p-3">
                              <p dir="auto" className="text-small whitespace-pre-line">
                                {entry.text}
                              </p>
                              <p className="text-caption text-fg-tertiary">
                                {entry.author} · {timeAgo(entry.at, now, locale)}
                              </p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </Panel>
                    <CustomerHistory customer={customer} now={now} />
                  </div>
                ) : null}

                {/* Mounted only while open: the invite program is loaded when someone looks at it. */}
                {tab === "invites" ? <InvitesTab customer={customer} now={now} /> : null}

                {/* Read again once the account is stopped or back: only then may what still stands be cancelled here. */}
                {tab === "bookings" && bookingsHere ? <AccountBookings key={customer.status} customer={customer} now={now} /> : null}
              </TabPanel>
            </TabsRoot>

            <DemoNote />
          </>
        )}
      </CustomersGate>

      {suspending ? <SuspendDialog customer={customer} onClose={() => setPending(null)} onSuspend={(statement, after) => void setStatus(statement, after)} /> : null}
      {dialog ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setPending(null);
              setConfirmText("");
            }
          }}
          title={dialog.title}
          description={
            pending?.kind === "delete" ? (
              <span className="grid gap-3">
                <span>{dialog.body}</span>
                <input
                  aria-label={t.markup("confirm.typeUsername", { username: customer.username, bdi: isolate })}
                  value={confirmText}
                  onChange={(event) => setConfirmText(event.target.value)}
                  dir="ltr"
                  className="h-control-md border-line-input bg-surface-elevated text-small text-fg focus-visible:border-focus focus-visible:focus-field rounded-md border px-3 outline-none"
                />
              </span>
            ) : (
              dialog.body
            )
          }
          confirmLabel={dialog.label}
          cancelLabel={t("confirm.keep")}
          destructive={dialog.destructive}
          confirmDisabled={pending?.kind === "delete" && confirmText.trim() !== customer.username}
          onConfirm={confirm}
        />
      ) : null}
    </Screen>
  );
}

/**
 * "Konto sperren": the ground and the reasons the customer reads (Art. 17 DSA), and what becomes of the future
 * bookings. Mounted while it is open, so every opening starts with nothing typed and the switch where it belongs.
 */
function SuspendDialog({ customer, onClose, onSuspend }: { customer: Customer; onClose: () => void; onSuspend: (statement: Statement, after: () => Promise<void>) => void }) {
  const t = useTranslations("admin.customer");
  const tReports = useTranslations("admin.reports");
  const [why, setWhy] = useState("");
  const [ground, setGround] = useState<Ground>("terms");
  const future = useCancelFuture(customer, "suspend");
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t.markup("confirm.suspendTitle", { name: customer.name, bdi: isolate })}
      description={t("confirm.suspendBody")}
      confirmLabel={t("actions.suspend")}
      cancelLabel={t("confirm.keep")}
      confirmDisabled={why.trim().length < LIMITS.reason.min || future.counting}
      initialFocus="first-field"
      onConfirm={() => onSuspend({ reason: why.trim(), ground }, future.after)}
    >
      <div className="grid grid-cols-1 gap-4">
        <Select
          label={t("confirm.suspendGround")}
          size="auto"
          value={ground}
          onValueChange={setGround}
          options={GROUNDS.map((value) => ({ value, label: tReports(`grounds.${value}`) }))}
        />
        <TextAreaInput
          label={t("confirm.suspendReason")}
          hint={t.markup("confirm.suspendReasonHint", { bdi: isolate })}
          value={why}
          onValue={setWhy}
          max={LIMITS.reason.max}
          rows={4}
          required
        />
        {future.field}
      </div>
    </ConfirmDialog>
  );
}

const REWARD_KINDS: readonly RewardKind[] = ["verification_review", "pro_for_life"];
const STATE_TONE: Record<ReferralState, "success" | "warning" | "neutral" | "danger"> = {
  pending: "neutral",
  qualified: "success",
  held: "warning",
  rejected: "danger",
  revoked: "neutral",
};

type Rewards = CustomerReferrals["rewards"];
type Invited = CustomerReferrals["invited"][number];
interface InviteAction {
  next: "qualified" | "revoked";
  label: string;
  icon: LucideIcon;
  destructive: boolean;
}
/**
 * The tour-dates line's value (ADR 0104): the artists the customer connected, in the order they were connected, each
 * with its state when it is not being read; "none", or a dash when they could not be read (never "none" then).
 */
function TourDatesValue({ state }: { state: Exclude<TourDates, { status: "off" }> }) {
  const t = useTranslations("admin.customer.tourDates");
  const locale = useLocale();
  if (state.status === "loading") return <span className="text-fg-tertiary">{t("loading")}</span>;
  if (state.status === "error") {
    return (
      <span data-tour-dates="failed">
        <span aria-hidden="true">–</span>
        <span className="sr-only">{t("failed")}</span>
      </span>
    );
  }
  if (state.feeds.length === 0) return <span data-tour-dates="0">{t("none")}</span>;
  const names = state.feeds.map((feed) =>
    t.markup(feed.status, { name: feed.name, provider: FEED_PROVIDER_NAMES[feed.provider], bdi: isolate }),
  );
  const text = new Intl.ListFormat(locale, { type: "conjunction" }).format(names);
  // A long list is cut at the line's end; the title holds all of it.
  return (
    <span title={text} data-tour-dates={state.feeds.length}>
      {text}
    </span>
  );
}

type InvitePending = { kind: "reward"; reward: RewardKind; granted: boolean } | { kind: "invite"; invite: Invited; action: InviteAction } | null;

/** A sample customer has no program data in this browser: what the console knows is their rewards. */
function rewardsOf(customer: Customer): Rewards {
  const rewards: Rewards = {};
  const { verificationReview, proForLife } = customer.rewards ?? {};
  if (verificationReview)
    rewards.verification_review = { at: verificationReview.at, source: verificationReview.source, revokedAt: verificationReview.revokedAt ?? null, reason: null };
  if (proForLife) rewards.pro_for_life = { at: proForLife.at, source: proForLife.source, revokedAt: proForLife.revokedAt ?? null, reason: null };
  return rewards;
}

/**
 * The customer's invite program: their code and who invited them, their rewards (Pro for life needs
 * billing.manage, the verification review customers.manage) and the accounts they invited. Mounted
 * only while its tab is open, so the program is loaded only when someone looks at it.
 */
function InvitesTab({ customer, now }: { customer: Customer; now: number }) {
  const t = useTranslations("admin.customer");
  const tc = useTranslations("admin.customers");
  const tr = useTranslations("admin.referrals");
  const ts = useTranslations("admin.security.columns");
  const tNav = useTranslations("admin.nav");
  const locale = useLocale();
  const { can, me } = useAdmin();
  const program = useCustomerReferrals(customer.id);
  const { status, data } = program;
  const reasonLabel = useReasonLabel();
  const [pending, setPending] = useState<InvitePending>(null);
  const [why, setWhy] = useState("");
  const rewardIds = useId();

  if (status === "loading") return <TabLoading />;
  if (status === "error") return <LoadFailed onRetry={program.reload} />;

  const rewards = data ? data.rewards : rewardsOf(customer);
  const proForLife = rewards.pro_for_life;
  const none = t("invites.none");
  // Actions need the program's own data (a sample customer has none) and the right permission.
  const mayReward = (kind: RewardKind) => data !== null && can(kind === "pro_for_life" ? "billing.manage" : "customers.manage");
  const mayInvite = data !== null && can("customers.manage");
  const invitedBy = data?.invitedBy ?? null;

  const close = () => {
    setPending(null);
    setWhy("");
  };
  const report = (worked: Done, message: string) => {
    if (worked === STEP_UP_CANCELLED) return;
    toast(worked ? { title: message, tone: "success" } : { title: t("toast.failed"), tone: "danger" });
  };
  const confirm = () => {
    if (!pending) return;
    const reason = why.trim();
    const today = date(new Date().toISOString(), locale);
    if (pending.kind === "reward") {
      const { reward, granted } = pending;
      // A reward given back keeps where it came from; one given by hand comes from the team.
      const source = rewards[reward]?.source ?? "team";
      void referralTeam
        .setReward({ customerId: customer.id, kind: reward, granted, actor: me.email, target: customer.username, ...(reason ? { why: reason } : {}) })
        .then((worked) =>
          report(worked, granted ? t("invites.granted", { date: today, source: tr(`source.${source}`) }) : t("invites.removed", { date: today, reason })),
        );
    } else {
      const { invite, action } = pending;
      void referralTeam
        .setReferral({ id: invite.id, next: action.next, actor: me.email, target: customer.username, ...(reason ? { why: reason } : {}) })
        .then((worked) => report(worked, t(`invites.state.${action.next}`)));
    }
    close();
  };

  /** Held → count it or not; counted → remove; refused or removed → restore. Unconfirmed ones wait. */
  const actionsFor = (invite: Invited): InviteAction[] => {
    if (invite.state === "held")
      return [
        { next: "qualified", label: t("invites.release"), icon: personOnIcon, destructive: false },
        { next: "revoked", label: tr("held.reject"), icon: personOffIcon, destructive: true },
      ];
    if (invite.state === "qualified") return [{ next: "revoked", label: t("invites.revokeInvite"), icon: removePersonIcon, destructive: true }];
    if (invite.state === "rejected" || invite.state === "revoked") return [{ next: "qualified", label: t("invites.restore"), icon: startOverIcon, destructive: false }];
    return [];
  };

  const rewardLabel = pending?.kind === "reward" ? bare(pending.granted ? t("invites.grant") : t("invites.revoke")) : "";

  return (
    <div className="grid grid-cols-1 gap-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title={t("invites.title")} id="invites-title">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            <div className="grid min-w-0 gap-0.5">
              <dt className="text-caption text-fg-tertiary">{t("invites.code")}</dt>
              <dd className="text-small min-w-0">
                {data?.code ? (
                  <span dir="ltr" className="font-mono">
                    {data.code}
                  </span>
                ) : (
                  none
                )}
              </dd>
            </div>
            <div className="grid min-w-0 gap-0.5">
              <dt className="text-caption text-fg-tertiary">{t("invites.counted")}</dt>
              <dd className="text-small min-w-0 tabular-nums">{data ? count(data.counted, locale) : none}</dd>
            </div>
            <div className="grid min-w-0 gap-0.5 sm:col-span-2">
              <dt className="text-caption text-fg-tertiary">{t("invites.invitedBy")}</dt>
              <dd className="text-small flex min-w-0 flex-wrap items-center gap-2">
                {invitedBy ? (
                  <>
                    <CustomerLink id={invitedBy.id} username={invitedBy.username} />
                    <Badge size="sm" tone={STATE_TONE[invitedBy.state]}>
                      {t(`invites.state.${invitedBy.state}`)}
                    </Badge>
                    {invitedBy.reason ? <span className="text-caption text-fg-secondary">{reasonLabel(invitedBy.reason)}</span> : null}
                    <SignalChips signals={invitedBy.signals} />
                  </>
                ) : (
                  none
                )}
              </dd>
            </div>
          </dl>
        </Panel>

        <Panel title={t("invites.rewards")} id="rewards-title">
          {proForLife && !proForLife.revokedAt && isPaying(customer, now) ? (
            <p className="bg-warning-subtle text-small text-warning-strong flex items-start gap-2 rounded-md px-3 py-2">
              <Icon icon={icons.warning} size="sm" className="mt-0.5 shrink-0" />
              <span>{t.rich("invites.paysAndPro", { bdi })}</span>
            </p>
          ) : null}
          <ul className="grid grid-cols-1 gap-2">
            {REWARD_KINDS.map((kind) => {
              const reward = rewards[kind];
              const active = Boolean(reward && !reward.revokedAt);
              const labelId = `${rewardIds}-${kind}`;
              return (
                <li key={kind} className="border-line flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
                  <span className="grid min-w-0 gap-0.5">
                    <span id={labelId} className="text-small font-semibold">
                      {tr.rich(`kind.${kind}`, { bdi })}
                    </span>
                    <span className="text-caption text-fg-secondary">
                      {!reward
                        ? none
                        : reward.revokedAt
                          ? t("invites.removed", { date: date(reward.revokedAt, locale), reason: reward.reason?.length ? reward.reason : none })
                          : t("invites.granted", { date: date(reward.at, locale), source: tr(`source.${reward.source}`) })}
                    </span>
                  </span>
                  {mayReward(kind) ? (
                    <Button
                      size="sm"
                      variant={active ? "destructive" : "secondary"}
                      icon={active ? icons.delete : icons.invite}
                      aria-describedby={labelId}
                      onClick={() => setPending({ kind: "reward", reward: kind, granted: !active })}
                    >
                      {active ? t("invites.revoke") : t("invites.grant")}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>

      <Panel title={t("invites.list")} id="invited-title">
        {!data || data.invited.length === 0 ? (
          <p className="text-small text-fg-secondary">{none}</p>
        ) : (
          <DataList
            label={t("invites.list")}
            items={data.invited.map((invite) => ({
              id: invite.id,
              title: (
                <span className="flex flex-wrap items-center gap-1">
                  <CustomerLink id={invite.inviteeId} username={invite.username} />
                  {invite.status === "suspended" ? (
                    <Badge size="sm" tone="danger">
                      {tc("suspended")}
                    </Badge>
                  ) : null}
                </span>
              ),
              fields: [
                {
                  label: t("invoice.status"),
                  value: (
                    <Badge size="sm" tone={STATE_TONE[invite.state]} data-invite-state={invite.state}>
                      {t(`invites.state.${invite.state}`)}
                    </Badge>
                  ),
                },
                { label: tr("verifications.reason"), value: invite.reason ? reasonLabel(invite.reason) : none },
                { label: ts("flags"), value: <SignalChips signals={invite.signals} /> },
                { label: ts("when"), value: date(invite.at, locale) },
              ],
              trailing: mayInvite ? (
                <span className="flex flex-wrap justify-end gap-1">
                  {actionsFor(invite).map((action) => (
                    <Button key={action.next} size="sm" variant={action.destructive ? "destructive" : "ghost"} icon={action.icon} onClick={() => setPending({ kind: "invite", invite, action })}>
                      {action.label}
                    </Button>
                  ))}
                </span>
              ) : undefined,
            }))}
          />
        )}
      </Panel>

      {data?.verifications.length ? (
        <Panel
          title={t("invites.verifications")}
          id="verifications-title"
          action={
            <Link
              href="/admin/referrals"
              className="text-small text-link focus-visible:focus-ring inline-flex items-center gap-1 rounded-sm font-semibold transition-colors duration-micro hover:text-fg"
            >
              {tNav("referrals")}
              <Icon icon={icons.forward} size="sm" />
            </Link>
          }
        >
          <ul className="grid grid-cols-1 gap-2">
            {data.verifications.map((request) => (
              <li key={request.id} className="border-line grid gap-2 rounded-md border p-3">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-small">{tr("verifications.requested", { date: date(request.at, locale) })}</span>
                  <span className="flex flex-wrap items-center gap-2">
                    {request.state === "declined" && request.declineReason ? (
                      <span className="text-caption text-fg-secondary">{tr.rich(`declineReasons.${request.declineReason}`, { bdi })}</span>
                    ) : null}
                    <Badge size="sm" tone={request.state === "approved" ? "success" : request.state === "declined" ? "neutral" : "warning"}>
                      {request.state === "approved"
                        ? tr("verifications.approved")
                        : request.state === "declined"
                          ? tr("verifications.declined")
                          : t("invites.state.held")}
                    </Badge>
                  </span>
                </span>
                <ProfileLinks links={request.links} />
                {request.note ? (
                  <p dir="auto" className="text-small text-fg-secondary break-words whitespace-pre-line">
                    {request.note}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {pending ? (
        <ConfirmDialog
          open
          onOpenChange={(next) => {
            if (!next) close();
          }}
          title={pending.kind === "reward" ? `${rewardLabel}: ${tr.markup(`kind.${pending.reward}`, { bdi: isolate })}` : pending.action.label}
          description={
            pending.kind === "reward" && !pending.granted ? (
              t("invites.revokeBody")
            ) : pending.kind === "reward" ? (
              <span>
                <bdi>{customer.name}</bdi> · <span dir="ltr">@{customer.username}</span>
              </span>
            ) : (
              <span className="inline-flex flex-wrap items-center gap-1">
                <span dir="ltr">@{customer.username}</span>
                <Icon icon={icons.forward} size="sm" />
                <span dir="ltr">{pending.invite.username ? `@${pending.invite.username}` : none}</span>
              </span>
            )
          }
          confirmLabel={pending.kind === "reward" ? rewardLabel : pending.action.label}
          cancelLabel={t("confirm.keep")}
          destructive={pending.kind === "reward" ? !pending.granted : pending.action.destructive}
          // A reward changes only with a reason for the log; for an invite the reason is optional.
          confirmDisabled={pending.kind === "reward" && !why.trim()}
          initialFocus="first-field"
          onConfirm={confirm}
        >
          <TextAreaInput
            label={pending.kind === "reward" ? t("invites.why") : tr("held.why")}
            value={why}
            onValue={setWhy}
            max={WHY_MAX}
            rows={2}
            required={pending.kind === "reward"}
          />
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
