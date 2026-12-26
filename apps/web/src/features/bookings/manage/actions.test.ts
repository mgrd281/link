import { createTranslator } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Flags from "@/lib/flags";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { unsent, type ManageScreen } from "./model";

/**
 * "Vertrag widerrufen" and "Dein Termin" as the page's one action answers them, with the database stubbed: the form from a
 * link, from a dead link, for a name and without one; what a sent form gives back; and which acts and sentences a booking
 * has while its contract may be withdrawn from. The words are the real messages.
 */
const MESSAGES = { de, en, ar } as const;
type Lang = keyof typeof MESSAGES;
interface Answer {
  data: unknown;
  error: unknown;
  count?: number;
}
const db = vi.hoisted((): { rpcs: Map<string, (args: Record<string, unknown>) => unknown>; calls: [string, Record<string, unknown>][]; agreements: unknown[]; failures: number } => ({ rpcs: new Map(), calls: [], agreements: [], failures: 0 }));
const site = vi.hoisted((): { blocked: boolean; payments: boolean; headers: Record<string, string>; page: unknown } => ({ blocked: false, payments: true, headers: {}, page: null }));

vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers(site.headers)) }));
vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale, namespace }: { locale: Lang; namespace: string }) => Promise.resolve(createTranslator({ locale, messages: MESSAGES[locale], namespace: namespace as "booking.manage" })),
}));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  bookingsEnabled: true,
  get paymentsEnabled() {
    return site.payments;
  },
}));
vi.mock("@/features/account/server/auth", () => ({ isBlocked: () => Promise.resolve(site.blocked) }));
vi.mock("@/features/creator/public-page", () => ({ loadPublicPage: (name: string) => Promise.resolve(name === "mila" ? site.page : null) }));
vi.mock("@/features/bookings/server/outbox", () => ({ sendInline: () => undefined }));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      db.calls.push([name, args]);
      return Promise.resolve(db.rpcs.get(name)?.(args) ?? { data: null, error: null });
    },
    from: (table: string) => {
      const answer = (): Answer => (table === "booking_agreements" ? { data: db.agreements, error: null } : table === "profiles" ? { data: { id: "p1" }, error: null } : { data: null, error: null, count: db.failures });
      const query = {
        select: () => query,
        eq: () => query,
        gt: () => query,
        or: () => query,
        limit: () => Promise.resolve(answer()),
        maybeSingle: () => Promise.resolve(answer()),
        then: (resolve: (value: Answer) => unknown) => Promise.resolve(answer()).then(resolve),
      };
      return query;
    },
  }),
}));

const { manageToken } = await import("@/features/bookings/server/tokens");
const { resetBrakes, ROUTE_LIMITS } = await import("@/features/bookings/server/guard");
const { manageAction } = await import("./actions");
const { revokeScreen } = await import("./revoke");
const { ManageView } = await import("./view");

