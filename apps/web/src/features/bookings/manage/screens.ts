import "server-only";

import { randomUUID } from "node:crypto";

import { hasImage } from "@linkyo/blocks/rules";
import { tokens } from "@linkyo/tokens";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { getImageProps } from "next/dist/shared/lib/image-external-get-image-props";
import { getTranslations } from "next-intl/server";

import { bookingLocale, formatLongDay, formatTime, formatWeekday, listComma, zoneLabel } from "@/features/bookings/format";
import { readAvailability } from "@/features/bookings/server/availability";
import type { VisitorCall } from "@/features/bookings/server/guard";
import type { ManageRow } from "@/features/bookings/server/view";
import { flowHref, type FlowLang } from "@/features/bookings/visitor/flow";
import { daysFromRows } from "@/features/bookings/visitor/server/read";
import { weekOf } from "@/features/bookings/week";
import { loadPublicPage } from "@/features/creator/public-page";
import { resolveMedia } from "@/features/directions/shared/media";
import { isForeignImage } from "@/features/directions/shared/remote-images";
import { initials } from "@/features/share/story-card";
import { addDays, dayIn, weekStart as weekStartOf, type Day } from "@/lib/time/zoned";

import { forgettable, manageState, movesLeft, periodOf, revocable, type ManageAct, type ManageAuth, type ManageCreator, type ManageMessage, type ManageNotice, type ManageScreen } from "./model";

/**
 * The manage page's screens (ADR 0110 §9, plan B4 item 2), made on the server as data in the address's language: the
 * code form, the booking, the cancel and forget confirmations, and the move (step 2's pieces: the week, the day's times
 * as a radio group, the booking pinned above). The page's one server action answers each of them as the form's next
 * state, with and without JavaScript, and view.tsx draws them; every screen is one form whose buttons name what they
 * do (`op`), and the token, or the reference and the code, ride along in hidden fields only. Nothing here writes.
 */

/** Unicode isolates around a name inside a sentence (a Latin name in Arabic text, or the other way round). */
const isolate = (text: string) => `\u2068${text}\u2069`;

async function messageOf(lang: FlowLang, notice: ManageNotice | null): Promise<ManageMessage[]> {
  if (notice === null) return [];
  const t = await getTranslations({ locale: lang, namespace: "booking.manage" });
  const flow = await getTranslations({ locale: lang, namespace: "booking.flow" });
  return [{ key: notice, done: false, tone: notice === "pickTime" ? "info" : "warning", text: notice === "gone" ? flow("gone") : t(notice) }];
}

/**
 * "Buchungsnummer und Code aus der E-Mail": for a mail gateway that lost the fragment, and without JavaScript. `unopened`: a
 * failure of ours kept a link shut, so it can be tried again; one that opens nothing cannot.
 */
export async function codeScreen(lang: FlowLang, { reference = "", notice = null, unopened = false }: { reference?: string; notice?: ManageNotice | null; unopened?: boolean } = {}): Promise<ManageScreen> {
  const t = await getTranslations({ locale: lang, namespace: "booking.manage" });
  return {
    kind: "code",
    title: t("codeTitle"),
    intro: t("codeIntro"),
    reference: { label: t("reference"), hint: t("referenceHint"), value: reference },
    code: { label: t("code"), hint: t("codeHint") },
    open: { op: "open", label: t("open"), variant: "primary" },
    retry: { label: t("again"), shown: unopened },
    lost: t("lost"),
    messages: await messageOf(lang, notice),
  };
}

/** The creator's picture (through our optimizer, never a third party) with the ring in their accent, and their name. */
async function creatorOf(row: ManageRow, lang: FlowLang): Promise<ManageCreator> {
  const t = await getTranslations({ locale: lang, namespace: "booking.manage" });
  const found = await loadPublicPage(row.account.username);
  const name = found?.page.profile.displayName ?? row.account.display_name ?? row.account.username;
  const picture = found && hasImage(found.page.profile.avatar) && !isForeignImage(found.page.profile.avatar.src) ? found.page.profile.avatar.src : null;
  const accent = resolveCreatorTheme(found?.theme ?? {}, { rtlScript: lang === "ar" }).cssVars["--creator-accent"] ?? "";
  let avatar: ManageCreator["avatar"] = null;
  if (picture !== null) {
    const { props } = getImageProps({ src: resolveMedia(picture), alt: "", fill: true, sizes: `${String(tokens.size.avatarMd)}px` });
    avatar = { src: props.src, srcSet: props.srcSet ?? null, sizes: props.sizes ?? null };
  }
  return { title: t("title", { name: isolate(name) }), initials: initials(name), avatar, accent };
}

