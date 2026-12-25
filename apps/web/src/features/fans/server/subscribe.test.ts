import type { Block } from "@linkyo/blocks";
import { textKey } from "@linkyo/blocks/translations";
import { describe, expect, it } from "vitest";

import { emailTranslator, type EmailLocale } from "@/features/email/templates/render";
import type { EmailMessage } from "@/features/email/types";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { CONSENT_VERSION, consentRecord, consentSentence, type MarkupT } from "../consent";
import { FAN_CONFIRM_DAYS, FAN_LIST_CAP, FAN_PAGE_HOURLY, FAN_RESEND_MINUTES } from "../limits";
import { fanTokens, unsubscribeToken } from "../tokens";
import { missingFunction, signUpInput, subscribe, type SignUpInput, type SignUpPage, type SubscribeDeps, type SubscribeRpcArgs } from "./subscribe";

const MESSAGES = { de, en, ar } as const;
const translator = (locale: EmailLocale) => Promise.resolve(emailTranslator(locale, MESSAGES[locale]) as ReturnType<typeof emailTranslator> & MarkupT);

const news = (id = "news"): Block => ({ id, type: "newsletter", title: "Neuigkeiten", visible: true, highlight: false });
const shown = (locale: "de" | "en" | "ar" = "de", blocks: Block[] = [news()], paused = false): SignUpPage => ({
  page: { profile: { username: "mila", displayName: "Mila Hart", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale }, blocks },
  paused,
});

const input = (overrides: Partial<SignUpInput> = {}): SignUpInput => ({ page: "mila", block: "news", email: "Lena@Example.de", locale: "de", trap: "", sample: false, ...overrides });

const TOKENS = fanTokens(() => Buffer.alloc(32, 1));

function deps(overrides: Partial<SubscribeDeps> & { answer?: { data: unknown; error: { code?: string; message: string } | null } } = {}) {
  const calls: SubscribeRpcArgs[] = [];
  const mails: EmailMessage[] = [];
  const lines: Record<string, unknown>[] = [];
  const answer = overrides.answer ?? { data: { state: "mail", name: "Mila Hart" }, error: null };
  const value: SubscribeDeps = {
    enabled: () => true,
    loadPage: () => Promise.resolve(shown()),
    rpc: (args) => {
      calls.push(args);
      return Promise.resolve(answer);
    },
    translator,
    deliver: async (message) => {
      const built = await message();
      if (built) mails.push(built);
      return built !== null;
    },
    origin: () => "https://linkyo.test",
    tokens: () => TOKENS,
    log: (line) => lines.push(line),
    ...overrides,
  };
  return { value, calls, mails, lines };
}

