import { createHmac, hkdfSync, randomInt, randomUUID } from "node:crypto";

import type { Page } from "@linkyo/blocks";
import type { Locator, Page as Tab } from "@playwright/test";
import { expect } from "@playwright/test";

import { field, literal, session } from "./db";
import { seedPage } from "./real";

/**
 * Helpers for the booking specs against the local stack (ADR 0110, plan phase B3): accounts seeded in SQL, as
 * supabase/tests/bookings.test.sql and e2e/bookings-db-real.spec.ts do, the flag as the build has it, and what the
 * booking form sends. The e2e server and this runner share one environment, so the runner knows the flag and the
 * booking secret the server was started with (the CI job sets both at the job's level).
 */

/** The build and this run have bookings on (`NEXT_PUBLIC_BOOKINGS=1`, inlined into the build). */
export const bookingsOn = process.env.NEXT_PUBLIC_BOOKINGS === "1";

const SECRET = process.env.BOOKING_TOKEN_SECRET ?? "";
/** The run knows the server's booking secret (a form start can only be signed with it). */
export const bookingSecretKnown = Buffer.byteLength(SECRET, "utf8") >= 32;

export interface BookingAccount {
  id: string;
  username: string;
  /** The owner's address (legal notice and account). */
  email: string;
  /** The one service's one option. */
  option: string;
}

export interface SeedOptions {
  /** The username's prefix (a random part follows). */
  prefix?: string;
  /** The option's length. */
  minutes?: number;
  /** "auto" confirms each booking at once; "manual" makes it a request. */
  approval?: "auto" | "manual";
  /** The page's blocks besides one link (a project renamed from "termin", an events block). */
  blocks?: readonly Record<string, unknown>[];
  /** The one place: a studio (the default), a video call or a phone call. */
  place?: "studio" | "video" | "phone";
  /** The one service's title (at most 80 characters). */
  title?: string;
  /** The option's price in cents; without one it is free. A paid booking makes a contract (`withdrawal`). */
  price?: number;
  /** Which right visitors have to withdraw from the service: the 14 days, or one of the law's exceptions. */
  withdrawal?: "standard" | "leisure" | "urgent";
}

/** How the seeded creators are paid, as the flow says it and a paid offer needs it. */
export const PAYMENT_NOTE = "Bar oder Karte, vor Ort";

const PLACE_ROWS: Record<NonNullable<SeedOptions["place"]>, string> = {
  studio: "'studio', 'Studio', 'Hauptstraße 2, 80331 München'",
  video: "'video', 'Video', null",
  phone: "'phone', 'Telefon', null",
};

/**
 * An account whose page is public and whose bookings are open around the clock on every day (Europe/Berlin, no notice,
 * 60 days ahead), with one service of one option, free unless `price` says otherwise (at a studio unless `place` does). The row's empty
 * tokens are what Auth writes itself: one row without them and it cannot list the machine's accounts any more.
 */
