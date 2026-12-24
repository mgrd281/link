"use client";

import type { Block } from "@linkyo/blocks";
import { Badge, Icon, icons } from "@linkyo/ui";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore, type ComponentType, type ReactNode, type Ref } from "react";

import { bookingLocale } from "@/features/bookings/format";
import { Link } from "@/i18n/navigation";
import { addDays, dayIn } from "@/lib/time/zoned";

import { BOOKINGS_HREF } from "../bookings/panes";
import { lapsingMoment, lapsingRequest, type HomeRequest } from "../bookings/lapsing";
import { refreshBookings, useBookingsLive, type BookingsLive } from "../bookings/live";
import type { BookingRow, BookingsState, NextBooking, OwnerLocale } from "../bookings/types";
import type { HeldBookings } from "./booking-held";
import type { BookingStep } from "./booking-places";
import type { HomeTask } from "./next-step";

/*
 * Buchungen on Home (ADR 0110 §14, plan B6 item 4), loaded only with the flag on: the one NextStep task "Buchungen
 * einrichten", which stays until a time is bookable (after a health "Ja": "Buchungslink eintragen", until the page has
 * its outside link; once a service is set up: "Buchungen noch nicht offen", which opens the sheet on the reasons, until
 * visitors can book or bookings were switched off on purpose), under it the card "Nächste Buchungen" (two rows and the
 * link, shown while a booking starts within 7 days or a request waits), and for Home's notice the request that lapses
 * first. The task and the card read only `my_bookings_state()`; the list of requests is read only while it counts one.
 * The setup sheet opens from the task and from the welcome flow (`/app?bookings=setup`), in its own chunk.
 *
 * Until the answer is there Home holds the places of all three (booking-held.tsx); what the answer changes about them
 * glides (steady.ts), and its shape is kept for the next visit.
 */

const BookingSetupSheet = dynamic(() => import("../bookings/setup-sheet").then((module) => module.BookingSetupSheet), { ssr: false });

