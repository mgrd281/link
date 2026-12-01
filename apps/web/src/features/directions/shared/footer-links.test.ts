import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { previewCredit, previewFooterLinks } from "@/features/previews/credit";
import { PREVIEWS } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";

import { CreatorFooter } from "./creator-kit";
import { creatorFooterLinks, creditHref } from "./footer-links";

const MESSAGES = { de, ar };

const footer = (locale: "de" | "ar", links?: Parameters<typeof CreatorFooter>[0]["links"]): string =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", children: createElement(CreatorFooter, { links, privacy: true }) }));

const hrefs = (html: string): string[] => Array.from(html.matchAll(/href="([^"]*)"/g), (match) => match[1] ?? "");

describe("creator page footer links (audit items 43 and 44)", () => {
  it("leads to the privacy notice, the report form with the page's address and the sign-up on Linkyo's own site", () => {
    expect(creatorFooterLinks({ site: "https://link-web-one.vercel.app", locale: "en", address: "https://link-web-one.vercel.app/en/p/elijahbuchan", from: "elijahbuchan", kind: "store", look: "elijahbuchan" })).toEqual({
      privacy: "https://link-web-one.vercel.app/en/datenschutz#creator-pages",
      report: "https://link-web-one.vercel.app/en/melden?url=https%3A%2F%2Flink-web-one.vercel.app%2Fen%2Fp%2Felijahbuchan",
      credit: "https://link-web-one.vercel.app/en/signup?kind=store&from=elijahbuchan&look=elijahbuchan",
    });
    // The creator's imprint only when they gave one.
    expect(creatorFooterLinks({ locale: "de", imprint: "#imprint" }).imprint).toBe("#imprint");
    expect(creatorFooterLinks({ locale: "de" })).not.toHaveProperty("imprint");
  });

  it("keeps an unknown kind out of the sign-up address", () => {
    expect(creditHref({ locale: "ar", from: "mila", kind: "not-a-kind" })).toBe("/ar/signup?from=mila");
    expect(creditHref({ locale: "de" })).toBe("/de/signup");
  });

  it("starts Elijah's sign-up as a store with his registered look; a template id is no look", () => {
    const elijah = PREVIEWS.elijahbuchan;
    expect(elijah).toBeDefined();
    if (!elijah) return;
    expect(previewCredit("elijahbuchan", elijah)).toEqual({ kind: "store", look: "elijahbuchan" });
    // An example with its gallery look, an example without one (kind only), a page the gallery does not know.
    expect(previewCredit("journalist", { sample: { kind: "journalist", look: "journalist" } })).toEqual({ kind: "journalist", look: "journalist" });
    expect(previewCredit("jonas-brandt", { sample: { kind: "warehouse" } })).toEqual({ kind: "warehouse" });
    expect(previewCredit("atelier", {})).toEqual({});
    const links = previewFooterLinks({ slug: "elijahbuchan", preview: elijah, locale: "en" });
    expect(new URL(links.credit).pathname).toBe("/en/signup");
    expect(new URL(links.credit).searchParams.toString()).toBe("kind=store&from=elijahbuchan&look=elijahbuchan");
    expect(new URL(links.report).searchParams.get("url")).toMatch(/\/en\/p\/elijahbuchan$/);
    expect(links).not.toHaveProperty("imprint");
  });

  it("renders no in-page anchor that leads nowhere: without links the footer leads to the same pages on this origin", () => {
    for (const locale of ["de", "ar"] as const) {
      const html = footer(locale);
      expect(hrefs(html)).toEqual([`/${locale}/signup`, `/${locale}/datenschutz#creator-pages`, `/${locale}/melden`]);
      expect(html).not.toMatch(/href="#/);
    }
    const html = footer("de", creatorFooterLinks({ site: "https://linkyo.example", locale: "de", address: "https://linkyo.example/mila", imprint: "#imprint", from: "mila" }));
    expect(hrefs(html)).toEqual([
      "https://linkyo.example/de/signup?from=mila",
      "#imprint",
      "https://linkyo.example/de/datenschutz#creator-pages",
      "https://linkyo.example/de/melden?url=https%3A%2F%2Flinkyo.example%2Fmila",
    ]);
  });
});
