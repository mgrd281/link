import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ open: true, sent: true, built: [] as { to: string; replyTo?: string; text: string; subject: string }[] }));
vi.mock("@/features/contact/open", () => ({ contactFormOpen: () => state.open }));
vi.mock("@/features/admin/mail", () => ({
  deliver: async (message: () => Promise<{ to: string; text: string; subject: string }>) => {
    state.built.push(await message());
    return state.sent;
  },
}));

const { POST } = await import("./route");
const good = { name: "Mila", email: "mila@example.com", message: "Eine Frage zu meinem Konto.", more: "", locale: "de" };
const send = async (body: unknown, from: string, headers: Record<string, string> = {}) => {
  const response = await POST(
    new Request("http://localhost/api/contact", {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", "x-forwarded-for": from, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown>, headers: response.headers };
};

beforeEach(() => {
  state.open = true;
  state.sent = true;
  state.built = [];
});

describe("POST /api/contact", () => {
  it("sends one e-mail to Linkyo with the sender to reply to, and answers 201 uncached", async () => {
    const sent = await send({ ...good, name: "Mila\r\nBcc: x@y.de", message: "Zeile eins\r\nZeile zwei" }, "203.0.113.1");
    expect([sent.status, sent.body, sent.headers.get("cache-control")]).toEqual([201, { ok: true }, "no-store"]);
    expect(state.built).toHaveLength(1);
    expect(state.built[0]?.replyTo).toBe("mila@example.com");
    expect(state.built[0]?.text).toContain("Name: Mila Bcc: x@y.de");
    expect(state.built[0]?.text).toContain("Zeile eins\nZeile zwei");
  });

  it("drops what no one can read and a transport may refuse, in the name and the message", async () => {
    expect((await send({ ...good, name: "\u202eMila", message: "Zeile\u0000 eins\tmit Tab\nZeile zwei" }, "203.0.113.5")).status).toBe(201);
    expect(state.built[0]?.text).toContain("Name: Mila");
    expect(state.built[0]?.text).toContain("Zeile eins\tmit Tab\nZeile zwei");
  });

  it("does not count what another site sends, so it cannot use up a visitor's messages", async () => {
    for (let n = 0; n < 9; n++) expect((await send(good, "203.0.113.6", { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await send({ ...good, email: "sechs@example.com" }, "203.0.113.6")).status).toBe(201);
  });

  it("is shut while the form is (409), and never says it sent what did not go out (502)", async () => {
    state.open = false;
    expect((await send(good, "203.0.113.2")).status).toBe(409);
    expect(state.built).toHaveLength(0);
    state.open = true;
    state.sent = false;
    expect((await send({ ...good, email: "zwei@example.com" }, "203.0.113.2")).status).toBe(502);
  });

  it("names the fields to correct, refuses a foreign page, a filled hidden field, a large body and unknown keys", async () => {
    expect((await send({ ...good, email: "mila", message: "kurz" }, "203.0.113.3")).body).toEqual({ ok: false, error: "invalid", fields: ["email", "message"] });
    expect((await send(good, "203.0.113.3", { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await send({ ...good, more: "https://spam.example" }, "203.0.113.3")).status).toBe(403);
    expect((await send(JSON.stringify({ ...good, message: "x".repeat(40_000) }), "203.0.113.3")).status).toBe(413);
    expect((await send({ ...good, extra: 1 }, "203.0.113.3")).status).toBe(400);
    expect(state.built).toHaveLength(0);
  });

  it("stops the 6th of one address and the 4th of one e-mail address in an hour with Retry-After", async () => {
    const statuses: number[] = [];
    for (let n = 0; n < 6; n++) statuses.push((await send({ ...good, email: `a${String(n)}@example.com` }, "203.0.113.4")).status);
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
    for (let n = 0; n < 3; n++) expect((await send({ ...good, email: "Vier@example.com" }, `203.0.113.${String(20 + n)}`)).status).toBe(201);
    const refused = await send({ ...good, email: "vier@example.com" }, "203.0.113.30");
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("stops at 100 messages a day from everybody together, sends nothing more and says so once per message in the log", async () => {
    // A server of its own: the messages of the cases above are not in its count.
    vi.resetModules();
    const { POST: fresh } = await import("./route");
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const message = (n: number) =>
      fresh(
        new Request("http://localhost/api/contact", {
          method: "POST",
          headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", "x-forwarded-for": `198.51.100.${String(n)}` },
          body: JSON.stringify({ ...good, email: `tag${String(n)}@example.com` }),
        }),
      );
    for (let n = 1; n <= 100; n += 1) expect((await message(n)).status, String(n)).toBe(201);
    expect([state.built.length, warned.mock.calls.length]).toEqual([100, 0]);
    const refused = await message(101);
    expect([refused.status, await refused.json()]).toEqual([429, { ok: false, error: "tooManyRequests" }]);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(86_000);
    expect(state.built).toHaveLength(100);
    expect(warned.mock.calls).toEqual([["contact form: the day's messages are used up"]]);
    warned.mockRestore();
  });
});
