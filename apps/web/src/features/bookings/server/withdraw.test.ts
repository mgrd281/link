import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Db } from "@/lib/supabase/server";

import type { VisitorCall } from "./guard";

/** The server's part of "Vertrag widerrufen": what is asked of booking_withdraw, and what becomes of its answers. */
interface Answer {
  data: unknown;
  error: { code?: string; message?: string; details?: string } | null;
}
const state = vi.hoisted((): { page: unknown; sent: unknown[] } => ({ page: null, sent: [] }));
vi.mock("@/features/creator/public-page", () => ({ loadPublicPage: () => Promise.resolve(state.page) }));
vi.mock("./outbox", () => ({ sendInline: (answer: unknown) => state.sent.push(answer) }));

// The site is served from a host of its own, not from the creators' domain.
vi.mock("@/lib/site-url", () => ({ siteUrl: () => new URL("https://preview.linkyo.example") }));

const { creatorNamed, declarationErrors, handleIn, withdraw } = await import("./withdraw");
const { emailKeys } = await import("./keys");

const SECRETS = { current: "a-booking-secret-for-the-withdrawal-tests-01", previous: null };
const NOW = new Date("2027-01-05T09:30:00Z");
const LINK = { id: "7b2e4d8f-3c5e-4f90-8b1c-2d3e4f5a6b7c", version: 3 };
const TYPED = { key: "0b1e7a52-63d4-4f0e-8e0b-4d9f1d3c8a77", name: " Vera Beispiel ", contract: "LY-7K3M9Q", creator: "", handle: "mila", email: " Vera@Example.org", locale: "de" } as const;
const ANSWER = {
  id: "9d9e8f7a-1111-4222-8333-944455556666",
  receivedAt: "2027-01-05T09:30:00+00:00",
  name: "Vera Beispiel",
  contract: "LY-7K3M9Q",
  creator: null,
  email: "vera@example.org",
  mailed: true,
  state: null,
  named: true,
  contact: { name: "Mila Aurel", email: "mila@example.com", phone: null },
  claim: "aaaaaaaa-1111-4222-8333-944455556666",
  notifications: [{ id: "bbbbbbbb-1111-4222-8333-944455556666", kind: "withdrawal", recipient: "visitor" }],
};

const asked: Record<string, unknown>[] = [];
const answers: Answer[] = [];
const call = (ip = "203.0.113.7"): VisitorCall => ({
  place: { ip },
  secrets: SECRETS,
  now: NOW,
  client: {
    rpc: (name: string, args: { input: Record<string, unknown> }) => {
      expect(name).toBe("booking_withdraw");
      asked.push(args.input);
      return Promise.resolve(answers.length > 1 ? answers.shift() : answers[0]);
    },
  } as unknown as Db,
});

beforeEach(() => {
  asked.length = 0;
  answers.length = 0;
  state.sent.length = 0;
});

describe("a declaration on its way to booking_withdraw", () => {
  it("goes there trimmed, with the keys of the address and the connection, never the connection itself, and starts its e-mails", async () => {
    answers.push({ data: ANSWER, error: null });
    const outcome = await withdraw(call(), TYPED, null);
    expect(asked[0]).toEqual({
      key: TYPED.key,
      hash: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
      name: "Vera Beispiel",
      contract: "LY-7K3M9Q",
      creator: "",
      creator_handle: "",
      handle: "mila",
      email: "vera@example.org",
      locale: "de",
      manage_id: null,
      manage_version: null,
      ip_key: expect.any(String) as string,
      email_key: emailKeys(SECRETS, "any-account", "vera@example.org")?.global,
    });
    expect(JSON.stringify(asked[0])).not.toContain("203.0.113.7");
    expect(outcome).toMatchObject({ ok: true, named: true, mailed: true, state: null, receivedAt: ANSWER.receivedAt });
    // The claim and the ids of its e-mails stay on the server.
    expect(outcome).not.toHaveProperty("claim");
    expect(outcome).not.toHaveProperty("notifications");
    expect(state.sent).toEqual([ANSWER]);
  });

  it("is the same declaration when the form is sent twice, and another one with other words or by a personal link", async () => {
    answers.push({ data: ANSWER, error: null });
    await withdraw(call(), TYPED, null);
    await withdraw(call("198.51.100.4"), { ...TYPED, name: "Vera Beispiel", locale: "ar" }, null);
    await withdraw(call(), { ...TYPED, contract: "LY-7K3M9R" }, null);
    await withdraw(call(), TYPED, LINK);
    const hashes = asked.map((input) => input.hash);
    expect(hashes[1]).toBe(hashes[0]);
    expect(new Set(hashes).size).toBe(3);
    expect(asked[3]).toMatchObject({ manage_id: LINK.id, manage_version: LINK.version });
  });

  it("says whose page the typed address is on any host of ours, and passes the words on as they are", async () => {
    answers.push({ data: ANSWER, error: null });
    await withdraw(call(), { ...TYPED, creator: "https://preview.linkyo.example/u/kim?src=qr" }, null);
    await withdraw(call(), { ...TYPED, creator: "https://elsewhere.example/kim" }, null);
    expect(asked.map((input) => [input.creator, input.creator_handle])).toEqual([
      ["https://preview.linkyo.example/u/kim?src=qr", "kim"],
      ["https://elsewhere.example/kim", ""],
    ]);
  });

  it("is asked twice more when nothing was written, then given up", async () => {
    answers.push({ data: null, error: { code: "55P03", message: "linkyo:again" } }, { data: null, error: { code: "40P01", message: "deadlock" } }, { data: ANSWER, error: null });
    expect((await withdraw(call(), TYPED, null)).ok).toBe(true);
    expect(asked).toHaveLength(3);
    expect(new Set(asked.map((input) => JSON.stringify(input))).size).toBe(1);
    answers.length = 0;
    asked.length = 0;
    answers.push({ data: null, error: { code: "55P03", message: "linkyo:again" } });
    expect(await withdraw(call(), TYPED, null)).toMatchObject({ ok: false, status: 503 });
    expect(asked).toHaveLength(3);
    expect(state.sent).toHaveLength(1);
  });

  it("tells a full day from a field and from a failure, and sends nothing for any of them", async () => {
    for (const [answer, outcome] of [
      [{ data: { limit: "withdraw" }, error: null }, { ok: false, status: 429, error: "limit" }],
      [{ data: null, error: { code: "P0001", message: "linkyo:invalid", details: "contract" } }, { ok: false, status: 400, error: "invalid", extra: { field: "contract" } }],
      [{ data: null, error: { code: "57014", message: "statement timeout" } }, { ok: false, status: 502, error: "failed" }],
      [{ data: { odd: true }, error: null }, { ok: false, status: 502, error: "failed" }],
    ] as const) {
      answers.length = 0;
      answers.push(answer);
      expect(await withdraw(call(), TYPED, null)).toMatchObject(outcome);
    }
    expect(state.sent).toEqual([]);
  });
});