const SECRET = "a-booking-secret-for-the-manage-page-tests-01";
const BOOKING = "7b2e4d8f-3c5e-4f90-8b1c-2d3e4f5a6b7c";
const TOKEN = manageToken({ current: SECRET, previous: null }, BOOKING, 0);
const LEGAL = { name: "Mila Aurel", address: "Musterstraße 1\n10115 Berlin", email: "mila@example.com", phone: "+49 30 1234567" };
const NOW = new Date("2027-01-05T09:30:00Z");
const AGREED = { withdrawal: "standard", contract_at: "2027-01-03T10:00:00+00:00", withdraw_until: "2027-01-18T23:00:00+00:00", withdrawn_at: null };
const row = (over: Record<string, unknown> = {}) => ({
  id: BOOKING,
  reference: "LY-7K3M9Q",
  status: "confirmed",
  starts_at: "2027-01-12T09:00:00+00:00",
  ends_at: "2027-01-12T10:00:00+00:00",
  minutes: 60,
  service_id: "8c3f5e90-4d6f-4a01-9c2d-3e4f5a6b7c8d",
  option_id: "5f0c2f39-8f5e-4d38-9a43-0e7d5b1d2c11",
  service_title: "Beratung",
  price_mode: "fixed",
  price_cents: 6000,
  currency: "EUR",
  place: { kind: "studio", label: "Studio", detail: null },
  visitor: { name: "Vera Beispiel", email: "vera@example.org", phone: null, address: null, note: null, locale: "de", time_zone: null },
  expires_at: null,
  sequence: 1,
  token_version: 0,
  reschedules: 0,
  reschedule_max: 3,
  cancel_until: "2027-01-11T09:00:00+00:00",
  agreement: AGREED,
  // The booking's creator has another page name today.
  account: { username: "studio-mila", display_name: "Studio Mila", time_zone: "Europe/Berlin", policy: null, payment_note: null, legal: LEGAL },
  ...over,
});
const received = (over: Record<string, unknown> = {}) => ({
  data: { receivedAt: "2027-01-05T23:30:00+00:00", name: "Vera", contract: "Beratung am Dienstag", creator: null, email: "vera@example.org", mailed: true, state: null, named: true, contact: { name: "Mila Aurel", email: "mila@example.com", phone: null }, claim: null, notifications: [], ...over },
  error: null,
});

type Kind = ManageScreen["kind"];
type Screen<K extends Kind> = Extract<ManageScreen, { kind: K }>;
const send = async (fields: Record<string, string>, lang: Lang = "de") => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return manageAction(lang, null, form);
};
const expectKind = <K extends Kind>(screen: ManageScreen | null, kind: K): Screen<K> => {
  expect(screen?.kind).toBe(kind);
  return screen as Screen<K>;
};
const said = (screen: Screen<"revoke">) => Object.fromEntries(screen.fields.map((field) => [field.name, field.value]));
const words = (lang: Lang) => createTranslator({ locale: lang, messages: MESSAGES[lang], namespace: "booking" });
const apart = (text: string) => `\u2068${text}\u2069`;
const asked = () => db.calls.filter(([name]) => name === "booking_withdraw").map(([, args]) => args.input as Record<string, unknown>);

const TYPED = { name: "Vera", contract: "Beratung am Dienstag", email: "vera@example.org" };
const KEY = "0b1e7a52-63d4-4f0e-8e0b-4d9f1d3c8a77";
const FORM = { op: "revokeYes", idempotencyKey: KEY, handle: "mila", ...TYPED };

beforeEach(() => {
  resetBrakes();
  db.rpcs.clear();
  db.calls.length = 0;
  db.agreements = [];
  db.failures = 0;
  site.blocked = false;
  site.payments = true;
  site.headers = { host: "linkyo.example", origin: "https://linkyo.example", "sec-fetch-site": "same-origin", "x-forwarded-for": "203.0.113.7" };
  site.page = { page: { profile: { displayName: "Mila", avatar: null } }, theme: {}, legal: LEGAL };
  db.rpcs.set("booking_token_version", (args) => ({ data: args.manage_id === BOOKING ? 0 : null, error: null }));
  db.rpcs.set("booking_for_manage", () => ({ data: row(), error: null }));
  db.rpcs.set("booking_withdraw", () => received());
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("BOOKING_TOKEN_SECRET", SECRET);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  return () => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  };
});