export async function seedBookingAccount({ prefix = "bk", minutes = 60, approval = "auto", blocks = [], place = "studio", title = "Beratung", price, withdrawal = "standard" }: SeedOptions = {}): Promise<BookingAccount> {
  const id = randomUUID();
  const username = `${prefix}-${id.slice(0, 8)}`;
  const email = `${username}@example.com`;
  const user = literal(id);
  // A page the renderer shows (a valid profile), with one link and the given blocks.
  const page = seedPage(username, "de", { displayName: "Studio Seebach" }, [
    { id: "web", type: "link", visible: true, highlight: false, title: "Web", url: "https://example.com/seebach" },
    ...(blocks as Page["blocks"]),
  ]);
  const seeded = await session(`
begin;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at,
    email_confirmed_at, confirmation_token, recovery_token, email_change, email_change_token_new)
  values (${user}, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', ${literal(email)},
    jsonb_build_object('username', ${literal(username)}, 'locale', 'de'), '{}', now(), now(), now(), '', '', '', '');
insert into public.sites (profile_id, onboarded, theme, page, legal)
  values (${user}, true, '{}', ${literal(JSON.stringify(page))}::jsonb,
    jsonb_build_object('name', 'Mara Seebach', 'address', 'Musterstraße 1, 10115 Berlin', 'email', ${literal(email)}, 'phone', '+49 30 1234567'));
insert into public.booking_settings (profile_id, enabled, approval, dpa_version, dpa_accepted_at, health_answer, min_notice_minutes, payment_note)
  values (${user}, true, ${literal(approval)}, (select v.version from public.booking_dpa_versions v where v.published_at <= now()
    order by v.published_at desc, v.version desc limit 1), now(), 'no', 0, ${literal(PAYMENT_NOTE)});
insert into public.booking_places (profile_id, kind, label, detail) values (${user}, ${PLACE_ROWS[place]});
insert into public.booking_services (profile_id, title, withdrawal) values (${user}, ${literal(title)}, ${literal(withdrawal)});
insert into public.booking_service_options (service_id, profile_id, minutes, place_id, price_mode, price_cents)
  select v.id, v.profile_id, ${String(minutes)}, p.id, ${price === undefined ? "'free', null" : `'fixed', ${String(price)}`} from public.booking_services v
  join public.booking_places p on p.profile_id = v.profile_id where v.profile_id = ${user};
insert into public.booking_hours (profile_id, weekday, start_minute, end_minute) select ${user}, d, 0, 1440 from generate_series(1, 7) d;
commit;
select 'option', so.id from public.booking_service_options so where so.profile_id = ${user};
select 'offer', public.booking_offer(${literal(username)}) -> 'offer' is not null;
`);
  expect(seeded.code, seeded.messages).toBe(0);
  expect(field(seeded, "offer"), "the seeded offer is open").toBe("t");
  return { id, username, email, option: field(seeded, "option") };
}

export interface ChiliAccount extends BookingAccount {
  /** The services' ids by their key (classic, back, hotStone, lomiLomi, brazilian, lymph). */
  services: Record<ChiliService, string>;
  /** The two places' ids. */
  places: { studio: string; visit: string };
}

export type ChiliService = "classic" | "back" | "hotStone" | "lomiLomi" | "brazilian" | "lymph";

/**
 * Chili Massage's offer as a test fixture (ADR 0110 §3; plan B4 item 3: "his six services and thirteen options are a
 * test fixture"): the six treatments of `features/previews/chili.ts` with the options §3 lists, the durations the page
 * does not state filled in as the import would ask them (hot stone 90 minutes, the Brazilian massage 60), and one option
 * more than §3's thirteen: the classic massage's 90 minutes as a home visit (129 €), so the plan's path "Hausbesuch,
 * then 90 Min." exists. The studio and the home visit (an area, 30 minutes of travel each way, approval by hand as
 * `booking_places_save` creates it); Monday to Saturday 9–13 and 14–20 (twelve rows), Berlin, no notice.
 */
