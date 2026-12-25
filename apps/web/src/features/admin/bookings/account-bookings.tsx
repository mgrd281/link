"use client";

import { Badge, Button, cn, ConfirmDialog, Icon, icons, toast } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState, type ReactNode } from "react";

import { Panel } from "@/features/app/plain-screen";
import { zoneLabel } from "@/features/bookings/format";
import { Link } from "@/i18n/navigation";
import { supabaseEnabled } from "@/lib/supabase/config";

import { bdi, isolate } from "../bidi";
import type { Customer } from "../customers/model";
import { WRAPS } from "../fits";
import { count, timeAgo } from "../format";
import { STEP_UP_CANCELLED } from "../mfa/step-up";
import { LoadFailed } from "../orders/load";
import { useAdmin } from "../session";
import { LevelWord } from "../system/look";
import type { Level } from "../system/state";
import { bookingsTeam, errorWord } from "./actions";
import { creatorWord } from "./cancel-future";
import { useAccountBookings } from "./read";
import { intakeOf, type AccountBookings as Account } from "./types";
import { Facts, SecondStepButton, showPart, useBookingWords, useSecondStep } from "./ui";

/** A creator's calendar on the console's scale: a paused or a new one is nobody's fault. */
const CALENDAR_LEVEL: Record<Account["calendars"][number]["state"], Level> = { ok: "ok", new: "idle", stale: "look", broken: "act", paused: "idle" };