describe("the form 'Vertrag widerrufen'", () => {
  for (const lang of ["de", "en", "ar"] as const) {
    it(`${lang}: for a creator's page asks three things and names them; for no page also with whom`, async () => {
      const t = words(lang);
      const known = expectKind(await revokeScreen(lang, "mila"), "revoke");
      expect(known).toMatchObject({ title: t("revoke.title"), intro: t("revoke.intro", { name: apart("Mila") }), handle: "mila", auth: null, statement: t("revoke.statement"), messages: [] });
      expect(known.submit).toEqual({ op: "revokeYes", label: t("revoke.submit"), variant: "primary" });
      expect(known.fields.map((field) => field.name)).toEqual(["name", "contract", "email"]);
      expect(said(known)).toEqual({ name: "", contract: "", email: "" });
      const open = expectKind(await revokeScreen(lang, ""), "revoke");
      expect(open.intro).toBe(t("revoke.introOpen"));
      // What becomes of the details stands on the form itself, the rest behind one link (Art. 13 GDPR).
      const more = { href: `/${lang}/datenschutz#terminbuchung`, label: t("flow.notice.privacy") };
      expect(known.privacy).toEqual({ text: t("revoke.privacy", { name: apart("Mila") }), ...more });
      expect(open.privacy).toEqual({ text: t("revoke.privacyOpen"), ...more });
      for (const { privacy } of [known, open]) expect(privacy.text).toContain("13");
      expect(open.fields.map((field) => field.name)).toEqual(["name", "contract", "creator", "email"]);
    });
  }

  it("asks with whom, filled in with the name, when no public page has it or it may mean more than one creator", async () => {
    expect(said(expectKind(await revokeScreen("de", "somebody"), "revoke"))).toEqual({ name: "", contract: "", creator: "somebody", email: "" });
    db.agreements = [{ id: "another creator's" }];
    expect(said(expectKind(await revokeScreen("de", "mila"), "revoke"))).toMatchObject({ creator: "mila" });
    // The form's own reads may fail; the form still opens.
    db.agreements = [];
    site.page = Promise.reject(new Error("down"));
    expect(said(expectKind(await revokeScreen("de", "mila"), "revoke"))).toMatchObject({ creator: "mila" });
  });

  it("leads to Linkyo's own withdrawal only while Linkyo sells something", async () => {
    expect(expectKind(await revokeScreen("en", "mila"), "revoke").linkyo).toEqual({ href: "/en/widerruf", label: en.booking.revoke.linkyo });
    site.payments = false;
    expect(expectKind(await revokeScreen("en", "mila"), "revoke").linkyo).toBeNull();
  });

  it("comes filled in from a personal link, for the booking's own creator whoever has the name today", async () => {
    const screen = expectKind(await send({ op: "revoke", token: TOKEN, handle: "mila" }), "revoke");
    expect(screen.intro).toBe(words("de")("revoke.intro", { name: apart("Studio Mila") }));
    expect(said(screen)).toEqual({ name: "Vera Beispiel", contract: "Beratung, Dienstag, 12. Januar 2027, LY-7K3M9Q", email: "vera@example.org" });
    expect(screen).toMatchObject({ auth: { token: TOKEN }, handle: "studio-mila", messages: [] });
  });

  it("is the empty form for the name, and no error, when the link opens nothing: a wrong one, a long past booking, the brake", async () => {
    const empty = { name: "", contract: "", email: "" };
    const dead = expectKind(await send({ op: "revoke", token: `${TOKEN.slice(0, -2)}xx`, handle: "mila" }), "revoke");
    expect(said(dead)).toEqual(empty);
    expect(dead).toMatchObject({ auth: null, handle: "mila", messages: [], intro: words("de")("revoke.intro", { name: apart("Mila") }) });
    db.rpcs.set("booking_for_manage", () => ({ data: row({ ends_at: "2026-11-30T10:00:00+00:00" }), error: null }));
    expect(said(expectKind(await send({ op: "revoke", token: TOKEN, handle: "mila" }), "revoke"))).toEqual(empty);
    db.failures = 99;
    const braked = expectKind(await send({ op: "revoke", token: TOKEN, handle: "mila" }), "revoke");
    expect(said(braked)).toEqual(empty);
    expect(braked.messages).toEqual([]);
  });

  it("keeps a link that only a failure of ours left shut, offers it once more, and says nothing about a declaration", async () => {
    db.rpcs.set("booking_for_manage", () => {
      throw new Error("down");
    });
    const shut = expectKind(await send({ op: "revoke", token: TOKEN, handle: "mila" }), "revoke");
    expect(shut).toMatchObject({ auth: { token: TOKEN }, handle: "mila", retry: { label: de.booking.manage.again, shown: true }, messages: [{ key: "failed", text: de.booking.manage.failed }] });
    const code = expectKind(await send({ op: "open", token: TOKEN }), "code");
    expect(code).toMatchObject({ retry: { shown: true }, messages: [{ key: "failed", text: de.booking.manage.failed }] });
    // Typed in by hand there is nothing to send again but the form itself; a link that opens nothing stays shut.
    expect(expectKind(await send({ op: "open", reference: "LY-7K3M9Q", code: "ABCDE12345" }), "code").retry.shown).toBe(false);
    expect(expectKind(await send({ op: "open", token: `${TOKEN.slice(0, -2)}xx` }), "code").retry.shown).toBe(false);
  });

  it("opens and is sent from a blocked address too, which nothing else here is", async () => {
    site.blocked = true;
    expect(expectKind(await send({ op: "revoke", token: TOKEN }), "revoke").auth).toEqual({ token: TOKEN });
    expectKind(await send(FORM), "revoked");
    expect(expectKind(await send({ op: "open", token: TOKEN }), "code").messages).toHaveLength(1);
  });
});

