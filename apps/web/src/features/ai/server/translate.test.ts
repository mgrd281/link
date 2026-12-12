import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { handle, requests } from "../../../../e2e/mocks/anthropic.handler.mjs";
import { translateRequestSchema } from "../translate-request";

import { createPlanCaller, MODEL, translateRequest } from "./claude";
import type { LimitsClient, ReserveResult } from "./limits-client";
import { restoreContacts, translatePage, TRANSLATE_WORST_MICROS, type TranslateInput } from "./translate";
import { readTranslateAnswer, translateContent, TRANSLATE_SYSTEM_V1, TRANSLATIONS_JSON_SCHEMA } from "./translate-prompt";

// The AI translation (ADR 0124) with the real SDK against the local mock Messages API (never the real API): its 400
// guard proves the request is one the API takes; the limits client is a recording fake.

let server: Server;
let baseUrl = "";

beforeAll(async () => {
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void handle(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const useMock = () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-local-test");
  vi.stubEnv("ANTHROPIC_BASE_URL", baseUrl);
  vi.stubEnv("VERCEL", "");
};

function limits(reserve: ReserveResult = { ok: true, id: "run-t", plan: "pro", allowance: 5, used: 1, left: 4 }) {
  const calls: { name: string; input: unknown }[] = [];
  const client: Pick<LimitsClient, "reserve" | "settle" | "disable"> = {
    reserve: (input) => {
      calls.push({ name: "reserve", input });
      return Promise.resolve(reserve);
    },
    settle: (input) => {
      calls.push({ name: "settle", input });
      return Promise.resolve();
    },
    disable: (reason) => {
      calls.push({ name: "disable", input: reason });
      return Promise.resolve();
    },
  };
  return { client, calls };
}

const input = (fixture: string, tag: string): TranslateInput => ({
  account: "user-1",
  ipHash: "a".repeat(64),
  from: "de",
  to: "en",
  texts: [
    { key: "profile:t1", text: "Musik aus Mannheim", max: 80 },
    { key: "profile:t2", text: `Neue Songs jeden Monat. Booking: mira@example.com [[fixture:${fixture}#${tag}]]`, max: 160 },
    { key: "b1:t3", text: "Jetzt anhören", max: 120 },
    { key: "b2:t4", text: "Tourdaten", max: 80 },
    { key: "b3:t5", text: "Als Erste wissen, ruf an: 0621 123 45 67", max: 12 },
  ],
});

const sentFor = (tag: string) => requests.find((entry: { tag: string }) => entry.tag === tag) as { headers: Record<string, string>; body: Record<string, unknown> } | undefined;

describe("the AI translation", { timeout: 20_000 }, () => {
  it("asks once with its own schema and system prompt, without contacts, and answers suggestions by the dashboard's keys", async () => {
    useMock();
    const { client, calls } = limits();
    const result = await translatePage(input("translate-en", "t-happy"), { limits: client, claude: createPlanCaller(undefined, translateRequest) });

    expect(result).toEqual({
      ok: true,
      suggestions: [
        { key: "profile:t1", text: "Music from Mannheim" },
        // The address the model never saw is back in its place.
        { key: "profile:t2", text: "New songs every month. Booking: mira@example.com" },
        { key: "b1:t3", text: "Listen now" },
        { key: "b2:t4", text: "Tour dates" },
        // "Be the first to know" is longer than the field's 12 characters, and its phone placeholder is missing: left out.
      ],
      left: 3,
    });

    const sent = sentFor("t-happy");
    const body = sent?.body ?? {};
    expect(body.model).toBe(MODEL);
    expect(body.output_config).toEqual({ effort: "low", format: { type: "json_schema", schema: TRANSLATIONS_JSON_SCHEMA } });
    expect(body.system).toEqual([{ type: "text", text: TRANSLATE_SYSTEM_V1 }]);
    const turn = JSON.stringify(body.messages);
    expect(turn).not.toContain("mira@example.com");
    expect(turn).not.toContain("0621");
    expect(turn).toContain("[E-Mail]");
    expect(turn).toContain("[Telefon]");
    // The dashboard's keys stay here: the model sees numbers.
    expect(turn).not.toContain("profile:t1");
    expect(turn).toContain('\\"id\\":\\"F1\\"');

    expect(calls.map((call) => call.name)).toEqual(["reserve", "settle"]);
    expect(calls[0]?.input).toMatchObject({ account: "user-1", route: "dashboard", worstMicros: TRANSLATE_WORST_MICROS, promptVersion: "translate-v1", schemaVersion: "translations-v1" });
    expect(calls[1]?.input).toMatchObject({ run: "run-t", status: "succeeded", counted: true, draft: null, details: { calls: 1, model: MODEL, effort: "low", blocks: 4, input_tokens: 1180, output_tokens: 214 } });
  });

  it("asks nothing when the reservation is refused, and names why", async () => {
    useMock();
    for (const reason of ["quota", "budget", "busy", "failures", "disabled"] as const) {
      const { client, calls } = limits({ ok: false, reason });
      expect(await translatePage(input("translate-en", `t-${reason}`), { limits: client, claude: createPlanCaller(undefined, translateRequest) })).toEqual({ ok: false, error: reason });
      expect(calls.map((call) => call.name)).toEqual(["reserve"]);
    }
    const { client } = limits({ ok: false, reason: "ip" });
    expect(await translatePage(input("translate-en", "t-ip"), { limits: client, claude: createPlanCaller(undefined, translateRequest) })).toEqual({ ok: false, error: "limit" });
    expect(sentFor("t-quota")).toBeUndefined();
  });

  it("counts nothing when the call fails, and switches the AI off at Anthropic's spend limit", async () => {
    useMock();
    const busy = limits();
    expect(await translatePage(input("status-529", "t-busy"), { limits: busy.client, claude: createPlanCaller(undefined, translateRequest) })).toEqual({ ok: false, error: "busy" });
    expect(busy.calls.at(-1)).toMatchObject({ name: "settle", input: { status: "failed", counted: false, costMicros: 0 } });

    const spend = limits();
    expect(await translatePage(input("status-spend", "t-spend"), { limits: spend.client, claude: createPlanCaller(undefined, translateRequest) })).toEqual({ ok: false, error: "budget" });
    expect(spend.calls.map((call) => call.name)).toEqual(["reserve", "settle", "disable"]);
  });

  it("counts nothing when the answer holds nothing usable (a page draft's answer, not translations)", async () => {
    useMock();
    const { client, calls } = limits();
    expect(await translatePage(input("de-music", "t-empty"), { limits: client, claude: createPlanCaller(undefined, translateRequest) })).toEqual({ ok: false, error: "empty" });
    expect(calls.at(-1)).toMatchObject({ name: "settle", input: { status: "failed", counted: false, details: { error_code: "invalid" } } });
  });
});

describe("the translation's answer", () => {
  const asked = [
    { id: "F1", text: "Hallo", max: 10 },
    { id: "F2", text: "Welt", max: 5 },
  ];

  it("takes each known id once, trimmed, within its maximum; drops the rest", () => {
    const answer = JSON.stringify({
      translations: [
        { id: "F1", text: "  Hello  " },
        { id: "F1", text: "Second" },
        { id: "F2", text: "World!" },
        { id: "F9", text: "Unknown" },
        { id: "F2", text: "" },
        "nonsense",
      ],
    });
    expect([...readTranslateAnswer(answer, asked)]).toEqual([["F1", "Hello"]]);
    expect(readTranslateAnswer("not json", asked).size).toBe(0);
    expect(readTranslateAnswer('{"translations":"no"}', asked).size).toBe(0);
  });

  it("puts contacts back in order, and gives up when the placeholders do not match", () => {
    const found = { emails: ["a@example.com", "b@example.com"], phones: ["0621 12 34 56"] };
    expect(restoreContacts("Write [E-Mail] or [E-Mail], call [Telefon]", found)).toBe("Write a@example.com or b@example.com, call 0621 12 34 56");
    expect(restoreContacts("Write [E-Mail], call [Telefon]", found)).toBeNull();
    expect(restoreContacts("No contact", { emails: [], phones: [] })).toBe("No contact");
    expect(restoreContacts("[Telefon]", { emails: [], phones: [] })).toBeNull();
  });

  it("names the languages and keeps each text's maximum in the user turn", () => {
    const [turn] = translateContent("de", "ar", asked);
    expect(JSON.parse(turn?.text ?? "{}")).toEqual({ from: "German", to: "Arabic (Modern Standard Arabic)", texts: [{ id: "F1", max: 10, text: "Hallo" }, { id: "F2", max: 5, text: "Welt" }] });
  });
});

describe("the translation's request body", () => {
  const text = (length: number, key = "k") => ({ key, text: "x".repeat(length), max: 2000 });

  it("takes a page's texts in two different languages, and nothing else", () => {
    expect(translateRequestSchema.safeParse({ from: "de", to: "en", texts: [text(10)] }).success).toBe(true);
    expect(translateRequestSchema.safeParse({ from: "de", to: "de", texts: [text(10)] }).success).toBe(false);
    expect(translateRequestSchema.safeParse({ from: "de", to: "fr", texts: [text(10)] }).success).toBe(false);
    expect(translateRequestSchema.safeParse({ from: "de", to: "en", texts: [] }).success).toBe(false);
    expect(translateRequestSchema.safeParse({ from: "de", to: "en", texts: [text(10, "a"), text(10, "a")] }).success).toBe(false);
    expect(translateRequestSchema.safeParse({ from: "de", to: "en", texts: [text(2001)] }).success).toBe(false);
    expect(translateRequestSchema.safeParse({ from: "de", to: "en", texts: Array.from({ length: 11 }, (_, index) => text(2000, `k${String(index)}`)) }).success).toBe(false);
    expect(translateRequestSchema.safeParse({ from: "de", to: "en", texts: Array.from({ length: 201 }, (_, index) => text(1, `k${String(index)}`)) }).success).toBe(false);
  });
});
