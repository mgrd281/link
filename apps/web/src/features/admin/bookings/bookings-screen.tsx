"use client";

import { Button, cn, DataList, IconButton, icons, KpiTile, Segmented, Skeleton } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, useTransition, type ReactNode, type SyntheticEvent } from "react";

import { StatusChip } from "@/features/app/bookings/status";
import { TextInput } from "@/features/app/form";
import { isEmail } from "@/features/app/legal";
import { Panel, Screen } from "@/features/app/plain-screen";
import { clockOptions } from "@/features/bookings/format";
import { normaliseReference } from "@/features/bookings/reference";
import { pageFromInput } from "@/features/moderation/page-input";
import { Link, useRouter } from "@/i18n/navigation";
import { formatterIn } from "@/lib/time/zoned";
import { touchSegmented } from "@/lib/touch";

import { isolate, ltr } from "../bidi";
import { useRefresh } from "../customers/gate";
import { useCustomerLookup, useKnownCustomer } from "../customers/queries";
import { DemoNote } from "../customers/ui";
import { count, percent, timeAgo } from "../format";
import { STEP_UP_CANCELLED } from "../mfa/step-up";
import { LoadFailed } from "../orders/load";
import { useAdmin } from "../session";
import { LevelWord, Rows } from "../system/look";
import { judgeBookingJobs } from "../system/state";
import { AccountBookings } from "./account-bookings";
import { bookingsTeam, errorWord } from "./actions";
import { lastLookup, type Lookup } from "./last-lookup";
import { refreshSummary, useBookingsSummary } from "./read";
import type { BookingsSummary, Found, FoundBooking } from "./types";
import { BookingsHidden, BookingsMissing, mailKind, MailState, Reference, SecondStepNote, showPart, useBookingsGate, useBookingWords, useSecondStep } from "./ui";

const WAYS = ["reference", "page", "email"] as const;
type Way = (typeof WAYS)[number];
/** The booking of the demo that has something to do: its confirmation bounced. */
const EXAMPLES = { reference: "LY-4K7QX2", page: "linkyo.app/mila" };
/** How many e-mails with problems the database lists (`admin_bookings_summary`). */
const PROBLEMS_MAX = 20;
const WINDOW_DAYS = 30;

const bookingHref = (reference: string) => `/admin/bookings/${reference}`;

// ── Looking something up ────────────────────────────────────────────────────────────────────────

/** A search that found something, and whether this one was just made: only then its heading takes the focus. */
interface Shown {
  lookup: Lookup;
  search: number;
}