describe("a sent declaration", () => {
  it("is answered with when it came in, by the clock of Berlin, what it said, and what follows", async () => {
    const t = words("de");
    const done = expectKind(await send(FORM), "revoked");
    expect(done.title).toBe(t("revoke.doneTitle"));
    // 23:30 UTC on the 5th is the 6th in Berlin.
    expect(done.received).toBe(`Eingegangen am Mittwoch, 6. Januar 2027 um 00:30 Uhr (${apart("Europe/Berlin")}).`);
    expect(done.content.facts.map((fact) => fact.value)).toEqual(["Vera", "Beratung am Dienstag", "Mila", "vera@example.org"]);
    expect(done.content.statement).toBe(t("revoke.statement"));
    expect(done.lines).toEqual([t("revoke.open"), t("revoke.mailed", { email: apart("vera@example.org") })]);
    expect(done.contact).toBe(t("revoke.contact", { name: apart("Mila Aurel"), contact: apart("mila@example.com") }));
    expect(done.back).toBeNull();
    expect(asked()[0]).toMatchObject({ key: KEY, handle: "mila", creator: "", manage_id: null, locale: "de" });
  });

  it("says the same whether a booking was found or not, and nothing of a match", async () => {
    const first = await send(FORM);
    db.rpcs.set("booking_withdraw", () => received({ claim: "9d9e8f7a-1111-4222-8333-944455556666", notifications: [{ id: "x", kind: "withdrawal", recipient: "visitor" }] }));
    expect(await send(FORM)).toEqual(first);
  });

  it("says what became of the appointment only to who came by the personal link, and offers to cancel what still stands", async () => {
    const t = words("de");
    db.rpcs.set("booking_withdraw", () => received({ state: "cancelled", named: false }));
    const gone = expectKind(await send({ ...FORM, token: TOKEN }), "revoked");
    expect(gone.lines).toContain(t("revoke.cancelled"));
    expect(gone.lines[0]).toBe(t("revoke.open"));
    expect(asked()[0]).toMatchObject({ manage_id: BOOKING, manage_version: 0 });
    db.rpcs.set("booking_withdraw", () => received({ state: "stays" }));
    const stays = expectKind(await send({ ...FORM, token: TOKEN }), "revoked");
    expect(stays.lines).toContain(t("revoke.stays"));
    expect(stays).toMatchObject({ auth: { token: TOKEN }, back: { op: "view" } });
  });

  it("counts by its words when the link died while the form was open", async () => {
    expect(expectKind(await send({ ...FORM, token: `${TOKEN.slice(0, -2)}xx` }), "revoked").auth).toBeNull();
    expect(asked()[0]).toMatchObject({ manage_id: null, manage_version: null, contract: TYPED.contract });
  });

  it("says it cannot pass it on yet when nobody knows who is meant, that no receipt goes out, and where else to write", async () => {
    const t = words("en");
    db.rpcs.set("booking_withdraw", () => received({ named: false, mailed: false, contact: null, creator: "The studio" }));
    const done = expectKind(await send({ ...FORM, handle: "", creator: "The studio" }, "en"), "revoked");
    expect(done.lines).toEqual([t("revoke.openUnknown"), t("revoke.notMailed")]);
    expect(done.contact).toBe(t("revoke.contact", { name: apart("The studio"), contact: t("revoke.contactMail") }));
    expect(done.content.facts[2]).toEqual({ label: t("revoke.creator"), value: "The studio" });
  });

  it("names every missing field at once and keeps the others, the key and the link", async () => {
    const screen = expectKind(await send({ ...FORM, name: " ", email: "vera", token: TOKEN }), "revoke");
    expect(screen.fields.map((field) => [field.name, field.value, field.error])).toEqual([
      ["name", " ", de.booking.revoke.errorName],
      ["contract", TYPED.contract, null],
      ["email", "vera", de.booking.revoke.errorEmail],
    ]);
    expect(screen).toMatchObject({ key: KEY, auth: { token: TOKEN }, messages: [] });
    expect(asked()).toEqual([]);
    const open = expectKind(await send({ op: "revokeYes", ...TYPED }), "revoke");
    expect(open.fields.find((field) => field.name === "creator")?.error).toBe(de.booking.revoke.errorCreator);
  });

  it("names the address, the e-mail and the telephone when it cannot be taken, every field kept: a full day, the brake, a failure", async () => {
    const line = [LEGAL.name, "Musterstraße 1, 10115 Berlin", LEGAL.email, LEGAL.phone].map(apart).join(", ");
    const refused = async (fields: Record<string, string> = FORM) => {
      const screen = expectKind(await send(fields), "revoke");
      expect(said(screen)).toMatchObject(TYPED);
      expect(screen.key).toBe(KEY);
      return screen.messages.map((message) => message.text);
    };
    db.rpcs.set("booking_withdraw", () => ({ data: { limit: "withdraw" }, error: null }));
    expect(await refused()).toEqual([words("de")("revoke.limit", { contact: line })]);
    expect(await refused({ ...FORM, handle: "", creator: "das Studio" })).toEqual([words("de")("revoke.limit", { contact: de.booking.revoke.contactMail })]);
    // Nothing was written: that is known only where the database says so.
    db.rpcs.set("booking_withdraw", () => ({ data: null, error: { code: "55P03", message: "lock" } }));
    expect(await refused()).toEqual([words("de")("revoke.failed", { contact: line })]);
    db.rpcs.set("booking_withdraw", () => ({ data: null, error: { code: "", message: "TypeError: fetch failed" } }));
    expect(await refused()).toEqual([words("de")("revoke.unsure", { contact: line })]);
    db.rpcs.set("booking_withdraw", () => ({ data: { id: "an answer nobody can read" }, error: null }));
    expect(await refused()).toEqual([words("de")("revoke.unsure", { contact: line })]);
    db.rpcs.set("booking_withdraw", () => {
      throw new Error("down");
    });
    expect(await refused()).toEqual([words("de")("revoke.unsure", { contact: line })]);
    // Taken, and the receipt could not be drawn: a day that is none.
    db.rpcs.set("booking_withdraw", () => received({ receivedAt: "" }));
    expect(await refused()).toEqual([words("de")("revoke.unsure", { contact: line })]);
    db.rpcs.set("booking_token_version", () => {
      throw new Error("down");
    });
    expect(await refused({ ...FORM, token: TOKEN })).toEqual([words("de")("revoke.failed", { contact: de.booking.revoke.contactMail })]);
    db.rpcs.delete("booking_token_version");
    for (let sent = 0; sent < ROUTE_LIMITS.revoke.max; sent += 1) await send({ op: "revoke", handle: "mila" });
    const before = asked().length;
    expect(await refused()).toEqual([words("de")("revoke.limit", { contact: line })]);
    expect(asked()).toHaveLength(before);
  });

  it("never holds back or counts what may fit a booking surely: a personal link, a booking number however it is typed", async () => {
    for (let sent = 0; sent < 2 * ROUTE_LIMITS.revoke.max; sent += 1) {
      expect(said(expectKind(await send({ op: "revoke", token: TOKEN }), "revoke")).name).toBe("Vera Beispiel");
      expectKind(await send({ ...FORM, contract: "Buchung ly 7k3-m9q, danke" }), "revoked");
    }
    // The forms with neither still have their whole share, and once it is used up the others go on.
    for (let sent = 0; sent < ROUTE_LIMITS.revoke.max; sent += 1) expectKind(await send(FORM), "revoked");
    expect(expectKind(await send(FORM), "revoke").messages).toHaveLength(1);
    for (const fields of [{ token: TOKEN }, { contract: "LY-7K3M9Q" }, { contract: "رقم الحجز LY ٧K٣M٩Q" }]) expectKind(await send({ ...FORM, ...fields }), "revoked");
  });
});

