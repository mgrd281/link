"use client";

import { Banner, Button, ConfirmDialog, Icon, icons, RadioCard, Skeleton, toast } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useId, useRef, useState, type RefObject } from "react";

import { formatTime } from "@/features/bookings/format";
import { copyText } from "@/lib/clipboard";
import { haptic } from "@/lib/haptics";

import { ListGroup } from "../list";
import { helpLink } from "../routes";
import { SwitchRow } from "../switch-row";

import { agreementGaps } from "./agreement";
import { feedAddresses } from "./calendar-address";
import { calendarSince, calendarStatus, feedSince, type CalendarStatus } from "./calendar-status";
import { useBookings } from "./context";
import { PlaceLink } from "./place-link";
import {
  BookingsError,
  errorCode,
  MAX_CALENDARS,
  type BookingSettings,
  type BookingsErrorCode,
  type CalendarConnection,
} from "./types";
import { useSave } from "./use-save";
import { useBookingWords } from "./words";

/** The add sheet in its own chunk: only a tap on "Kalender hinzufügen" asks for it. */
const CalendarAddSheet = dynamic(
  () => import("./calendar-add-sheet").then((module) => module.CalendarAddSheet),
  { ssr: false },
);

/*
 * Optionen › Kalender (ADR 0110 §13, §14), in two directions. Out: an address the owner's calendar app subscribes to,
 * shown once, right after it is made; it lives in this component's state only and is never read back. In: up to three
 * calendars by their secret iCal address, whose busy times close the page's times; each row says when it was read, or
 * since when it could not be and why. While bookings are off nothing reads them by itself (D-14), so a read's age is no
 * warning then and one line says so. Then what all-day events do, and what the page offers while a calendar cannot be
 * read. Services an account could be linked with (`calendarProviders()`) are none yet, so nothing here offers one.
 *
 * `#kalender` leads here from the e-mail about a calendar that cannot be read: the pane reads its data first, so the
 * group itself takes the reader there once it is drawn. While the database has no calendars yet (`unavailable`) the
 * whole group stays away.
 *
 * Each of the two groups saves one change at a time. While one is on its way the buttons that ask a question and the
 * choices are `aria-disabled` (never `disabled`, so focus stays): what was confirmed would be dropped otherwise.
 */

const ANCHOR = "kalender";
const TITLE_ID = "bookings-calendars";
const FEED_TITLE_ID = "bookings-calendar-feed";
const BUSY_TITLE_ID = "bookings-calendars-busy";
/** Optionen's "Was noch fehlt" (`AcceptGroup`), where the contract is accepted and the health question answered. */
export const MISSING_TITLE_ID = "bookings-missing";

/** A dialog that closes gives focus back in a timer; what comes after it waits a little longer. */
const FOCUS_MS = 60;
const focusSoon = (id: string) =>
  window.setTimeout(() => document.getElementById(id)?.focus({ preventScroll: true }), FOCUS_MS);

/** To "Was noch fehlt" at the pane's top, with the focus: the way on from there is by keyboard too. */
const toMissing = () => {
  const heading = document.getElementById(MISSING_TITLE_ID);
  heading?.scrollIntoView({ block: "start" });
  heading?.focus({ preventScroll: true });
};

/**
 * The account's calendars, read with every new version of the place; an older answer never replaces a newer one. Read by
 * the pane, whose first line has to know of a calendar that was not read too.
 */
export function useCalendars() {
  const { client, version } = useBookings();
  const [list, setList] = useState<CalendarConnection[] | null>(null);
  const [failure, setFailure] = useState<BookingsErrorCode | null>(null);
  const turn = useRef(0);
  const reload = useCallback((): Promise<CalendarConnection[] | null> => {
    if (!client) return Promise.resolve(null);
    turn.current += 1;
    const mine = turn.current;
    return client.calendars().then(
      (next) => {
        if (mine === turn.current) {
          setList(next);
          setFailure(null);
        }
        return next;
      },
      (error: unknown) => {
        if (mine === turn.current) setFailure(errorCode(error));
        return null;
      },
    );
  }, [client]);
  useEffect(() => {
    void reload();
  }, [reload, version]);
  return { list, setList, failure, reload };
}