function LookupPanel({ onSearch, onFound }: { onSearch: () => void; onFound: (lookup: Lookup) => void }) {
  const t = useBookingWords();
  const router = useRouter();
  const { can } = useAdmin();
  const ask = useCustomerLookup();
  const step = useSecondStep();
  const id = useId();
  const [chosen, setChosen] = useState<Way>("reference");
  const [typed, setTyped] = useState<Record<Way, string>>({ reference: "", page: "", email: "" });
  const [error, setError] = useState<string | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  /** On the way to the booking of a number: until its page is there, this one says that it is searching. */
  const [opening, startOpening] = useTransition();
  const busy = asking || opening;
  /** The search whose answer still counts: another way, or leaving, drops it. */
  const search = useRef(0);
  useEffect(
    () => () => {
      search.current += 1;
    },
    [],
  );
  const ways = WAYS.filter((way) => way !== "email" || can("bookings.manage"));
  // An owner may turn to a role that cannot search by address.
  const way = ways.includes(chosen) ? chosen : "reference";

  const fail = (text: string) => {
    setError(text);
    document.getElementById(id)?.focus();
  };

  /** Only an answer says that a page does not exist: one that could not be read says nothing about it. */
  const lookAt = async (page: string) => {
    const mine = (search.current += 1);
    onSearch();
    setAsking(true);
    const customer = await ask(page);
    if (mine !== search.current) return;
    setAsking(false);
    if (customer === null) fail(t("lookup.page.failed"));
    else if (customer === "none") fail(t.markup("lookup.page.unknown", { page, bdi: isolate }));
    else onFound({ way: "page", customer: customer.id });
  };

  const find = async (email: string) => {
    const mine = (search.current += 1);
    onSearch();
    setAsking(true);
    const answer = await bookingsTeam.find(email);
    if (mine !== search.current) return;
    setAsking(false);
    // The closed code dialog says so itself; the address stays for another try.
    if (answer === STEP_UP_CANCELLED) return;
    if (answer.ok) onFound({ way: "email", found: answer.found });
    else fail(t(`errors.${errorWord(answer.error) ?? "failed"}`));
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (busy) return;
    setError(undefined);
    const text = typed[way].trim();
    if (way === "reference") {
      const reference = normaliseReference(text);
      if (reference === null) fail(t.markup("lookup.reference.error", { bdi: isolate }));
      // Without a network the browser would put its own page here, and the typed number would be gone.
      else if (!navigator.onLine) fail(t("errors.failed"));
      else startOpening(() => router.push(bookingHref(reference)));
    } else if (way === "page") {
      const page = pageFromInput(text);
      if (page === null) fail(t("lookup.page.error"));
      else void lookAt(page);
    } else if (isEmail(text)) void find(text);
    else fail(t("lookup.email.error"));
  };

  const field = {
    id,
    value: typed[way],
    onValue: (value: string) => {
      setTyped((before) => ({ ...before, [way]: value }));
      setError(undefined);
    },
    error,
    ltr: true,
    spellCheck: false,
    autoComplete: "off",
  };
  return (
    <Panel title={t("lookup.title")}>
      <div data-lookup={way} className="grid min-w-0 grid-cols-1 gap-4">
        <Segmented
          label={t("lookup.by")}
          value={way}
          onValueChange={(next) => {
            search.current += 1;
            setAsking(false);
            setError(undefined);
            setChosen(next);
          }}
          options={ways.map((value) => ({ value, label: t(`lookup.ways.${value}`) }))}
          className={`${touchSegmented} w-full sm:w-auto sm:justify-self-start max-sm:[&>button]:flex-1`}
        />
        {way === "email" && step === "missing" ? (
          <SecondStepNote text="lookup" />
        ) : (
          <form noValidate onSubmit={submit} className="grid min-w-0 grid-cols-1 items-start gap-4 sm:max-w-column-wide sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-3">
            {way === "reference" ? (
              <TextInput
                {...field}
                key="reference"
                label={t("lookup.reference.label")}
                hint={t.rich("lookup.reference.hint", { example: EXAMPLES.reference, bdi: ltr })}
                autoCapitalize="characters"
              />
            ) : null}
            {way === "page" ? (
              <TextInput {...field} key="page" label={t("lookup.page.label")} hint={t.rich("lookup.page.hint", { example: EXAMPLES.page, bdi: ltr })} autoCapitalize="none" />
            ) : null}
            {way === "email" ? <TextInput {...field} key="email" type="email" label={t("lookup.email.label")} hint={t("lookup.email.hint")} autoCapitalize="none" /> : null}
            <div className="grid gap-2">
              {/* As high as the field's label, at any size of text: the button stands level with the field. */}
              <span aria-hidden className="text-small max-sm:hidden">
                {"\u00a0"}
              </span>
              <Button type="submit" variant="primary" icon={icons.search} loading={busy} className="h-control-lg lg:pointer-fine:h-control-md">
                {t("lookup.submit")}
              </Button>
            </div>
          </form>
        )}
        <p role="status" className="sr-only">
          {busy ? t("lookup.searching") : ""}
        </p>
      </div>
    </Panel>
  );
}

/** When an appointment is, on its creator's clock. */
const startOf = (booking: FoundBooking, locale: string) =>
  formatterIn(locale, booking.creator.timeZone ?? "UTC", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    ...clockOptions(locale, booking.creator.timeZone ?? "UTC"),
  }).format(new Date(booking.startsAt));