describe("'Dein Termin' while its contract may be withdrawn from", () => {
  const booking = async (over: Record<string, unknown> = {}, lang: Lang = "de") => {
    db.rpcs.set("booking_for_manage", () => ({ data: row(over), error: null }));
    return expectKind(await send({ op: "open", token: TOKEN }, lang), "booking");
  };
  const ops = (screen: Screen<"booking">) => screen.acts.map((act) => act.op);
  const DAY = "Montag, 18. Januar 2027";
  const name = apart("Studio Mila");

  it("offers it after cancelling, with a sentence for each: its last day is the day before the time is over", async () => {
    const t = words("de");
    const screen = await booking();
    expect(ops(screen)).toEqual(["move", "cancel", "revoke"]);
    expect(screen.acts[2]).toMatchObject({ label: "Vertrag widerrufen", variant: "secondary" });
    expect(screen.lines.slice(-2)).toEqual([t("manage.revokeMeans", { date: DAY, name }), t("manage.cancelMeans", { name })]);
    expect((await booking({}, "ar")).acts[2]?.label).toBe(`الانسحاب من العقد (${apart("Vertrag widerrufen")})`);
  });

  it("still offers it after the cut-off, once it has begun, after a cancellation, and for a request without a day", async () => {
    const t = words("de");
    const closed = await booking({ cancel_until: "2027-01-04T09:00:00+00:00" });
    expect(ops(closed)).toEqual(["revoke"]);
    expect(closed.lines).toEqual([t("manage.revokeMeans", { date: DAY, name })]);
    expect(closed.closed).not.toBeNull();
    const begun = await booking({ starts_at: "2027-01-05T09:00:00+00:00", ends_at: "2027-01-05T10:00:00+00:00", cancel_until: "2027-01-04T09:00:00+00:00" });
    expect(begun.lines).toEqual([t("manage.revokeMeansLate", { date: DAY, name })]);
    expect(ops(await booking({ status: "cancelled_visitor" }))).toEqual(["revoke"]);
    const request = await booking({ status: "requested", agreement: { ...AGREED, contract_at: null, withdraw_until: null } });
    expect(ops(request)).toEqual(["move", "cancel", "revoke"]);
    expect(request.acts[1]?.label).toBe(t("manage.withdraw"));
    expect(request.lines.at(-1)).toBe(t("manage.revokeMeansOpen"));
  });

  it("does not for a free booking, a service without the right, a time that is over, or a request that ended", async () => {
    for (const over of [
      { agreement: null },
      { agreement: { ...AGREED, withdrawal: "leisure" } },
      { agreement: { ...AGREED, withdraw_until: "2027-01-05T09:30:00+00:00" } },
      { status: "declined", agreement: { ...AGREED, contract_at: null, withdraw_until: null } },
    ]) {
      const screen = await booking(over);
      expect(ops(screen)).not.toContain("revoke");
      expect(screen.lines.join(" ")).not.toContain("Widerruf");
    }
  });

  it("says when a withdrawal came in; what still stands can be moved or cancelled, and withdrawn from while it lies ahead", async () => {
    const agreement = { ...AGREED, withdrawn_at: "2027-01-05T08:15:00+00:00" };
    const gone = await booking({ status: "cancelled_visitor", agreement });
    expect(gone.lines[0]).toBe(words("de")("manage.revokedAt", { time: "Dienstag, 5. Januar 2027, 09:15" }));
    expect(gone.acts).toEqual([]);
    expect(gone.bookNew).not.toBeNull();
    expect(gone.forget).not.toBeNull();
    const stands = await booking({ agreement });
    expect(ops(stands)).toEqual(["move", "cancel", "revoke"]);
    expect(stands.lines[0]).toContain("Widerruf eingegangen am");
    const begun = await booking({ agreement, starts_at: "2027-01-05T09:00:00+00:00", ends_at: "2027-01-05T10:00:00+00:00", cancel_until: "2027-01-04T09:00:00+00:00" });
    expect(ops(begun)).toEqual([]);
  });

  it("names it on the cancel screen of a confirmed booking, and the proof that is kept when the details are deleted", async () => {
    const t = words("de");
    const cancel = expectKind(await send({ op: "cancel", token: TOKEN }), "cancel");
    expect(cancel.revoke).toEqual({ text: t("manage.cancelRevoke", { date: DAY, name }), act: { op: "revoke", label: "Vertrag widerrufen", variant: "secondary" } });
    const past = { starts_at: "2027-01-04T09:00:00+00:00", ends_at: "2027-01-04T10:00:00+00:00", cancel_until: "2027-01-03T09:00:00+00:00" };
    db.rpcs.set("booking_for_manage", () => ({ data: row(past), error: null }));
    expect(expectKind(await send({ op: "forget", token: TOKEN }), "forget").proof).toBe(t("manage.forgetProof"));
    db.rpcs.set("booking_for_manage", () => ({ data: row({ ...past, agreement: null }), error: null }));
    expect(expectKind(await send({ op: "forget", token: TOKEN }), "forget").proof).toBeNull();
    // Nothing came of the request: no contract to prove; a withdrawal is kept by itself (booking_purge keeps them apart).
    const asked = { ...AGREED, contract_at: null, withdraw_until: null };
    for (const [status, withdrawn_at, proof] of [["declined", null, "forgetProofRequest"], ["expired", null, "forgetProofRequest"], ["cancelled_visitor", null, "forgetProofRequest"], ["cancelled_visitor", "2027-01-05T08:15:00+00:00", "forgetProofRevoked"]] as const) {
      db.rpcs.set("booking_for_manage", () => ({ data: row({ ...past, status, agreement: { ...asked, withdrawn_at } }), error: null }));
      expect(expectKind(await send({ op: "forget", token: TOKEN }), "forget").proof, `${status} ${String(withdrawn_at)}`).toBe(t(`manage.${proof}`));
    }
    db.rpcs.set("booking_for_manage", () => ({ data: row({ agreement: null }), error: null }));
    expect(expectKind(await send({ op: "cancel", token: TOKEN }), "cancel").revoke).toBeNull();
  });
});

