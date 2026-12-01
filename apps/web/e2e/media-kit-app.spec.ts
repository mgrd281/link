import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

/**
 * The media kit of Elijah Buchan's prepared page (ADR 0095, `/<l>/p/elijahbuchan/media-kit`), as a brand meets it
 * on a phone and a laptop and on paper, in en, de and ar: the outline and the figures, no sideways scroll from 320 px
 * on, the headline numbers in the first screen, the solid bar, axe (WCAG 2.2 AA), nothing loaded from elsewhere and
 * no cookie, the pre-written enquiry, the e-mail's copy button, the "still to add" panel of a prepared kit, the PDF
 * button's fallback where a browser cannot print, and A4: what paper hides, the name's size, at most two pages. And the
 * way in (P5): the page's footer leads to the kit, which has its own link preview card and is never indexed.
 */

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar } as const;
const LOCALES = ["en", "de", "ar"] as const satisfies readonly Locale[];
const PATH = (locale: Locale) => `/${locale}/p/elijahbuchan/media-kit`;
const WCAG = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

const COPY: Record<Locale, { h2: string[]; figure: string }> = {
  en: { h2: ["Reach", "Past collaborations", "Selected work", "Work with Elijah Buchan"], figure: "83.1K" },
  de: { h2: ["Reichweite", "Bisherige Kooperationen", "Ausgewählte Arbeiten", "Zusammenarbeit mit Elijah Buchan"], figure: "83,1 Tsd." },
  ar: { h2: ["الوصول", "تعاونات سابقة", "أعمال مختارة", "للتعاون مع Elijah Buchan"], figure: "83.1 ألف" },
};

/** Loads the kit, scrolls to its end so every lazy picture loads, and back to the top. */
async function open(page: Page, locale: Locale): Promise<void> {
  const response = await page.goto(PATH(locale));
  expect(response?.status()).toBe(200);
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += window.innerHeight) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForLoadState("networkidle");
}

/** Elements of the kit that stand out of the viewport sideways (anything drawn, sr-only text aside). */
const sideways = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const out: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>("[data-media-kit] *")) {
      const box = element.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue;
      if (box.right > width + 0.5 || box.left < -0.5) out.push(`${element.tagName.toLowerCase()} ${element.textContent.slice(0, 30)} (${Math.round(box.left)}–${Math.round(box.right)} of ${width})`);
    }
    return { scroll: document.documentElement.scrollWidth - width, out };
  });

