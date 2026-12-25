import { blockSchema } from "@linkyo/blocks";
import { createFormatter, createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { publishedDateOptions } from "@/features/app/publishing/dates";

import ar from "./ar.json";
import de from "./de.json";
import en from "./en.json";

/**
 * The three message files: identical keys, and every string of the AI builder, the page service,
 * the legal flows and the team console formats without an ICU error in all three languages.
 */

type Messages = Record<string, unknown>;
const FILES = { de, en, ar } as Record<"de" | "en" | "ar", Messages>;
const LOCALES = ["de", "en", "ar"] as const;

/** Every leaf (a string or an array read with t.raw) by its dotted key. */
function leaves(messages: Messages, prefix = ""): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const [key, value] of Object.entries(messages)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) for (const [inner, leaf] of leaves(value as Messages, path)) out.set(inner, leaf);
    else out.set(path, value);
  }
  return out;
}

const flat = Object.fromEntries(LOCALES.map((locale) => [locale, leaves(FILES[locale])])) as Record<(typeof LOCALES)[number], Map<string, unknown>>;

/** The namespaces and keys v7 added or changed (plan §1.9). */
const V7 = [
  "ai",
  "app.ai",
  "app.orders",
  "app.proposals",
  "orders",
  "legal",
  "service",
  "checkout",
  "email",
  "admin.orders",
  "admin.nav.orders",
  "app.meta.build",
  "app.meta.order",
  "app.meta.proposal",
  "app.welcome.start",
  "app.welcome.fromAi",
  "app.welcome.import",
  "app.home.ai",
  "app.home.proposal",
  "app.home.stats.empty",
  "app.home.link.live",
  "app.analytics.empty",
  "app.analytics.leadReal",
  "app.editor.withAi",
  "app.editor.aiTag",
  "app.save.tooLarge",
  "app.form.imageErrors.upload",
  "app.add.imageErrors.upload",
  "app.settings.groups.contracts",
  "app.settings.rows",
  "app.settings.footers.contracts",
  "app.invite.rules.proLive",
  "marketing.try.sample",
  "marketing.try.ai",
  "marketing.pricing.leadPaid",
  "marketing.pricing.proLive",
  "marketing.real",
  "auth.signup.draft",
  "creator.notFound",
  "creator.legalTitle",
];
const under = (prefixes: readonly string[]) => (key: string) => prefixes.some((prefix) => key === prefix || key.startsWith(`${prefix}.`));
const v7Keys = [...flat.de.keys()].filter(under(V7));
/** Namespaces added since, held to the same checks: the media kit's public words (ADR 0095). */
const LATER = ["mediaKit"];
/** Manual publishing's dashboard words (ADR 0098), held to the same checks. */
const PUBLISHING = ["app.publishing", "app.save.unpublished", "app.preview.labelManual"];
/** The smart music link's sheet words (ADR 0123), formatted with the same checks. */
const MUSIC_LOOKUP = ["app.musicLookup"];
/** AI assistants over MCP (ADR 0126): the pane, the consent and review screens, their titles and the help article. */
const ASSISTANTS = ["app.assistants", "app.meta.connect", "app.meta.suggestion", "app.settings.panes.assistants", "help.articles.ki-assistenten"];
const checkedKeys = [...flat.de.keys()].filter(under([...V7, ...LATER, ...PUBLISHING, ...MUSIC_LOOKUP, ...ASSISTANTS]));

type Value = string | number | Date | ((chunks: string) => string);

interface LooseTranslator {
  raw(key: string): unknown;
  markup(key: string, values: Record<string, Value>): string;
}