/** What the setup sheet was opened for; null while it is closed. */
type SetupRequest = BookingStep | null;
let request: SetupRequest = null;
const listeners = new Set<() => void>();
const ask = (next: SetupRequest) => {
  request = next;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const useRequest = () =>
  useSyncExternalStore(
    subscribe,
    () => request,
    () => null,
  );

/** Whether the page carries the outside booking link a health "Ja" leaves it with (a link with the calendar icon). */
const hasOutsideLink = (blocks: readonly Block[]) => blocks.some((block) => block.type === "link" && block.icon === "calendar");

/** The booking step and whether it is done, or null where it does not apply. */
function bookingStep(state: BookingsState, offered: boolean, blocks: readonly Block[]): { what: BookingStep; done: boolean } | null {
  if (state.settings.revision === 0 && !offered) return null;
  if (state.settings.healthAnswer === "yes") return { what: "health", done: hasOutsideLink(blocks) };
  // Set up already (a bookable service): never the draft again, which would add the service a second time and switch
  // bookings back on. The sheet opens on what still keeps visitors from booking. Switched off on purpose (nothing else
  // missing, e.g. for a holiday): done, Home does not ask again.
  if (!state.reasons.includes("services")) return { what: "waiting", done: state.open || (state.reasons.length > 0 && state.reasons.every((reason) => reason === "disabled")) };
  return { what: "setup", done: state.open };
}

/** The open requests by the state they were read for: Home, opened again, has its notice in the first picture. */
const requestsOf = new WeakMap<BookingsState, readonly BookingRow[]>();

/**
 * Tells Home the open request that lapses within two hours, null for none and undefined while nobody knows yet. It
 * always answers, also after a failed read, because Home's install hint waits for it. One timer runs to the next moment
 * that changes the answer (a request comes within two hours, or lapses); then the bookings are read again too, since
 * someone may have answered the request elsewhere.
 */
function useLapsingRequest({ client, state, failed }: BookingsLive, lang: OwnerLocale, onRequest: (request: HomeRequest | null | undefined) => void) {
  // A read that fails later keeps the state it had, and with it the answer.
  const unreadable = failed && state === null;
  // Before the browser paints: coming back to Home, nothing moves under the reader's finger.
  useLayoutEffect(() => {
    if (!client || !state || state.counts.requested === 0) {
      onRequest(state || unreadable ? null : undefined);
      return;
    }
    const time = new Intl.DateTimeFormat(bookingLocale(lang), { hour: "2-digit", minute: "2-digit", timeZone: state.settings.timeZone });
    let left = false;
    let timer: number | undefined;
    const show = (rows: readonly BookingRow[]) => {
      if (left) return;
      const now = Date.now();
      const found = lapsingRequest(rows, now);
      onRequest(found && { ...found, time: time.format(new Date(found.expiresAt)) });
      const next = lapsingMoment(rows, now);
      if (next === null) return;
      timer = window.setTimeout(() => {
        show(rows);
        void refreshBookings();
      }, next - now);
    };
    const known = requestsOf.get(state);
    if (known) {
      show(known);
    } else {
      client.list({ filter: "requests" }).then(
        ({ items }) => {
          requestsOf.set(state, items);
          show(items);
        },
        () => show([]),
      );
    }
    return () => {
      left = true;
      window.clearTimeout(timer);
    };
  }, [client, state, unreadable, lang, onRequest]);
}

/** How high something stands on Home now, to the fraction of a pixel; 0 when it is not there. */
const heightOf = (element: Element | null) => element?.getBoundingClientRect().height ?? 0;

export interface BookingHomeProps {
  /** Home's steps with the booking step among them (null: without one). */
  steps: (booking: HomeTask | null) => readonly HomeTask[];
  NextStep: ComponentType<{ tasks: readonly HomeTask[] }>;
  /** What the answer changes about the places comes without a jump (steady.ts). */
  Steady: ComponentType<{ said: string }>;
  /** The booking step in its words, and where the shape of the answer is kept. */
  held: HeldBookings;
  /** What stands in Home until the answer is there: the steps, the card's place, and whether the notice has one. */
  before: { steps: readonly HomeTask[]; card: ReactNode; notice: boolean };
  /** The booking step was pressed before the answer was there: it opens as soon as it is. */
  pressed: boolean;
  onPressed: (pressed: boolean) => void;
  /** This kind of page is offered the setup from the start. */
  offered: boolean;
  blocks: readonly Block[];
  request: HomeRequest | null | undefined;
  onRequest: (request: HomeRequest | null | undefined) => void;
}

/**
 * Buchungen on Home: NextStep with the booking step (second, after the content step, so a page gets its links first; on
 * a page that is ready it stands alone while it is open), "Nächste Buchungen", and the setup sheet's door (the task, the
 * welcome flow's `?bookings=setup`). A fragment, so each is a card of its own in Home's columns. Home hands in its
 * NextStep, its Steady, the step's words and the page's blocks: this chunk importing NextStep or the site context would
 * make the bundler cut Home's first load into more, smaller chunks (ADR 0104, Budgets), which costs more than the code
 * itself. Steady is there also when this file is not (HomeWithoutBookings).
 */
export function BookingHome({ steps, NextStep, Steady, held, before, pressed, onPressed, offered, blocks, request: lapsing, onRequest }: BookingHomeProps) {
  const lang = useLocale() as OwnerLocale;
  const live = useBookingsLive(lang);
  const { state } = live;
  const waiting = state === null && !live.failed;
  const step = state && bookingStep(state, offered, blocks);
  const what = step?.what ?? null;
  const done = step?.done ?? false;
  const wanted = useRequest();
  const card = useRef<HTMLElement>(null);
  useLapsingRequest(live, lang, onRequest);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("bookings") !== "setup") return;
    params.delete("bookings");
    const rest = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
    ask("setup");
  }, []);
  // Pressed while its place was all there was: what opens is what the answer says, never the draft of a second setup.
  useEffect(() => {
    if (!pressed || waiting) return;
    onPressed(false);
    if (what && !done) ask(what);
  }, [pressed, waiting, what, done, onPressed]);
  // For the next visit, once everything Home asked for is there and drawn. Whatever Home ended with: also the nothing of an
  // account that never set its bookings up, or of a read that failed. Without a note the same guess would be wrong each time.
  const { remember } = held;
  useEffect(() => {
    if (waiting || lapsing === undefined) return;
    remember({ step: what, done, notice: lapsing ? heightOf(document.querySelector("[data-home-notice=request]")) : 0, until: lapsing ? Date.parse(lapsing.expiresAt) : 0, card: heightOf(card.current) });
  }, [waiting, state, lapsing, what, done, remember]);
  const tasks = waiting ? before.steps : steps(what && held.step(what, done, () => ask(what)));
  const booked = state !== null && (state.next.length > 0 || state.counts.requested > 0);
  // What of all this is on Home now: empty from first to last for an account without bookings.
  const mine = tasks.find((task) => task.key === "bookings");
  const said = [
    mine ? `${String(mine.title)} ${String(mine.done)}` : "",
    waiting ? (before.card ? "place" : "") : booked ? `${String(state.next.length)} ${String(state.counts.requested > 0)}` : "",
    lapsing ? lapsing.id : lapsing === undefined && before.notice ? "place" : "",
  ].join("|");
  return (
    <>
      <Steady said={said} />
      {tasks.length > 0 ? <NextStep tasks={tasks} /> : null}
      {waiting ? before.card : booked ? <NextBookings ref={card} state={state} lang={lang} /> : null}
      {wanted ? <BookingSetupSheet open start={wanted === "setup" ? undefined : wanted} onClose={() => ask(null)} /> : null}
    </>
  );
}

