import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import type { LoadingTimes as Times, TimesRow } from "./loading-times-answer";

interface World {
  load: { status: "loading" } | { status: "failed" } | { status: "ready"; data: Times };
  gate: number;
  answer: { data: unknown; error: { code?: string; message?: string } | null } | Promise<never>;
  calls: [string, unknown][];
}
const world = vi.hoisted((): World => ({ load: { status: "loading" }, gate: 0, answer: { data: null, error: null }, calls: [] }));
vi.mock("@/i18n/navigation", () => ({ Link: () => null, usePathname: () => "/admin/analytics", useRouter: () => ({}) }));
vi.mock("./orders/load", () => ({ useLoad: () => ({ state: world.load, reload: () => undefined }), LoadFailed: ({ title }: { title: string }) => <p role="alert">{title}</p> }));
vi.mock("./mfa/step-up", () => ({
  backToGate: () => {
    world.gate += 1;
    return Promise.resolve();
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

const { figure, LoadingTimes, readTimes } = await import("./loading-times");

const MESSAGES = { de, en, ar } as const;
const draw = (locale: keyof typeof MESSAGES = "de") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]}>
      <LoadingTimes />
    </NextIntlClientProvider>,
  );
const rows = (route: string, samples: number): TimesRow[] => [
  { route, device: "all", metric: "lcp", p75: 2600, samples },
  { route, device: "all", metric: "cls", p75: 4, samples },
];
const ready = (list: TimesRow[]) => ({ status: "ready" as const, data: { status: "ready" as const, rows: list } });

beforeEach(() => {
  world.load = { status: "loading" };
  world.gate = 0;
  world.answer = { data: null, error: null };
  world.calls = [];
});

describe("the panel of loading times", () => {
  it("says it loads, that it failed, that nothing is measured here, and that nothing was measured", () => {
    expect(draw()).toContain("aria-busy");
    world.load = { status: "failed" };
    expect(draw()).toContain(de.admin.analytics.vitals.failed);
    world.load = { status: "ready", data: { status: "missing" } };
    expect(draw()).toContain(de.admin.analytics.kpi.notMeasured);
    world.load = ready([]);
    expect(draw()).toContain("In den letzten 7 Tagen wurde noch nichts gemessen.");
  });

  it("always says what the figures are and that they prove nothing", () => {
    for (const locale of ["de", "en", "ar"] as const) expect(draw(locale)).toContain(MESSAGES[locale].admin.analytics.vitals.note.slice(-20));
    expect(de.admin.analytics.vitals.note).toContain("beweisen nichts");
    expect(en.admin.analytics.vitals.note).toContain("prove nothing");
    expect(ar.admin.analytics.vitals.note).toContain("لا تثبت");
    // The sentence before speaks of browsers, so this one names the figures again.
    expect(de.admin.analytics.vitals.note).toContain("Die Werte kommen aus den Browsern der Besucher");
    expect(en.admin.analytics.vitals.note).toContain("The figures come from visitors’ browsers");
  });

  it("shows a value from 20 measurements on, never a 0 for one that was not measured", () => {
    world.load = ready(rows("/preise", 19));
    expect(draw()).toContain(de.admin.analytics.vitals.few);
    expect(draw()).not.toContain(de.admin.analytics.vitals.rating.fair);
    world.load = ready(rows("/preise", 20));
    const html = draw();
    expect(html).toContain(figure("lcp", 2600, "de"));
    expect(html).toContain(figure("cls", 4, "de"));
    expect(html).toContain(de.admin.analytics.vitals.rating.fair);
    expect(html).toContain(de.admin.analytics.vitals.rating.good);
    // Nothing was tapped: a dash and the sentence.
    expect(html).toMatch(/data-metric="inp"[^]*?<bdi>–<\/bdi>/);
  });

  it("names the pages it has words for, shows every other as its address, left to right, and eight at first", () => {
    world.load = ready(["/u/*", "/preise", "/a", "/b", "/c", "/d", "/e", "/f", "/g"].flatMap((route, at) => rows(route, 100 - at)));
    for (const locale of ["de", "ar"] as const) {
      const html = draw(locale);
      expect(html).toContain(MESSAGES[locale].admin.analytics.vitals.page.creator);
      expect(html).toContain('<bdi dir="ltr">/preise</bdi>');
      expect(html).not.toContain('<bdi dir="ltr">/g</bdi>');
      expect(html).toContain('aria-expanded="false"');
    }
  });

  it("writes figures in Latin digits with their units", () => {
    expect([figure("lcp", 2600, "de"), figure("inp", 125, "en"), figure("cls", 4, "de")]).toEqual(["2,6 Sek.", "125 ms", "0,04"]);
    expect(figure("lcp", 2600, "ar")).toContain("2.6");
  });
});

describe("reading the loading times", () => {
  it("asks for seven days and reads the rows", async () => {
    world.answer = { data: { rows: rows("/preise", 3) }, error: null };
    await expect(readTimes()).resolves.toEqual({ status: "ready", rows: rows("/preise", 3) });
    expect(world.calls).toEqual([["admin_web_vitals", { days: 7 }]]);
  });

  it("says a database without the table measures nothing, goes back to the second step, and fails on anything else", async () => {
    world.answer = { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
    await expect(readTimes()).resolves.toEqual({ status: "missing" });
    world.answer = { data: null, error: { code: "42501", message: "linkyo:mfaRequired" } };
    await expect(readTimes()).rejects.toThrow();
    expect(world.gate).toBe(1);
    world.answer = { data: null, error: { code: "57014", message: "timeout" } };
    await expect(readTimes()).rejects.toThrow();
    world.answer = { data: { nothing: true }, error: null };
    await expect(readTimes()).rejects.toThrow();
  });

  it("gives up on an answer that does not come within 30 seconds", async () => {
    vi.useFakeTimers();
    try {
      world.answer = new Promise(() => undefined);
      const read = expect(readTimes()).rejects.toThrow("too late");
      await vi.advanceTimersByTimeAsync(30_000);
      await read;
    } finally {
      vi.useRealTimers();
    }
  });
});
