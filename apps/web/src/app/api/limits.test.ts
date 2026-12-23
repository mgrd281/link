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
 * The tour-date routes (ADR 0104) count per signed-in account too; their sign-in is stubbed (the
 * bearer token is the account id) and the provider is off, so they never call Ticketmaster.
 */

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
      signInWithOtp: () => Promise.resolve({ error: null }),
      signInWithPassword: () => Promise.resolve({ data: { user: null, session: null }, error: { status: 400, message: "Invalid login credentials" } }),
      verifyOtp: () => Promise.resolve({ data: { user: null, session: null }, error: { status: 400, message: "Token has expired or is invalid" } }),
    },
  }),
  serviceSupabase: () => ({ rpc: () => Promise.resolve({ data: 0, error: null }) }),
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
  recordSignIn: () => Promise.resolve(),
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
const bookingCreate = await import("./bookings/[username]/route");
const bookingSlots = await import("./bookings/[username]/slots/route");
const bookingStatus = await import("./bookings/[username]/status/route");
const bookingCode = await import("./bookings/[username]/code/route");
const bookingLink = await import("./bookings/[username]/link/route");
const bookingEmail = await import("./bookings/[username]/email/route");
const bookingManage = await import("./bookings/manage/route");
const bookingIcs = await import("./bookings/ics/route");
const bookingFeed = await import("./booking-feed/[token]/route");

const post = (path: string, body: unknown, from: string | null) =>
  new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(from === null ? {} : { "x-forwarded-for": from }) },
    body: JSON.stringify(body),
  });

/** A signed-in request of `account` to a tour-date route. */
const signedIn = (method: "GET" | "POST", path: string, account: string, from: string | null) =>
  new Request(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json", authorization: `Bearer ${account}`, ...(from === null ? {} : { "x-forwarded-for": from }) },
    ...(method === "POST" ? { body: JSON.stringify({ provider: "ticketmaster", id: "K8vZ9Tf0001" }) } : {}),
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
    name: "/api/auth/code (per e-mail address)",
    max: 10,
    window: 900,
    // A new client address each time, so only the e-mail limit is reached.
    send: (from, n) => authCode.POST(post("/api/auth/code", { email: "Mira@Example.com ", locale: "de" }, from === null ? null : `${from}-${String(n)}`)),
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
    name: "/api/auth/verify (per e-mail address)",
    max: 10,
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
    name: "/api/auth/password (per e-mail address)",
    max: 10,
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
