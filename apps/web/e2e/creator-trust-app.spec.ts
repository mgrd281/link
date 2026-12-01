import { expect as baseExpect, test as base, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { createRealAccount, expect, realEnabled, seedPage, test, uniqueName } from "./real";

/**
 * What a visitor can trust on a creator page (ADR 0094, audit items 42, 43, 44, 46 and 63):
 *
 * - every link in the footer is a real destination that answers 200: the privacy notice for creator
 *   pages, the report form with the page's address, the creator's imprint on the page (only once they
 *   gave one) and "Made with Linkyo", which starts a page of one's own on Linkyo's site in the page's
 *   language, after the page's media kit when it has one switched on (ADR 0095); no "#…" that leads nowhere
 *   and adds to the history;
 * - on a prepared preview the check mark is named an example, and the link preview card has an alt of
 *   its own ("{name}, {tagline}");
 * - on an Arabic page an @handle keeps its "@" in front and an address its order (markup, not marks).
 *
 * The footer links Linkyo's own origin (siteUrl); like reports-app.spec.ts, the test opens the same path
 * on this server. A real creator page at /<username> needs the local stack (`@real`).
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;

/** The creator page's footer: the one with the page's legal links. */
const creatorFooter = (page: Page, locale: Locale) => page.locator("footer").filter({ has: page.getByRole("navigation", { name: MESSAGES[locale].creator.menu, exact: true }) });

/** Every link of the footer, as written and as a path on this server. */
async function footerLinks(page: Page, locale: Locale): Promise<{ name: string; href: string; path: string }[]> {
  const footer = creatorFooter(page, locale);
  await baseExpect(footer).toHaveCount(1);
  const links = await footer.locator("a[href]").evaluateAll((anchors) => anchors.map((anchor) => ({ name: anchor.textContent.trim(), href: anchor.getAttribute("href") ?? "" })));
  return links.map((link) => {
    const url = new URL(link.href, page.url());
    return { ...link, path: `${url.pathname}${url.search}` };
  });
}

/** Each link answers 200 (after redirects) on this server; an in-page link names an element that exists. */
async function expectAllAnswer(page: Page, links: { name: string; href: string; path: string }[]): Promise<void> {
  for (const link of links) {
    if (link.href.startsWith("#")) {
      await baseExpect(page.locator(link.href), `${link.name} → ${link.href}`).toHaveCount(1);
      continue;
    }
    const response = await page.request.get(link.path);
    baseExpect(response.status(), `${link.name} → ${link.href}`).toBe(200);
  }
}

for (const locale of ["en", "de", "ar"] as const) {
  const m = MESSAGES[locale].creator;
  base(`${locale}: every footer link on Elijah's preview answers 200; Made with Linkyo starts a store page with his look`, async ({ page }) => {
    // A stored choice keeps the privacy notice away while the test scrolls to the footer and taps a link.
    await page.addInitScript(() => window.localStorage.setItem("linkyo.privacy.v1", "essential"));
    const response = await page.goto(`/${locale}/p/elijahbuchan`);
    baseExpect(response?.status()).toBe(200);
    const links = await footerLinks(page, locale);
    // His media kit first (it is switched on, ADR 0095); no imprint until he gives BUCHAN's legal details; no
    // in-page anchor at all.
    baseExpect(links.map((link) => link.name)).toEqual([MESSAGES[locale].mediaKit.footerLink, m.madeWith, m.privacy, m.report]);
    baseExpect(links.filter((link) => link.href.startsWith("#"))).toEqual([]);
    const [kit, credit, privacy, report] = links;
    baseExpect(kit?.path).toBe(`/${locale}/p/elijahbuchan/media-kit`);
    const madeWith = new URL(credit?.href ?? "", page.url());
    baseExpect(madeWith.host).not.toMatch(/linkyo\.app$/);
    baseExpect(madeWith.pathname).toBe(`/${locale}/signup`);
    baseExpect(madeWith.searchParams.toString()).toBe("kind=store&from=elijahbuchan&look=elijahbuchan");
    baseExpect(new URL(privacy?.href ?? "", page.url()).pathname).toBe(`/${locale}/datenschutz`);
    baseExpect(new URL(report?.href ?? "", page.url()).searchParams.get("url")).toMatch(new RegExp(`/${locale}/p/elijahbuchan$`));
    await expectAllAnswer(page, links);
    // A tap leaves the page for the destination: the history grows by one real page, not by a "#…".
    await creatorFooter(page, locale).getByRole("link", { name: m.privacy, exact: true }).click();
    await baseExpect(page).toHaveURL(new RegExp(`/${locale}/datenschutz#creator-pages$`));
  });

  base(`${locale}: the check mark on Elijah's preview is named an example; the card has his name and line as its alt`, async ({ page }) => {
    await page.goto(`/${locale}/p/elijahbuchan`);
    await baseExpect(page.getByRole("heading", { level: 1 }).first().getByRole("img", { name: m.verifiedExample, exact: true })).toHaveCount(1);
    const alt = await page.locator('meta[property="og:image:alt"]').getAttribute("content");
    const tagline = { en: "Founder of BUCHAN · Ghent", de: "Gründer von BUCHAN · Gent", ar: "مؤسس BUCHAN · غنت" }[locale];
    baseExpect(alt).toBe(`Elijah Buchan${locale === "ar" ? "، " : ", "}${tagline}`);
    await baseExpect(page.locator('meta[name="twitter:image:alt"]')).toHaveAttribute("content", alt ?? "");
    // The card the metadata names is the route's own picture.
    const image = new URL((await page.locator('meta[property="og:image"]').getAttribute("content")) ?? "", page.url());
    baseExpect(image.pathname).toBe(`/${locale}/p/elijahbuchan/opengraph-image`);
    const card = await page.request.get(image.pathname);
    baseExpect(card.status()).toBe(200);
    baseExpect(card.headers()["content-type"]).toBe("image/jpeg");
  });
}

base("ar: BUCHAN's handle keeps its @ in front and the business address its order", async ({ page }) => {
  await page.goto("/ar/p/elijahbuchan");
  const handle = page.locator("main bdi[dir=ltr]", { hasText: /^@buchan$/ });
  await baseExpect(handle.first()).toBeVisible();
  await baseExpect(page.locator("main bdi[dir=ltr]", { hasText: /^info@buchan-official\.com$/ })).toHaveCount(1);
  // Laid out left to right inside the right-to-left line: the "@" stands left of the name.
  const order = await handle.first().evaluate((element) => {
    const text = element.firstChild;
    if (!text) return null;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 1);
    const at = range.getBoundingClientRect().left;
    range.setStart(text, 1);
    range.setEnd(text, 2);
    return at < range.getBoundingClientRect().left;
  });
  baseExpect(order).toBe(true);
});

