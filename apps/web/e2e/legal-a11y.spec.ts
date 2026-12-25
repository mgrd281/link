import { expect, test, type Locator } from "@playwright/test";

import { AVV_NOT_OPEN } from "../src/features/legal/avv";
import { AVV_NEWEST, AVV_VERSIONS, avvHref, bookingTermsHref } from "../src/features/legal/avv-versions";
import { BOOKING_TERMS_NOT_OPEN } from "../src/features/legal/booking-terms";
import { legalReady } from "../src/features/legal/company";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };
import { applyCell, axe, matrix } from "./matrix";
import { ROUTES } from "./routes";

/**
 * Linkyo's legal pages and the footer links to them, in a demo build (no accounts, no payments).
 * Axe for the four pages runs in a11y.spec.ts (routes.ts) on every locale and colour scheme.
 */

/**
 * The legal pages a demo build has: the four the routes list names. The withdrawal policy
 * (/widerrufsbelehrung) and "Vertrag widerrufen" (/widerruf) only exist where contracts can be made,
 * so without payments they answer 404 and are not listed.
 */
const LEGAL_ROUTES = ROUTES.filter((route) => ["/impressum", "/datenschutz", "/agb", "/avv"].includes(route));

const NAMES = {
  de: ["Impressum", "Datenschutz", "AGB", "Auftragsverarbeitung"],
  en: ["Imprint", "Privacy", "Terms", "Data processing"],
  ar: ["بيانات النشر", "الخصوصية", "الشروط", "معالجة البيانات"],
} as const;

/** `draft`: the page says that its text is not fully released. The owner released the contract for data processing by name. */
const PAGES = [
  { path: "impressum", title: { de: "Impressum", en: "Imprint", ar: "بيانات النشر" }, text: "Angaben gemäß § 5 DDG", draft: true },
  { path: "datenschutz", title: { de: "Datenschutzerklärung", en: "Privacy policy", ar: "سياسة الخصوصية" }, text: "Verantwortlicher", draft: true },
  { path: "agb", title: { de: "Allgemeine Geschäftsbedingungen", en: "Terms and conditions", ar: "الشروط والأحكام" }, text: "§ 1 Geltungsbereich", draft: true },
  { path: "avv", title: { de: "Vertrag zur Auftragsverarbeitung", en: "Data processing agreement", ar: "اتفاقية معالجة البيانات" }, text: "§ 1 Worum es geht", draft: false },
] as const;

/** The part "Terminbuchung" of the AGB alone, in the version a creator accepts with the contract (ADR 0142). */
const TERMS = `/agb/terminbuchung/${AVV_NEWEST}`;

/** Every link in this part of the page shows no line under it, also on hover. */
async function noUnderlines(scope: Locator) {
  const links = scope.getByRole("link");
  for (let index = 0; index < (await links.count()); index += 1) {
    const link = links.nth(index);
    expect(await link.evaluate((element) => getComputedStyle(element).textDecorationLine)).toBe("none");
  }
}

for (const [locale, path] of [
  ["de", "/de"],
  ["en", "/en/templates"],
  ["ar", "/ar/signup"],
] as const) {
  test(`footer of ${path} names the legal pages (links only with real company data), no contract links`, async ({ page }) => {
    await page.goto(path);
    const footer = page.getByRole("contentinfo");
    for (const name of NAMES[locale]) {
      await expect(footer.getByText(name, { exact: true })).toBeVisible();
      await expect(footer.getByRole("link", { name, exact: true })).toHaveCount(legalReady ? 1 : 0);
    }
    for (const contract of ["Vertrag widerrufen", "Verträge hier kündigen", "Withdraw from contract", "Cancel contracts here"]) {
      await expect(page.getByText(contract)).toHaveCount(0);
    }
    await noUnderlines(footer);
  });
}

for (const { path, title, text, draft } of PAGES) {
  for (const locale of ["de", "en", "ar"] as const) {
    test(`/${locale}/${path} shows the German text under a localized title${draft ? ", as a draft" : ""}, not indexed`, async ({ page }) => {
      const response = await page.goto(`/${locale}/${path}`);
      expect(response?.status()).toBe(200);
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { level: 1, name: title[locale] })).toBeVisible();
      await expect(main.getByRole("note")).toHaveCount(draft || !legalReady ? 1 : 0);
      const german = main.locator('[lang="de"]');
      await expect(german).toHaveAttribute("dir", "ltr");
      await expect(german.getByText(text).first()).toBeVisible();
      if (locale === "de") await expect(main.getByText("Verbindlich ist die deutsche Fassung")).toHaveCount(0);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
      await noUnderlines(main);
    });
  }
}

test("the withdrawal policy does not exist without payments", async ({ page }) => {
  const response = await page.goto("/de/widerrufsbelehrung");
  expect(response?.status()).toBe(404);
});

