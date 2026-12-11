import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";

import { FeedRows } from "./feed-rows";
import { sampleShows } from "./sample";

/**
 * A connected artist's rows in the events form (ADR 0104, spec §3.2): each switch is named by its row's visible date
 * and place, then "auf deiner Seite zeigen". That last part is `hidden`, not visually hidden: a screen reader reading
 * the list must not read it once as text and again as the switch's name. Rendered to HTML in Node.
 */

const NOW = new Date("2026-12-03T10:00:00.000Z");
const SHOW_ON_PAGE = de.app.feeds.showOnPage;

const [first, second, third] = sampleShows("sample-nachtfalter", NOW);
if (!first || !second || !third) throw new Error("the sample artist has at least three shows");

const markup = renderToStaticMarkup(
  <NextIntlClientProvider locale="de" messages={de} timeZone="UTC" now={NOW}>
    <FeedRows view={{ shown: [first], hidden: [second], duplicates: [third], capped: 0 }} onToggle={() => undefined} />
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
      <FeedRows view={{ shown: [first, fourth], hidden: [second], duplicates: [third], capped: 0 }} fresh={new Set([first.id, second.id, third.id])} onToggle={() => undefined} />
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
        <FeedRows view={{ shown: [first, fourth], hidden: [second], duplicates: [third], capped: 0 }} fresh={new Set([first.id, second.id])} onToggle={() => undefined} />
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