base("an example page and its project page: real footer links that answer 200, the example's kind and look", async ({ page }) => {
  for (const [path, locale, query] of [
    ["/en/p/journalist", "en", "kind=journalist&from=journalist&look=journalist"],
    ["/de/p/ronja-feldkamp/hafenlicht", "de", "kind=photographer&from=ronja-feldkamp&look=ronja-feldkamp"],
  ] as const) {
    await page.goto(path);
    const links = await footerLinks(page, locale);
    baseExpect(links.filter((link) => link.href.startsWith("#")), path).toEqual([]);
    baseExpect(links.map((link) => link.name), path).toEqual(baseExpect.arrayContaining([MESSAGES[locale].creator.privacy, MESSAGES[locale].creator.report]));
    baseExpect(new URL(links.find((link) => link.name === MESSAGES[locale].creator.report)?.href ?? "", page.url()).searchParams.get("url"), path).toMatch(new RegExp(`${path}$`));
    // With Linkyo's bar under an example the footer drops its own credit; where it shows, it starts that kind.
    const credit = links.find((link) => link.name === MESSAGES[locale].creator.madeWith);
    if (credit) baseExpect(new URL(credit.href, page.url()).searchParams.toString(), path).toBe(query);
    await expectAllAnswer(page, links);
  }
});

test.describe("a creator's own page @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");

  test("every footer link answers 200, the imprint is on the page, and an Arabic handle stays whole @real", async ({ page }) => {
    const { username, email } = uniqueName("trust");
    await createRealAccount({
      email,
      username,
      locale: "ar",
      onboarded: true,
      page: seedPage(username, "ar", { displayName: "ميرا فلد", tagline: "مصممة · @mira_feld" }, [
        { id: "insta", type: "link", title: "إنستغرام", subtitle: "12 ألف متابع · @mira_feld", url: "https://www.instagram.com/mira_feld", visible: true, highlight: false },
      ]),
      legal: { name: "Mira Feld", address: "Hafenstraße 1, 20457 Hamburg", email, phone: "" },
    });
    await page.goto(`/${username}`);
    const links = await footerLinks(page, "ar");
    expect(links.map((link) => link.name)).toEqual([ar.creator.madeWith, ar.creator.imprint, ar.creator.privacy, ar.creator.report]);
    const credit = new URL(links[0]?.href ?? "", page.url());
    expect(credit.pathname).toBe("/ar/signup");
    expect(credit.searchParams.get("from")).toBe(username);
    expect(links[1]?.href).toBe("#imprint");
    expect(new URL(links[3]?.href ?? "", page.url()).searchParams.get("url")).toMatch(new RegExp(`/${username}$`));
    await expectAllAnswer(page, links);
    // Her handle, in her line under the name and under the link, each in its own left-to-right island.
    await expect(page.getByRole("link", { name: /إنستغرام/ }).locator("bdi[dir=ltr]")).toHaveText("@mira_feld");
    await expect(page.locator("p bdi[dir=ltr]", { hasText: /^@mira_feld$/ }).first()).toBeVisible();
    // The card's alt names her and her line.
    await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute("content", "ميرا فلد، مصممة · @mira_feld");
  });
});