/** What the team stopped asks for a look; what the creator switched off is hers to decide. */
const INTAKE_LEVEL: Record<ReturnType<typeof intakeOf>, Level> = { on: "ok", off: "idle", hidden: "look", stopped: "look" };

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid min-w-0 content-start gap-2">
      <h3 className="text-small font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Services({ services }: { services: Account["services"] }) {
  const t = useBookingWords();
  if (services.length === 0) return <p className="text-small text-fg-secondary">{t("tab.noServices")}</p>;
  return (
    <ul className="grid">
      {services.map((service, index) => (
        // Two services may have the same name.
        <li key={index} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-line py-2 text-small last:border-0">
          <bdi className="min-w-0 wrap-anywhere">{service.title}</bdi>
          {service.active ? null : (
            <Badge size="sm" tone="outline" className="shrink-0">
              {t("tab.serviceOff")}
            </Badge>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Numbered, never named: a calendar's name and address are the creator's own. */
function Calendars({ calendars, now }: { calendars: Account["calendars"]; now: number }) {
  const t = useBookingWords();
  const locale = useLocale();
  if (calendars.length === 0) return <p className="text-small text-fg-secondary">{t("tab.noCalendars")}</p>;
  return (
    <ul className="grid">
      {calendars.map((calendar, index) => (
        <li key={index} data-calendar={calendar.state} className="grid min-w-0 gap-0.5 border-b border-line py-2 text-small last:border-0">
          <span className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span>{t("tab.calendar", { number: index + 1 })}</span>
            <LevelWord level={CALENDAR_LEVEL[calendar.state]}>{t(`tab.calendarStates.${calendar.state}`)}</LevelWord>
          </span>
          {calendar.lastOkAt === null ? null : <span className="text-caption text-fg-secondary">{t("tab.calendarRead", { when: timeAgo(calendar.lastOkAt, now, locale) })}</span>}
        </li>
      ))}
    </ul>
  );
}

/**
 * "Künftige Buchungen absagen" for an account the team has stopped: the way back when the dialog that stopped it could
 * not do it (no code, no second step, no answer). A stopped creator can no longer cancel anything herself.
 */
function CancelFuture({ customer, upcoming, onDone }: { customer: Pick<Customer, "id" | "username">; upcoming: number; onDone: () => void }) {
  const t = useBookingWords();
  const step = useSecondStep();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const cancel = async () => {
    setBusy(true);
    const answer = await bookingsTeam.cancelFuture(customer, upcoming);
    setBusy(false);
    // Its code dialog is a quiet one, so closing it is said here.
    if (answer === STEP_UP_CANCELLED) {
      toast({ title: t("future.notDone"), tone: "danger" });
      return;
    }
    if (answer.ok) {
      const heard = creatorWord(answer.creatorMailed);
      toast({ title: t("future.done", { count: answer.cancelled }), ...(heard ? { description: t(heard) } : {}), tone: answer.cancelled > 0 ? "success" : "neutral" });
      onDone();
      return;
    }
    const word = errorWord(answer.error);
    if (word === null) toast({ title: t("future.unclear"), tone: "danger" });
    else toast({ title: t("future.notDone"), description: t(`errors.${word}`), tone: "danger" });
  };

  return (
    <div data-cancel-future className="grid justify-items-start gap-3 border-t border-line pt-4">
      {step === "missing" ? (
        <>
          <p className="flex items-start gap-2 text-small text-pretty">
            <Icon icon={icons.locked} size="sm" className="mt-0.5 shrink-0 text-fg-secondary" />
            {t("future.needsStep")}
          </p>
          <SecondStepButton />
        </>
      ) : (
        <Button variant="destructive" icon={icons.cancelBooking} loading={busy} className={cn(WRAPS.md, "border border-line-strong max-sm:w-full")} onClick={() => setOpen(!busy)}>
          {t("future.label")}
        </Button>
      )}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t.markup("future.askTitle", { page: customer.username, bdi: isolate })}
        description={t("future.hint", { count: upcoming })}
        confirmLabel={t("future.confirm", { count: upcoming })}
        cancelLabel={t("future.keep", { count: upcoming })}
        onConfirm={() => void cancel()}
      />
    </div>
  );
}

/**
 * One account's bookings for the team: whether its page takes them, its services and calendars, and how many are ahead.
 * Counts only, never a list of the people who booked (ADR 0110 §15). It is the tab "Buchungen" of a customer, and
 * (`standalone`) the answer to a page's name in the lookup, where it leads on to the customer. `headingId`: for a caller
 * that moves the focus to its heading.
 */
export function AccountBookings({
  customer,
  now,
  standalone = false,
  headingId,
}: {
  customer: Pick<Customer, "id" | "username" | "status">;
  now: number;
  standalone?: boolean;
  headingId?: string;
}) {
  const t = useBookingWords();
  const tc = useTranslations("admin.customer");
  const locale = useLocale();
  const { can } = useAdmin();
  const { state, reload } = useAccountBookings(customer.id);
  const ownId = useId();
  const id = headingId ?? ownId;
  const focus = () => showPart(id);
  // This database has no bookings for the team: the tab is not offered then.
  if (state.status === "off") return null;

  const data = state.status === "ready" ? state.data : null;
  // The demo's accounts are stopped in this browser (customers/overrides.ts), which its sample cannot know.
  const stopped = data !== null && (data.stopped || (!supabaseEnabled && customer.status === "suspended"));
  const intake = data === null ? "off" : intakeOf({ ...data, stopped });
  const figure = (value: number) => <span className="tabular-nums">{count(value, locale)}</span>;
  return (
    <Panel
      id={id}
      title={standalone ? t.markup("lookup.page.title", { page: customer.username, bdi: isolate }) : t("title")}
    >
      <div data-account-bookings={state.status} aria-busy={state.status === "loading"} className="grid min-w-0 grid-cols-1 gap-6">
        {state.status === "loading" ? (
          <p role="status" className="text-small text-fg-secondary">
            {tc("loading")}
          </p>
        ) : null}
        {state.status === "failed" ? (
          <LoadFailed
            onRetry={() => {
              // The button goes with its notice, at once.
              focus();
              reload();
            }}
          />
        ) : null}
        {data?.configured === false ? <p className="text-small text-fg-secondary">{t("tab.never")}</p> : null}
        {data?.configured ? (
          <>
            <Facts
              items={[
                {
                  key: "state",
                  label: t("tab.state"),
                  value: <LevelWord level={INTAKE_LEVEL[intake]}>{t(`tab.${intake}`)}</LevelWord>,
                },
                { key: "zone", label: t("tab.zone"), value: data.timeZone === null ? "–" : <bdi>{zoneLabel(locale, data.timeZone, new Date(now))}</bdi> },
                { key: "upcoming", label: t("tab.upcoming"), value: figure(data.upcoming) },
                { key: "requests", label: t("tab.requests"), value: figure(data.requests) },
                { key: "created", label: t.rich("tab.created", { bdi }), value: figure(data.created30) },
              ]}
            />
            <div className="grid min-w-0 grid-cols-1 gap-6 sm:grid-cols-2">
              <Group title={t("tab.services")}>
                <Services services={data.services} />
              </Group>
              <Group title={t("tab.calendars")}>
                <Calendars calendars={data.calendars} now={now} />
              </Group>
            </div>
          </>
        ) : null}
        {data !== null && stopped && data.upcoming > 0 && can("bookings.manage") ? <CancelFuture customer={customer} upcoming={data.upcoming} onDone={focus} /> : null}
        {standalone ? (
          <Button asChild icon={icons.customers} className={cn(WRAPS.md, "justify-self-start")}>
            <Link href={`/admin/customers/${customer.id}`}>{t("tab.customer")}</Link>
          </Button>
        ) : null}
      </div>
    </Panel>
  );
}