const zoneOf = (row: ManageRow) => row.account.time_zone ?? row.visitor.time_zone ?? "Europe/Berlin";

/** "Mi., 21. Dez., 10:30" in the creator's zone. */
function when(lang: FlowLang, row: ManageRow, iso: string): string {
  const locale = bookingLocale(lang);
  const zone = zoneOf(row);
  const at = new Date(iso);
  return `${formatLongDay(locale, dayIn(zone, at))}${listComma(locale)}${formatTime(locale, zone, at)}`;
}

export interface BookingContext {
  lang: FlowLang;
  auth: ManageAuth;
  row: ManageRow;
  now: Date;
}

/** The statuses the messages name (`booking.status`): both cancellations are "Abgesagt". */
const STATUS_WORDS = ["pending_code", "requested", "confirmed", "cancelled", "declined", "expired", "completed", "no_show"] as const;
const statusWord = (status: string): (typeof STATUS_WORDS)[number] =>
  status.startsWith("cancelled") ? "cancelled" : (STATUS_WORDS.find((item) => item === status) ?? "expired");

/** The statuses after which "Neuen Termin buchen" is offered. */
const ENDED = new Set(["cancelled_visitor", "cancelled_owner", "declined", "expired"]);

export type Done = "cancelled" | "withdrawn" | "moved";

/** "Vertrag widerrufen" as a button: the law's words (§ 356a (1) BGB), in Arabic with the German ones beside them. */
async function revokeAct(lang: FlowLang): Promise<ManageAct> {
  const t = await getTranslations({ locale: lang, namespace: "booking.revoke" });
  return { op: "revoke", label: t.markup("link", { bdi: isolate }), variant: "secondary" };
}

/** The last day of the time to withdraw, in the law's own calendar (`withdraw_until` is the first moment after it). */
const lastDay = (lang: FlowLang, until: string) => formatLongDay(bookingLocale(lang), addDays(dayIn("Europe/Berlin", new Date(until)), -1));

/** What each of the two buttons does, in a sentence each: ending the contract, and giving up only this appointment. */
async function revokeLines({ lang, row, now }: BookingContext, cancellable: boolean): Promise<string[]> {
  const t = await getTranslations({ locale: lang, namespace: "booking.manage" });
  const name = isolate(row.account.display_name ?? row.account.username);
  const until = row.agreement?.withdraw_until ?? null;
  if (until === null) return [t("revokeMeansOpen")];
  const means = t(Date.parse(row.starts_at) > now.getTime() ? "revokeMeans" : "revokeMeansLate", { date: lastDay(lang, until), name });
  return cancellable ? [means, t("cancelMeans", { name })] : [means];
}

