"use client";

import type { Block, CreatorKind } from "@linkyo/blocks";
import { Badge, Icon, icons } from "@linkyo/ui";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useLayoutEffect, useSyncExternalStore, type ComponentType } from "react";

import { bookingLocale } from "@/features/bookings/format";
import { Link } from "@/i18n/navigation";
import { addDays, dayIn } from "@/lib/time/zoned";

import { BOOKINGS_HREF } from "../bookings/panes";
import { lapsingMoment, lapsingRequest, type HomeRequest } from "../bookings/lapsing";
import { refreshBookings, useBookingsLive, type BookingsLive } from "../bookings/live";
import type { BookingRow, BookingsState, NextBooking, OwnerLocale } from "../bookings/types";
import type { HomeTask } from "./next-step";

/*
 * Buchungen on Home (ADR 0110 §14, plan B6 item 4), loaded only with the flag on: the one NextStep task "Buchungen
 * einrichten", which stays until a time is bookable (after a health "Ja": "Buchungslink eintragen", until the page has
 * its outside link; once a service is set up: "Buchungen noch nicht offen", which opens the sheet on the reasons, until
 * visitors can book or bookings were switched off on purpose), under it the card "Nächste Buchungen" (two rows and the
 * link, shown while a booking starts within 7 days or a request waits), and for Home's notice the request that lapses
 * first. The task and the card read only `my_bookings_state()`; the list of requests is read only while it counts one.
 * The setup sheet opens from the task and from the welcome flow (`/app?bookings=setup`), in its own chunk.
 */

const BookingSetupSheet = dynamic(() => import("../bookings/setup-sheet").then((module) => module.BookingSetupSheet), { ssr: false });

/** The kinds whose welcome flow asks how people book (plan B6 item 7): the task is offered to them from the start. */
const BOOKING_KINDS: ReadonlySet<CreatorKind> = new Set(["business", "lawyer", "marketing", "coach", "shop"]);

type SetupRequest = "setup" | "health" | "waiting" | null;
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

/** The booking step for NextStep, or null where it does not apply (yet). */
function useBookingTask(state: BookingsState | null, kind: CreatorKind | undefined, blocks: readonly Block[]): HomeTask | null {
  const t = useTranslations("app.bookings.home");
  if (!state) return null;
  const offered = state.settings.revision > 0 || (kind !== undefined && BOOKING_KINDS.has(kind));
  if (!offered) return null;
  if (state.settings.healthAnswer === "yes") {
    return { key: "bookings", icon: icons.booking, done: hasOutsideLink(blocks), run: () => ask("health"), title: t("healthTask.title"), hint: t("healthTask.hint"), action: t("healthTask.action") };
  }
  // Set up already (a bookable service): never the draft again, which would add the service a second time and switch
  // bookings back on. The sheet opens on what still keeps visitors from booking. Switched off on purpose (nothing else
  // missing, e.g. for a holiday): done, Home does not ask again.
  if (!state.reasons.includes("services")) {
    const done = state.open || (state.reasons.length > 0 && state.reasons.every((reason) => reason === "disabled"));
    // A finished step says what was done, never "noch nicht offen" with a tick.
    return { key: "bookings", icon: icons.booking, done, run: () => ask("waiting"), title: t(done ? "task.title" : "waitingTask.title"), hint: t("waitingTask.hint"), action: t("waitingTask.action") };
  }
  return { key: "bookings", icon: icons.booking, done: state.open, run: () => ask("setup"), title: t("task.title"), hint: t("task.hint"), action: t("task.action") };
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

export interface BookingHomeProps {
  tasks: readonly HomeTask[];
  ready: boolean;
  NextStep: ComponentType<{ tasks: readonly HomeTask[] }>;
  kind: CreatorKind | undefined;
  blocks: readonly Block[];
  onRequest: (request: HomeRequest | null | undefined) => void;
}

/**
 * Buchungen on Home: NextStep with the booking step (second, after the content step, so a page gets its links first; on
 * a page that is ready it stands alone while it is open), "Nächste Buchungen", and the setup sheet's door (the task, the
 * welcome flow's `?bookings=setup`). A fragment, so each is a card of its own in Home's columns. Home hands in its
 * NextStep, the page's kind and blocks: this chunk importing NextStep or the site context would make the bundler cut
 * Home's first load into more, smaller chunks (ADR 0104, Budgets), which costs more than the code itself.
 */
export function BookingHome({ tasks, ready, NextStep, kind, blocks, onRequest }: BookingHomeProps) {
  const lang = useLocale() as OwnerLocale;
  const live = useBookingsLive(lang);
  const task = useBookingTask(live.state, kind, blocks);
  const wanted = useRequest();
  useLapsingRequest(live, lang, onRequest);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("bookings") !== "setup") return;
    params.delete("bookings");
    const rest = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
    ask("setup");
  }, []);
  const { state } = live;
  const steps = ready ? (task && !task.done ? [task] : []) : task ? [...tasks.slice(0, 1), task, ...tasks.slice(1)] : tasks;
  return (
    <>
      {steps.length > 0 ? <NextStep tasks={steps} /> : null}
      {state && (state.next.length > 0 || state.counts.requested > 0) ? <NextBookings state={state} lang={lang} /> : null}
      {wanted ? <BookingSetupSheet open start={wanted === "setup" ? undefined : wanted} onClose={() => ask(null)} /> : null}
    </>
  );
}

function NextBookings({ state, lang }: { state: BookingsState; lang: OwnerLocale }) {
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
    <section aria-labelledby={titleId} className="grid grid-cols-1 overflow-hidden rounded-lg bg-group lg:border lg:border-line" data-home-bookings>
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
