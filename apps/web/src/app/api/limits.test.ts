import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Auth from "@/features/account/server/auth";
import type * as Mail from "@/features/admin/mail";
import type * as Flags from "@/lib/flags";

/**
 * The in-route limits (lib/rate-limit.ts, ADR 0090-csp-and-limits): each public route that costs
 * something (a fetch to another host, a platform request, a code guess, an e-mail) answers 429 with
 * `Retry-After` once an address used its share, while another address and the machine itself (local
 * development, the e2e run) go on. The routes' own work is stubbed: only the limits are under test.
 * Six routes count for the whole site as well (lib/server/shared-limit.ts, programme H2.7): their
 * table is the stand-in below, on only in the tests that give the server its key.
 * The tour-date routes (ADR 0104), the smart music link (ADR 0123) and the page's refresh count per signed-in account
 * too; their sign-in is stubbed (the bearer token is the account id) and the provider is off (or the link refused before
 * any store is asked), so they never call Ticketmaster or a music store.
 */

interface Take {
  limit_name: string;
  limit_key: string;
  max_count: number;
  window_seconds: number;
}
interface AuthRefusal {
  status: number;
  code: string;
  message: string;
}
/**
 * What the stand-ins below were asked: the e-mails with a code that went out, what Supabase Auth says instead of sending
 * one, the failed sign-ins in the log (which knows accounts only), and the table of the limits with what it was asked.
 */
interface AuthState {
  codes: string[];
  refusal: (email: string, signUp: boolean) => AuthRefusal | null;
  accounts: Set<string>;
  failures: Map<string, number>;
  asked: Take[];
  counts: Map<string, { count: number; endsAt: number }>;
}
const state = vi.hoisted((): AuthState => ({ codes: [], refusal: () => null, accounts: new Set(), failures: new Map(), asked: [], counts: new Map() }));
/** `rate_limit_take` as the migration has it (supabase/tests/rate_limits.test.sql). */
function rateLimitTake(args: Take) {
  state.asked.push(args);
  const id = `${args.limit_name} ${args.limit_key}`;
  const known = state.counts.get(id);
  const row = known && known.endsAt > Date.now() ? known : { count: 0, endsAt: Date.now() + args.window_seconds * 1000 };
  state.counts.set(id, row);
  if (row.count >= args.max_count) return { ok: false, retryAfter: Math.ceil((row.endsAt - Date.now()) / 1000) };
  row.count += 1;
  return { ok: true, retryAfter: 0 };
}

vi.mock("@/features/ai/server/safe-fetch", () => ({ safeFetch: () => Promise.resolve({ ok: false, reason: "failed" }) }));
vi.mock("@/lib/link-metadata", () => ({
  LinkMetadataUnavailable: class extends Error {},
  LinkMetadataUnsupported: class extends Error {},
  lookupLinkMetadata: () => Promise.resolve({ title: "A song" }),
}));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
// The contact form is open and its e-mails go out (ADR 0131).
vi.mock("@/features/contact/open", () => ({ contactFormOpen: () => true }));
vi.mock("@/features/admin/mail", async (importOriginal) => ({ ...(await importOriginal<typeof Mail>()), deliver: () => Promise.resolve(true) }));
// The booking routes (ADR 0110 §10) exist only with the flag; their database is the stub below (it has no tables, so
// their work fails after the brake has counted: a 502, never a 429 of their own).
vi.mock("@/lib/flags", async (importOriginal) => ({ ...(await importOriginal<typeof Flags>()), bookingsEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({
  anonServerSupabase: () => ({
    // /api/username gives a silent database up (`abortSignal`); this one answers at once.
    rpc: () => ({ abortSignal: () => Promise.resolve({ data: "ok", error: null }) }),
    auth: {
      signInWithOtp: ({ email, options }: { email: string; options: { shouldCreateUser: boolean } }) => {
        const error = state.refusal(email, options.shouldCreateUser);
        if (!error) state.codes.push(email);
        return Promise.resolve({ error });
      },
      signInWithPassword: () => Promise.resolve({ data: { user: null, session: null }, error: { status: 400, message: "Invalid login credentials" } }),
      verifyOtp: () => Promise.resolve({ data: { user: null, session: null }, error: { status: 400, message: "Token has expired or is invalid" } }),
    },
  }),
  serviceSupabase: () => ({
    rpc: (name: string, args: Take & { email?: string }) => {
      if (name === "rate_limit_take") return { abortSignal: () => Promise.resolve({ data: rateLimitTake(args), error: null }) };
      if (name === "recent_failures") return Promise.resolve({ data: state.failures.get(args.email ?? "") ?? 0, error: null });
      // The routes ask it for the team's prepared pages too, and give a silent database up.
      if (name === "prepared_claim") return { abortSignal: () => Promise.resolve({ data: { kind: "none" }, error: null }) };
      return Promise.resolve({ data: name === "username_status" ? "ok" : 0, error: null });
    },
  }),
}));
vi.mock("@/lib/server/user", () => ({
  requireUser: (request: Request) => {
    const account = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
    return Promise.resolve(account ? { user: { id: account, email: "mira@example.com" }, db: {} } : Response.json({ ok: false, error: "unauthorized" }, { status: 401 }));
  },
}));
vi.mock("@/features/account/server/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof Auth>()),
  isBlocked: () => Promise.resolve(false),
  // The log knows accounts only (`record_sign_in`, `recent_failures`).
  recordSignIn: (_service: unknown, { email, result }: { email: string; result: string }) => {
    if (result === "failed" && state.accounts.has(email)) state.failures.set(email, (state.failures.get(email) ?? 0) + 1);
    return Promise.resolve();
  },
}));