for (const locale of LOCALES) {
  const words = MESSAGES[locale].mediaKit;

  test.describe(`media kit, ${locale}`, () => {
    test("its outline, its figures and its direction; the enquiry and the panel of a prepared kit", async ({ page }) => {
      await open(page, locale);
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      await expect(page.locator("h1")).toHaveText(/^Elijah Buchan/);
      await expect(page.locator("h1")).toHaveCount(1);
      // The section numbers are aria-hidden: the names alone.
      const h2 = await page.locator("main h2").evaluateAll((headings) =>
        headings.map((heading) =>
          [...heading.childNodes]
            .filter((node) => !(node instanceof HTMLElement && node.getAttribute("aria-hidden") === "true"))
            .map((node) => node.textContent ?? "")
            .join("")
            .trim(),
        ),
      );
      expect(h2).toEqual(COPY[locale].h2);
      const figure = page.locator('[data-kit-reach="tiktok"] [data-kit-figure]');
      await expect(figure).toHaveAttribute("value", "83117");
      expect((await figure.textContent())?.replace(/\s/g, " ")).toBe(COPY[locale].figure);
      await expect(page.locator('[data-kit-reach="youtube"]')).toHaveCount(0);
      for (const enquiry of await page.locator("a[data-kit-enquiry]").all()) await expect(enquiry).toHaveAttribute("href", /^mailto:info@buchan-official\.com\?subject=/);
      await expect(page.locator("[data-kit-invite]")).toBeVisible();
      await expect(page.locator("[data-kit-invite]")).toContainText(words.fill.invite.title);
      await expect(page.locator("[data-kit-placeholder]")).toHaveCount(0);
    });

    test("no sideways scroll at 320, 360, 390, 768 and 1440 px", async ({ page }) => {
      await open(page, locale);
      for (const width of [320, 360, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        const found = await sideways(page);
        expect(found.scroll, `scrolls sideways at ${String(width)} px`).toBeLessThanOrEqual(0);
        expect(found.out, `stands out at ${String(width)} px`).toEqual([]);
      }
    });

    test("the headline numbers are in the first screen, on a phone and on a laptop", async ({ page }) => {
      for (const viewport of [
        { width: 390, height: 664 },
        { width: 1440, height: 800 },
      ]) {
        await page.setViewportSize(viewport);
        await page.goto(PATH(locale));
        const bottom = await page.locator("[data-kit-figure]").first().evaluate((element) => element.getBoundingClientRect().bottom);
        expect(bottom, `${String(viewport.width)} × ${String(viewport.height)}`).toBeLessThanOrEqual(viewport.height);
      }
    });

    test("the bar sticks to the top on a solid background", async ({ page }) => {
      await open(page, locale);
      const bar = page.locator("header[data-kit-bar]");
      await expect(bar).toHaveCSS("position", "sticky");
      await expect(bar).toHaveCSS("top", "0px");
      const background = await bar.evaluate((element) => getComputedStyle(element).backgroundColor);
      expect(background).not.toMatch(/rgba\(.*,\s*0(\.\d+)?\)$|transparent/);
      await page.evaluate(() => window.scrollTo(0, 1200));
      await expect.poll(() => bar.evaluate((element) => Math.round(element.getBoundingClientRect().top))).toBe(0);
    });

    test("axe finds nothing (WCAG 2.2 AA)", async ({ page }) => {
      await open(page, locale);
      const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
      expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`)).toEqual([]);
    });

    test("nothing loads from another origin, and no cookie is set", async ({ page, context, baseURL }) => {
      const origin = new URL(baseURL ?? "http://localhost:3100").origin;
      const foreign: string[] = [];
      page.on("request", (request) => {
        const url = request.url();
        if (/^https?:/.test(url) && new URL(url).origin !== origin) foreign.push(url);
      });
      await open(page, locale);
      expect(foreign).toEqual([]);
      expect(await context.cookies()).toEqual([]);
    });

    test("the e-mail's copy button copies the address", async ({ page, context }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await open(page, locale);
      await page.getByRole("button", { name: words.contact.copy }).click();
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("info@buchan-official.com");
    });

    test("where print() does nothing (an in-app browser), the button says so and offers the link", async ({ page }) => {
      await page.addInitScript(() => {
        window.print = () => undefined;
      });
      await open(page, locale);
      const save = page.locator("#contact").getByRole("button", { name: words.pdf.save });
      await save.click();
      await expect(page.locator("#contact").getByRole("status")).toHaveText(words.pdf.unsupported, { timeout: 1500 });
      await expect(page.locator("#contact").getByRole("button", { name: words.pdf.copyLink })).toBeVisible();
    });

    test("on paper: no bar, no buttons, no panel; the name in display-sm; two A4 pages at most", async ({ page }) => {
      await open(page, locale);
      await page.emulateMedia({ media: "print" });
      await expect(page.locator("header[data-kit-bar]")).toBeHidden();
      await expect(page.locator("[data-kit-invite]")).toBeHidden();
      for (const button of await page.locator("main button").all()) await expect(button).toBeHidden();
      await expect(page.locator("a[data-kit-enquiry]")).toHaveCount(3);
      for (const enquiry of await page.locator("a[data-kit-enquiry]").all()) await expect(enquiry).toBeHidden();
      const sizes = await page.evaluate(() => {
        const probe = document.createElement("span");
        probe.style.fontSize = "var(--text-display-sm)";
        document.body.append(probe);
        const expected = getComputedStyle(probe).fontSize;
        probe.remove();
        return { expected, h1: getComputedStyle(document.querySelector("h1") ?? document.body).fontSize };
      });
      expect(sizes.h1).toBe(sizes.expected);
      const pdf = await page.pdf({ format: "A4", preferCSSPageSize: true });
      expect((pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBeLessThanOrEqual(2);
      // For review (the scratchpad of whoever runs it): the kit on paper.
      if (process.env.KIT_PRINT_SHOT) await page.screenshot({ path: `${process.env.KIT_PRINT_SHOT}/kit-print-${locale}-${test.info().project.name}.png`, fullPage: true });
    });
  });
}

test("a page without a kit answers not found, with the way to the page", async ({ page }) => {
  const response = await page.goto("/de/p/journalist/media-kit");
  expect(response?.status()).toBe(404);
  await expect(page.locator("h1")).toHaveText(de.mediaKit.notFound.title);
  await expect(page.locator("a[data-kit-back]")).toHaveAttribute("href", "/de/p/journalist");
  // Its page has no way to a kit either.
  await page.goto("/de/p/journalist");
  await expect(page.locator("a[data-kit-link]")).toHaveCount(0);
});

for (const locale of LOCALES) {
  const words = MESSAGES[locale].mediaKit;

  test(`${locale}: the page's footer leads to its kit ("${words.footerLink}"), first, and the way back leads home`, async ({ page }) => {
    // A stored choice keeps the privacy notice away while the test scrolls to the footer.
    await page.addInitScript(() => window.localStorage.setItem("linkyo.privacy.v1", "essential"));
    await page.goto(`/${locale}/p/elijahbuchan`);
    const footer = page.locator("footer").filter({ has: page.locator("a[data-kit-link]") });
    await expect(footer).toHaveCount(1);
    const link = footer.locator("a[data-kit-link]");
    await expect(link).toHaveText(words.footerLink);
    await expect(link).toHaveAttribute("href", PATH(locale));
    // First in the footer, before "Made with Linkyo" and the legal links.
    expect(await footer.locator("a[href]").first().getAttribute("data-kit-link")).not.toBeNull();
    await link.scrollIntoViewIfNeeded();
    await link.click();
    await expect(page).toHaveURL((address) => address.pathname === PATH(locale));
    await expect(page.locator("h1")).toHaveText(/^Elijah Buchan/);
    // The kit leads back through its bar, never to itself from its own footer.
    await expect(page.locator("a[data-kit-link]")).toHaveCount(0);
    await page.locator("header[data-kit-bar] a").first().click();
    await expect(page).toHaveURL((address) => address.pathname === `/${locale}/p/elijahbuchan`);
  });

  test(`${locale}: the kit has its own card, named with its own alt, and is never indexed`, async ({ page }) => {
    await page.goto(PATH(locale));
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex, nofollow/);
    const alt = words.meta.imageAlt.replace("{name}", "Elijah Buchan");
    await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute("content", alt);
    await expect(page.locator('meta[name="twitter:image:alt"]')).toHaveAttribute("content", alt);
    const image = new URL((await page.locator('meta[property="og:image"]').getAttribute("content")) ?? "", page.url());
    expect(image.pathname).toBe(`${PATH(locale)}/opengraph-image`);
    const card = await page.request.get(image.pathname);
    expect(card.status()).toBe(200);
    expect(card.headers()["content-type"]).toBe("image/jpeg");
    expect((await card.body()).length).toBeLessThan(300_000);
  });
}
