import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

import { literal, session } from "./db";
import {
  bookingByReference,
  bookingRequest,
  bookingSecretKnown,
  bookingsOn,
  hourIn,
  manageCodeFor,
  nextAddress,
  ownPage,
  removeBookingAccount,
  seedBookingAccount,
} from "./bookings";
import { expect, realEnabled, test } from "./real";

/**
 * No visitor's e-mail address, name, token or code reaches the server's logs (ADR 0110 §17, plan phase B3). A server
 * of its own (the same build, `next start` on its own port) runs with its output captured, takes every visitor route
 * with values only this test knows, the refusals included (a taken time, a reused key, a wrong token and code, an
 * invalid body), and afterwards its whole output holds none of them.
 *
 * The capture provably holds what the server logs while it answers, not only its start-up lines: a CSP report from the
 * flow's page, whose addresses carry a token, an address and a code in their query, is logged as one `csp-report` line,
 * which must be there, with the page's path only.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
test.skip(!bookingSecretKnown, "Needs BOOKING_TOKEN_SECRET in this run's environment (the server's).");
test.describe.configure({ mode: "serial" });

const PORT = Number(process.env.BOOKINGS_LOG_PORT ?? "3101");
const BASE = `http://localhost:${String(PORT)}`;

let server: ChildProcess | undefined;
let output = "";

test.beforeAll(async () => {
  test.setTimeout(120_000);
  server = spawn(process.execPath, [join(process.cwd(), "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(PORT)], {
    cwd: process.cwd(),
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout?.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
  server.stderr?.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
  const until = Date.now() + 90_000;
  while (Date.now() < until) {
    if (server.exitCode !== null) break;
    const ready = await fetch(`${BASE}/en`).then(
      (response) => response.ok,
      () => false,
    );
    if (ready) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`the log server on port ${String(PORT)} did not start:\n${output}`);
});

test.afterAll(async () => {
  const running = server;
  if (running?.exitCode !== null) return;
  const exited = new Promise<boolean>((resolve) => running.once("exit", () => resolve(true)));
  running.kill("SIGTERM");
  const stopped = await Promise.race([exited, new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 10_000))]);
  if (!stopped) running.kill("SIGKILL");
});

test("no e-mail address, name, token or code of a visitor reaches the server's logs @real", async ({ request }) => {
  test.setTimeout(120_000);
  const account = await seedBookingAccount({ prefix: "bk-logs" });
  const tag = randomUUID().slice(0, 8);
  /** Everything a log line must never hold. */
  const secret: string[] = [];
  const keep = (...values: (string | undefined)[]) => {
    for (const value of values) if (value) secret.push(value);
  };
  const post = (path: string, data: unknown, ip = nextAddress()) => request.post(`${BASE}${path}`, { headers: ownPage(BASE, ip), data });
  try {
    // A booking, as a person makes it.
    const first = bookingRequest(account, { name: `Lotte Protokoll ${tag}`, email: `lotte-${tag}@example.org`, phone: "+49 170 5550123", note: `Bitte klingeln ${tag}` });
    keep(String(first.name), String(first.email), "+49 170 5550123", `Bitte klingeln ${tag}`, account.email);
    const created = await post(`/api/bookings/${account.username}`, first);
    expect(created.status()).toBe(201);
    const answer = (await created.json()) as { booking: { reference: string }; manageToken: string; receipt: string };
    const token = answer.manageToken;
    keep(token, token.split(".")[1], answer.receipt);
    const { id } = await bookingByReference(answer.booking.reference);
    const code = manageCodeFor(id);
    keep(code);

    // Its refusals: the same time again (taken), the same key with another request (key_reuse), an invalid address.
    expect((await post(`/api/bookings/${account.username}`, { ...bookingRequest(account), startsAt: first.startsAt, name: `Paul Zweiter ${tag}` })).status()).toBe(409);
    expect((await post(`/api/bookings/${account.username}`, { ...first, name: `Ida Anders ${tag}` })).status()).toBe(422);
    expect((await post(`/api/bookings/${account.username}`, { ...bookingRequest(account), email: `kaputt-${tag}@` })).status()).toBe(400);
    keep(`Paul Zweiter ${tag}`, `Ida Anders ${tag}`, `kaputt-${tag}@`);

    // The success view, the link again, the manage page by token and by code, a move.
    expect((await post(`/api/bookings/${account.username}/status`, { key: first.idempotencyKey })).status()).toBe(200);
    expect((await post(`/api/bookings/${account.username}/link`, { email: first.email })).status()).toBe(200);
    expect((await post("/api/bookings/manage", { token, action: "view" })).status()).toBe(200);
    expect((await post("/api/bookings/manage", { reference: answer.booking.reference, code, action: "view" })).status()).toBe(200);
    const wrongCode = code.startsWith("Z") ? `Y${code.slice(1)}` : `Z${code.slice(1)}`;
    keep(wrongCode);
    expect((await post("/api/bookings/manage", { reference: answer.booking.reference, code: wrongCode, action: "view" })).status()).toBe(404);
    const forged = `${token.slice(0, 23)}${"A".repeat(43)}`;
    keep(forged.slice(23));
    expect((await post("/api/bookings/manage", { token: forged, action: "view" })).status()).toBe(404);
    const moved = await post("/api/bookings/manage", { token, action: "reschedule", startsAt: hourIn(5, 15), idempotencyKey: randomUUID() });
    expect(moved.status()).toBe(200);
    // The invite as a file.
    expect((await post("/api/bookings/ics", { token })).status()).toBe(200);
    // A report of the flow's page whose addresses carry the visitor's values: the log keeps the path only.
    const report = await request.post(`${BASE}/api/csp-report`, {
      headers: { "content-type": "application/csp-report" },
      data: JSON.stringify({
        "csp-report": {
          "document-uri": `${BASE}/${account.username}/termin?token=${token}&email=${String(first.email)}#${code}`,
          "blocked-uri": `https://elsewhere.example/x.js?code=${code}&name=${encodeURIComponent(String(first.name))}`,
          "effective-directive": "script-src-elem",
        },
      }),
    });
    expect(report.status()).toBe(204);

    // The correction to another address: a new token, the old one dead.
    const corrected = await post(`/api/bookings/${account.username}/email`, { token, email: `lotte-neu-${tag}@example.org` });
    expect(corrected.status()).toBe(200);
    const fresh = ((await corrected.json()) as { manageToken: string }).manageToken;
    keep(`lotte-neu-${tag}@example.org`, fresh, fresh.split(".")[1]);
    expect((await post("/api/bookings/manage", { token: fresh, action: "cancel", reason: `Krank ${tag}`, idempotencyKey: randomUUID() })).status()).toBe(200);
    keep(`Krank ${tag}`);

    // A hurried form: a held time and its code, a wrong one first.
    const { formStart: _hurried, ...hurried } = bookingRequest(account, { name: `Max Eilig ${tag}`, email: `max-${tag}@example.org`, startsAt: hourIn(6, 12) });
    keep(`Max Eilig ${tag}`, `max-${tag}@example.org`);
    const held = await post(`/api/bookings/${account.username}`, hurried);
    expect(held.status()).toBe(201);
    const hold = (await held.json()) as { booking: { reference: string; status: string }; manageToken: string };
    expect(hold.booking.status).toBe("pending_code");
    keep(hold.manageToken, hold.manageToken.split(".")[1]);
    const holdId = (await bookingByReference(hold.booking.reference)).id;
    const fixed = await session(`update public.bookings set hold_code_hash = public.booking_code_hash(${literal(holdId)}, '482913') where id = ${literal(holdId)};`);
    expect(fixed.code, fixed.messages).toBe(0);
    keep("482913", "731846");
    expect((await post(`/api/bookings/${account.username}/code`, { token: hold.manageToken, action: "confirm", code: "731846" })).status()).toBe(200);
    expect((await post(`/api/bookings/${account.username}/code`, { token: hold.manageToken, action: "confirm", code: "482913" })).status()).toBe(200);

    // The flow's address and the creator page.
    expect((await request.get(`${BASE}/${account.username}/termin`)).status()).toBe(200);
    expect((await request.get(`${BASE}/${account.username}`)).status()).toBe(200);
  } finally {
    await removeBookingAccount(account);
  }

  // Let the server write what it still holds, then read everything it wrote.
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  const lines = output.split("\n").filter((line) => line.trim() !== "");
  console.warn(`[bookings] the log server wrote ${String(lines.length)} lines; ${String(secret.length)} values looked for:\n${lines.map((line) => `[bookings]   ${line}`).join("\n")}`);
  expect(output, "the server started (the capture works)").toMatch(/Ready in/);
  expect(output, "a line written while a route answered is in the capture").toContain(`csp-report script-src-elem blocked=https://elsewhere.example/x.js page=${BASE}/${account.username}/termin`);
  for (const value of secret) expect(output.includes(value), `a visitor's value in the server's log: ${value.slice(0, 4)}…`).toBe(false);
});