const importLinks = await import("./import-links/route");
const linkMetadata = await import("./link-metadata/route");
const adminVerify = await import("./admin/verify/route");
const authCode = await import("./auth/code/route");
const username = await import("./username/route");
const contact = await import("./contact/route");
const authVerify = await import("./auth/verify/route");
const authPassword = await import("./auth/password/route");
const feedLookup = await import("./event-feeds/lookup/route");
const feedConnect = await import("./event-feeds/route");
const musicLinks = await import("./music-links/route");
const accountRevalidate = await import("./account/revalidate/route");
const bookingCreate = await import("./bookings/[username]/route");
const bookingSlots = await import("./bookings/[username]/slots/route");
const bookingStatus = await import("./bookings/[username]/status/route");
const bookingCode = await import("./bookings/[username]/code/route");
const bookingLink = await import("./bookings/[username]/link/route");
const bookingEmail = await import("./bookings/[username]/email/route");
const bookingManage = await import("./bookings/manage/route");
const bookingIcs = await import("./bookings/ics/route");
const bookingFeed = await import("./booking-feed/[token]/route");

/** Supabase Auth's own wait between two e-mails to one mailbox, and its answer for an address without an account (its own words, from the local stack). */
const WAIT: AuthRefusal = { status: 429, code: "over_email_send_rate_limit", message: "For security purposes, you can only request this after 1 seconds." };
const NO_ACCOUNT: AuthRefusal = { status: 422, code: "otp_disabled", message: "Signups not allowed for otp" };

const post = (path: string, body: unknown, from: string | null) =>
  new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(from === null ? {} : { "x-forwarded-for": from }) },
    body: JSON.stringify(body),
  });

