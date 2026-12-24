import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Flags from "@/lib/flags";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import type { ClientErrorsAnswer } from "./client-errors-answer";

/**
 * The owner's panel "Fehler im Dashboard" (H3.1, contract 3.9): the last seven days' failures, ten kinds at most, every
 * string of the database as text. Nothing at all for anybody else, in the demo, without the switch, and when the
 * database does not answer.
 */
interface World {
  role: string;
  accounts: boolean;
  flag: boolean;
  load: { status: "loading" } | { status: "failed" } | { status: "ready"; data: unknown };
  loads: number;
  gate: number;
  answer: { data: unknown; error: { code?: string; message?: string } | null } | Promise<never>;
  calls: [string, unknown][];
}
const world = vi.hoisted((): World => ({ role: "owner", accounts: true, flag: true, load: { status: "loading" }, loads: 0, gate: 0, answer: { data: null, error: null }, calls: [] }));
vi.mock("@/i18n/navigation", () => ({ Link: () => null, usePathname: () => "/admin", useRouter: () => ({}) }));
vi.mock("./session", () => ({ useAdmin: () => ({ role: world.role }) }));
vi.mock("./orders/load", () => ({
  useLoad: () => {
    world.loads += 1;
    return { state: world.load };
  },
}));
vi.mock("./mfa/step-up", () => ({
  backToGate: () => {
    world.gate += 1;
    return Promise.resolve();
  },
}));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return world.accounts;
  },
  SUPABASE_URL: "http://127.0.0.1:9",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
}));
vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  get errorReportsEnabled() {
    return world.flag;
  },
}));
vi.mock("@/lib/supabase/browser", () => ({
  browserSupabase: () => ({
    rpc: (name: string, args: unknown) => {
      world.calls.push([name, args]);
      return Promise.resolve(world.answer);
    },
  }),
}));

const { ClientErrors, ClientErrorsView, readClientErrors } = await import("./client-errors");
const { parseClientErrors } = await import("./client-errors-answer");

const FILES = { de, en, ar } as const;
type Locale = keyof typeof FILES;
const NOW = Date.parse("2026-12-24T12:00:00Z");
const ROW = {
  kind: "screen",
  route: "/app/orders/:id",
  name: "TypeError",
  message: "Broken lamp for <email>, <name> <number>, <url> and <text>",
  stack: "4bd1b696.js:1:2345\nmain-app.js:12:7",
  digest: null,
  release: "9f1c2ab",
  locale: "de",
  browsers: ["Chrome", "Safari"],
  devices: ["phone"],
  hits: 3,
  firstAt: "2026-12-23T12:00:00.123456+00:00",
  lastAt: "2026-12-24T11:55:00.123456+00:00",
};
const json = (change: object = {}) => ({ from: "2026-12-18", to: "2026-12-24", today: { kinds: 1, hits: 1, capped: false }, total: { kinds: 1, hits: 3 }, rows: [ROW], ...change });
function parsed(change: object = {}): ClientErrorsAnswer {
  const answer = parseClientErrors(json(change));
  if (answer === null) throw new Error("the answer does not read");
  return answer;
}
const wrap = (node: React.ReactElement, locale: Locale = "de") =>
  renderToStaticMarkup(
    <NextIntlClientProvider
      locale={locale}
      messages={FILES[locale]}
      timeZone="Europe/Berlin"
      onError={(error) => {
        throw error;
      }}
    >
      {node}
    </NextIntlClientProvider>,
  );
const view = (change: object = {}, locale: Locale = "de") => wrap(<ClientErrorsView answer={parsed(change)} now={NOW} />, locale);
const text = (html: string) => html.replace(/<svg.*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replace(/[⁨⁩]/g, "").replace(/\s+/g, " ").trim();

beforeEach(() => {
  Object.assign(world, { role: "owner", accounts: true, flag: true, load: { status: "ready", data: { answer: parsed(), now: NOW } }, loads: 0, gate: 0, answer: { data: null, error: null }, calls: [] });
});

describe("ClientErrorsView", () => {
  it("says how many, then each kind: what, where, how often, since when, which release and browsers", () => {
    const html = view();
    expect(html).toContain('<section aria-labelledby="client-errors-title"');
    expect(text(html)).toContain("Heute 1 Fehler, in den letzten 7 Tagen 3 Fehler.");
    expect(html.match(/<li/g)).toHaveLength(1);
    expect(text(html)).toMatch(/Ansicht abgestürzt \/app\/orders\/:id TypeError: Broken lamp for &lt;email&gt;, .* 3-mal zuletzt vor 5 Min\. Version 9f1c2ab Chrome, Safari/);
    expect(html).toContain('<bdi dir="ltr">/app/orders/:id</bdi>');
    expect(html).toMatch(/<code dir="ltr"[^>]*>/);
    expect(text(html)).not.toContain("verschiedene Fehler");
  });

  it("opens the frames with a button named by its row, into a region of its own that scrolls", () => {
    const html = view();
    const [, buttonId = "", names = "", target = ""] = /<button[^>]*\sid="([^"]+)"[^>]*aria-labelledby="([^"]+)"[^>]*aria-controls="([^"]+)"/.exec(html) ?? [];
    expect(html).toMatch(/aria-expanded="false"/);
    expect(names.split(" ")[0]).toBe(buttonId);
    expect(html).toMatch(new RegExp(`id="${names.split(" ")[1] ?? "-"}"[^>]*>.*Ansicht abgestürzt`));
    expect(html).toMatch(new RegExp(`<pre id="${target}" hidden="" dir="ltr" tabindex="0" role="region" aria-label="Technische Details"`, "i"));
    expect(html).toContain("4bd1b696.js:1:2345\nmain-app.js:12:7");
    expect(view({ rows: [{ ...ROW, stack: "" }] })).not.toMatch(/<button|<pre/);
    expect(html).not.toMatch(/<details|<summary/);
  });

  it("says when there was none", () => {
    const html = view({ today: { kinds: 0, hits: 0, capped: false }, total: { kinds: 0, hits: 0 }, rows: [] });
    expect(text(html)).toContain("In den letzten 7 Tagen hat kein Browser einen Fehler gemeldet.");
    expect(text(html)).not.toContain("Heute");
    expect(html).not.toContain("<ul");
  });

  it("says when the day is full", () => {
    expect(text(view({ today: { kinds: 200, hits: 900, capped: true } }))).toContain("Heute kamen 200 verschiedene Fehler an.");
  });

  it("shows ten kinds and says how many more there are", () => {
    const rows = Array.from({ length: 11 }, (_, index) => ({ ...ROW, message: `Failure ${String(index)}` }));
    const html = view({ total: { kinds: 11, hits: 33 }, rows });
    expect(html.match(/<li/g)).toHaveLength(10);
    expect(text(html)).toContain("Noch eine weitere Art in den letzten 7 Tagen.");
    expect(text(view({ total: { kinds: 60, hits: 90 }, rows }))).toContain("Noch 50 weitere Arten");
    expect(text(view({ total: { kinds: 10, hits: 30 }, rows: rows.slice(1) }))).not.toContain("weitere");
  });

  it("keeps markup in a message as text", () => {
    const html = view({ rows: [{ ...ROW, message: "<b>bold</b><img src=x onerror=alert(1)>" }] });
    expect(html).not.toMatch(/<b>|<img/);
    expect(html).toContain("&lt;b&gt;bold&lt;/b&gt;");
  });

  it.each(["en", "ar"] as const)("reads in %s", (locale) => {
    const html = view({ total: { kinds: 14, hits: 1234 } }, locale);
    expect(text(html)).toContain(FILES[locale].admin.clientErrors.title);
    expect(text(html)).not.toMatch(/[{}]|bdi/);
  });
});