function NextBookings({ state, lang, ref }: { state: BookingsState; lang: OwnerLocale; ref: Ref<HTMLElement> }) {
  const t = useTranslations("app.bookings.home.next");
  const titleId = useId();
  const zone = state.settings.timeZone;
  const locale = bookingLocale(lang);
  const today = dayIn(zone, new Date());
  const when = (row: NextBooking) => {
    const start = new Date(row.startsAt);
    const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone: zone }).format(start);
    const day = dayIn(zone, start);
    if (day === today) return t("today", { time });
    if (day === addDays(today, 1)) return t("tomorrow", { time });
    return new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: zone }).format(start);
  };
  const who = (row: NextBooking) => [row.visitorName ?? "", row.status === "requested" ? t("request") : ""].filter(Boolean).join(" · ");
  // Compact on purpose (plan B6 item 4): a one-line row per booking. On a touch screen the rows and "Alle Buchungen" are
  // 44 px high (the header drops its top padding for it); a mouse keeps the 32 px link.
  return (
    <section ref={ref} aria-labelledby={titleId} className="grid grid-cols-1 overflow-hidden rounded-lg bg-group lg:border lg:border-line" data-home-bookings>
      {/* On a narrow phone the link takes a line of its own instead of running into the badge. */}
      <div className="flex items-center justify-between gap-x-3 px-4 max-xs:flex-wrap pt-2 pointer-coarse:pt-0">
        <h2 id={titleId} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption font-semibold text-fg-secondary pointer-coarse:py-2">
          {t("title")}
          {state.counts.requested > 0 ? <Badge tone="neutral">{t("requests", { count: state.counts.requested })}</Badge> : null}
        </h2>
        <Link href={BOOKINGS_HREF} className="inline-flex min-h-control-sm shrink-0 items-center gap-1 rounded-xs text-small font-semibold text-fg transition-colors duration-micro hover:text-link-hover focus-visible:focus-ring pointer-coarse:min-h-touch-target">
          <Icon icon={icons.booking} size="sm" />
          {t("all")}
        </Link>
      </div>
      {state.next.length > 0 ? (
        // eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari (VoiceOver) drops the list semantics without it
        <ul role="list">
          {state.next.map((row) => (
            <li key={row.id} className="border-t border-line first:border-t-0">
              <Link
                href={`${BOOKINGS_HREF}?booking=${encodeURIComponent(row.id)}`}
                className="flex min-h-touch-target items-center gap-3 px-4 py-2 text-start text-body transition-colors duration-micro hover:bg-hover active:bg-pressed focus-visible:focus-field"
              >
                <Icon icon={row.status === "requested" ? icons.help : icons.booking} size="sm" className="text-fg-secondary" />
                <span className="shrink-0 font-semibold tabular-nums">{when(row)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {row.serviceTitle}
                  {who(row) ? <span className="text-small text-fg-secondary"> · {who(row)}</span> : null}
                </span>
                <Icon icon={icons.next} size="sm" className="text-fg-tertiary" />
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