describe("the form's fields", () => {
  it("are all asked for at once, in the form's order; with whom only where the form asks", () => {
    const empty = { name: " ", contract: "", creator: "", email: "vera@" };
    expect(declarationErrors(empty, true)).toEqual(["name", "contract", "creator", "email"]);
    expect(declarationErrors(empty, false)).toEqual(["name", "contract", "email"]);
    expect(declarationErrors({ name: "V", contract: "der Termin am Montag", creator: "", email: "vera@example.org" }, false)).toEqual([]);
    expect(declarationErrors({ name: "x".repeat(121), contract: "x".repeat(501), creator: "x".repeat(201), email: `${"x".repeat(250)}@example.org` }, true)).toHaveLength(4);
  });

  it("reads a page name from what somebody typed or a link holds, as the database does", () => {
    for (const typed of ["mila", " @Mila ", "linkyo.app/mila", "https://linkyo.app/mila?src=qr", "https://www.linkyo.app/de/mila/termin", "MILA#x", "https://preview.linkyo.example/mila/termin?lang=ar", "preview.linkyo.example/u/mila"]) expect(handleIn(typed), typed).toBe("mila");
    for (const typed of ["", "das Studio in Berlin", "https://example.org/mila", "a", "mila!"]) expect(handleIn(typed), typed).toBe("");
  });
});

describe("the creator a page name means", () => {
  const client = ({ account = { id: "p1" }, others = [], error = null }: { account?: { id: string } | null; others?: unknown[]; error?: object | null }) => {
    const seen: string[] = [];
    const agreements = {
      select: () => agreements,
      eq: (_column: string, value: string) => {
        seen.push(value);
        return agreements;
      },
      or: (filter: string) => {
        seen.push(filter);
        return agreements;
      },
      limit: () => Promise.resolve({ data: error ? null : others, error }),
    };
    const profiles = { select: () => profiles, eq: () => profiles, maybeSingle: () => Promise.resolve({ data: account, error: null }) };
    return { seen, db: { from: (table: string) => (table === "profiles" ? profiles : agreements) } as unknown as Db };
  };
  const LEGAL = { name: "Mila Aurel", address: "Musterstraße 1", email: "mila@example.com", phone: "+49 30 1" };

  it("is the one whose public page has it; nobody without a page, or while the name may mean somebody else too", async () => {
    state.page = { page: { profile: { displayName: "Studio Mila" } }, legal: LEGAL };
    const only = client({});
    expect(await creatorNamed(only.db, "mila")).toEqual({ username: "mila", name: "Studio Mila", legal: LEGAL });
    expect(only.seen).toEqual(["mila", "profile_id.is.null,profile_id.neq.p1"]);
    expect(await creatorNamed(client({ others: [{ id: "a1" }] }).db, "mila")).toBeNull();
    expect(await creatorNamed(client({ error: { code: "57014" } }).db, "mila")).toBeNull();
    expect(await creatorNamed(client({ account: null }).db, "mila")).toBeNull();
    expect(await creatorNamed(client({}).db, "no page!")).toBeNull();
    state.page = null;
    expect(await creatorNamed(client({}).db, "mila")).toBeNull();
  });
});