test.describe("the contract for data processing (/avv, ADR 0142)", () => {
  test("every version has an address of its own, and an address without a version is not found", async ({ page }) => {
    for (const path of ["/avv", avvHref(AVV_NEWEST)]) {
      const response = await page.goto(`/de${path}`);
      expect(response?.status(), path).toBe(200);
      const german = page.getByRole("main").locator('[lang="de"]');
      await expect(german.getByText(`Fassung ${AVV_NEWEST}`, { exact: true })).toBeVisible();
      await expect(german.getByRole("heading", { name: "Anlage 3: Technische und organisatorische Maßnahmen" })).toBeVisible();
      // Whether bookings are open is said above the contract, not in it.
      await expect(german.getByText(AVV_NOT_OPEN, { exact: true })).toHaveCount(process.env.NEXT_PUBLIC_BOOKINGS === "1" ? 0 : 1);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`/de${path}$`));
    }
    for (const version of ["2020-01-01", "2026-12-20", "x"]) expect((await page.goto(`/de/avv/${version}`))?.status(), version).toBe(404);
  });

});

test.describe("the part of the AGB on bookings, in one version (/agb/terminbuchung/<version>, ADR 0142)", () => {
  /** In the version that had no way to withdraw, and only there. */
  const BAN = "dürfen Sie Verbrauchern deshalb zurzeit nicht über die Terminbuchung anbieten";

  test("every version stands alone at its own address, with the way to the whole AGB", async ({ page }) => {
    for (const version of AVV_VERSIONS) {
      const path = bookingTermsHref("de", version);
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      const main = page.getByRole("main");
      const german = main.locator('[lang="de"]');
      await expect(german.getByText(`Fassung ${version}, dieselbe wie beim Vertrag zur Auftragsverarbeitung.`, { exact: true })).toBeVisible();
      await expect(german.getByText(BAN)).toHaveCount(version === "2026-12-25" ? 1 : 0);
      await expect(main.getByText("§ 1 Geltungsbereich")).toHaveCount(0);
      // Whether bookings are open is said above the part, not in it.
      await expect(german.getByText(BOOKING_TERMS_NOT_OPEN, { exact: true })).toHaveCount(process.env.NEXT_PUBLIC_BOOKINGS === "1" ? 0 : 1);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${path}$`));
    }
    await page.getByRole("main").getByRole("link", { name: de.legal.wholeTerms }).click();
    await expect(page).toHaveURL(/\/de\/agb$/);
    await expect(page.getByRole("main").getByText("§ 1 Geltungsbereich")).toBeVisible();
    for (const version of ["2020-01-01", "2026-12-20", "x"]) expect((await page.goto(`/de/agb/terminbuchung/${version}`))?.status(), version).toBe(404);
  });

  for (const cell of matrix({ schemes: ["light", "dark"], motions: ["reduce"] })) {
    test(`axe: ${bookingTermsHref(cell.locale, AVV_NEWEST)} (${cell.scheme})`, async ({ page }) => {
      const { legal } = { de, en, ar }[cell.locale];
      await applyCell(page, cell);
      await page.goto(bookingTermsHref(cell.locale, AVV_NEWEST));
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { level: 1, name: legal.titles.bookingTerms })).toBeVisible();
      await expect(main.getByText(legal.german)).toHaveCount(cell.locale === "de" ? 0 : 1);
      expect((await main.getByRole("link", { name: legal.wholeTerms }).boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await noUnderlines(main);
      expect(await axe(page)).toEqual([]);
    });
  }
});

test.describe("on paper", () => {
  const texts = [
    { path: "/avv", text: "§ 1 Worum es geht" },
    { path: TERMS, text: `Fassung ${AVV_NEWEST}, dieselbe` },
  ];
  for (const { locale, legal, path, text } of Object.entries({ de, en, ar }).flatMap(([locale, { legal }]) => texts.map((each) => ({ locale, legal, ...each })))) {
    test(`/${locale}${path} prints from its button, without the site around it`, async ({ page }) => {
      await page.addInitScript(() => {
        Object.assign(window, { prints: 0, print: () => ((window as unknown as { prints: number }).prints += 1) });
      });
      await page.goto(`/${locale}${path}`);
      const main = page.getByRole("main");
      const button = main.getByRole("button", { name: legal.print });
      await expect(button).toBeVisible();
      await expect(async () => {
        await button.click();
        expect(await page.evaluate(() => (window as unknown as { prints: number }).prints)).toBeGreaterThan(0);
      }).toPass();

      await page.emulateMedia({ media: "print", colorScheme: "dark" });
      await expect(page.locator("header")).toBeHidden();
      await expect(page.locator("footer")).toBeHidden();
      await expect(button).toBeHidden();
      await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(main.getByText(text)).toBeVisible();
      await expect(main.getByRole("link")).toHaveCount(0);
      // Dark words on white, also from a dark screen.
      const contrast = await main.evaluate((element) => {
        // The red part of "rgb(10, 10, 11)": enough to tell ink from paper.
        const light = (color: string) => Number(/\d+/.exec(color)?.[0] ?? -1);
        return { paper: light(getComputedStyle(element).backgroundColor), words: [...element.querySelectorAll("h1, h2, h3, p, li")].map((each) => light(getComputedStyle(each).color)) };
      });
      expect(contrast.paper).toBe(255);
      expect(Math.max(...contrast.words)).toBeLessThan(20);
      // Block flow only: where a page ends, Chromium draws the rows of a grid over each other.
      expect(await main.evaluate((element) => [...element.querySelectorAll("*")].filter((each) => getComputedStyle(each).display.includes("grid")).map((each) => each.tagName))).toEqual([]);
      // In English and Arabic the note that the German text is the binding one stays on the paper.
      await expect(main.getByText(legal.german)).toHaveCount(locale === "de" ? 0 : 1);
      if (locale !== "de") await expect(main.getByText(legal.german)).toBeVisible();
    });
  }
});

for (const { route, heading } of [
  { route: "/datenschutz", heading: "Terminbuchung auf Creator-Seiten" },
  { route: "/agb", heading: "Terminbuchung" },
]) {
  test(`${route}#terminbuchung lands on its heading, below the header`, async ({ page }) => {
    for (const locale of ["de", "ar"]) {
      await page.goto(`/${locale}${route}#terminbuchung`);
      const target = page.locator("#terminbuchung");
      await expect(target).toHaveText(heading);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const gap = () => target.evaluate((element) => Math.round(element.getBoundingClientRect().top - (document.querySelector("header")?.getBoundingClientRect().bottom ?? 0)));
      await expect.poll(gap, { message: `/${locale}${route}: under the header, not behind it` }).toBeGreaterThanOrEqual(0);
      expect(await gap()).toBeLessThan(120);
    }
  });
}

/**
 * On a phone no legal page scrolls sideways and no title is wider than its box. The German titles
 * hold words of 20 letters ("Geschäftsbedingungen", "Datenschutzerklärung") that at the large title
 * size are wider than a 360 or 390 px column: the title was clipped and the whole page grew to 405 px.
 * 320 px is the narrowest phone still in use; the same rule must hold there, where the longest word is
 * wider than the column even at the phone's title size and has to break.
 */
test.describe("on a phone, no legal page scrolls sideways or clips its title", () => {
  test.skip(({ isMobile }) => isMobile, "sets its own phone widths");

  test("the routes list names the four legal pages of a demo build", () => {
    expect(LEGAL_ROUTES).toEqual(["/impressum", "/datenschutz", "/agb", "/avv"]);
  });

  for (const [locale, { legal }] of Object.entries({ de, en, ar })) {
    test(`/${locale}/avv keeps its print button inside a 320 px screen with letters twice their size`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(`/${locale}/avv`);
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      const button = page.getByRole("main").getByRole("button", { name: legal.print });
      const box = await button.boundingBox();
      expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? Infinity)).toBeLessThanOrEqual(320);
      expect(await button.evaluate((element) => element.scrollWidth - element.clientWidth), "its words fit").toBeLessThanOrEqual(0);
    });
  }

  for (const width of [320, 360, 390]) {
    for (const locale of ["de", "en", "ar"] as const) {
      for (const route of [...LEGAL_ROUTES, TERMS]) {
        test(`/${locale}${route} at ${String(width)} px`, async ({ page }) => {
          await page.setViewportSize({ width, height: 800 });
          const response = await page.goto(`/${locale}${route}`);
          expect(response?.status()).toBe(200);
          const measured = await page.evaluate(() => {
            const title = document.querySelector("main h1");
            // Any text in the page that is wider than the box that holds it (a long word with nowhere to break).
            const wider = [...document.querySelectorAll("main *")]
              .filter((element) => !element.classList.contains("sr-only") && element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1)
              .map((element) => `${element.tagName.toLowerCase()} ${element.textContent.trim().slice(0, 30)}`);
            return {
              overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
              titleRight: title ? Math.round(title.getBoundingClientRect().right) : null,
              wider,
            };
          });
          expect(measured.overflow, "the page does not scroll sideways").toBeLessThanOrEqual(0);
          expect(measured.titleRight, "the title ends inside the screen").not.toBeNull();
          expect(measured.titleRight ?? 0, "the title ends inside the screen").toBeLessThanOrEqual(width);
          expect(measured.wider, "no text is wider than its box").toEqual([]);
        });
      }
    }
  }
});