/** A signed-in request of `account` to a tour-date route. */
const signedIn = (method: "GET" | "POST", path: string, account: string, from: string | null, body: unknown = { provider: "ticketmaster", id: "K8vZ9Tf0001" }) =>
  new Request(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json", authorization: `Bearer ${account}`, ...(from === null ? {} : { "x-forwarded-for": from }) },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });

/** A POST from the booking flow's own page (the booking routes refuse every other origin first). */
const ownPage = (path: string, body: unknown, from: string | null) =>
  new Request(`http://localhost${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost",
      "sec-fetch-site": "same-origin",
      ...(from === null ? {} : { "x-forwarded-for": from }),
    },
    body: JSON.stringify(body),
  });
const mila = { params: Promise.resolve({ username: "mila" }) };
const BOOKING_KEY = "0b1e7a52-63d4-4f0e-8e0b-4d9f1d3c8a77";
const FEED_TOKEN = "a1".repeat(32);

interface Case {
  name: string;
  /** Requests an address may make in the window. */
  max: number;
  /** The window, in seconds. */
  window: number;
  send: (from: string | null, n: number) => Promise<Response>;
  /** What the route answers in a 429's body. */
  refusal: unknown;
}

const CASES: Case[] = [
  {
    name: "/api/import-links",
    max: 10,
    window: 600,
    send: (from) => importLinks.POST(post("/api/import-links", { url: "https://beacons.ai/mira" }, from)),
    refusal: { ok: false, error: "failed" },
  },
  {
    name: "/api/link-metadata",
    max: 60,
    window: 60,
    send: (from) =>
      linkMetadata.GET(new NextRequest("http://localhost/api/link-metadata?url=https%3A%2F%2Fopen.spotify.com%2Ftrack%2Fx", { headers: from === null ? {} : { "x-forwarded-for": from } })),
    refusal: {},
  },
  {
    name: "/api/admin/verify",
    max: 5,
    window: 600,
    // A body the route refuses at once (400): every try counts, so the 400 ms friction is not waited for here.
    send: (from) => adminVerify.POST(post("/api/admin/verify", {}, from)),
    refusal: { ok: false, error: "tooManyAttempts" },
  },
  {
    name: "/api/username",
    max: 60,
    window: 600,
    send: (from) => username.GET(new Request("http://localhost/api/username?name=mila", { headers: from === null ? {} : { "x-forwarded-for": from } })),
    refusal: { error: "tooManyRequests" },
  },
  {
    name: "/api/contact (per address)",
    max: 5,
    window: 3600,
    // Incomplete on purpose (400): every try counts, and none uses the day's share.
    send: (from) => contact.POST(ownPage("/api/contact", { name: "", email: "mira@example.com", message: "", more: "", locale: "de" }, from)),
    refusal: { ok: false, error: "tooManyRequests" },
  },
  {
    name: "/api/contact (per e-mail address)",
    max: 3,
    window: 3600,
    send: (from, n) =>
      contact.POST(ownPage("/api/contact", { name: "", email: "Mira@Example.com", message: "Eine Frage zu meinem Konto.", more: "", locale: "de" }, from === null ? null : `${from}-${String(n)}`)),
    refusal: { ok: false, error: "tooManyRequests" },
  },
  {
    name: "/api/auth/code (per address)",
    max: 30,
    window: 900,
    // A new e-mail address each time, so only the address limit is reached.
    send: (from, n) => authCode.POST(post("/api/auth/code", { email: `mira${String(n)}@example.com`, locale: "de" }, from)),
    refusal: { ok: false, error: "tooManyAttempts" },
  },
  {
    // Counted together, so another client is still answered for the same mailbox.
    name: "/api/auth/code (per client and e-mail)",
    max: 10,
    window: 900,
    send: (from) => authCode.POST(post("/api/auth/code", { email: "Mira@Example.com ", locale: "de" }, from)),
    refusal: { ok: false, error: "tooManyAttempts" },
  },
  {
    name: "/api/auth/verify (per address)",
    max: 40,
    window: 900,
    send: (from, n) => authVerify.POST(post("/api/auth/verify", { email: `mira${String(n)}@example.com`, code: "123456" }, from)),
    refusal: { ok: false, error: "tooManyAttempts" },
  },
  {
    // As many as the log allows an account (MAX_FAILURES), so that neither answer comes a try earlier.
    name: "/api/auth/verify (per e-mail address)",
    max: 8,
    window: 900,
    send: (from, n) => authVerify.POST(post("/api/auth/verify", { email: "mira@example.com", code: "123456" }, from === null ? null : `${from}-${String(n)}`)),
    refusal: { ok: false, error: "tooManyAttempts" },
  },
  {
    name: "/api/auth/password (per address)",
    max: 40,
    window: 900,
    send: (from, n) => authPassword.POST(post("/api/auth/password", { email: `mira${String(n)}@example.com`, password: "not-it" }, from)),
    refusal: { ok: false, error: "tooManyAttempts" },
  },
  {
    // As many as the log allows an account (MAX_FAILURES), so that neither answer comes a try earlier.
    name: "/api/auth/password (per e-mail address)",
    max: 8,
    window: 900,
    send: (from, n) => authPassword.POST(post("/api/auth/password", { email: "mira@example.com", password: "not-it" }, from === null ? null : `${from}-${String(n)}`)),
    refusal: { ok: false, error: "tooManyAttempts" },
  },
  {
    name: "/api/event-feeds/lookup (per address)",
    max: 60,
    window: 600,
    // A new account each time, so only the address limit is reached.
    send: (from, n) => feedLookup.GET(signedIn("GET", "/api/event-feeds/lookup?q=Nachtfalter", `lookup-${String(n)}`, from)),
    refusal: { ok: false, error: "rateLimited" },
  },
  {
    name: "/api/event-feeds/lookup (per account)",
    max: 30,
    window: 600,
    // A new client address each time, so only the account limit is reached.
    send: (from, n) => feedLookup.GET(signedIn("GET", "/api/event-feeds/lookup?q=Nachtfalter", "lookup-account", from === null ? null : `${from}-${String(n)}`)),
    refusal: { ok: false, error: "rateLimited" },
  },
  {
    name: "/api/music-links (per address)",
    max: 40,
    window: 600,
    // A short link: the route counts, then refuses it (400) without asking any store.
    send: (from, n) => musicLinks.POST(signedIn("POST", "/api/music-links", `music-${String(n)}`, from, { url: "https://spotify.link/x" })),
    refusal: { ok: false, error: "rateLimited" },
  },
  {
    name: "/api/music-links (per account)",
    max: 20,
    window: 600,
    send: (from, n) => musicLinks.POST(signedIn("POST", "/api/music-links", "music-account", from === null ? null : `${from}-${String(n)}`, { url: "https://spotify.link/x" })),
    refusal: { ok: false, error: "rateLimited" },
  },
  {
    name: "/api/event-feeds connect (per address)",
    max: 30,
    window: 3600,
    send: (from, n) => feedConnect.POST(signedIn("POST", "/api/event-feeds", `connect-${String(n)}`, from)),
    refusal: { ok: false, error: "rateLimited" },
  },
  {
    name: "/api/event-feeds connect (per account)",
    max: 10,
    window: 3600,
    send: (from, n) => feedConnect.POST(signedIn("POST", "/api/event-feeds", "connect-account", from === null ? null : `${from}-${String(n)}`)),
    refusal: { ok: false, error: "rateLimited" },
  },
  {
    name: "/api/account/revalidate (per address)",
    max: 180,
    window: 60,
    send: (from, n) => accountRevalidate.POST(signedIn("POST", "/api/account/revalidate", `revalidate-${String(n)}`, from)),
    refusal: { ok: false, error: "tooManyRequests" },
  },
  {
    name: "/api/account/revalidate (per account)",
    max: 30,
    window: 60,
    send: (from, n) => accountRevalidate.POST(signedIn("POST", "/api/account/revalidate", "revalidate-account", from === null ? null : `${from}-${String(n)}`)),
    refusal: { ok: false, error: "tooManyRequests" },
  },
  // Bookings (ADR 0110 §10): the burst brakes per address and instance; the real limits are the database's.
  {
    name: "/api/bookings/<username> (a booking)",
    max: 10,
    window: 600,
    send: (from) =>
      bookingCreate.POST(
        ownPage("/api/bookings/mila", { optionId: BOOKING_KEY, startsAt: "2027-03-02T09:00:00Z", name: "Mira", email: "mira@example.com", idempotencyKey: BOOKING_KEY }, from),
        mila,
      ),
    refusal: { ok: false, error: "rateLimited" },
  },
  {
    name: "/api/bookings/<username>/slots",
    max: 20,
    window: 60,
    send: (from) =>
      bookingSlots.GET(new Request(`http://localhost/api/bookings/mila/slots?option=${BOOKING_KEY}&from=2027-03-01`, { headers: from === null ? {} : { "x-forwarded-for": from } }), mila),
    refusal: { ok: false, error: "rateLimited" },
  },
  {
    name: "/api/bookings/<username>/status",
    max: 60,
    window: 60,
    send: (from) => bookingStatus.POST(ownPage("/api/bookings/mila/status", { key: BOOKING_KEY }, from), mila),
    refusal: { ok: false, error: "rateLimited" },
  },
  {
    name: "/api/bookings/<username>/code",
    max: 20,
    window: 600,
    send: (from) => bookingCode.POST(ownPage("/api/bookings/mila/code", { token: "x", action: "confirm", code: "123456" }, from), mila),
    refusal: { ok: false, error: "rateLimited" },
  },
  {
    name: "/api/bookings/<username>/link",
    max: 10,
    window: 600,
    send: (from) => bookingLink.POST(ownPage("/api/bookings/mila/link", { email: "mira@example.com" }, from), mila),
    refusal: { ok: false, error: "rateLimited" },
  },
  {
    name: "/api/bookings/<username>/email (the correction)",
    max: 10,
    window: 600,
    send: (from) => bookingEmail.POST(ownPage("/api/bookings/mila/email", { token: "x", email: "mira@example.com" }, from), mila),
    refusal: { ok: false, error: "rateLimited" },
  },
  {
    name: "/api/bookings/manage",
    max: 30,
    window: 600,
    send: (from) => bookingManage.POST(ownPage("/api/bookings/manage", { token: "x", action: "view" }, from)),
    refusal: { ok: false, error: "rateLimited" },
  },
  {
    name: "/api/bookings/ics",
    max: 20,
    window: 600,
    send: (from) => bookingIcs.POST(ownPage("/api/bookings/ics", { token: "x" }, from)),
    refusal: { ok: false, error: "rateLimited" },
  },
  {
    name: "/api/booking-feed/<token>",
    max: 30,
    window: 60,
    // A well-formed token the stubbed database does not know: 404 after the brake has counted.
    send: (from) =>
      bookingFeed.GET(new Request(`http://localhost/api/booking-feed/${FEED_TOKEN}`, { headers: from === null ? {} : { "x-forwarded-for": from } }), { params: Promise.resolve({ token: FEED_TOKEN }) }),
    refusal: { ok: false, error: "rateLimited" },
  },
];

