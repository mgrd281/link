import type { FeedShow, FeedView } from "@linkyo/blocks/event-feeds";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { FeedRows } from "./feed-rows";
import { sampleShows } from "./sample";

/**
 * A connected artist's rows in the events form (ADR 0104, spec §3.2): each switch is named by its row's visible date
 * and place, then "auf deiner Seite zeigen". That last part is `hidden`, not visually hidden: a screen reader reading
 * the list must not read it once as text and again as the switch's name. Rendered to HTML in Node.
 */

const NOW = new Date("2026-12-03T10:00:00.000Z");
const SHOW_ON_PAGE = de.app.feeds.showOnPage;
const NONE: ReadonlySet<string> = new Set();

const [first, second, third] = sampleShows("sample-nachtfalter", NOW);
if (!first || !second || !third) throw new Error("the sample artist has at least three shows");

const markup = renderToStaticMarkup(
  <NextIntlClientProvider locale="de" messages={de} timeZone="UTC" now={NOW}>
    <FeedRows view={{ shown: [first], hidden: [second], duplicates: [third], capped: 0 }} provider="ticketmaster" onPage={NONE} onToggle={() => undefined} />
  </NextIntlClientProvider>,
);

/** The text a reader meets in the list: tags and every `hidden` element taken out. */
const visibleText = (html: string): string =>
  html
    .replace(/<(\w+)[^>]*\shidden=""[^>]*>[\s\S]*?<\/\1>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

describe("FeedRows: the switches' names", () => {
  const names = [...markup.matchAll(/aria-labelledby="([^"]+)"/g)].map((match) => (match[1] ?? "").split(" "));

  it("has one switch per row that can be switched, none for a duplicate", () => {
    expect(names).toHaveLength(2);
    for (const ids of names) expect(ids).toHaveLength(3);
  });

  it("ends each name with a part that is hidden, not merely visually hidden", () => {
    for (const ids of names) {
      const on = ids[2] ?? "";
      expect(markup).toContain(`<span id="${on}" hidden="">${SHOW_ON_PAGE}</span>`);
    }
    expect(markup).not.toContain("sr-only");
  });

  it("starts each name with the row's visible date and place", () => {
    for (const ids of names) {
      for (const id of ids.slice(0, 2)) {
        const element = new RegExp(`<span id="${id}"(?![^>]*hidden)[^>]*>`).exec(markup);
        expect(element, id).not.toBeNull();
      }
    }
  });

  it("keeps the name's last part out of the list's text, so it is read once", () => {
    const text = visibleText(markup);
    expect(text).not.toContain(SHOW_ON_PAGE);
    expect(text).toContain(first.city);
    expect(text).toContain(de.app.feeds.hiddenRow);
    expect(text).toContain(de.app.feeds.duplicate);
  });
});

describe("FeedRows: a new show (ADR 0104, follow-up)", () => {
  const [, , , fourth] = sampleShows("sample-nachtfalter", NOW);
  if (!fourth) throw new Error("the sample artist has at least four shows");
  // The first and the second are new: only the first is on the page, so only it is marked.
  const html = renderToStaticMarkup(
    <NextIntlClientProvider locale="de" messages={de} timeZone="UTC" now={NOW}>
      <FeedRows
        view={{ shown: [first, fourth], hidden: [second], duplicates: [third], capped: 0 }}
        provider="ticketmaster"
        onPage={NONE}
        fresh={new Set([first.id, second.id, third.id])}
        onToggle={() => undefined}
      />
    </NextIntlClientProvider>,
  );
  const switches = [...html.matchAll(/<button[^>]*role="switch"[^>]*>/g)].map((match) => match[0]);

  it("marks only a new show that is on the page, once", () => {
    expect(html.split(`>${de.app.feeds.fresh}</span>`)).toHaveLength(2);
    expect(visibleText(html)).toContain(de.app.feeds.fresh);
  });

  it("describes that row's switch with the mark, and keeps every switch's name as it was", () => {
    expect(switches).toHaveLength(3);
    const described = switches.filter((element) => element.includes("aria-describedby"));
    expect(described).toHaveLength(1);
    const id = /aria-describedby="([^"]+)"/.exec(described[0] ?? "")?.[1] ?? "";
    expect(html).toContain(`id="${id}"`);
    expect(new RegExp(`<span[^>]*id="${id}"[^>]*>${de.app.feeds.fresh}</span>`).test(html)).toBe(true);
    for (const element of switches) expect(/aria-labelledby="(\S+) (\S+) (\S+)"/.test(element)).toBe(true);
    // The described switch is the first row's (its date leads its name).
    const day = /aria-labelledby="(\S+) /.exec(described[0] ?? "")?.[1] ?? "";
    expect(html.indexOf(`id="${day}"`)).toBeLessThan(html.indexOf(`id="${id}"`));
  });

  it("marks nothing without new shows", () => {
    expect(markup).not.toContain(de.app.feeds.fresh);
    expect(markup).not.toContain("aria-describedby");
  });

  it("marks it in Arabic too, the switch described by the Arabic word and named as before", () => {
    const arabic = renderToStaticMarkup(
      <NextIntlClientProvider locale="ar" messages={ar} timeZone="UTC" now={NOW}>
        <FeedRows
          view={{ shown: [first, fourth], hidden: [second], duplicates: [third], capped: 0 }}
          provider="ticketmaster"
          onPage={NONE}
          fresh={new Set([first.id, second.id])}
          onToggle={() => undefined}
        />
      </NextIntlClientProvider>,
    );
    expect(ar.app.feeds.fresh).not.toBe(de.app.feeds.fresh);
    expect(arabic.split(`>${ar.app.feeds.fresh}</span>`)).toHaveLength(2);
    expect(arabic).not.toContain(`>${de.app.feeds.fresh}<`);
    const described = [...arabic.matchAll(/<button[^>]*role="switch"[^>]*>/g)].map((match) => match[0]).filter((element) => element.includes("aria-describedby"));
    expect(described).toHaveLength(1);
    const id = /aria-describedby="([^"]+)"/.exec(described[0] ?? "")?.[1] ?? "";
    expect(new RegExp(`<span[^>]*id="${id}"[^>]*>${ar.app.feeds.fresh}</span>`).test(arabic)).toBe(true);
    expect(arabic).toContain(`<span id="${(/aria-labelledby="\S+ \S+ (\S+)"/.exec(described[0] ?? "") ?? [])[1] ?? ""}" hidden="">${ar.app.feeds.showOnPage}</span>`);
    // No physical side in the row's classes: the layout mirrors with the page (logical properties only).
    expect(arabic).not.toMatch(/class="[^"]*\b(?:ml|mr|pl|pr|left|right)-/);
  });
});