export type Calendars = ReturnType<typeof useCalendars>;

export function CalendarsGroup({ settings, calendars }: { settings: BookingSettings; calendars: Calendars }) {
  const t = useTranslations("app.bookings.options.calendars");
  const locale = useLocale();
  const { help } = useBookings();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (window.location.hash !== `#${ANCHOR}`) return;
    title.current?.scrollIntoView({ block: "start" });
    title.current?.focus({ preventScroll: true });
    // As the shell's jumps: a reload starts at the top again.
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);
  if (calendars.failure === "unavailable" && calendars.list === null) return null;
  return (
    <section id={ANCHOR} aria-labelledby={TITLE_ID} className="grid min-w-0 grid-cols-1 gap-6" data-calendars>
      <h2 ref={title} id={TITLE_ID} tabIndex={-1} className="text-body px-4 font-semibold outline-none">
        {t("title")}
      </h2>
      <FeedGroup settings={settings} />
      <BusyGroup settings={settings} {...calendars} />
      {help ? (
        <div className="px-4">
          <PlaceLink href={helpLink(locale, ANCHOR)} icon={icons.help}>
            {t("helpLink")}
          </PlaceLink>
        </div>
      ) : null}
    </section>
  );
}

/** Out: the feed's address, once; then that it runs, a new address, or its end. */
export function FeedGroup({ settings }: { settings: BookingSettings }) {
  const t = useTranslations("app.bookings.options.calendars");
  const tEdit = useTranslations("app.edit");
  const { client, locale, zone } = useBookings();
  const { busy, run } = useSave();
  const [addresses, setAddresses] = useState<FeedAddressPair | null>(null);
  const [asking, setAsking] = useState<"rotate" | "stop" | null>(null);
  // Which button's work is on its way: the names switch saves through the same `busy`.
  const [working, setWorking] = useState<"rotate" | "stop" | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  // The button that made the address is gone: focus goes on to the address, which is there this once.
  useEffect(() => {
    if (!addresses) return undefined;
    const timer = window.setTimeout(() => field.current?.focus(), FOCUS_MS);
    return () => window.clearTimeout(timer);
  }, [addresses]);

  const rotate = () => {
    if (!client || busy) return;
    setWorking("rotate");
    void run(async (revision) => {
      const token = await client.rotateFeed();
      if (!token) throw new BookingsError("failed");
      setAddresses(feedAddresses(window.location.host, token));
      return revision + 1;
    }).then(() => setWorking(null));
  };
  const stop = () => {
    if (!client || busy) return;
    setWorking("stop");
    void run(async (revision) => {
      await client.stopFeed();
      setAddresses(null);
      return revision + 1;
    }).then((done) => {
      setWorking(null);
      if (done) focusSoon(FEED_TITLE_ID);
    });
  };
  /** The question about a new address or the end, never while something else is being saved. */
  const ask = (question: "rotate" | "stop") => {
    if (!busy) setAsking(question);
  };

  return (
    <>
      <ListGroup title={t("feedTitle")} titleId={FEED_TITLE_ID} headingLevel={3} footer={t("feedDelay")}>
        <li
          className="grid grid-cols-1 gap-4 p-4"
          data-calendar-feed={addresses ? "new" : settings.feed ? "active" : "none"}
        >
          <p className="text-small text-fg-secondary text-pretty">{t("feedLead")}</p>
          {addresses ? (
            <FeedAddress key={addresses.copy} addresses={addresses} field={field} />
          ) : settings.feed ? (
            <>
              {settings.feedSince ? (
                <p className="text-body flex items-start gap-2 font-semibold">
                  <Icon icon={icons.success} size="sm" className="mt-1 shrink-0" />
                  {t("feedActive", { date: feedSince(locale, zone, settings.feedSince) })}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  icon={icons.refresh}
                  loading={working === "rotate"}
                  aria-disabled={busy ? true : undefined}
                  onClick={() => ask("rotate")}
                >
                  {t("feedRotate")}
                </Button>
                <Button
                  variant="destructive"
                  loading={working === "stop"}
                  aria-disabled={busy ? true : undefined}
                  onClick={() => ask("stop")}
                >
                  {t("feedStop")}
                </Button>
              </div>
            </>
          ) : (
            <Button
              variant="secondary"
              icon={icons.addToCalendar}
              loading={working === "rotate"}
              aria-disabled={busy ? true : undefined}
              className="justify-self-start"
              onClick={rotate}
            >
              {t("feedCreate")}
            </Button>
          )}
        </li>
        <SwitchRow
          icon={icons.account}
          label={t("feedNames")}
          description={t("feedNamesHelp")}
          checked={settings.feedIncludesNames}
          busy={busy}
          onChecked={(feedIncludesNames) => {
            if (client)
              void run((revision) => client.saveSettings({ feedIncludesNames }, revision), t("saved"));
          }}
        />
      </ListGroup>
      <ConfirmDialog
        open={asking === "rotate"}
        onOpenChange={(open) => setAsking(open ? "rotate" : null)}
        title={t("feedRotateTitle")}
        description={t("feedRotateText")}
        confirmLabel={t("feedRotate")}
        cancelLabel={tEdit("cancel")}
        onConfirm={rotate}
      />
      <ConfirmDialog
        open={asking === "stop"}
        onOpenChange={(open) => setAsking(open ? "stop" : null)}
        title={t("feedStopTitle")}
        description={t("feedStopText")}
        confirmLabel={t("feedStop")}
        cancelLabel={tEdit("cancel")}
        onConfirm={stop}
      />
    </>
  );
}

type FeedAddressPair = ReturnType<typeof feedAddresses>;

/** The new address in a read-only field that shows all of it at any width, to copy or to open in the calendar app. */
export function FeedAddress({
  addresses,
  field,
}: {
  addresses: FeedAddressPair;
  field: RefObject<HTMLTextAreaElement | null>;
}) {
  const t = useTranslations("app.bookings.options.calendars");
  const tShare = useTranslations("app.share");
  const { say } = useBookings();
  const id = useId();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (await copyText(addresses.copy)) {
      setCopied(true);
      haptic();
      say(t("feedCopied"));
      return;
    }
    toast({ title: tShare("copyFailed"), tone: "danger" });
    field.current?.focus();
    field.current?.select();
  };
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      <div className="grid min-w-0 grid-cols-1 gap-2">
        <label htmlFor={id} className="text-small font-medium">
          {t("feedAddress")}
        </label>
        {/* Several lines: the whole address can be read, checked and marked by hand; four where it cannot size itself. */}
        <textarea
          ref={field}
          id={id}
          readOnly
          dir="ltr"
          rows={4}
          spellCheck={false}
          value={addresses.copy}
          aria-describedby={`${id}-once`}
          onFocus={(event) => event.currentTarget.select()}
          className="border-line-input bg-surface-elevated text-small text-fg focus-visible:focus-field field-sizing-content w-full min-w-0 resize-none rounded-md border px-3 py-2 text-start font-mono break-all outline-none"
        />
        <p id={`${id}-once`} className="text-small text-fg flex items-start gap-2 text-pretty">
          <Icon icon={icons.warning} size="sm" className="mt-0.5 shrink-0" />
          {t("feedOnce")}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" icon={icons.copy} onClick={() => void copy()}>
          {t("feedCopy")}
        </Button>
        <Button asChild variant="secondary" icon={icons.addToCalendar}>
          <a href={addresses.open}>{t("feedOpen")}</a>
        </Button>
        {/* Said by the place's live region too. */}
        {copied ? (
          <span className="text-small text-fg-secondary flex items-center gap-1" data-feed-copied>
            <Icon icon={icons.confirm} size="sm" />
            {t("feedCopied")}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** In: the calendars whose busy times close the page's times, and what they do there. */
export function BusyGroup({
  settings,
  list,
  setList,
  failure,
  reload,
}: { settings: BookingSettings } & Calendars) {
  const t = useTranslations("app.bookings.options.calendars");
  const tPlace = useTranslations("app.bookings");
  const tEdit = useTranslations("app.edit");
  const words = useBookingWords();
  const { client, state, locale, zone, say } = useBookings();
  const { busy, run } = useSave();
  const maxId = useId();
  const gapId = useId();
  const choice = useId();
  // The sheet's chunk loads with the first tap and stays, so closing it plays and gives focus back.
  const [sheet, setSheet] = useState<"never" | "open" | "closed">("never");
  const [reading, setReading] = useState<ReadonlySet<string>>(new Set());
  const [asked, setAsked] = useState<CalendarConnection | null>(null);
  const full = (list?.length ?? 0) >= MAX_CALENDARS;
  // A calendar holds other people's appointments: it waits for the contract and the health answer (§17). Those that are
  // connected are read and removed as before.
  const gaps = agreementGaps(state);
  const waits = !full && gaps.length > 0;

  const statusText = (calendar: CalendarConnection) => {
    const status = calendarStatus(calendar, settings.enabled);
    if (status.kind === "reading") return t("reading");
    if (status.kind === "waiting") return t(reading.has(calendar.id) ? "reading" : "staleNever");
    if (status.kind === "read") {
      const { at, count } = status;
      // Its busy times are deleted: that it held none would be wrong.
      if (count === null) return t("readOnDay", { since: calendarSince(locale, zone, at) });
      // With the job every quarter of an hour the time says enough; without it the read may be days old.
      return settings.enabled
        ? t("readAt", { time: formatTime(locale, zone, new Date(at)), count })
        : t("readOn", { since: calendarSince(locale, zone, at), count });
    }
    return status.since ? t("stale", { since: calendarSince(locale, zone, status.since) }) : t("staleNever");
  };

  /**
   * Reads one now and says how it went. The route answers "read" whatever came of it: the calendar's own state tells.
   * `quiet`: right after it was added, when no button of its own was pressed, so nothing comes as a toast.
   */
  const readNow = async (id: string, quiet = false) => {
    if (!client || reading.has(id)) return;
    setReading((current) => new Set(current).add(id));
    try {
      const answer = await client.readCalendar(id);
      if (answer === "tooSoon" && !quiet) toast({ title: t("readTooSoon") });
      const found = (await reload())?.find((calendar) => calendar.id === id);
      if (answer !== "read" || !found) return;
      const failure = found.lastError === null ? null : t(`errors.${found.lastError}`);
      if (failure === null) say(statusText(found));
      // The row says it in a banner that announces nothing, or keeps the good read before: a press needs its answer.
      else if (quiet) say(`${statusText(found)}. ${failure}`);
      else toast({ title: failure, tone: "danger" });
    } catch (error) {
      if (!quiet) toast({ title: words.errorText(error), tone: "danger" });
      void reload();
    } finally {
      setReading((current) => new Set([...current].filter((entry) => entry !== id)));
    }
  };

  const remove = (calendar: CalendarConnection) => {
    if (!client || busy) return;
    void run(async (revision) => {
      try {
        await client.removeCalendar(calendar.id);
      } catch (error) {
        // Gone already (removed in another tab): what was asked for holds.
        if (errorCode(error) !== "notFound") throw error;
        setList((current) => current?.filter((entry) => entry.id !== calendar.id) ?? null);
        return undefined;
      }
      setList((current) => current?.filter((entry) => entry.id !== calendar.id) ?? null);
      return revision + 1;
    }, t("removed")).then((done) => {
      // The row is gone with its button: focus goes on from the group's title.
      if (done) focusSoon(BUSY_TITLE_ID);
    });
  };
  const save = (patch: Partial<Pick<BookingSettings, "busyAllDay" | "busyStale">>) => {
    if (client && !busy) void run((revision) => client.saveSettings(patch, revision), t("saved"));
  };

  return (
    <>
      <ListGroup title={t("busyTitle")} titleId={BUSY_TITLE_ID} headingLevel={3}>
        <li className="grid grid-cols-1 gap-4 p-4">
          <p className="text-small text-fg-secondary text-pretty">{t("busyLead")}</p>
          {list === null ? (
            failure ? (
              <Banner
                status="danger"
                title={words.errorText(new BookingsError(failure))}
                action={
                  <Button size="sm" variant="secondary" onClick={() => void reload()}>
                    {tPlace("retry")}
                  </Button>
                }
              />
            ) : (
              <Skeleton className="h-16 w-full rounded-md" aria-busy />
            )
          ) : (
            <>
              {list.length === 0 ? (
                <p className="text-small text-fg" data-calendars-empty>
                  {t("empty")}
                </p>
              ) : (
                // eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari (VoiceOver) drops the list semantics without it
                <ul role="list" aria-label={t("busyTitle")} className="grid grid-cols-1 gap-4">
                  {list.map((calendar) => (
                    <CalendarRow
                      key={calendar.id}
                      calendar={calendar}
                      status={calendarStatus(calendar, settings.enabled)}
                      text={statusText(calendar)}
                      closed={settings.busyStale === "closed"}
                      reading={reading.has(calendar.id)}
                      saving={busy}
                      onRead={() => void readNow(calendar.id)}
                      onRemove={() => {
                        if (!busy) setAsked(calendar);
                      }}
                    />
                  ))}
                </ul>
              )}
              {settings.enabled || list.length === 0 ? null : (
                <p className="text-small text-fg flex items-start gap-2 text-pretty" data-calendars-off>
                  <Icon icon={icons.info} size="sm" className="mt-0.5 shrink-0" />
                  {t("off")}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {/* Never `disabled`: after the third calendar focus comes back here, and the reason is read with it. */}
                <Button
                  variant="secondary"
                  icon={icons.add}
                  aria-disabled={full || waits ? true : undefined}
                  aria-describedby={full ? maxId : waits ? gapId : undefined}
                  onClick={() => {
                    if (!full && !waits) setSheet("open");
                  }}
                >
                  {t("add")}
                </Button>
                {full ? (
                  <p id={maxId} className="text-small text-fg-secondary">
                    {t("max")}
                  </p>
                ) : null}
              </div>
              {waits ? (
                <div className="grid justify-items-start gap-3" data-agreement={gaps.join(" ")}>
                  <div id={gapId} className="text-small text-fg-secondary grid gap-1 text-pretty">
                    {gaps.includes("healthYes") ? (
                      <p>{tPlace("errors.agreementHealthYes")}</p>
                    ) : (
                      <>
                        <p>{tPlace("agreement.calendar")}</p>
                        <ul className="grid list-disc gap-0.5 ps-5">
                          {gaps.map((gap) => (gap === "healthYes" ? null : <li key={gap}>{tPlace(`agreement.${gap}`)}</li>))}
                        </ul>
                      </>
                    )}
                  </div>
                  <Button size="sm" variant="secondary" onClick={toMissing}>
                    {tPlace("agreement.go")}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </li>
        <SwitchRow
          icon={icons.event}
          label={t("allDay")}
          description={t("allDayHelp")}
          checked={settings.busyAllDay}
          busy={busy}
          onChecked={(busyAllDay) => save({ busyAllDay })}
        />
        <li className="before:border-line relative p-4 before:absolute before:start-4 before:end-0 before:top-0 before:border-t">
          <fieldset className="grid min-w-0 grid-cols-1 gap-3" aria-describedby={`${choice}-help`}>
            <legend className="text-body mb-0.5 leading-snug">{t("staleChoice")}</legend>
            <p id={`${choice}-help`} className="text-small text-fg-secondary text-pretty">
              {t("staleChoiceHelp")}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <RadioCard
                name={choice}
                value="open"
                checked={settings.busyStale === "open"}
                aria-disabled={busy ? true : undefined}
                className={busy ? "opacity-disabled cursor-not-allowed" : undefined}
                onChange={() => save({ busyStale: "open" })}
                label={t("staleChoiceOpen")}
              />
              <RadioCard
                name={choice}
                value="closed"
                checked={settings.busyStale === "closed"}
                aria-disabled={busy ? true : undefined}
                className={busy ? "opacity-disabled cursor-not-allowed" : undefined}
                onChange={() => save({ busyStale: "closed" })}
                label={t("staleChoiceClosed")}
              />
            </div>
          </fieldset>
        </li>
      </ListGroup>
      {sheet === "never" ? null : (
        <CalendarAddSheet
          open={sheet === "open"}
          onClose={() => setSheet("closed")}
          onAdded={(id) => {
            // The row first ("Wird gelesen …"), then its first read.
            void reload();
            void readNow(id, true);
          }}
        />
      )}
      <ConfirmDialog
        open={asked !== null}
        onOpenChange={(open) => {
          if (!open) setAsked(null);
        }}
        title={t("removeTitle", { label: asked?.label ?? "" })}
        description={t("removeText")}
        confirmLabel={t("remove")}
        cancelLabel={tEdit("cancel")}
        onConfirm={() => {
          if (asked) remove(asked);
        }}
      />
    </>
  );
}

/**
 * One calendar: its name and server, how its last read went, and what can be done. The buttons are described by the
 * name, so three "Entfernen" can be told apart by ear.
 */
function CalendarRow({
  calendar,
  status,
  text,
  closed,
  reading,
  saving,
  onRead,
  onRemove,
}: {
  calendar: CalendarConnection;
  status: CalendarStatus;
  /** The status in words (`statusText`). */
  text: string;
  /** The page offers no times while a calendar cannot be read (`busyStale`). */
  closed: boolean;
  reading: boolean;
  /** A change of the group is being saved: "Entfernen" waits. */
  saving: boolean;
  onRead: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations("app.bookings.options.calendars");
  const id = useId();
  return (
    <li
      className="border-line grid grid-cols-1 gap-3 border-t pt-4"
      data-calendar={calendar.id}
      data-calendar-status={status.kind}
    >
      <div className="grid grid-cols-1 gap-3 sm:flex sm:items-start sm:gap-4">
        <div className="grid min-w-0 flex-1 grid-cols-1 gap-0.5">
          <div id={id}>
            <p className="text-body leading-snug font-semibold wrap-anywhere">
              <bdi>{calendar.label}</bdi>
            </p>
            {/* A calendar the owner gave no name carries its server's already. */}
            {calendar.label === calendar.host ? null : (
              <p className="text-small text-fg-secondary wrap-anywhere">
                <bdi dir="ltr">{calendar.host}</bdi>
              </p>
            )}
          </div>
          {status.kind === "unread" ? null : (
            <p className="text-small text-fg-secondary tabular-nums">{text}</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            icon={icons.refresh}
            loading={reading}
            aria-describedby={id}
            onClick={onRead}
          >
            {t("readAgain")}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            icon={icons.delete}
            aria-describedby={id}
            aria-disabled={saving ? true : undefined}
            onClick={onRemove}
          >
            {t("remove")}
          </Button>
        </div>
      </div>
      {status.kind === "unread" ? (
        <Banner status="warning" title={text} announce="off">
          {status.stale ? <p>{t(closed ? "staleClosed" : "staleOpen")}</p> : null}
          {status.error ? <p>{t(`errors.${status.error}`)}</p> : null}
        </Banner>
      ) : null}
    </li>
  );
}
