"use client";

import {
  Badge,
  Banner,
  Button,
  Calendar,
  Card,
  DataList,
  EmptyState,
  Icon,
  icons,
  Segmented,
  Select,
  Sheet,
  Skeleton,
  TextField,
  toast,
} from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useState } from "react";

import { useSignedIn } from "@/features/account/store";
import { formatMonth } from "@/features/bookings/format";
import { weekStart } from "@/features/bookings/week";
import { Link } from "@/i18n/navigation";
import { addDays, dayIn, startOfDayIn, type Day } from "@/lib/time/zoned";
import { touchSegmented } from "@/lib/touch";

import { agendaSections, byService, serviceTitles } from "./agenda";
import { reasonWord } from "./agreement";
import { useBookings } from "./context";
import { PaidNote } from "./paid-note";
import { bookingsPaneHref } from "./panes";
import { FreshChip, StatusChip } from "./status";
import { BOOKING_FILTERS, type BookingFilter, type BookingRow, type BookingsState } from "./types";
import { dayWords, weekdayWords } from "./ui";
import { WeekView } from "./time-grid";
import { WithdrawalsCard } from "./withdrawals-card";
import { useBookingWords } from "./words";

/*
 * Übersicht (ADR 0110 §14): the gate's state when visitors cannot book, or cannot book what costs something yet, the
 * declarations of withdrawal that wait (`WithdrawalsCard`), the filter Anstehend · Anfragen · Vergangen ·
 * Abgesagt, the search (sent in the request's body, never in an address), the service filter, "Gehe zu Datum", the
 * week from `md` in landscape and from `lg`, and the agenda grouped Heute, Morgen, Diese Woche, Später. Bookings that
 * arrive while it is open are marked "Neu" and announced once.
 */

interface Loaded {
  items: BookingRow[];
  next: string | null;
}

const LIST_ID = "bookings-list";

/** The service filter's "Alle Leistungen" (a title is never empty, so this never names one). */
const ALL = "";

/** Filters that list the soonest first; the others list the newest first. */
const ASCENDING: readonly BookingFilter[] = ["upcoming", "requests"];