describe("ClientErrors", () => {
  it("shows the panel to an owner", () => {
    expect(wrap(<ClientErrors />)).toContain("client-errors-title");
  });

  it.each<[string, Partial<World>]>([
    ["an admin", { role: "admin" }],
    ["an editor", { role: "editor" }],
    ["a viewer", { role: "viewer" }],
    ["the demo", { accounts: false }],
    ["a build without the switch", { flag: false }],
  ])("asks and shows nothing for %s", (_, change) => {
    Object.assign(world, change);
    expect(wrap(<ClientErrors />)).toBe("");
    expect(world.loads).toBe(0);
  });

  it.each<[string, World["load"]]>([
    ["while it loads", { status: "loading" }],
    ["when the call failed", { status: "failed" }],
  ])("shows nothing %s", (_, load) => {
    world.load = load;
    expect(wrap(<ClientErrors />)).toBe("");
  });
});

describe("readClientErrors", () => {
  it("asks for seven days", async () => {
    world.answer = { data: json(), error: null };
    expect((await readClientErrors()).answer).toEqual(parsed());
    expect(world.calls).toEqual([["admin_client_errors", { days: 7 }]]);
  });

  it("goes back to the gate when the second step is missing", async () => {
    world.answer = { data: null, error: { code: "42501", message: "linkyo:mfaRequired" } };
    await expect(readClientErrors()).rejects.toThrow();
    expect(world.gate).toBe(1);
  });

  it.each([
    ["the function is missing", { data: null, error: { code: "PGRST202", message: "Could not find the function" } }],
    ["the database refuses", { data: null, error: { code: "42501", message: "linkyo:forbidden" } }],
    ["the answer does not read", { data: [], error: null }],
  ])("fails when %s", async (_, answer) => {
    world.answer = answer;
    await expect(readClientErrors()).rejects.toThrow();
    expect(world.gate).toBe(0);
  });

  it("gives up on an answer that does not come within 30 seconds", async () => {
    vi.useFakeTimers();
    try {
      world.answer = new Promise(() => undefined);
      const read = expect(readClientErrors()).rejects.toThrow("too late");
      await vi.advanceTimersByTimeAsync(30_000);
      await read;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("parseClientErrors", () => {
  it("reads every field", () => {
    expect(parsed()).toEqual({ today: { kinds: 1, hits: 1, capped: false }, total: { kinds: 1, hits: 3 }, rows: [ROW] });
    expect(parsed({ rows: [{ ...ROW, digest: "123", release: null, browsers: [] }] }).rows[0]).toMatchObject({ digest: "123", release: null, browsers: [] });
  });

  it.each<[string, object]>([
    ["an unknown kind", { kind: "other" }],
    ["an unknown language", { locale: "fr" }],
    ["no message", { message: null }],
    ["no count", { hits: 0 }],
    ["a bad date", { lastAt: "yesterday" }],
    ["browsers that are no list", { browsers: "Chrome" }],
    ["a browser that is no text", { browsers: [1] }],
  ])("drops a row with %s and keeps the others", (_, change) => {
    expect(parsed({ rows: [{ ...ROW, ...change }, ROW, null] }).rows).toEqual([ROW]);
  });

  it("is no answer without its counts or its list", () => {
    for (const bad of [null, [], "x", {}, json({ today: null }), json({ total: { kinds: -1, hits: 0 } }), json({ today: { kinds: 1, hits: 1 } }), json({ rows: null })]) expect(parseClientErrors(bad)).toBeNull();
  });
});