/** A limit per e-mail address or per account holds for every client, wherever the request comes from. */
const perValue = (name: string) => name.includes("e-mail address") || name.includes("per account");

let run = 0;
beforeEach(() => {
  // Each test in its own hour: no window of one reaches the next.
  run += 1;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2026-11-28T00:00:00Z") + run * 3_600_000);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  state.codes = [];
  state.refusal = () => null;
  state.accounts.clear();
  state.failures.clear();
  state.asked = [];
  state.counts.clear();
  // Without the server's key only its memory counts; the tests of the whole site's limits set one.
  vi.stubEnv("SUPABASE_SECRET_KEY", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  // The tour-date routes answer 503 after counting: no key, so no provider and no request to Ticketmaster.
  vi.stubEnv("TICKETMASTER_API_KEY", "");
  // The booking routes answer 503 without their secret before the brake would count; a dummy of the right length.
  vi.stubEnv("BOOKING_TOKEN_SECRET", "limits-test-booking-secret-of-forty-bytes");
  vi.stubGlobal("fetch", () => {
    throw new Error("a limits test reached the global fetch");
  });
  return () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  };
});

/** A client address of the documentation range, one per case. */
const addressOf = (index: number) => `198.51.100.${String(index + 1)}`;

describe.each(CASES.map((item, index) => ({ ...item, index })))("$name", ({ name, max, window, send, refusal, index }) => {
  it(`answers ${String(max)} requests, then 429 with Retry-After within the window, and again once it has ended`, async () => {
    const from = addressOf(index);
    for (let n = 0; n < max; n++) expect((await send(from, n)).status, `request ${String(n + 1)}`).not.toBe(429);
    const refused = await send(from, max);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual(refusal);
    const retry = Number(refused.headers.get("retry-after"));
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(window);
    expect(refused.headers.get("cache-control")).toBe("no-store");
    // Another client is still answered (per address), or another e-mail address or account (per value).
    if (!perValue(name)) expect((await send(addressOf(index + 50), 0)).status).not.toBe(429);
    // Once the window has ended, the same client is answered again.
    vi.setSystemTime(Date.now() + window * 1000);
    expect((await send(from, max + 1)).status).not.toBe(429);
  });

  // The e-mail and account limits hold for every client: an e-mail address or an account is the same wherever it is used.
  it.skipIf(perValue(name))("never limits the machine itself (no address, or loopback: local development and the e2e run)", async () => {
    for (let n = 0; n < max + 2; n++) expect((await send(null, n)).status).not.toBe(429);
    for (let n = 0; n < max + 2; n++) expect((await send("127.0.0.1", n)).status).not.toBe(429);
    for (let n = 0; n < max + 2; n++) expect((await send("::1", n)).status).not.toBe(429);
  });
});