describe("the form as it is drawn", () => {
  const GLYPHS = { calendar: null, ics: null, mail: null, phone: null, previous: null, next: null, check: null, info: null, warning: null, success: null, error: null };
  const draw = (screen: ManageScreen) => renderToStaticMarkup(createElement(ManageView, { screen, glyphs: GLYPHS }));

  it("has one button, the browser's help for the name and the address, and nothing else to answer", async () => {
    const html = draw(expectKind(await revokeScreen("de", "mila"), "revoke"));
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toMatch(/<button type="submit" value="revokeYes"[^>]* name="op">Widerruf bestätigen<\/button>/);
    expect(html).toMatch(/<input type="text" id="field-name" autoComplete="name"[^>]*maxLength="120"/);
    expect(html).toMatch(/<input type="email" id="field-email" autoComplete="email" dir="ltr"/);
    expect(html.match(/<(input type="(text|email)"|textarea)/g)).toHaveLength(3);
    expect(html).not.toContain('name="token"');
    expect(html).not.toContain('role="alert"');
  });

  it("leads from the summary of a refused form to each field, which says what is wrong beside it", async () => {
    const html = draw(expectKind(await send({ op: "revokeYes", handle: "mila" }), "revoke"));
    for (const field of ["name", "contract", "email"]) {
      expect(html).toContain(`href="#field-${field}"`);
      expect(html).toMatch(new RegExp(`id="field-${field}"[^>]*aria-invalid="true"[^>]*aria-describedby="field-${field}-message"`));
    }
    expect(html.indexOf('id="manage-errors"')).toBeLessThan(html.indexOf('id="field-name"'));
  });

  it("says on every screen that a form got no answer, with what was typed and chosen", async () => {
    const form = (fields: Record<string, string>) => {
      const data = new FormData();
      for (const [name, value] of Object.entries(fields)) data.set(name, value);
      return data;
    };
    const lost = (screen: ManageScreen, fields: Record<string, string>) => draw(unsent(screen, form(fields), { failed: "FAILED", unsure: "UNSURE" }));
    const cancel = lost(expectKind(await send({ op: "cancel", token: TOKEN }), "cancel"), { op: "cancelYes", reason: "Bin krank" });
    expect(cancel).toContain("UNSURE");
    expect(cancel).toMatch(/<textarea[^>]*name="reason"[^>]*>Bin krank<\/textarea>/);
    db.rpcs.set("booking_for_manage", () => ({ data: row({ starts_at: "2027-01-04T09:00:00+00:00", ends_at: "2027-01-04T10:00:00+00:00", cancel_until: "2027-01-03T09:00:00+00:00" }), error: null }));
    expect(lost(expectKind(await send({ op: "forget", token: TOKEN }), "forget"), { op: "forgetYes" })).toContain("UNSURE");
    const start = "2027-01-13T09:00:00Z";
    const move = {
      kind: "move", auth: { token: TOKEN }, creator: { title: "", initials: "", avatar: null, accent: "" }, messages: [], title: "", pinned: "", nearest: null, heading: "", previous: null, next: null, days: [],
      times: { legend: "", note: "", periods: [{ label: "", slots: [{ value: start, label: "10:00" }, { value: "2027-01-13T10:00:00Z", label: "11:00" }] }] },
      empty: null, picked: "", key: KEY, day: "2027-01-13", acts: [],
    } satisfies ManageScreen;
    expect(draw(move)).not.toContain('checked=""');
    const moved = lost(move, { op: "moveTo", startsAt: start });
    expect(moved.match(/checked=""/g)).toHaveLength(1);
    expect(moved).toMatch(new RegExp(`checked="" value="${start}"|value="${start}"[^>]* checked=""`));
  });

  it("offers the link once more in the message itself, never as the button the form's Enter key presses", async () => {
    const screen = unsent(expectKind(await revokeScreen("de", "mila"), "revoke"), new FormData(), { failed: "FAILED", unsure: "UNSURE" });
    const shown = { ...expectKind(screen, "revoke"), retry: { label: de.booking.manage.again, shown: true } };
    expect(draw(shown)).not.toContain(de.booking.manage.again);
    const html = renderToStaticMarkup(createElement(ManageView, { screen: shown, glyphs: GLYPHS, again: () => undefined }));
    expect(html).toMatch(new RegExp(`<button type="button"[^>]*>${de.booking.manage.again}</button>`));
    expect(html.match(/<button type="submit"/g)).toHaveLength(1);
  });
});
