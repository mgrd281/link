import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { previewCredit, previewFooterLinks } from "@/features/previews/credit";
import { PREVIEWS } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";

import { CreatorFooter } from "./creator-footer";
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

describe("the way into a media kit from the page's footer (ADR 0095)", () => {
  const kit = { href: "/mila/media-kit", label: "Media-Kit für Marken" };

  it("is passed through only when the route found one", () => {
    expect(creatorFooterLinks({ locale: "de", kit }).kit).toEqual(kit);
    expect(creatorFooterLinks({ locale: "de" })).not.toHaveProperty("kit");
    expect(creatorFooterLinks({ locale: "de", kit: undefined })).not.toHaveProperty("kit");
    const elijah = PREVIEWS.elijahbuchan;
    if (!elijah) throw new Error("no Elijah");
    expect(previewFooterLinks({ slug: "elijahbuchan", preview: elijah, locale: "en", kit: { href: "/en/p/elijahbuchan/media-kit", label: "Media kit for brands" } }).kit).toEqual({
      href: "/en/p/elijahbuchan/media-kit",
      label: "Media kit for brands",
    });
    expect(previewFooterLinks({ slug: "elijahbuchan", preview: elijah, locale: "en" })).not.toHaveProperty("kit");
  });

  it("comes first, above Made with Linkyo, in the page's accent with its icon; the icon is not read out", () => {
    const html = footer("de", creatorFooterLinks({ site: "https://linkyo.example", locale: "de", address: "https://linkyo.example/mila", from: "mila", kit }));
    expect(hrefs(html)[0]).toBe("/mila/media-kit");
    const link = /<a data-kit-link="true" href="\/mila\/media-kit" class="([^"]*)">(.*?)<\/a>/.exec(html);
    expect(link).not.toBeNull();
    const [, classes = "", inner = ""] = link ?? [];
    for (const name of ["min-h-touch-target", "text-small", "font-semibold", "text-creator-accent-text", "hover:text-creator-fg", "focus-visible:focus-ring", "motion-reduce:transition-none"]) expect(classes.split(" "), name).toContain(name);
    expect(inner).toMatch(/^<svg[^>]*aria-hidden="true"[^>]*>.*<\/svg>Media-Kit für Marken$/);
    expect(inner).toContain("lucide-file-user");
    // No underline, ever (ADR 0041).
    expect(classes).not.toMatch(/underline|decoration-/);
  });

  it("takes the inverse tone in Laufbahn's ink band, and is absent without a kit", () => {
    const inverse = renderToStaticMarkup(
      createElement(NextIntlClientProvider, { locale: "de", messages: de, timeZone: "Europe/Berlin", children: createElement(CreatorFooter, { links: creatorFooterLinks({ locale: "de", kit }), tone: "inverse" }) }),
    );
    const classes = /<a data-kit-link="true" href="[^"]*" class="([^"]*)"/.exec(inverse)?.[1] ?? "";
    expect(classes.split(" ")).toEqual(expect.arrayContaining(["hover:text-white", "focus-visible:focus-ring-inverse", "font-semibold"]));
    expect(classes).not.toContain("text-creator-accent-text");
    expect(footer("de", creatorFooterLinks({ locale: "de" }))).not.toContain("data-kit-link");
  });
});

describe("the way to the form 'Vertrag widerrufen' from the page's footer", () => {
  const revoke = { href: "https://linkyo.example/de/termin?widerruf=mila", label: "Vertrag widerrufen" };
  const kit = { href: "/mila/media-kit", label: "Media-Kit für Marken" };
  const link = /<a data-revoke-link="true" href="([^"]*)" class="([^"]*)">(.*?)<\/a>/;

  it("comes before everything else, alone or beside a media kit, in the kit link's look and without an icon", () => {
    for (const links of [creatorFooterLinks({ locale: "de", revoke }), creatorFooterLinks({ locale: "de", revoke, kit })]) {
      const html = footer("de", links);
      expect(hrefs(html)[0]).toBe(revoke.href);
      const [, , classes = "", inner = ""] = link.exec(html) ?? [];
      expect(inner).toBe("Vertrag widerrufen");
      for (const name of ["min-h-touch-target", "text-small", "font-semibold", "text-creator-accent-text", "hover:text-creator-fg", "focus-visible:focus-ring"]) expect(classes.split(" "), name).toContain(name);
      expect(classes).not.toMatch(/underline|decoration-/);
    }
    expect(hrefs(footer("de", creatorFooterLinks({ locale: "de", revoke, kit }))).slice(0, 3)).toEqual([revoke.href, kit.href, "/de/signup"]);
  });

  it("changes nothing on a page without it, not even an id inside the footer", () => {
    expect(creatorFooterLinks({ locale: "de", revoke: undefined })).not.toHaveProperty("revoke");
    const ids = (html: string) => [...html.matchAll(/ id="([^"]*)"/g)].map((match) => match[1]);
    const [plain, withKit] = [footer("de", creatorFooterLinks({ locale: "de" })), footer("de", creatorFooterLinks({ locale: "de", kit }))];
    expect(plain).not.toContain("data-revoke-link");
    expect(withKit).not.toContain("data-revoke-link");
    expect(ids(plain).length).toBeGreaterThan(0);
    expect(ids(plain)).toEqual(ids(footer("de")));
  });
});