export function OverviewPane() {
  const t = useTranslations("app.bookings");
  const words = useBookingWords();
  const { client, state, failure, zone, locale, version, now, noticeRows, fresh, open } = useBookings();
  const { account } = useSignedIn();
  const searchId = useId();
  const [filter, setFilter] = useState<BookingFilter>("upcoming");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [service, setService] = useState<string | null>(null);
  const [goTo, setGoTo] = useState<Day | null>(null);
  const [picking, setPicking] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // The read that failed, so a new filter, a new search or "Erneut versuchen" starts clean.
  const [failedRead, setFailedRead] = useState<{ key: string; text: string } | null>(null);
  const [moreProblem, setMoreProblem] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [titles, setTitles] = useState<string[]>([]);
  const today = dayIn(zone, new Date(now));
  const [anchor, setAnchor] = useState<Day>(today);

  // The search waits for a pause in typing (300 ms), so a word is one request, not one per letter.
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  // "Gehe zu Datum": the soonest-first lists start at that day, the newest-first ones end with it.
  const range = useMemo(() => {
    if (!goTo) return {};
    return ASCENDING.includes(filter) ? { from: startOfDayIn(zone, goTo).toISOString() } : { to: startOfDayIn(zone, addDays(goTo, 1)).toISOString() };
  }, [goTo, filter, zone]);

  const readKey = [filter, query, range.from ?? "", range.to ?? "", String(version), String(attempt)].join("|");
  useEffect(() => {
    if (!client) return undefined;
    let live = true;
    client.list({ filter, search: query || undefined, ...range }).then(
      (page) => {
        if (!live) return;
        setLoaded(page);
        setFailedRead(null);
        setMoreProblem(null);
        noticeRows(page.items);
      },
      (error: unknown) => {
        if (live) setFailedRead({ key: readKey, text: words.errorText(error) });
      },
    );
    return () => {
      live = false;
    };
  }, [client, filter, query, range, readKey, noticeRows, words]);
  const status = failedRead?.key === readKey ? "failed" : loaded ? "ready" : "loading";

  // The service filter offers every service of the offer, and any a booking still names.
  useEffect(() => {
    if (!client) return undefined;
    let live = true;
    client.offer().then(
      (offer) => {
        if (live) setTitles(offer.services.map((entry) => entry.title));
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [client, version]);

  async function loadMore() {
    if (!client || !loaded?.next) return;
    setMore(true);
    setMoreProblem(null);
    try {
      const page = await client.list({ filter, search: query || undefined, ...range, cursor: loaded.next });
      setLoaded({ items: [...loaded.items, ...page.items], next: page.next });
      noticeRows(page.items);
    } catch (error) {
      setMoreProblem(words.errorText(error));
    } finally {
      setMore(false);
    }
  }

  const services = useMemo(() => [...new Set([...titles, ...serviceTitles(loaded?.items ?? [])])], [titles, loaded]);
  const rows = useMemo(() => byService(loaded?.items ?? [], service), [loaded, service]);
  const sections = useMemo(() => agendaSections(rows, zone, new Date(now), weekStart(locale)), [rows, zone, now, locale]);
  const requests = state?.counts.requested ?? 0;
  const showRequestCount = state?.settings.approval === "manual" || requests > 0;

  const chooseDay = (day: Day) => {
    setGoTo(day);
    setAnchor(day);
    setPicking(false);
    // A past day is found among the past bookings, a coming one among the coming ones.
    if (day < today && ASCENDING.includes(filter)) setFilter("past");
    if (day >= today && !ASCENDING.includes(filter)) setFilter("upcoming");
  };

  const shareLink = () => {
    const link = `${window.location.origin}/${account.username}/termin`;
    // Missing outside a secure context, whatever the types say.
    const clipboard = navigator.clipboard as Clipboard | undefined;
    void clipboard?.writeText(link).then(
      () => toast({ title: t("empty.copied") }),
      () => undefined,
    );
  };

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6" data-bookings-overview>
      {state && !state.open ? <GateNotice state={state} /> : null}
      {state?.paid.reason && !state.reasons.includes(state.paid.reason) ? <PaidNote reason={state.paid.reason} /> : null}
      {/* The place's empty state opens the setup sheet while no service can be booked (ADR 0110 §14). */}
      {state?.reasons.includes("services") ? (
        <Card size="sm" className="grid justify-items-start gap-3" data-setup-door>
          <p className="text-small text-pretty text-fg-secondary">{t("setupLead")}</p>
          <Button variant="primary" icon={icons.booking} onClick={() => open({ kind: "setup" })}>
            {t("setup.title")}
          </Button>
        </Card>
      ) : null}
      {failure === "offline" ? <Banner status="info" title={t("offline")} /> : null}
      <WithdrawalsCard fallbackId={LIST_ID} />

      <div id={LIST_ID} tabIndex={-1} className="grid min-w-0 gap-3 outline-none">
        <Segmented
          label={t("filter.label")}
          value={filter}
          onValueChange={(next) => {
            setFilter(next);
            setGoTo(null);
          }}
          options={BOOKING_FILTERS.map((value) => ({ value, label: t(`filter.${value}`), ...(value === "requests" && showRequestCount ? { count: requests } : {}) }))}
          className={`h-auto min-h-control-md w-full min-w-0 max-xs:grid max-xs:grid-cols-2 max-xs:*:min-h-control-sm *:min-w-0 *:flex-1 *:shrink max-sm:*:px-2 max-sm:*:whitespace-normal sm:w-auto sm:justify-self-start sm:*:flex-none ${touchSegmented}`}
        />
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_auto_auto]">
          <TextField
            id={searchId}
            label={t("search.label")}
            hideLabel
            type="search"
            icon={icons.search}
            placeholder={t("search.placeholder")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            size="auto"
            variant="outline"
            enterKeyHint="search"
            autoComplete="off"
          />
          <Select
            label={t("service.label")}
            hideLabel
            size="auto"
            value={service ?? ALL}
            onValueChange={(value) => setService(value === ALL ? null : value)}
            options={[{ value: ALL, label: t("service.all") }, ...services.map((title) => ({ value: title, label: title }))]}
          />
          <Button variant="secondary" icon={icons.event} onClick={() => setPicking(true)} className="max-md:col-span-full max-md:justify-self-start">
            {t("goTo.label")}
          </Button>
        </div>
        {goTo ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="outline" size="md" data-go-to={goTo}>
              {t(ASCENDING.includes(filter) ? "goTo.from" : "goTo.until", { date: dayWords(locale, goTo, true) })}
            </Badge>
            <Button size="sm" variant="ghost" icon={icons.close} onClick={() => setGoTo(null)}>
              {t("goTo.clear")}
            </Button>
          </div>
        ) : null}
      </div>

      <WeekView anchor={anchor} onAnchor={setAnchor} />

      {status === "failed" ? (
        <Banner
          status="danger"
          title={failedRead?.text ?? t("errors.failed")}
          action={
            <Button size="sm" variant="secondary" icon={icons.refresh} onClick={() => setAttempt((count) => count + 1)}>
              {t("retry")}
            </Button>
          }
        />
      ) : !loaded ? (
        <div className="grid gap-3" aria-busy>
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-16 w-full rounded-lg" />
          <Skeleton className="h-16 w-full rounded-lg" />
          <Skeleton className="h-16 w-full rounded-lg" />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={icons.booking}
          title={query ? t("empty.search", { query }) : t(`empty.${filter}`)}
          description={!query && filter === "upcoming" ? t("empty.share") : undefined}
          action={
            !query && filter === "upcoming" && client?.mode === "real" ? (
              <Button variant="secondary" icon={icons.copy} onClick={shareLink}>
                {t("empty.copy")}
              </Button>
            ) : undefined
          }
          headingLevel={2}
          framed
        />
      ) : (
        <div className="grid min-w-0 gap-6" data-agenda>
          {sections.map((section) => (
            <section key={`${section.group}-${section.rows[0]?.id ?? ""}`} aria-labelledby={`agenda-${section.group}`} className="grid min-w-0 gap-2">
              <h2 id={`agenda-${section.group}`} className="px-1 text-small font-semibold text-fg-secondary">
                {t(`groups.${section.group}`)}
              </h2>
              <DataList
                label={t(`groups.${section.group}`)}
                items={section.rows.map((row) => ({
                  id: row.id,
                  title: (
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <bdi className="min-w-0 truncate">{words.name(row)}</bdi>
                      {fresh.has(row.id) ? <FreshChip /> : null}
                    </span>
                  ),
                  subtitle: `${words.when(row)} · ${row.serviceTitle}`,
                  trailing: <StatusChip status={row.status} />,
                  onSelect: () => open({ kind: "detail", id: row.id }),
                }))}
              />
            </section>
          ))}
          {moreProblem ? <Banner status="danger" title={moreProblem} announce="assertive" /> : null}
          {loaded.next ? (
            <Button variant="secondary" loading={more} onClick={() => void loadMore()} className="justify-self-center">
              {t("more")}
            </Button>
          ) : null}
        </div>
      )}

      <GoToSheet open={picking} day={goTo ?? today} today={today} onClose={() => setPicking(false)} onPick={chooseDay} />
    </div>
  );
}

/** Why visitors cannot book now, with the way to Optionen where each reason has its action. */
function GateNotice({ state }: { state: BookingsState }) {
  const t = useTranslations("app.bookings");
  return (
    <Banner
      status="warning"
      title={t("gate.closed")}
      action={
        <Link href={bookingsPaneHref("options")} className="inline-flex min-h-touch-target items-center gap-1 text-small font-semibold text-fg transition-colors duration-micro hover:text-link-hover focus-visible:focus-ring">
          <Icon icon={icons.settings} size="sm" />
          {t("gate.toOptions")}
        </Link>
      }
    >
      <ul className="grid gap-0.5">
        {state.reasons.map((reason) => (
          <li key={reason}>{t(`gate.reasons.${reasonWord(reason, state)}`)}</li>
        ))}
      </ul>
    </Banner>
  );
}

/** "Gehe zu Datum": the kit Calendar in a sheet (ADR 0110 §14). */
function GoToSheet({ open, day, today, onClose, onPick }: { open: boolean; day: Day; today: Day; onClose: () => void; onPick: (day: Day) => void }) {
  const t = useTranslations("app.bookings.goTo");
  const tFlow = useTranslations("booking.flow");
  const tEdit = useTranslations("app.edit");
  const { locale } = useBookings();
  const [month, setMonth] = useState(day.slice(0, 7));
  // The sheet opens at the chosen day's month.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) setMonth(day.slice(0, 7));
  }
  const weekdays = weekdayWords(locale);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t("title")}
      closeLabel={tEdit("close")}
    >
      <div className="grid gap-4" data-go-to-sheet>
        <Calendar
          month={month}
          monthLabel={formatMonth(locale, `${month}-01`)}
          weekStart={weekStart(locale)}
          weekdays={weekdays.short}
          weekdayNames={weekdays.long}
          hrefFor={(entry) => `?day=${entry}`}
          dayLabel={(entry) => dayWords(locale, entry, true)}
          selected={day}
          today={today}
          onSelect={(entry) => onPick(entry)}
          onMonthChange={setMonth}
          previous={{ label: tFlow("previousMonth"), href: "?month=previous" }}
          next={{ label: tFlow("nextMonth"), href: "?month=next" }}
        />
        <Button variant="secondary" size="sm" onClick={() => onPick(today)} className="justify-self-start">
          {t("today")}
        </Button>
      </div>
    </Sheet>
  );
}