export async function seedChiliAccount({ prefix = "chili" }: { prefix?: string } = {}): Promise<ChiliAccount> {
  const id = randomUUID();
  const username = `${prefix}-${id.slice(0, 8)}`;
  const email = `${username}@example.com`;
  const user = literal(id);
  const page = seedPage(username, "de", { displayName: "Chili Massage" }, [
    { id: "web", type: "link", visible: true, highlight: false, title: "Web", url: "https://example.com/chili" },
  ]);
  // [key, title, [minutes, place, cents]…]: every price a fixed one
  const services: [ChiliService, string, [number, "studio" | "visit", number][]][] = [
    ["classic", "Klassische Ganzkörpermassage", [[60, "studio", 6900], [90, "studio", 8900], [60, "visit", 9900], [90, "visit", 12900]]],
    ["back", "Rücken, Nacken & Schultern", [[30, "studio", 3900], [60, "studio", 6900], [60, "visit", 9900]]],
    ["hotStone", "Hot-Stone-Massage", [[90, "studio", 9900]]],
    ["lomiLomi", "Lomi-Lomi-Massage", [[60, "studio", 7900], [90, "studio", 10900]]],
    ["brazilian", "Brasilianische Lymphmassage – Wellness", [[60, "studio", 9900], [60, "visit", 12000]]],
    ["lymph", "Lymphdrainage-Massage – Wellness", [[60, "studio", 9900], [90, "studio", 10900]]],
  ];
  const statements = services.flatMap(([key, title, options], position) => [
    `insert into public.booking_services (profile_id, title, position) values (${user}, ${literal(title)}, ${String(position)});`,
    ...options.map(
      ([minutes, place, cents], index) =>
        `insert into public.booking_service_options (service_id, profile_id, minutes, place_id, price_mode, price_cents, position)
  select s.id, s.profile_id, ${String(minutes)}, p.id, 'fixed', ${String(cents)}, ${String(index)} from public.booking_services s
  join public.booking_places p on p.profile_id = s.profile_id and p.kind = '${place}' where s.profile_id = ${user} and s.title = ${literal(title)};`,
    ),
    `select 'service:${key}', id from public.booking_services where profile_id = ${user} and title = ${literal(title)};`,
  ]);
  const seeded = await session(`
begin;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at,
    email_confirmed_at, confirmation_token, recovery_token, email_change, email_change_token_new)
  values (${user}, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', ${literal(email)},
    jsonb_build_object('username', ${literal(username)}, 'locale', 'de'), '{}', now(), now(), now(), '', '', '', '');
insert into public.sites (profile_id, onboarded, theme, page, legal)
  values (${user}, true, '{}', ${literal(JSON.stringify(page))}::jsonb,
    jsonb_build_object('name', 'Chili Massage', 'address', 'Lindenstraße 5, 10969 Berlin', 'email', ${literal(email)}, 'phone', '+49 30 7654321'));
insert into public.booking_settings (profile_id, enabled, approval, dpa_version, dpa_accepted_at, health_answer, min_notice_minutes, payment_note)
  values (${user}, true, 'auto', (select v.version from public.booking_dpa_versions v where v.published_at <= now()
    order by v.published_at desc, v.version desc limit 1), now(), 'no', 0, ${literal(PAYMENT_NOTE)});
insert into public.booking_places (profile_id, kind, label, detail, position) values (${user}, 'studio', 'Studio', 'Lindenstraße 5, 10969 Berlin', 0);
insert into public.booking_places (profile_id, kind, label, detail, travel_before, travel_after, approval, position)
  values (${user}, 'visit', 'Hausbesuch', 'Berlin innerhalb des S-Bahn-Rings', 30, 30, 'manual', 1);
insert into public.booking_hours (profile_id, weekday, start_minute, end_minute)
  select ${user}, d, r.s, r.e from generate_series(1, 6) d, (values (540, 780), (840, 1200)) r(s, e);
${statements.join("\n")}
commit;
select 'option', so.id from public.booking_service_options so join public.booking_services s on s.id = so.service_id
  where so.profile_id = ${user} and s.position = 0 order by so.position limit 1;
select 'studio', id from public.booking_places where profile_id = ${user} and kind = 'studio';
select 'visit', id from public.booking_places where profile_id = ${user} and kind = 'visit';
select 'options', count(*) from public.booking_service_options where profile_id = ${user};
select 'offer', public.booking_offer(${literal(username)}) -> 'offer' is not null;
`);
  expect(seeded.code, seeded.messages).toBe(0);
  expect(field(seeded, "offer"), "the seeded offer is open").toBe("t");
  expect(field(seeded, "options"), "six services, fourteen options").toBe("14");
  const ids = Object.fromEntries(services.map(([key]) => [key, field(seeded, `service:${key}`)])) as Record<ChiliService, string>;
  return { id, username, email, option: field(seeded, "option"), services: ids, places: { studio: field(seeded, "studio"), visit: field(seeded, "visit") } };
}

