import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { SystemView } from "./card";
import { sampleSystem } from "./sample";
import { judge, PROBLEM_IDS, SETUP_IDS, type Judged, type Problem, type SystemAnswer, type SystemDatabase, type SystemSite } from "./state";

/**
 * The System card as it is drawn (H3.3, contract 4.6), in three languages: four tiles always, each with its level as a
 * word, a line per problem, and every detail in the page though closed. What the buttons do is proven in
 * e2e/admin-system-app.spec.ts and admin-system-real.spec.ts.
 */
vi.mock("@/i18n/navigation", () => ({ Link: () => null, usePathname: () => "/admin", useRouter: () => ({}) }));

const FILES = { de, en, ar } as const;
const LOCALES = ["de", "en", "ar"] as const;
type Locale = (typeof LOCALES)[number];
const NOW = Date.parse("2026-12-24T12:00:30Z");
const AT = new Date(NOW).toISOString();

function draw(answer: SystemAnswer, locale: Locale = "de", change: Partial<Judged> = {}): string {
  return renderToStaticMarkup(
    <NextIntlClientProvider
      locale={locale}
      messages={FILES[locale]}
      timeZone="Europe/Berlin"
      onError={(error) => {
        throw error;
      }}
    >
      <SystemView answer={answer} judged={{ ...judge(answer), ...change }} at={AT} />
    </NextIntlClientProvider>,
  );
}
const text = (html: string) => html.replace(/<svg.*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replace(/[⁨⁩]/g, "").replace(/\s+/g, " ").trim();
const tile = (html: string, check: string) => text(new RegExp(`<div data-system-check="${check}".*?</div>`).exec(html)?.[0] ?? "");
const levelOf = (html: string, check: string) => new RegExp(`data-system-check="${check}" data-level="(\\w+)"`).exec(html)?.[1];

function on(change: Partial<SystemDatabase> = {}, site: Partial<SystemSite> = {}): SystemAnswer {
  const sample = sampleSystem(NOW, true);
  if (sample.database === "missing") throw new Error("the demo has a database");
  return { database: { ...sample.database, ...change }, site: { ...sample.site, ...site } };
}

describe("SystemView: the tiles", () => {
  it("are four, each with its value and its level in words", () => {
    const html = draw(on());
    expect(html.match(/data-system-check="/g)).toHaveLength(4);
    expect(tile(html, "bookings-job")).toBe("Termin-Job, letzter guter Lauf vor 2 Min. In Ordnung");
    expect(tile(html, "booking-mails")).toBe("Termin-E-Mails, 24 Stunden 12 gesendet Hinweis");
    expect(tile(html, "cron")).toBe("Geplante Aufgaben 19 von 19 In Ordnung");
    expect(tile(html, "client-errors")).toBe("Fehler im Browser seit gestern 3 In Ordnung");
    expect(levelOf(html, "booking-mails")).toBe("look");
  });

  it("are grey without bookings, with a dash for what does not exist here", () => {
    const html = draw(sampleSystem(NOW, false));
    expect(tile(html, "bookings-job")).toBe("Termin-Job, letzter guter Lauf Noch keiner Nicht aktiv");
    expect(tile(html, "booking-mails")).toBe("Termin-E-Mails, 24 Stunden – Nicht aktiv");
    expect(text(html)).toContain("Alles läuft");
  });

  it("say how many e-mails wait after bookings were switched off", () => {
    expect(tile(draw(on({}, { bookings: false })), "booking-mails")).toBe("Termin-E-Mails, 24 Stunden 5 warten Nicht aktiv");
  });

  it("write 'Aus' while failure reports are off, never a green 0", () => {
    const html = draw(on({}, { errorReports: false }));
    expect(tile(html, "client-errors")).toBe("Fehler im Browser seit gestern Aus Nicht aktiv");
    expect(levelOf(html, "client-errors")).toBe("idle");
  });

  it("show a dash for what cannot be read", () => {
    const html = draw(on({ heartbeats: null, outbox: null, cron: null, clientErrors: null }));
    for (const check of ["bookings-job", "booking-mails", "cron", "client-errors"]) expect(tile(html, check), check).toMatch(/ – Unbekannt$/);
  });
});

describe("SystemView: the lines", () => {
  const every: Problem[] = PROBLEM_IDS.map((id, index) => ({
    id,
    level: index % 2 === 0 ? "act" : "look",
    count: 3,
    when: "2026-12-24T11:20:30Z",
    jobs: ["linkyo-ai-cleanup", "linkyo-new"],
    stale: 3,
    connected: 6,
    what: "statistics",
  }));

  it.each(LOCALES)("%s: every line can be said, with its way out and its level as a word", (locale) => {
    const html = draw(on(), locale, { level: "act", problems: every });
    const words = FILES[locale].admin.overview.system;
    expect([...html.matchAll(/data-problem="(\w+)"/g)].map((match) => match[1])).toEqual([...PROBLEM_IDS]);
    expect(html).toContain(`<ul aria-label="${words.problemsLabel}"`);
    expect(html.match(new RegExp(`<span class="sr-only">${words.level.act}: </span>`, "g"))).toHaveLength(13);
    expect(text(html)).not.toMatch(/[{}]|&lt;|bdi/);
  });

  it("name the time, the tasks and the setting", () => {
    const line = (problem: Problem) => text(/<li .*?<\/li>/.exec(draw(on(), "de", { level: problem.level, problems: [problem] }))?.[0] ?? "");
    expect(line({ id: "bookingsJobStale", level: "act", when: "2026-12-24T11:20:30Z" })).toMatch(/^Störung: Der Termin-Job läuft nicht mehr\. Letzter guter Lauf: vor 40 Min\. Prüfe /);
    expect(line({ id: "bookingsJobStale", level: "act" })).toContain("Letzter guter Lauf: Noch keiner Prüfe ");
    expect(line({ id: "cronLate", level: "look", count: 2, jobs: ["linkyo-ai-cleanup", "linkyo-new"] })).toContain("zuletzt fehlgeschlagen: KI-Läufe aufräumen und linkyo-new.");
    expect(line({ id: "switchNoDatabase", level: "look", what: "tourDates" })).toContain("die Migration: Tourdaten.");
    expect(line({ id: "calendarsStale", level: "look", stale: 3, connected: 6 })).toContain("3 von 6 verbundenen Kalendern");
  });

  it("are left out when there are none, and none is a link", () => {
    expect(draw(sampleSystem(NOW, false))).not.toContain("Was du ansehen solltest");
    expect(draw(on(), "de", { problems: every })).not.toMatch(/<a\b|href=/);
  });
});

describe("SystemView: the summary and the details", () => {
  it("counts the lines of the worst level", () => {
    const at = (level: "look" | "act", id: Problem["id"]): Problem => ({ id, level });
    const summary = (problems: Problem[], level: Judged["level"]) => text(draw(on(), "de", { problems, level })).split(" Stand: ")[0];
    expect(summary([at("act", "emailBroken"), at("look", "cronLate"), at("look", "clientErrors")], "act")).toBe("Eine Störung");
    expect(summary([at("look", "cronLate"), at("look", "clientErrors")], "look")).toBe("2 Hinweise");
    expect(summary([], "ok")).toBe("Alles läuft");
    expect(draw(on())).toMatch(new RegExp(`<time dateTime="${AT}"[^>]*>Stand: \\d{2}:\\d{2}</time>`));
  });

  it("are closed, behind a button that says so", () => {
    const html = draw(on());
    const id = /aria-expanded="false" aria-controls="([^"]+)"[^>]*>.*?Alle Einzelheiten zeigen/.exec(html)?.[1] ?? "";
    expect(html).toContain(`<div id="${id}" hidden="">`);
  });

  it.each(LOCALES)("%s: hold every setting, the bookings and the tasks", (locale) => {
    const words = FILES[locale].admin.overview.system;
    const html = draw(on({ heartbeats: [{ job: "bookings-new", lastRunAt: AT, lastOkAt: AT }] }), locale);
    for (const what of SETUP_IDS) expect(text(html), what).toContain(words.setup[what]);
    expect(html.match(/<caption/g)).toHaveLength(2);
    expect(html).toContain('<bdi dir="ltr">linkyo-booking-tick</bdi>');
    expect(html).toContain("⁨bookings-new⁩");
    expect(text(html)).not.toMatch(/[{}]|bdi/);
  });

  it("keep both tables within the card, so a phone never scrolls sideways", () => {
    expect(draw(on()).match(/<div class="[^"]*\bmin-w-0 grid-cols-1\b[^"]*"><button type="button" aria-expanded="true"/g)).toHaveLength(2);
  });

  it("show nothing of bookings where their tables are missing", () => {
    const html = draw(sampleSystem(NOW, false));
    expect(html.match(/<caption/g)).toHaveLength(1);
    expect(text(html)).not.toContain("Verbundene Kalender");
  });

  it("say when the tasks cannot be read, and when there are none", () => {
    expect(text(draw(on({ cron: null })))).toContain("Die Läufe lassen sich hier nicht lesen.");
    expect(text(draw(on({ cron: [] })))).toContain("Es sind keine geplanten Aufgaben eingerichtet.");
    const old = text(draw({ database: "missing", site: sampleSystem(NOW, true).site }));
    expect(old).toContain("Ein Hinweis");
    expect(old).toContain("Der Datenbank fehlt die Migration für diese Karte.");
    expect(old).toContain("Die Läufe lassen sich hier nicht lesen.");
  });
});