/** The usual answer. A sign-up's has a word for its form as well (server/held-name.ts), always there and never the same twice. */
const usual = (signUp: boolean) => ({ ok: true, pending: "code", ...(signUp ? { held: expect.stringMatching(/^[A-Za-z0-9_-]{64}$/) as string } : {}) });

describe("a stranger who types somebody else's e-mail address (programme H2.7)", () => {
  const code = (email: string, from: string, more: object = {}) => authCode.POST(post("/api/auth/code", { email, locale: "de", ...more }, from));

  it("cannot stop their code: after ten requests from one address, the owner of the mailbox still gets one", async () => {
    const email = "victim-one@example.com";
    for (let n = 0; n < 10; n += 1) expect((await code(email, "192.0.2.1")).status).toBe(200);
    expect((await code(email, "192.0.2.1")).status).toBe(429);
    expect((await code(email, "192.0.2.2")).status).toBe(200);
    expect(state.codes).toHaveLength(11);
  });

  it.each([
    ["sign-ins", () => ({})],
    ["sign-ups", () => ({ signUp: { username: "victimtwo" } })],
    // One mailbox, one count: a sign-up for an account sends it a code as well.
    ["both in turn", (n: number) => (n % 2 === 0 ? {} : { signUp: { username: "victimtwo" } })],
  ])("cannot fill the mailbox either (%s): 20 e-mails in ten minutes, then the usual answer and none", async (name, more) => {
    const email = `victim-${name.replaceAll(" ", "-")}@example.com`;
    for (let n = 0; n < 25; n += 1) {
      const response = await code(email, `192.0.2.${String(n + 10)}`, more(n));
      // The last e-mail's code is still good, so nobody is told to wait, and a stranger learns nothing.
      expect([response.status, await response.json()]).toEqual([200, usual("signUp" in more(n))]);
    }
    expect(state.codes).toEqual(Array.from({ length: 20 }, () => email));
    const lines = vi.mocked(console.warn).mock.calls.map((words) => words.join(" "));
    expect(lines).toHaveLength(5);
    expect(lines.join()).not.toContain(email);
    vi.setSystemTime(Date.now() + 600_000);
    await code(email, "192.0.2.99", more(0));
    expect(state.codes).toHaveLength(21);
  });

  it("cannot use up their e-mails with requests Supabase refuses: what sent nothing is not counted, here or in the table", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_limits_test");
    const email = "victim-three@example.com";
    const mine = () => state.asked.filter((take) => take.limit_name === "auth-code-email").length;
    // Supabase waits a while between two e-mails to one mailbox: only the first of these sends one.
    state.refusal = () => (state.codes.length > 0 ? WAIT : null);
    for (let n = 0; n < 40; n += 1) expect((await code(email, `192.0.2.${String((n % 4) + 10)}`)).status).toBe(200);
    expect([state.codes.length, mine()]).toEqual([1, 1]);
    // The code is used, the wait is over, and the person asks on their second device.
    state.refusal = () => null;
    expect(await (await code(email, "192.0.2.99")).json()).toEqual({ ok: true, pending: "code" });
    expect([state.codes.length, mine()]).toEqual([2, 2]);
  });

  it("cannot stop a sign-up by asking for sign-in codes, which send nothing to an address without an account", async () => {
    const email = "victim-five@example.com";
    state.refusal = (_email, signUp) => (signUp ? null : NO_ACCOUNT);
    for (let n = 0; n < 25; n += 1) await code(email, `192.0.2.${String(n + 10)}`);
    expect(state.codes).toEqual([]);
    expect((await code(email, "192.0.2.99", { signUp: { username: "victimfive" } })).status).toBe(200);
    expect(state.codes).toEqual([email]);
  });

  it("counts only what would send an e-mail: a refused sign-up leaves the mailbox its 20", async () => {
    const email = "victim-four@example.com";
    for (let n = 0; n < 25; n += 1) expect((await (await code(email, `192.0.2.${String(n + 40)}`, { signUp: { username: "x" } })).json()) as object).toMatchObject({ ok: false });
    expect((await code(email, "192.0.2.70")).status).toBe(200);
    expect(state.codes).toEqual([email]);
  });
});