/** Deletes the account (the deletion trigger cancels its bookings) and the rows that outlive it. */
export async function removeBookingAccount(account: BookingAccount): Promise<void> {
  const user = literal(account.id);
  const removed = await session(`
delete from public.booking_withdrawals where profile_id = ${user};
delete from public.booking_agreements where profile_id = ${user} or username = ${literal(account.username)};
delete from auth.users where id = ${user};
delete from public.booking_notifications where profile_id = ${user};
delete from public.booking_limits where profile_id = ${user};
`);
  expect(removed.code, removed.messages).toBe(0);
}

/** A purpose's subkey of the booking secret, as features/bookings/server/tokens.ts derives it (HKDF-SHA256). */
const subkey = (purpose: string) => Buffer.from(hkdfSync("sha256", SECRET, Buffer.alloc(0), `linkyo/bookings/${purpose}`, 32));

/**
 * The form start a booking form carries (`formStart` in server/tokens.ts, which a server-only module cannot share with
 * the runner): issued `ageMs` ago, signed for this creator. At least 3 seconds old, it says a person filled the form.
 */
export function formStartFor(username: string, ageMs = 5_000): string {
  const issued = Date.now() - ageMs;
  const mac = createHmac("sha256", subkey("form")).update(`form:${username.toLowerCase()}:${String(issued)}`).digest("base64url");
  return `${issued.toString(36)}.${mac}`;
}

/**
 * The success view's receipt of booking `id` (`makeReceipt` in server/receipt.ts, which a server-only module cannot
 * share with the runner), issued `ageSeconds` ago: it shows the full address for two minutes, then masked, for an hour.
 */
export function receiptFor(id: string, ageSeconds = 0): string {
  const issued = Math.floor(Date.now() / 1000) - ageSeconds;
  const expiry = issued + 60 * 60;
  const fullUntil = issued + 2 * 60;
  const lower = id.toLowerCase();
  const short = Buffer.from(lower.replaceAll("-", ""), "hex").toString("base64url");
  const mac = createHmac("sha256", subkey("receipt")).update(`${lower}:${String(expiry)}:${String(fullUntil)}`).digest("base64url");
  return `${short}.${expiry.toString(36)}.${fullUntil.toString(36)}.${mac}`;
}

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * The 10-character manage code of booking `id` at `version` (`manageCode` in server/tokens.ts, which a server-only
 * module cannot share with the runner): 50 bits of the `code` subkey's HMAC over `id:version`, in Crockford base32.
 * The e-mails print it (phase B5); here the runner makes it, as the server does, to use the code form of the manage route.
 */
export function manageCodeFor(id: string, version = 1): string {
  const digest = createHmac("sha256", subkey("code")).update(`${id.toLowerCase()}:${String(version)}`).digest();
  let bits = 0n;
  for (const byte of digest.subarray(0, 7)) bits = (bits << 8n) | BigInt(byte);
  bits >>= 6n;
  let code = "";
  for (let shift = 45; shift >= 0; shift -= 5) code += CROCKFORD.charAt(Number((bits >> BigInt(shift)) & 31n));
  return code;
}

/** The headers of a POST from the flow's own page (the booking routes refuse every other origin), from `ip`. */
export function ownPage(baseURL: string | undefined, ip?: string): Record<string, string> {
  const origin = new URL(baseURL ?? "http://localhost:3100").origin;
  return { origin, "sec-fetch-site": "same-origin", "content-type": "application/json", ...(ip === undefined ? {} : { "x-forwarded-for": ip }) };
}

/** A whole hour `days` days from now (UTC), as the create route takes it. */
export function hourIn(days: number, hour = 9): string {
  const day = new Date(Date.now() + days * 86_400_000);
  day.setUTCHours(hour, 0, 0, 0);
  return day.toISOString();
}