describe("a sign-up (ADR 0122)", () => {
  it("stores a pending row with the consent and the hashed links, and mails the confirmation in the page's language", async () => {
    const { value, calls, mails } = deps();
    await expect(subscribe(input(), value)).resolves.toEqual({ state: "sent", locale: "de" });
    const t = await translator("de");
    expect(calls).toEqual([
      {
        fan_handle: "mila",
        fan_block: "news",
        fan_email: "lena@example.de",
        fan_locale: "de",
        fan_consent_version: CONSENT_VERSION,
        fan_consent_hash: consentRecord("de", consentSentence(t, "Mila Hart")).hash,
        fan_confirm_hash: TOKENS.confirmHash,
        fan_unsubscribe_hash: TOKENS.unsubscribeHash,
        list_cap: FAN_LIST_CAP,
        page_hourly: FAN_PAGE_HOURLY,
        confirm_days: FAN_CONFIRM_DAYS,
        resend_minutes: FAN_RESEND_MINUTES,
      },
    ]);
    // Never a token itself in the database's arguments.
    expect(JSON.stringify(calls)).not.toContain(TOKENS.confirm);
    expect(mails).toHaveLength(1);
    const [mail] = mails;
    expect(mail?.to).toBe("lena@example.de");
    expect(mail?.tag).toBe("fan-confirm");
    expect(mail?.locale).toBe("de");
    expect(mail?.subject).toBe("Bitte bestätigen: Neuigkeiten von Mila Hart");
    expect(mail?.fromName).toBe("Mila Hart über Linkyo");
    expect(mail?.text).toContain(`https://linkyo.test/de/fans/confirm?t=${TOKENS.confirm}`);
    expect(mail?.text).toContain(`https://linkyo.test/de/fans/unsubscribe?t=${unsubscribeToken(TOKENS.confirm)}`);
    expect(mail?.text).toContain("linkyo.test/mila");
    expect(mail?.text).toContain(`${String(FAN_CONFIRM_DAYS)} Tage`);
  });

  it("answers in the page's language, not the form's", async () => {
    const { value, mails, calls } = deps({ loadPage: () => Promise.resolve(shown("ar")) });
    await expect(subscribe(input({ locale: "de" }), value)).resolves.toEqual({ state: "sent", locale: "ar" });
    expect(calls[0]?.fan_locale).toBe("ar");
    expect(mails[0]?.locale).toBe("ar");
    expect(mails[0]?.text).toContain("https://linkyo.test/ar/fans/confirm?t=");
  });

  it("answers in the language the form was read in when the page offers it (ADR 0124), else in the page's", async () => {
    const translated = shown("de");
    translated.page.profile.translations = { en: { blocks: { news: { [textKey("Neuigkeiten")]: "News" } } } };
    const { value, mails, calls } = deps({ loadPage: () => Promise.resolve(translated) });
    await expect(subscribe(input({ locale: "en" }), value)).resolves.toEqual({ state: "sent", locale: "en" });
    const t = await translator("en");
    // The consent the visitor saw: the English sentence, with the page's name (names are never translated).
    expect(calls[0]?.fan_locale).toBe("en");
    expect(calls[0]?.fan_consent_hash).toBe(consentRecord("en", consentSentence(t, "Mila Hart")).hash);
    expect(mails[0]?.locale).toBe("en");
    // A language the page does not offer: its main language, as before.
    const other = deps({ loadPage: () => Promise.resolve(translated) });
    await expect(subscribe(input({ locale: "ar" }), other.value)).resolves.toEqual({ state: "sent", locale: "de" });
    expect(other.calls[0]?.fan_locale).toBe("de");
  });

  it("says 'sent' for an address already waiting or listed, without an e-mail (no enumeration)", async () => {
    for (const state of ["wait", "listed"]) {
      const { value, mails } = deps({ answer: { data: { state, name: "Mila Hart" }, error: null } });
      await expect(subscribe(input(), value), state).resolves.toEqual({ state: "sent", locale: "de" });
      expect(mails, state).toEqual([]);
    }
  });

  it("passes on a full list and a busy page, and 'unavailable' for anything else the database says", async () => {
    for (const [state, expected] of [
      ["full", "full"],
      ["busy", "busy"],
      ["unknown", "unavailable"],
      ["surprise", "unavailable"],
    ] as const) {
      const { value, mails } = deps({ answer: { data: { state }, error: null } });
      await expect(subscribe(input(), value), state).resolves.toEqual({ state: expected, locale: "de" });
      expect(mails).toEqual([]);
    }
  });

  it("stores and sends nothing for a sample form, a filled-in trap or an address that cannot be one", async () => {
    const sample = deps();
    await expect(subscribe(input({ sample: true, email: "not an address" }), sample.value)).resolves.toEqual({ state: "sample", locale: "de" });
    const trap = deps();
    await expect(subscribe(input({ trap: "https://spam.example" }), trap.value)).resolves.toEqual({ state: "sent", locale: "de" });
    expect(trap.lines).toEqual([{ evt: "fan_trap" }]);
    const invalid = deps();
    await expect(subscribe(input({ email: "lena@example" }), invalid.value)).resolves.toEqual({ state: "invalid", locale: "de" });
    for (const { calls, mails } of [sample, trap, invalid]) {
      expect(calls).toEqual([]);
      expect(mails).toEqual([]);
    }
    // The trap and the log never carry the typed address.
    expect(JSON.stringify(trap.lines)).not.toContain("example.de");
  });

  it("is unavailable while the list is off, for a page that is gone or paused, and for a block it does not have", async () => {
    const cases: Partial<SubscribeDeps>[] = [
      { enabled: () => false },
      { loadPage: () => Promise.resolve(null) },
      { loadPage: () => Promise.resolve(shown("de", [news()], true)) },
      { loadPage: () => Promise.resolve(shown("de", [news("other")])) },
      { loadPage: () => Promise.resolve(shown("de", [])) },
    ];
    for (const overrides of cases) {
      const { value, calls, mails } = deps(overrides);
      await expect(subscribe(input(), value)).resolves.toEqual({ state: "unavailable", locale: "de" });
      expect(calls).toEqual([]);
      expect(mails).toEqual([]);
    }
    for (const bad of [input({ page: "../admin" }), input({ block: "a b" })]) {
      const { value, calls } = deps();
      await expect(subscribe(bad, value)).resolves.toEqual({ state: "unavailable", locale: "de" });
      expect(calls).toEqual([]);
    }
  });

  it("is unavailable on a database without the migration, failed on any other error, and failed when the e-mail did not go out", async () => {
    const missing = deps({ answer: { data: null, error: { code: "PGRST202", message: "not found" } } });
    await expect(subscribe(input(), missing.value)).resolves.toEqual({ state: "unavailable", locale: "de" });
    const broken = deps({ answer: { data: null, error: { code: "57014", message: "canceling statement" } } });
    await expect(subscribe(input(), broken.value)).resolves.toEqual({ state: "failed", locale: "de" });
    expect(broken.lines).toEqual([{ evt: "fan_subscribe_failed", code: "57014" }]);
    const unsent = deps({ deliver: () => Promise.resolve(false) });
    await expect(subscribe(input(), unsent.value)).resolves.toEqual({ state: "failed", locale: "de" });
    expect(missingFunction({ code: "42883" })).toBe(true);
    expect(missingFunction(null)).toBe(false);
  });
});

describe("signUpInput", () => {
  it("reads the form's fields by shape only", () => {
    const form = new URLSearchParams({ page: " Mila ", block: "news", email: "x", locale: "ar", website: "", sample: "1" });
    expect(signUpInput((name) => form.get(name))).toEqual({ page: "mila", block: "news", email: "x", locale: "ar", trap: "", sample: true });
    expect(signUpInput(() => 7)).toEqual({ page: "", block: "", email: "", locale: "de", trap: "", sample: false });
    expect(signUpInput((name) => (name === "locale" ? "fr" : name === "sample" ? "yes" : "")).locale).toBe("de");
  });
});