describe("FeedRows: the provider's word (ADR 0104, follow-up \"An offsale state\")", () => {
  const [, , , fourth, fifth] = sampleShows("sample-nachtfalter", NOW);
  if (!fourth || !fifth) throw new Error("the sample artist has at least five shows");
  const CATALOGUES = { de, en, ar } as const;
  type Locale = keyof typeof CATALOGUES;
  const offsale = (show: FeedShow): FeedShow => ({ ...show, providerStatus: "offsale" });
  const rescheduled = (show: FeedShow): FeedShow => ({ ...show, providerStatus: "rescheduled" });
  const render = (view: FeedView, onPage: ReadonlySet<string>, locale: Locale = "de", fresh: ReadonlySet<string> = NONE) =>
    renderToStaticMarkup(
      <NextIntlClientProvider locale={locale} messages={CATALOGUES[locale]} timeZone="UTC" now={NOW}>
        <FeedRows view={view} provider="ticketmaster" onPage={onPage} fresh={fresh} onToggle={() => undefined} />
      </NextIntlClientProvider>,
    );
  /** A message as the row draws it: the provider's name in <bdi>. */
  const said = (locale: Locale, key: "offsaleRow" | "offsaleOnPage" | "rescheduledRow" | "rescheduledOwnDate", date = "") =>
    CATALOGUES[locale].app.feeds[key].replace("<bdi>{provider}</bdi>", "<bdi>Ticketmaster</bdi>").replace("{date}", date);
  /** The notes of the markup, by their ids (`<id>-note`). */
  const notes = (html: string): string[] => [...html.matchAll(/<span id="([^"]+-note)"[^>]*>([\s\S]*?)<\/span>/g)].map((match) => match[2] ?? "");
  const switches = (html: string): string[] => [...html.matchAll(/<button[^>]*role="switch"[^>]*>/g)].map((match) => match[0]);

  it("says a shown show on the page is not on sale and that the page promises no tickets", () => {
    const html = render({ shown: [offsale(first)], hidden: [], duplicates: [], capped: 0 }, new Set([first.id]));
    expect(notes(html)).toEqual([`${said("de", "offsaleRow")} ${said("de", "offsaleOnPage")}`]);
    expect(html).toContain("Laut <bdi>Ticketmaster</bdi> beim letzten Abruf nicht im Verkauf. Deine Seite verlinkt die Show, verspricht aber keine Tickets.");
  });

  it("says only the provider's word while the show is not on the page (unsaved, paused, stale, hidden or a duplicate)", () => {
    expect(notes(render({ shown: [offsale(first)], hidden: [], duplicates: [], capped: 0 }, NONE))).toEqual([said("de", "offsaleRow")]);
    // On the live page, but hidden in this draft: no claim about the page.
    expect(notes(render({ shown: [], hidden: [offsale(first)], duplicates: [], capped: 0 }, new Set([first.id])))).toEqual([said("de", "offsaleRow")]);
    const duplicate = render({ shown: [], hidden: [], duplicates: [offsale(first)], capped: 0 }, new Set([first.id]));
    expect(notes(duplicate)).toEqual([said("de", "offsaleRow")]);
    expect(switches(duplicate)).toHaveLength(0);
  });

  it("describes the switch with the note, after the new-show mark, and keeps its name", () => {
    const html = render({ shown: [offsale(first), fourth], hidden: [], duplicates: [], capped: 0 }, new Set([first.id]), "de", new Set([first.id]));
    const [described, plain] = switches(html);
    const ids = /aria-describedby="([^"]+)"/.exec(described ?? "")?.[1]?.split(" ") ?? [];
    expect(ids).toHaveLength(2);
    expect(ids[0]).toMatch(/-fresh$/);
    expect(ids[1]).toMatch(/-note$/);
    expect(new RegExp(`<span id="${ids[1] ?? ""}" class="text-small font-regular text-fg-secondary">`).test(html)).toBe(true);
    expect(plain).not.toContain("aria-describedby");
    for (const element of switches(html)) expect(/aria-labelledby="\S+-day \S+-place \S+-on"/.test(element)).toBe(true);
    // The name's parts hold no note: the date, the place and "auf deiner Seite zeigen".
    const labelled = /aria-labelledby="(\S+) (\S+) (\S+)"/.exec(described ?? "") ?? [];
    for (const id of labelled.slice(1)) expect(new RegExp(`<span id="${id}"[^>]*>[^<]*${de.app.feeds.offsaleRow.slice(0, 4)}`).test(html)).toBe(false);
  });

  it("says a rescheduled show's date is the new one, and what the own entry still says", () => {
    expect(notes(render({ shown: [rescheduled(first)], hidden: [], duplicates: [], capped: 0 }, new Set([first.id])))).toEqual([said("de", "rescheduledRow")]);
    expect(notes(render({ shown: [], hidden: [rescheduled(first)], duplicates: [], capped: 0 }, NONE))).toEqual([said("de", "rescheduledRow")]);
    // A duplicate matched by its ticket address whose own entry is on another day.
    const moved = { shown: [], hidden: [], duplicates: [rescheduled(first)], capped: 0, ownDates: new Map([[first.id, "2026-12-03"]]) };
    // The day closes the sentence: its month is written out, so a short month's full stop never doubles the sentence's.
    expect(notes(render(moved, NONE))).toEqual([said("de", "rescheduledOwnDate", "3. Dezember")]);
    expect(notes(render(moved, NONE))[0]).toMatch(/nennt noch den 3\. Dezember\.$/);
    expect(notes(render(moved, NONE, "en"))).toEqual([said("en", "rescheduledOwnDate", "December 3")]);
    for (const day of ["2027-01-15", "2027-02-15", "2027-04-15", "2027-08-15", "2027-09-15", "2027-10-15", "2027-11-15", "2027-12-15"]) {
      for (const locale of ["de", "en", "ar"] as const) {
        const [note] = notes(render({ ...moved, ownDates: new Map([[first.id, day]]) }, NONE, locale));
        expect(note).toBeDefined();
        expect(note).not.toMatch(/\.\.|\.\s*\.$/);
      }
    }
    const year = first.date.slice(0, 4);
    expect(notes(render({ ...moved, ownDates: new Map([[first.id, `${year}-09-01`]]) }, NONE))).toEqual([said("de", "rescheduledOwnDate", "1. September")]);
    // Another year: the note names it, so it never reads like the row's own day (moved to the same day a year later).
    const later = `${Number(year) + 1}${first.date.slice(4)}`;
    const nextYear = { ...moved, duplicates: [rescheduled({ ...first, date: later })], ownDates: new Map([[first.id, first.date]]) };
    const [deNote] = notes(render(nextYear, NONE));
    expect(deNote).toContain(` ${year}.`);
    expect(notes(render(nextYear, NONE, "en"))[0]).toContain(`, ${year}.`);
    expect(notes(render({ ...moved, ownDates: new Map([[first.id, `${Number(year) + 1}-09-01`]]) }, NONE))).toEqual([
      said("de", "rescheduledOwnDate", `1. September ${Number(year) + 1}`),
    ]);
    // Without another day: the plain note.
    expect(notes(render({ ...moved, ownDates: undefined }, NONE))).toEqual([said("de", "rescheduledRow")]);
    // An own day on a show that was not moved changes nothing.
    expect(notes(render({ ...moved, duplicates: [first] }, NONE))).toEqual([]);
  });

  it("says nothing of a show without the provider's word", () => {
    const html = render({ shown: [first, fourth], hidden: [fifth], duplicates: [], capped: 0 }, new Set([first.id, fourth.id]));
    expect(notes(html)).toEqual([]);
    expect(html).not.toContain("aria-describedby");
  });

  it("says it in English and Arabic, the provider isolated in <bdi>", () => {
    const view = { shown: [offsale(first)], hidden: [], duplicates: [rescheduled(fourth)], capped: 0 };
    expect(notes(render(view, new Set([first.id]), "en"))).toEqual([
      "<bdi>Ticketmaster</bdi> listed this show as not on sale when last checked. Your page links to it without promising tickets.",
      "<bdi>Ticketmaster</bdi> lists this show as rescheduled; the date here is the new one.",
    ]);
    const arabic = render(view, new Set([first.id]), "ar");
    expect(notes(arabic)).toEqual([`${said("ar", "offsaleRow")} ${said("ar", "offsaleOnPage")}`, said("ar", "rescheduledRow")]);
    expect(arabic.replace(/<bdi>[^<]*<\/bdi>/g, "")).not.toContain("Ticketmaster");
  });
});