/** A booking request of the account's option: a person, a fresh key, the form start of a person. */
export function bookingRequest(account: BookingAccount, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const key = randomUUID();
  return {
    optionId: account.option,
    startsAt: hourIn(3),
    name: "Vera Besucherin",
    email: `besuch-${key.slice(0, 8)}@example.org`,
    locale: "de",
    timeZone: "Europe/Berlin",
    idempotencyKey: key,
    formStart: formStartFor(account.username),
    ...overrides,
  };
}

/** The digest of the account's paid offer as the page shows it now (`agreed`), which a paid booking sends back. */
export async function agreedOf(account: BookingAccount): Promise<string> {
  const read = await session(`select 'agreed', public.booking_offer(${literal(account.username)}) #>> '{offer,services,0,options,0,agreed}';`);
  expect(read.code, read.messages).toBe(0);
  return field(read, "agreed");
}

/** What a paid booking agreed, in one line: the right, the price in cents, whether its time to withdraw runs, whether it was used. */
export async function agreementOf(reference: string): Promise<string> {
  const read = await session(`select 'row', concat_ws('|', withdrawal, price_cents, withdraw_until > now(), withdrawn_at is not null, early_text is not null)
  from public.booking_agreements where reference = ${literal(reference)};`);
  expect(read.code, read.messages).toBe(0);
  return field(read, "row");
}

/** The declarations that reached this creator, oldest first: `sure|outcome|name|contract|email`. */
export async function withdrawalsOf(account: BookingAccount): Promise<string[]> {
  const read = await session(`select 'row', concat_ws('~', sure, outcome, name, contract, email) from public.booking_withdrawals where profile_id = ${literal(account.id)} order by received_at;`);
  expect(read.code, read.messages).toBe(0);
  return read.rows.filter((line) => line.startsWith("row|")).map((line) => line.slice(4));
}

// Two random middle octets per runner process: the server's burst brakes and the database's per-address limits
// remember an address for minutes to a day, so neither a parallel worker nor an earlier run may reuse one.
const second = randomInt(0, 256);
const third = randomInt(0, 256);
let addresses = 0;

/** A client address of its own per call (10.x.y.z), so no two requests share a per-address limit. */
export function nextAddress(): string {
  addresses += 1;
  return `10.${String(second)}.${String((third + Math.floor(addresses / 250)) % 256)}.${String((addresses % 250) + 1)}`;
}

export interface OutboxRow {
  kind: string;
  recipient: string;
  state: string;
  /** Claimed by the request that wrote it, and the lease still runs. */
  claimed: boolean;
}

/** The booking's outbox rows, oldest first. */
export async function outboxOf(bookingId: string): Promise<OutboxRow[]> {
  const read = await session(`
select 'row', kind, recipient, state, (claim is not null and claimed_until > now())::text from public.booking_notifications
  where booking_id = ${literal(bookingId)} order by created_at, kind, recipient;
`);
  expect(read.code, read.messages).toBe(0);
  return read.rows
    .filter((line) => line.startsWith("row|"))
    .map((line) => {
      const [, kind = "", recipient = "", state = "", claimed = ""] = line.split("|");
      return { kind, recipient, state, claimed: claimed === "true" };
    });
}

/** The booking with this reference: its id, status, start, the visitor's zone ("" for null) and idempotency key. */
export async function bookingByReference(reference: string): Promise<{ id: string; status: string; startsAt: string; zone: string; key: string }> {
  const read = await session(`
select 'id', id from public.bookings where reference = ${literal(reference)};
select 'key', idempotency_key from public.bookings where reference = ${literal(reference)};
select 'status', status from public.bookings where reference = ${literal(reference)};
select 'starts', to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') from public.bookings where reference = ${literal(reference)};
select 'zone', coalesce(visitor_time_zone, '') from public.bookings where reference = ${literal(reference)};
`);
  expect(read.code, read.messages).toBe(0);
  return { id: field(read, "id"), status: field(read, "status"), startsAt: field(read, "starts"), zone: field(read, "zone"), key: field(read, "key") };
}