function FoundList({ found, id }: { found: Found; id: string }) {
  const t = useBookingWords();
  const locale = useLocale();
  const { total, bookings } = found;
  return (
    <section aria-labelledby={id} data-found={total} className="grid min-w-0 grid-cols-1 gap-3">
      <div className="grid gap-1">
        <h2 id={id} tabIndex={-1} className="text-title outline-none">
          {t("lookup.email.title", { count: total })}
        </h2>
        {total > bookings.length ? <p className="text-small text-fg-secondary">{t("lookup.email.shown", { count: bookings.length })}</p> : null}
      </div>
      {bookings.length > 0 ? (
        <DataList
          label={t("lookup.email.title", { count: total })}
          linkAs={Link}
          sizing="content"
          items={bookings.map((booking) => ({
            id: booking.reference,
            href: bookingHref(booking.reference),
            title: <Reference>{booking.reference}</Reference>,
            subtitle: <bdi>{booking.service}</bdi>,
            fields: [
              { label: t("record.when"), value: startOf(booking, locale), wrap: true },
              { label: t("columns.creator"), value: <bdi dir="ltr" className="wrap-anywhere">{`@${booking.creator.username}`}</bdi>, wrap: true },
              { label: t("columns.person"), value: <bdi>{booking.visitor.name}</bdi>, wrap: true },
            ],
            trailing: <StatusChip status={booking.status} />,
          }))}
        />
      ) : null}
      <p className="text-small text-pretty text-fg-secondary">{t("lookup.email.deleted")}</p>
    </section>
  );
}

function Result({ shown }: { shown: Shown }) {
  const { can } = useAdmin();
  const tc = useTranslations("admin.customer");
  const { lookup, search } = shown;
  const { ready, customer, now, failed } = useKnownCustomer(lookup.way === "page" ? lookup.customer : null);
  const { busy, refresh } = useRefresh();
  const id = useId();
  const there = lookup.way === "email" || customer !== null;
  // Only the answer to a search takes the focus, not the list somebody comes back to; and only once it is there.
  useEffect(() => {
    if (search > 0 && there) showPart(id);
  }, [search, id, there]);
  if (lookup.way === "email") return can("bookings.manage") ? <FoundList found={lookup.found} id={id} /> : null;
  if (customer) return <AccountBookings customer={customer} now={now} standalone headingId={id} />;
  if (failed) return <LoadFailed busy={busy} onRetry={refresh} />;
  // Somebody who comes back after "Neu laden": whose bookings these are is asked again.
  return ready ? null : (
    <p role="status" className="text-small text-fg-secondary">
      {tc("loading")}
    </p>
  );
}

// ── How it runs ─────────────────────────────────────────────────────────────────────────────────

/** The longest label last: there its tile is two columns wide until all five fit in one row. */
const TILES = ["created", "cancelled", "noShow", "calendars", "creatorsOn"] as const;

function Figures({ summary }: { summary: BookingsSummary | null }) {
  const t = useBookingWords();
  const tSystem = useTranslations("admin.overview.system");
  const locale = useLocale();
  const id = useId();
  const label = (tile: (typeof TILES)[number]) => (tile === "calendars" ? tSystem("rows.connected") : t(`figures.${tile}`));
  const figure = (tile: (typeof TILES)[number], { bookings, creatorsOn, calendars }: BookingsSummary): { value: string; footer?: ReactNode } => {
    if (tile === "creatorsOn") return { value: count(creatorsOn, locale), footer: t("figures.now") };
    if (tile === "calendars") return { value: count(calendars.connected, locale), footer: t("figures.now") };
    if (tile !== "noShow") return { value: count(bookings[tile], locale) };
    if (bookings.ended === 0) return { value: "–", footer: t("figures.noShowNone") };
    return { value: percent(bookings.noShow / bookings.ended, locale), footer: t("figures.noShowOf", { part: count(bookings.noShow, locale), all: count(bookings.ended, locale) }) };
  };
  return (
    <section aria-labelledby={id} aria-busy={summary === null} data-figures className="grid min-w-0 grid-cols-1 gap-3">
      <h2 id={id} className="text-title">
        {t("figures.title", { count: summary?.days ?? WINDOW_DAYS })}
      </h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {TILES.map((tile, index) => (
          <KpiTile
            key={tile}
            label={label(tile)}
            loading={summary === null}
            // The tile cuts a label after two lines; for a reader with large letters these say all they have to.
            className={cn("[&>dt]:line-clamp-none [&>dt]:wrap-anywhere", index === TILES.length - 1 && "max-xl:col-span-2")}
            {...(summary === null ? { value: "" } : figure(tile, summary))}
          />
        ))}
      </dl>
    </section>
  );
}