describe("whether an e-mail address has an account is nobody's business", () => {
  const both = ["mira@example.com", "nobody@example.com"] as const;
  beforeEach(() => {
    state.accounts.add(both[0]);
    vi.resetModules();
  });

  it("two sign-in requests in a row: Supabase's wait between two e-mails, which only an account meets, is not told", async () => {
    const { POST } = await import("./auth/code/route");
    const answers: unknown[] = [];
    for (const [index, email] of both.entries()) {
      state.codes = [];
      state.refusal = (asked) => (state.accounts.has(asked) ? (state.codes.length > 0 ? WAIT : null) : NO_ACCOUNT);
      for (let n = 0; n < 3; n += 1) {
        const response = await POST(post("/api/auth/code", { email, locale: "de" }, `192.0.2.${String(index * 10 + n)}`));
        answers.push([response.status, await response.json()]);
      }
    }
    expect(answers).toEqual(Array.from({ length: 6 }, () => [200, { ok: true, pending: "code" }]));
  });

  it("nor by asking to sign in and then to sign up, which sends the second e-mail only without an account", async () => {
    const { POST } = await import("./auth/code/route");
    const answers: [number, { held?: string }][] = [];
    for (const [index, email] of both.entries()) {
      state.codes = [];
      state.refusal = (asked, signUp) => (state.codes.length > 0 ? WAIT : state.accounts.has(asked) || signUp ? null : NO_ACCOUNT);
      for (const [n, more] of [{}, { signUp: { username: "miranew" } }, { signUp: { username: "miranew" } }].entries()) {
        const response = await POST(post("/api/auth/code", { email, locale: "de", ...more }, `192.0.2.${String(index * 10 + n)}`));
        answers.push([response.status, (await response.json()) as { held?: string }]);
      }
      expect(state.codes).toEqual([email]);
    }
    expect(answers).toEqual([false, true, true, false, true, true].map((signUp) => [200, usual(signUp)]));
    expect(new Set(answers.flatMap(([, { held }]) => held ?? [])).size).toBe(4);
    // An ordinary wait is nothing for the log.
    expect(vi.mocked(console.error)).not.toHaveBeenCalled();
  });

  it.each<AuthRefusal>([
    { status: 429, code: "over_request_rate_limit", message: "Request rate limit reached" },
    { status: 429, code: "over_email_send_rate_limit", message: "email rate limit exceeded" },
  ])("a limit of the whole project is told, and the log has it: nobody gets an e-mail ($code: $message)", async (refusal) => {
    const { POST } = await import("./auth/code/route");
    state.refusal = () => refusal;
    for (const more of [{}, { signUp: { username: "miranew" } }]) {
      expect(await (await POST(post("/api/auth/code", { email: both[0], locale: "de", ...more }, "192.0.2.30"))).json()).toEqual({ ok: false, error: "tooManyAttempts" });
    }
    expect(vi.mocked(console.error).mock.calls).toEqual([
      ["sign-in code failed", refusal.code, 429],
      ["sign-up code failed", refusal.code, 429],
    ]);
  });

  it.each([
    ["verify", { code: "123456" }, "invalidCode"],
    ["password", { password: "not-it" }, "wrongPassword"],
  ] as const)("wrong tries (%s): the ninth is refused in the same words with an account and without", async (route, typed, wrong) => {
    const { POST } = (await (route === "verify" ? import("./auth/verify/route") : import("./auth/password/route")));
    const told = async (email: string, network: number) => {
      const answers: string[] = [];
      for (let n = 0; n < 10; n += 1) {
        const response = await POST(post(`/api/auth/${route}`, { email, ...typed }, `10.1.${String(network)}.${String(n + 1)}`));
        answers.push(`${String(response.status)} ${((await response.json()) as { error: string }).error}`);
      }
      return answers;
    };
    const [account, none] = [await told(both[0], 1), await told(both[1], 2)];
    expect(state.failures.get(both[0])).toBe(8);
    expect(account).toEqual([...Array.from({ length: 8 }, () => `200 ${wrong}`), "429 tooManyAttempts", "429 tooManyAttempts"]);
    expect(none).toEqual(account);
  });

  it("the log says what went wrong and never whose address it was", async () => {
    const { POST } = await import("./auth/code/route");
    state.refusal = (email) => ({ status: 400, code: "email_address_invalid", message: `Email address "${email}" is invalid` });
    for (const more of [{}, { signUp: { username: "miranew" } }]) {
      expect(await (await POST(post("/api/auth/code", { email: "mira.private@example.com", locale: "de", ...more }, "192.0.2.31"))).json()).toEqual({ ok: false, error: "serverError" });
    }
    const lines = [...vi.mocked(console.error).mock.calls, ...vi.mocked(console.warn).mock.calls].map((words) => words.join(" "));
    expect(lines).toEqual(["sign-in code failed email_address_invalid 400", "sign-up code failed email_address_invalid 400"]);
  });
});