/** The booking: what, when, where, its state, and what may still be done with it. */
export async function bookingScreen(ctx: BookingContext, { notice = null, done = null }: { notice?: ManageNotice | null; done?: Done | null } = {}): Promise<ManageScreen> {
  const { lang, row, auth, now } = ctx;
  const t = await getTranslations({ locale: lang, namespace: "booking.manage" });
  const status = await getTranslations({ locale: lang, namespace: "booking.status" });
  const success = await getTranslations({ locale: lang, namespace: "booking.flow.success" });
  const locale = bookingLocale(lang);
  const zone = zoneOf(row);
  const state = manageState(row, now);
  const start = new Date(row.starts_at);
  const end = new Date(row.ends_at);
  const name = row.account.display_name ?? row.account.username;
  const legal = row.account.legal;
  const left = movesLeft(row);
  const place = [row.place.label, row.place.detail].filter((part): part is string => typeof part === "string" && part !== "");
  const lines: string[] = [];
  const acts: ManageAct[] = [];
  if (state === "changeable") {
    lines.push(t("until", { time: when(lang, row, row.cancel_until) }));
    if (left !== null && left > 0) lines.push(t("movesLeft", { count: left }));
    if (left === 0) lines.push(t("noMoves"));
    if (left !== 0 && row.option_id !== null) acts.push({ op: "move", label: t("move"), variant: "primary", icon: "calendar" });
    acts.push({ op: "cancel", label: row.status === "requested" ? t("withdraw") : t("cancel"), variant: "secondary" });
  }
  if (state === "past") lines.push(t("past"));
  const withdrawn = row.agreement?.withdrawn_at;
  if (withdrawn) lines.unshift(t("revokedAt", { time: when(lang, row, withdrawn) }));
  if (revocable(row, now)) {
    lines.push(...(await revokeLines(ctx, state === "changeable")));
    acts.push(await revokeAct(lang));
  }
  const doneWords: Record<Done, string> = { cancelled: t("cancelled"), withdrawn: t("withdrawn"), moved: t("moved") };
  return {
    kind: "booking",
    auth,
    creator: await creatorOf(row, lang),
    messages: [...(done ? [{ key: done, done: true, tone: "success" as const, text: doneWords[done] }] : []), ...(await messageOf(lang, notice))],
    facts: [
      { label: t("status"), value: status(statusWord(row.status)), status: row.status },
      { label: success("what"), value: row.service_title },
      { label: success("when"), value: `${formatLongDay(locale, dayIn(zone, start))}${listComma(locale)}${formatTime(locale, zone, start)}–${formatTime(locale, zone, end)} · ${zoneLabel(locale, zone, start)}` },
      ...(place.length > 0 ? [{ label: success("whereLabel"), value: place.join(" · ") }] : []),
      { label: t("reference"), value: row.reference, ltr: true },
    ],
    lines,
    acts,
    // Only with the token: the .ics route takes nothing else (the code form's visitor has the e-mail's invite).
    ics: row.status === "confirmed" && state !== "past" && "token" in auth ? success("calendar") : null,
    closed: state === "closed" ? { text: t("tooLate", { name: isolate(name) }), title: t("contact"), email: legal?.email ?? null, phone: legal?.phone ?? null } : null,
    bookNew: ENDED.has(row.status) ? { href: flowHref(row.account.username, lang, {}), label: t("bookNew") } : null,
    forget: forgettable(row, now) ? { op: "forget", label: t("forget"), variant: "ghost" } : null,
  };
}

/** "Termin absagen?" (or "Anfrage zurückziehen?") with an optional reason, and the way to withdraw instead while there is one. */
export async function cancelScreen(ctx: BookingContext): Promise<ManageScreen> {
  const { lang, row, auth, now } = ctx;
  const until = row.agreement?.withdraw_until ?? null;
  const t = await getTranslations({ locale: lang, namespace: "booking.manage" });
  const request = row.status === "requested";
  const name = row.account.display_name ?? row.account.username;
  return {
    kind: "cancel",
    auth,
    creator: await creatorOf(row, lang),
    messages: [],
    title: request ? t("withdrawTitle") : t("cancelTitle"),
    when: when(lang, row, row.starts_at),
    reason: { label: t("reason"), hint: t("reasonHint", { name: isolate(name) }), value: "" },
    revoke: until !== null && revocable(row, now) ? { text: t("cancelRevoke", { date: lastDay(lang, until), name: isolate(name) }), act: await revokeAct(lang) } : null,
    key: randomUUID(),
    acts: [
      { op: "cancelYes", label: request ? t("withdrawYes") : t("cancelYes"), variant: "primary" },
      { op: "view", label: t("back"), variant: "ghost" },
    ],
  };
}

/** "Meine Angaben löschen?" */
export async function forgetScreen(ctx: BookingContext): Promise<ManageScreen> {
  const { lang, row, auth } = ctx;
  const t = await getTranslations({ locale: lang, namespace: "booking.manage" });
  return {
    kind: "forget",
    auth,
    creator: await creatorOf(row, lang),
    messages: [],
    title: t("forget"),
    body: t("forgetBody"),
    // A contract or a withdrawal is proven for 13 months; what was only asked for goes after 30 days (booking_purge).
    proof: row.agreement ? t(row.agreement.contract_at !== null ? "forgetProof" : row.agreement.withdrawn_at !== null ? "forgetProofRevoked" : "forgetProofRequest") : null,
    acts: [
      { op: "forgetYes", label: t("forgetYes"), variant: "primary" },
      { op: "view", label: t("back"), variant: "ghost" },
    ],
  };
}

/** "Deine Angaben sind gelöscht.": nothing of the booking is shown again, and its link is dead. */
export async function forgottenScreen(ctx: BookingContext): Promise<ManageScreen> {
  const { lang, row } = ctx;
  const t = await getTranslations({ locale: lang, namespace: "booking.manage" });
  return {
    kind: "forgotten",
    creator: await creatorOf(row, lang),
    messages: [{ key: "forgotten", done: true, tone: "success", text: t("forgotten") }],
    bookNew: { href: flowHref(row.account.username, lang, {}), label: t("bookNew") },
  };
}