const JOBS = [
  { job: "bookings", label: "bookingsJob", judged: "job" },
  { job: "booking-calendars", label: "calendarsJob", judged: "calendars" },
  { job: "bookings-parity", label: "parity", judged: "parity" },
] as const;
const MAIL_ROWS = ["failed", "undeliverable", "unknown", "due", "retrying"] as const;

/** The place's own times (when it was read, when an e-mail failed) are on the member's clock, written as the bookings' are. */
function ownTime(iso: string, locale: string, day: Intl.DateTimeFormatOptions = {}): string {
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  return formatterIn(locale, zone, { ...day, ...clockOptions(locale, zone) }).format(new Date(iso));
}

function HealthRows({ summary }: { summary: BookingsSummary }) {
  const t = useBookingWords();
  const tSystem = useTranslations("admin.overview.system");
  const locale = useLocale();
  const { at, heartbeats, calendars, mails } = summary;
  const judged = judgeBookingJobs({ at, heartbeats, calendars });
  return (
    // Two lists side by side, not one in two columns: "Davon veraltet" stays under the number it is part of.
    <div className="grid min-w-0 grid-cols-1 items-start gap-x-8 lg:grid-cols-2">
      <Rows
        narrow
        rows={[
          ...JOBS.map(({ job, label, judged: which }) => {
            const last = heartbeats.find((beat) => beat.job === job)?.lastOkAt ?? null;
            return {
              key: job,
              label: tSystem(`rows.${label}`),
              value: (
                <span data-job={job} data-level={judged[which]} className="inline-flex flex-wrap items-baseline justify-end gap-x-3">
                  <span>{last === null ? tSystem("rows.never") : timeAgo(last, Date.parse(at), locale)}</span>
                  <LevelWord level={judged[which]}>{tSystem(`level.${judged[which]}`)}</LevelWord>
                </span>
              ),
            };
          }),
          ...(["connected", "stale", "broken"] as const).map((key) => ({ key, label: tSystem(`rows.${key}`), value: count(calendars[key], locale) })),
        ]}
      />
      <Rows narrow rows={MAIL_ROWS.map((key) => ({ key, label: t(`health.${key}`), value: count(mails[key], locale) }))} />
    </div>
  );
}

const Lines = () => (
  <div className="grid gap-3" aria-hidden>
    {["a", "b", "c", "d"].map((line) => (
      <Skeleton key={line} className="h-6" />
    ))}
  </div>
);

/** Refreshing keeps the button and the focus on it; what it says is the time of the answer. */
function Health({ state }: { state: ReturnType<typeof useBookingsSummary> }) {
  const t = useBookingWords();
  const tSystem = useTranslations("admin.overview.system");
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  const [pressed, setPressed] = useState(false);
  const refresh = async () => {
    setPressed(true);
    setBusy(true);
    await refreshSummary();
    setBusy(false);
  };
  const id = useId();
  const retry = async () => {
    await refresh();
    // The button goes with the notice it stands in.
    showPart(id);
  };
  const asOf = state.status === "ready" ? tSystem("asOf", { time: ownTime(state.data.at, locale) }) : null;
  return (
    <Panel
      id={id}
      title={t("health.title")}
      action={
        <span className="flex items-center gap-2">
          {asOf === null || state.status !== "ready" ? null : (
            <time dateTime={state.data.at} className="text-small text-fg-secondary tabular-nums">
              {asOf}
            </time>
          )}
          <IconButton icon={icons.refresh} label={tSystem("refresh")} loading={busy} onClick={() => void refresh()} />
        </span>
      }
    >
      <div data-health={state.status} aria-busy={state.status === "loading"} className="min-w-0">
        {state.status === "ready" ? <HealthRows summary={state.data} /> : null}
        {state.status === "loading" ? <Lines /> : null}
        {state.status === "failed" ? <LoadFailed onRetry={() => void retry()} /> : null}
        <p role="status" className="sr-only">
          {pressed && !busy && asOf !== null ? asOf : ""}
        </p>
      </div>
    </Panel>
  );
}