describe("another website cannot use up a visitor's share", () => {
  beforeEach(() => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_limits_test");
    vi.resetModules();
  });
  const visitor = "192.0.2.210";
  const ROUTES: { route: string; max: number; body: object; load: () => Promise<{ POST: (request: Request) => Promise<Response> }> }[] = [
    { route: "/api/auth/code", max: 30, body: { email: "mira@example.com", locale: "de" }, load: () => import("./auth/code/route") },
    { route: "/api/auth/verify", max: 40, body: { email: "mira@example.com", code: "123456" }, load: () => import("./auth/verify/route") },
    { route: "/api/auth/password", max: 40, body: { email: "mira@example.com", password: "not-it" }, load: () => import("./auth/password/route") },
    { route: "/api/auth/handoff", max: 60, body: {}, load: () => import("./auth/handoff/route") },
    { route: "/api/reports", max: 10, body: {}, load: () => import("./reports/route") },
  ];
  /** What a browser says about a hidden form or a request without a preflight, by its age and by the page it comes from. */
  const ELSEWHERE: Record<string, string>[] = [
    { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
    { "sec-fetch-site": "cross-site" },
    { origin: "https://www.localhost", "sec-fetch-site": "same-site" },
    { origin: "https://evil.example" },
    { origin: "null" },
  ];

  it.each(ROUTES)("$route", async ({ route, max, body, load }) => {
    const { POST } = await load();
    const send = (headers: Record<string, string>) =>
      POST(new Request(`http://localhost${route}`, { method: "POST", headers: { "content-type": "text/plain", "x-forwarded-for": visitor, ...headers }, body: JSON.stringify(body) }));
    for (let n = 0; n < max + 5; n += 1) {
      const response = await send(ELSEWHERE[n % ELSEWHERE.length] ?? {});
      expect([response.status, response.headers.get("cache-control")], JSON.stringify(ELSEWHERE[n % ELSEWHERE.length])).toEqual([403, "no-store"]);
    }
    expect([state.asked, state.codes, state.failures.size]).toEqual([[], [], 0]);
    // The visitor on our own page, in a browser of today and in one that names the page alone; and the iPhone app, which
    // sends neither header.
    for (const own of [{ origin: "http://localhost", "sec-fetch-site": "same-origin" }, { origin: "http://localhost" }, {}]) {
      expect((await send(own as Record<string, string>)).status, JSON.stringify(own)).not.toBe(403);
      expect((await send(own as Record<string, string>)).status, JSON.stringify(own)).not.toBe(429);
    }
  });
});