/**
 * Makes step 2 show a day whose times all lie ahead, and returns it (`YYYY-MM-DD`). Today's times end at the clock: in
 * the afternoon a day partly over holds a few only, short enough to fit the window. When the chosen day is today, the
 * strip's next open day is taken, from the next week if this one has none left (`nextWeek` is the link's name; the
 * callers read the flow in German). Days are the creator's, in Europe/Berlin, as the examples and the seeded accounts.
 */
export async function chooseWholeDay(page: Tab, nextWeek = "Nächste Woche"): Promise<string> {
  const strip = page.locator("[data-booking-strip]");
  const chosen = strip.locator("a[aria-current=date]");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  for (let week = 0; week < 3; week += 1) {
    const current = (await chosen.count()) > 0 ? ((await chosen.getAttribute("data-day")) ?? "") : "";
    if (current > today) return current;
    const open = await strip.locator("a[data-day]").evaluateAll((links) => links.filter((link) => !link.querySelector(".line-through")).map((link) => link.getAttribute("data-day") ?? ""));
    const later = open.find((day) => day > today);
    if (later) {
      await strip.locator(`a[data-day="${later}"]`).click();
      await expect(chosen).toHaveAttribute("data-day", later);
      await expect(page.locator("[data-booking-times] label").first()).toBeVisible();
      return later;
    }
    await toNextWeek(page, nextWeek);
  }
  throw new Error(`no open day after ${today} within three weeks`);
}

/**
 * An open day in step 2's strip other than the chosen one, the strip's last, and its date. When this week has none
 * left (late in a short week, such as the one before Christmas), the strip moves to the next week first.
 */
export async function otherOpenDay(page: Tab, nextWeek = "Nächste Woche"): Promise<{ link: Locator; day: string }> {
  const strip = page.locator("[data-booking-strip]");
  for (let week = 0; week < 3; week += 1) {
    const others = strip.locator("a[data-day]:not([aria-current])").filter({ hasNot: page.locator(".line-through") });
    if ((await others.count()) > 0) {
      const link = others.last();
      return { link, day: (await link.getAttribute("data-day")) ?? "" };
    }
    await toNextWeek(page, nextWeek);
  }
  throw new Error("no other open day within three weeks");
}

/** Step 2's strip one week on, through its "next week" link; waits until its days have changed. */
async function toNextWeek(page: Tab, nextWeek: string): Promise<void> {
  const strip = page.locator("[data-booking-strip]");
  const first = (await strip.locator("a[data-day]").first().getAttribute("data-day")) ?? "";
  await strip.getByRole("link", { name: nextWeek }).click();
  await expect(strip.locator("a[data-day]").first()).not.toHaveAttribute("data-day", first);
}

/** What `arrowThroughTimes` saw: the times the arrow keys reached, those left under the bar, and whether it had to scroll. */
export interface TimesWalk {
  reached: number;
  /** "17:30: 14.0 px": how far the focused time and its ring reach under the bar's top. */
  hidden: string[];
  /** The last time began under the bar with the page at its top: only then does the walk scroll, and only then can it fail. */
  below: boolean;
}

/**
 * Step 2's times by the arrow keys, after a time is chosen (ADR 0110 §18, WCAG 2.4.11; review of B4 and B6). The times
 * are one radio group, so Tab reaches only the checked one: from there ArrowDown goes through every other, and after
 * each key the focused time and its ring (2 px, 2 px off) must stay above the bar's top. With the page's scroll padding
 * for the bar removed (flow.css), a day longer than the window fails here.
 */