export interface MoveContext extends BookingContext {
  call: VisitorCall;
  id: string;
}

/**
 * "Neue Zeit wählen": step 2's pieces in the product tone. The booking is pinned above; the week's free times come
 * from `booking_availability` with the booking itself left out (`except_booking`), so the times its own block held are
 * free to choose, and its own start is not offered.
 */
export async function moveScreen(ctx: MoveContext, { day = null, notice = null, nearest = [] }: { day?: Day | null; notice?: ManageNotice | null; nearest?: string[] } = {}): Promise<ManageScreen> {
  const { lang, row, auth, now, call, id } = ctx;
  const t = await getTranslations({ locale: lang, namespace: "booking.manage" });
  const flow = await getTranslations({ locale: lang, namespace: "booking.flow" });
  const locale = bookingLocale(lang);
  const comma = listComma(locale);
  const zone = zoneOf(row);
  const today = dayIn(zone, now);
  const own = dayIn(zone, new Date(row.starts_at));
  const selected: Day = day !== null && day >= today ? day : own >= today ? own : today;
  const week = weekOf(selected, weekStartOf(locale));
  const from = week[0] ?? selected;
  const to = week[6] ?? selected;
  const read = row.option_id === null ? null : await readAvailability(call.client, row.account.username, from, to, id);
  const rows = read?.kind === "rows" ? read.rows : null;
  const option = rows?.options.find((item) => item.id === row.option_id) ?? null;
  const lastDay = addDays(today, option?.maxDaysAhead ?? 60);
  const days = rows && row.option_id !== null ? daysFromRows(rows, row.option_id, from, to, now) : null;
  const ownStart = Date.parse(row.starts_at);
  const slotsOf = (item: Day) => {
    const found = days?.kind === "days" ? days.days.find((entry) => entry.day === item) : undefined;
    return (found?.slots ?? []).filter((slot) => Date.parse(slot.start) !== ownStart);
  };
  const times = slotsOf(selected);
  const periodWords = { morning: flow("morning"), afternoon: flow("afternoon"), evening: flow("evening") };
  const periods = (["morning", "afternoon", "evening"] as const)
    .map((period) => ({
      label: periodWords[period],
      slots: times.filter((slot) => periodOf(zone, new Date(slot.start)) === period).map((slot) => ({ value: slot.start, label: formatTime(locale, zone, new Date(slot.start)) })),
    }))
    .filter((period) => period.slots.length > 0);
  const nearSlots = nearest.filter((iso) => Date.parse(iso) !== ownStart);
  return {
    kind: "move",
    auth,
    creator: await creatorOf(row, lang),
    messages: await messageOf(lang, notice),
    title: t("moveTitle"),
    pinned: t("pinned", { time: when(lang, row, row.starts_at) }),
    nearest: nearSlots.length > 0 ? { legend: flow("nearest"), slots: nearSlots.map((iso) => ({ value: iso, label: when(lang, row, iso) })) } : null,
    heading: formatLongDay(locale, selected),
    previous: from > today ? { op: `day:${addDays(from, -7)}`, label: flow("previousWeek") } : null,
    next: to < lastDay ? { op: `day:${addDays(from, 7)}`, label: flow("nextWeek") } : null,
    days: week.map((item) => {
      const outside = item < today || item > lastDay;
      const free = !outside && slotsOf(item).length > 0;
      const state = item === selected ? "chosen" : outside ? "outside" : free ? "free" : "full";
      return {
        op: `day:${item}`,
        weekday: formatWeekday(locale, item),
        number: String(Number(item.slice(8))),
        label: [formatLongDay(locale, item), free ? null : outside ? flow("closed") : flow("full")].filter(Boolean).join(comma),
        state,
      };
    }),
    times: periods.length > 0 ? { legend: flow("times"), note: flow("zone", { zone: zoneLabel(locale, zone, new Date(`${selected}T12:00:00Z`)) }), periods } : null,
    picked: "",
    empty: periods.length > 0 ? null : days?.kind !== "days" ? t("failed") : week.some((item) => slotsOf(item).length > 0) ? flow("noTimes") : t("noTimesWeek"),
    key: randomUUID(),
    day: selected,
    acts: [
      { op: "moveTo", label: t("moveTo"), variant: "primary" },
      { op: "view", label: t("back"), variant: "ghost" },
    ],
  };
}