describe("the limits of the whole site: which counts reach the table (programme H2.7, the table of 9.1)", () => {
  beforeEach(() => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_limits_test");
  });
  const from = "192.0.2.200";
  const report = { page: "linkyo.app/mila", category: "fraud", explanation: "The ticket link sells tickets that do not exist.", name: "Kai Example", email: "Kai@Example.com", goodFaith: true, locale: "de" };
  const message = { name: "", email: "Mira@Example.com", message: "Eine Frage zu meinem Konto.", more: "", locale: "de" };
  const SITE: { route: string; load: () => Promise<{ POST: (request: Request) => Promise<Response> }>; request: () => Request; counts: [string, number, number][] }[] = [
    {
      route: "/api/auth/code",
      load: () => import("./auth/code/route"),
      request: () => post("/api/auth/code", { email: "Mira@Example.com", locale: "de" }, from),
      counts: [
        ["auth-code-address", 30, 900],
        ["auth-code-pair", 10, 900],
        ["auth-code-email", 20, 600],
      ],
    },
    // Per e-mail address in memory alone: for the whole site it would let a stranger stop somebody's sign-in.
    { route: "/api/auth/verify", load: () => import("./auth/verify/route"), request: () => post("/api/auth/verify", { email: "mira@example.com", code: "123456" }, from), counts: [["auth-verify-address", 40, 900]] },
    {
      route: "/api/auth/password",
      load: () => import("./auth/password/route"),
      request: () => post("/api/auth/password", { email: "mira@example.com", password: "not-it" }, from),
      counts: [["auth-password-address", 40, 900]],
    },
    {
      route: "/api/auth/handoff",
      load: () => import("./auth/handoff/route"),
      request: () => signedIn("POST", "/api/auth/handoff", "member-seven", from),
      counts: [["handoff-account", 10, 600]],
    },
    {
      route: "/api/reports",
      load: () => import("./reports/route"),
      request: () => post("/api/reports", report, from),
      counts: [
        ["reports", 10, 3600],
        ["reports-email", 5, 3600],
      ],
    },
    {
      route: "/api/contact",
      load: () => import("./contact/route"),
      request: () => ownPage("/api/contact", message, from),
      counts: [
        ["contact", 5, 3600],
        ["contact-email", 3, 3600],
        ["contact-day", 100, 86_400],
      ],
    },
  ];

  it.each(SITE)("$route", async ({ load, request, counts }) => {
    const { POST } = await load();
    // The hand-off's own work needs tables this stand-in has not: what it counted before stands.
    await POST(request()).catch(() => undefined);
    expect(state.asked.map((item) => [item.limit_name, item.max_count, item.window_seconds])).toEqual(counts);
    for (const { limit_key: key } of state.asked) expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(state.asked)).not.toMatch(/example\.com|192\.0\.2|member-seven/i);
  });

  it.each(SITE)("$route: a server that has counted nothing yet refuses what another one has let through, as today's 429", async ({ route, load, request, counts }) => {
    // One after the other each count is the first to be used up, whatever its number is.
    for (const [name, , window] of counts) {
      state.counts.clear();
      state.asked = [];
      vi.resetModules();
      const first = await load();
      const response = await first.POST(request()).catch(() => null);
      expect(response?.status, name).not.toBe(429);
      for (const { limit_name: asked, limit_key: key } of state.asked) if (asked === name) state.counts.set(`${asked} ${key}`, { count: 1_000, endsAt: Date.now() + window * 1000 });
      // Another server: the same code, its memory empty.
      vi.resetModules();
      const second = await load();
      const refused = await second.POST(request());
      if (name === "auth-code-email") {
        expect([refused.status, await refused.json()]).toEqual([200, { ok: true, pending: "code" }]);
        // That e-mail told this server that the share is used up: it sends no other one, and says the same.
        const before = state.codes.length;
        expect(await (await second.POST(request())).json()).toEqual({ ok: true, pending: "code" });
        expect(state.codes).toHaveLength(before);
        continue;
      }
      expect(refused.status, name).toBe(429);
      expect(await refused.json(), name).toEqual({ ok: false, error: /auth\/(?:code|verify|password)/.test(route) ? "tooManyAttempts" : "tooManyRequests" });
      expect(refused.headers.get("retry-after"), name).toBe(String(window));
      expect(refused.headers.get("cache-control"), name).toBe("no-store");
    }
  });

  it("every other route here asks nothing: a counter in the database would cost more than the request", async () => {
    const six = SITE.map((item) => item.route);
    for (const item of CASES) if (!six.some((route) => item.name.startsWith(route))) await item.send(from, 0);
    expect(state.asked).toEqual([]);
  });
});