/** Placeholder values for every argument and tag a message uses: numbers for plurals, a word otherwise. */
function valuesFor(message: string, count: number): Record<string, Value> {
  const values: Record<string, Value> = {};
  for (const [, name] of message.matchAll(/\{\s*(\w+)\s*\}/g)) if (name) values[name] = "X";
  for (const [, name, type] of message.matchAll(/\{\s*(\w+)\s*,\s*(plural|selectordinal|select|number|date|time)\b/g)) {
    if (!name) continue;
    values[name] = type === "select" ? "yes" : type === "date" || type === "time" ? new Date("2026-11-30T17:00:00Z") : count;
  }
  for (const [, tag] of message.matchAll(/<(\w+)>/g)) if (tag) values[tag] = (chunks: string) => `[${chunks}]`;
  return values;
}

describe("messages", () => {
  it("have the same keys in de, en and ar", () => {
    const keys = (locale: (typeof LOCALES)[number]) => [...flat[locale].keys()].sort();
    expect(keys("en")).toEqual(keys("de"));
    expect(keys("ar")).toEqual(keys("de"));
  });

  it("cover every v7 namespace", () => {
    for (const prefix of V7) expect(v7Keys.some((key) => key === prefix || key.startsWith(`${prefix}.`)), prefix).toBe(true);
    expect(v7Keys.length).toBeGreaterThan(550);
  });

  for (const locale of LOCALES) {
    it(`format every v7 and later string without an ICU error (${locale})`, () => {
      const errors: string[] = [];
      // Keys are dynamic here, so the translator is used without its key types.
      const t = createTranslator({ locale, messages: FILES[locale], onError: (error) => errors.push(`${error.code}: ${error.message}`) }) as unknown as LooseTranslator;
      for (const key of checkedKeys) {
        const message = flat[locale].get(key);
        if (Array.isArray(message)) {
          expect(message.length, key).toBe((flat.de.get(key) as unknown[]).length);
          for (const item of message) expect(typeof item === "string" && item.trim().length > 0, key).toBe(true);
          expect(t.raw(key), key).toEqual(message);
          continue;
        }
        expect(typeof message, key).toBe("string");
        for (const count of [0, 1, 2, 5]) {
          const text = t.markup(key, valuesFor(String(message), count));
          expect(text, key).not.toMatch(/[{}]/);
          expect(text.trim().length, key).toBeGreaterThan(0);
        }
      }
      expect(errors).toEqual([]);
    });
  }

  it("say Arbeitstag, never Werktag, in German service, checkout and e-mail texts", () => {
    const offenders = [...flat.de].filter(([key, value]) => /^(service|checkout|email)\./.test(key) && /werktag/i.test(JSON.stringify(value)));
    expect(offenders).toEqual([]);
  });

  it("promise the voluntary money-back once per account wherever it appears", () => {
    for (const key of ["service.conditions.refund", "service.refund.body", "app.proposals.refund"]) expect(flat.de.get(key), key).toMatch(/einmal pro Konto/i);
    for (const key of ["service.conditions.refund", "service.refund.body", "app.proposals.refund"]) expect(flat.en.get(key), key).toMatch(/once per account/i);
  });

  it("write Arabic numbers with Western digits", () => {
    const offenders = checkedKeys.filter((key) => /[٠-٩۰-۹]/.test(JSON.stringify(flat.ar.get(key))));
    expect(offenders).toEqual([]);
  });

  it("hold the media kit's words to their placeholders in every language", () => {
    // The kit fills these from the page: a translation that drops or renames one would print a raw brace or lose a figure.
    // A language may add a plural of its own that only picks a form (Arabic's count nouns, by `count`, which the kit
    // passes in every language); what it prints must stay the same.
    const names = (message: unknown) => [...new Set([...String(message).matchAll(/\{\s*(\w+)/g)].map(([, name]) => name))].sort();
    const plurals = (message: unknown) => [...String(message).matchAll(/\{\s*(\w+)\s*,\s*plural\b/g)].map(([, name]) => name);
    const kit = [...flat.en.keys()].filter(under(LATER));
    expect(kit.length).toBeGreaterThan(60);
    for (const key of kit) {
      const english = names(flat.en.get(key));
      for (const locale of ["de", "ar"] as const) {
        const message = flat[locale].get(key);
        const own = plurals(message).filter((name) => !english.includes(name));
        expect(names(message).filter((name) => !own.includes(name)), `${key} in ${locale}`).toEqual(english);
      }
    }
  });
});

describe("manual publishing's words (ADR 0098)", () => {
  const keys = [...flat.de.keys()].filter(under(PUBLISHING));

  it("are all there, the preview's label included (app.preview.labelManual, as the spec names it, not in the website's words)", () => {
    for (const key of [
      "app.publishing.button",
      "app.publishing.buttonLong",
      "app.publishing.pending",
      "app.publishing.busy",
      "app.publishing.panel.title",
      "app.publishing.panel.body",
      "app.publishing.panel.preview",
      "app.publishing.notice.title",
      "app.publishing.intro.title",
      "app.publishing.intro.dismiss",
      "app.publishing.sheet.added",
      "app.publishing.sheet.always",
      "app.publishing.sheet.discard",
      "app.publishing.sheet.confirm",
      "app.publishing.discard.body",
      "app.publishing.toast.published.view",
      "app.publishing.toast.failed.retry",
      "app.publishing.toast.tooMany",
      "app.publishing.toast.off.body",
      "app.publishing.appliedNote",
      "app.publishing.setting.offConfirm",
      "app.publishing.preview.liveNote",
      "app.save.unpublished",
      "app.preview.labelManual",
    ]) {
      for (const locale of LOCALES) expect(typeof flat[locale].get(key), `${key} in ${locale}`).toBe("string");
    }
    // 63 in app.publishing (spec §8.1), app.save.unpublished and app.preview.labelManual (§8.2).
    expect(keys.length).toBeGreaterThanOrEqual(65);
    // The words "Entwurf" and "draft" belong to the AI's drafts: publishing never says them.
    expect(keys.filter((key) => /entw(u|ü)rf|draft/i.test(`${String(flat.de.get(key))} ${String(flat.en.get(key))}`))).toEqual([]);
  });

  it("keep their placeholders in every language", () => {
    const names = (message: unknown) => [...new Set([...String(message).matchAll(/\{\s*(\w+)/g)].map(([, name]) => name))].sort();
    for (const key of keys) for (const locale of ["en", "ar"] as const) expect(names(flat[locale].get(key)), `${key} in ${locale}`).toEqual(names(flat.de.get(key)));
  });

  it("name the QR code on computers wherever they list what always applies at once: it is a live setting (ADR 0101)", () => {
    const qr = { de: /QR-Code auf Computern/, en: /QR code on computers/, ar: /QR(<\/bdi>)? على الكمبيوتر/ } as const;
    for (const locale of LOCALES) {
      const help = flat[locale].get("help.articles.veroeffentlichen.body");
      const lists = [flat[locale].get("app.publishing.sheet.always"), flat[locale].get("app.publishing.setting.always"), Array.isArray(help) ? help[2] : undefined];
      for (const [index, list] of lists.entries()) expect(String(list), `${locale} ${String(index)}`).toMatch(qr[locale]);
      // And the Visibility pane says it under the switch itself while manual publishing is on.
      expect(typeof flat[locale].get("app.visibility.desktopQrNote.manual"), locale).toBe("string");
    }
  });

  it("name the booking button in the lists shown while bookings are on, and only there (ADR 0110 §7)", () => {
    const button = { de: /Buchungsbutton/, en: /booking button/, ar: /زر الحجز/ } as const;
    for (const locale of LOCALES) {
      for (const list of ["sheet", "setting"]) {
        const off = String(flat[locale].get(`app.publishing.${list}.always`));
        const on = String(flat[locale].get(`app.publishing.${list}.alwaysBookings`));
        expect(on, `${locale} ${list}`).toMatch(button[locale]);
        expect(off, `${locale} ${list}`).not.toMatch(button[locale]);
        // The rest of the list is the same.
        expect(on.replace(button[locale], "").replace(/[,،\s]+/g, " ").length, `${locale} ${list}`).toBeGreaterThan(off.length * 0.8);
      }
    }
  });

  it("name “Mit Linkyo gemacht” wherever they list what always applies at once: Pro's switch for it is a live setting (ADR 0121)", () => {
    const credit = { de: /„Mit Linkyo gemacht“/, en: /“Made with Linkyo”/, ar: /«صُنعت باستخدام (<bdi>)?Linkyo(<\/bdi>)?»/ } as const;
    for (const locale of LOCALES) {
      const help = flat[locale].get("help.articles.veroeffentlichen.body");
      const lists = [flat[locale].get("app.publishing.sheet.always"), flat[locale].get("app.publishing.setting.always"), Array.isArray(help) ? help[2] : undefined];
      for (const [index, list] of lists.entries()) expect(String(list), `${locale} ${String(index)}`).toMatch(credit[locale]);
      // The pane's footer group says it under manual publishing too, with the QR code's sentence.
      expect(typeof flat[locale].get("app.visibility.creditHint"), locale).toBe("string");
    }
  });

  it("give every Arabic plural all six forms", () => {
    const plurals = keys.filter((key) => /\{\s*\w+\s*,\s*plural\b/.test(String(flat.ar.get(key))));
    expect(plurals.length).toBeGreaterThanOrEqual(3);
    for (const key of plurals) {
      const message = String(flat.ar.get(key));
      for (const form of ["zero", "one", "two", "few", "many", "other"]) expect(message, `${key}: ${form}`).toMatch(new RegExp(`[\\s,]${form}\\s*\\{`));
    }
    // And they read as Arabic counts: one, two, a few, many.
    const t = createTranslator({ locale: "ar", messages: ar, namespace: "app.publishing.sheet" });
    expect(t("added", { count: 1 })).toBe("عنصر جديد واحد");
    expect(t("added", { count: 2 })).toBe("عنصران جديدان");
    expect(t("changed", { count: 3 })).toBe("تغيّرت 3 عناصر");
    expect(t("removed", { count: 11 })).toBe("حُذف 11 عنصرًا");
  });

  it("date a published version in the creator's time zone, with Latin digits in Arabic", () => {
    const at = new Date("2026-12-02T09:05:00Z");
    for (const locale of LOCALES) {
      const text = createFormatter({ locale }).dateTime(at, publishedDateOptions("Asia/Dubai", locale));
      expect(text, locale).toMatch(/2026/);
      // 09:05 UTC is 13:05 in Dubai (or 1:05 PM).
      expect(text, locale).toMatch(/\b(13|1):05\b/);
      expect(text, locale).not.toMatch(/[٠-٩۰-۹]/);
    }
    // One clock in the whole dashboard: 24 hours in Arabic, as Buchungen writes it.
    expect(createFormatter({ locale: "ar" }).dateTime(at, publishedDateOptions("Asia/Dubai", "ar"))).toMatch(/13:05/);
    expect(publishedDateOptions(undefined, "de")).not.toHaveProperty("timeZone");
  });
});

describe("the edit sheet's one-line hint", () => {
  it("stands under the title for every type of block, in every language", () => {
    const types = blockSchema.options.map((option) => option.shape.type.value);
    expect(types).toContain("booking");
    for (const locale of LOCALES) for (const type of types) expect(flat[locale].get(`app.edit.hints.${type}`), `${locale}: ${type}`).toBeTruthy();
  });
});