function Problems({ summary }: { summary: BookingsSummary | null }) {
  const t = useBookingWords();
  const locale = useLocale();
  const id = useId();
  const now = summary === null ? 0 : Date.parse(summary.at);
  const problems = summary?.problems ?? [];
  return (
    <section aria-labelledby={id} aria-busy={summary === null} data-problems={summary?.problems.length} className="grid min-w-0 grid-cols-1 gap-3">
      <div className="grid gap-1">
        <h2 id={id} className="text-title">
          {t("problems.title")}
        </h2>
        {problems.length > 0 ? <p className="text-small text-fg-secondary">{t("problems.lead", { max: PROBLEMS_MAX })}</p> : null}
      </div>
      <DataList
        label={t("problems.title")}
        linkAs={Link}
        sizing="content"
        loading={summary === null}
        empty={t("problems.none")}
        items={problems.map((problem, index) => ({
          // One booking may have several.
          id: `${problem.reference ?? ""}-${String(index)}`,
          ...(problem.reference === null ? { title: t("problems.noBooking") } : { href: bookingHref(problem.reference), title: <Reference>{problem.reference}</Reference> }),
          fields: [
            {
              label: t("problems.mail"),
              value: (
                <span className="grid">
                  <span>{mailKind(t, problem.kind)}</span>
                  <span className="text-caption text-fg-secondary">{t(problem.recipient === "owner" ? "mails.toOwner" : problem.kind === "withdrawal" ? "mails.toDeclarant" : "mails.toVisitor")}</span>
                </span>
              ),
              wrap: true,
            },
            { label: t("problems.at"), value: ownTime(problem.at, locale, { day: "numeric", month: "short", year: "numeric" }), wrap: true },
          ],
          trailing: <MailState mail={problem} now={now} />,
        }))}
      />
    </section>
  );
}

// ── The place ───────────────────────────────────────────────────────────────────────────────────

function Place({ here }: { here: boolean }) {
  const t = useBookingWords();
  const summary = useBookingsSummary(here);
  const [shown, setShown] = useState<Shown | null>(() => {
    const lookup = lastLookup.get();
    return lookup && { lookup, search: 0 };
  });
  const searches = useRef(0);
  if (summary.status === "missing") return <BookingsMissing />;
  const data = summary.status === "ready" ? summary.data : null;
  return (
    <Screen title={t("title")} lead={t("lead")} wide>
      <div data-bookings={summary.status} className="grid min-w-0 grid-cols-1 gap-6">
        <LookupPanel
          onSearch={() => {
            lastLookup.set(null);
            setShown(null);
          }}
          onFound={(lookup) => {
            lastLookup.set(lookup);
            searches.current += 1;
            setShown({ lookup, search: searches.current });
          }}
        />
        {shown ? <Result key={shown.search} shown={shown} /> : null}
        {summary.status === "failed" ? null : <Figures summary={data} />}
        <Health state={summary} />
        {summary.status === "failed" ? null : <Problems summary={data} />}
        <DemoNote>{t("demo")}</DemoNote>
      </div>
    </Screen>
  );
}

/**
 * Buchungen in the team console (ADR 0110 §15): look one up by its number, by a page or by the address it was made with,
 * and see whether the e-mails, the job and the calendars run. Counts only: it never lists who books on whose page.
 */
export function BookingsScreen() {
  const gate = useBookingsGate();
  if (gate === "hidden") return <BookingsHidden />;
  if (gate === "missing") return <BookingsMissing />;
  return <Place here={gate === "here"} />;
}