export async function arrowThroughTimes(page: Tab): Promise<TimesWalk> {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  const below = await page.evaluate(() => {
    const labels = document.querySelectorAll("[data-booking-times] label");
    const last = labels.item(labels.length - 1) as Element | null;
    const bar = document.querySelector("[data-booking-bar]");
    return last !== null && bar !== null && last.getBoundingClientRect().bottom > bar.getBoundingClientRect().top;
  });
  const radios = page.locator("[data-booking-times] input[name=start]");
  const count = await radios.count();
  await page.locator("[data-booking-times] input[name=start]:checked").focus();
  const hidden: string[] = [];
  let reached = 0;
  for (let press = 1; press < count; press += 1) {
    await page.keyboard.press("ArrowDown");
    const step = await page.evaluate(() => {
      const label = document.activeElement?.closest("label");
      const bar = document.querySelector("[data-booking-bar]");
      if (!label || !bar) return null;
      const under = label.getBoundingClientRect().bottom + 4 - bar.getBoundingClientRect().top;
      return { name: label.textContent.trim(), under };
    });
    if (!step) break;
    reached += 1;
    if (step.under > 0) hidden.push(`${step.name}: ${step.under.toFixed(1)} px`);
  }
  return { reached, hidden, below };
}

/**
 * Whether `first` is drawn to the left of `last` in the first text of the element that holds `text` (the review of B4
 * and B6): a Latin title such as "1:1 breathwork session" reads left to right on an Arabic page only when it is isolated
 * (`<bdi>`); without, the page's direction draws it "breathwork session 1:1". Null when no text holds `text`.
 */
export const inOrder = (where: Locator, text: string, first: string, last: string): Promise<boolean | null> =>
  where.evaluate(
    (element, [whole, start, end]) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.textContent?.indexOf(whole) ?? -1;
        if (at < 0) continue;
        const box = (from: number, length: number) => {
          const range = document.createRange();
          range.setStart(node, from);
          range.setEnd(node, from + length);
          return range.getBoundingClientRect();
        };
        return box(at + whole.indexOf(start), start.length).left < box(at + whole.lastIndexOf(end), end.length).left;
      }
      return null;
    },
    [text, first, last] as const,
  );

/** A job's heartbeat at the server's clock, as text that keeps its microseconds. */
const stampOf = (column: string) => `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const minutesAgo = (minutes: number | null) => (minutes === null ? "null" : `now() - ${literal(`${String(minutes)} minutes`)}::interval`);

/**
 * Sets a job's heartbeat: it last ended well `ok` minutes ago and last ran `run` minutes ago (null: never). Resolves to
 * the way back: the row as it was, but only while it still holds what was written here. The jobs run in other specs of
 * the same run (bookings-mail-real asserts its own fresh heartbeat), and a restore over a job's newer write would make
 * those fail (B5 review F8).
 */
export async function setHeartbeat(job: string, { ok, run }: { ok: number | null; run: number | null }): Promise<() => Promise<void>> {
  const row = `select 'run', coalesce(${stampOf("last_run_at")}, 'none') from public.booking_heartbeat where job = ${literal(job)};
select 'ok', coalesce(${stampOf("last_ok_at")}, 'none') from public.booking_heartbeat where job = ${literal(job)};`;
  const set = await session(`${row}
insert into public.booking_heartbeat (job, last_run_at, last_ok_at) values (${literal(job)}, ${minutesAgo(run)}, ${minutesAgo(ok)})
  on conflict (job) do update set last_run_at = excluded.last_run_at, last_ok_at = excluded.last_ok_at;
${row.replace("'run'", "'run written'").replace("'ok'", "'ok written'")}`);
  expect(set.code, set.messages).toBe(0);
  const time = (value: string) => (value === "none" ? "null" : `${literal(value)}::timestamptz`);
  const ours = `job = ${literal(job)} and last_run_at is not distinct from ${time(field(set, "run written"))} and last_ok_at is not distinct from ${time(field(set, "ok written"))}`;
  const before = set.rows.some((line) => line.startsWith("run|"));
  const restore = before
    ? `update public.booking_heartbeat set last_run_at = ${time(field(set, "run"))}, last_ok_at = ${time(field(set, "ok"))} where ${ours};`
    : `delete from public.booking_heartbeat where ${ours};`;
  return async () => {
    const back = await session(restore);
    expect(back.code, back.messages).toBe(0);
  };
}
