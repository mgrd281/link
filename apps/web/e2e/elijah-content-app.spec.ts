import { expect, test, type Locator } from "@playwright/test";

/**
 * Elijah Buchan's page after the audit (ADR 0094, items 4, 6, 7, 8, 9, 10, 22 and 45): the role, the
 * product in his words and the Members Club's offer up top; five sections in order; Shop opened by the
 * rain card and closed by what an order costs; the shorts led by the proof, without view counts; the
 * collaborations in About; and from the footer, his media kit with the same partners and proof (ADR 0095). Phone and
 * desktop, in de, en and ar.
 */

type Locale = "de" | "en" | "ar";
const LOCALES = ["de", "en", "ar"] as const satisfies readonly Locale[];
const PATH = (locale: Locale) => `/${locale}/p/elijahbuchan`;
// The page's own Shop (in <main>), not the compact bar's copy of it (ADR 0094, audit item 21).
const SHOP = 'main a[href="https://buchan.store/"]';
const CLUB = 'a[href="https://buchan.store/pages/loyalty-program"]';
const PRODUCT = (handle: string) => `https://buchan.store/products/${handle}`;

const COPY: Record<Locale, { sections: string[]; tagline: string; club: RegExp; shipping: RegExp; firstShort: string; collaborations: string; capsule: string; sponsored: string }> = {
  en: {
    sections: ["Shop", "Lookbook", "Videos", "About", "Contact & more"],
    tagline: "Founder of BUCHAN · Ghent",
    club: /^10% off your first order\s*Join the free Members Club · code\sWELCOME10$/,
    shipping: /^Free shipping from €150 · ships worldwide$/,
    firstShort: "Waterproof? We tested it",
    collaborations: "Collaborations",
    capsule: "Capsule collection · 13 stores · 2025",
    sponsored: "Sponsored post",
  },
  de: {
    sections: ["Shop", "Lookbook", "Videos", "Über mich", "Kontakt & mehr"],
    tagline: "Gründer von BUCHAN · Gent",
    club: /^10\s% auf deine erste Bestellung\s*Gratis im Members Club · Code\sWELCOME10$/,
    shipping: /^Preise inkl\. MwSt\. · Versandkostenfrei ab 150\s€ · Weltweiter Versand · Shop auf Englisch$/,
    firstShort: "Wasserdicht? Getestet",
    collaborations: "Kooperationen",
    capsule: "Capsule-Kollektion · 13 Läden · 2025",
    sponsored: "Gesponserter Beitrag",
  },
  ar: {
    sections: ["المتجر", "الإطلالات", "فيديوهات", "نبذة عني", "تواصل والمزيد"],
    tagline: "مؤسس BUCHAN · غنت",
    club: /^خصم 10% على طلبك الأول\s*انضم مجانًا إلى نادي الأعضاء · رمز الخصم\sWELCOME10$/,
    shipping: /^شحن مجاني للطلبات من ⁦150\s€⁩ · شحن لكل العالم · المتجر بالإنجليزية$/,
    firstShort: "مقاومة للماء؟ اختبرناها",
    collaborations: "تعاونات",
    capsule: "تشكيلة كبسولة · 13 متجرًا · 2025",
    sponsored: "منشور مموَّل",
  },
};

/** A heading's words without its number (aria-hidden, shown from layout.work only). */
const headingNames = (headings: Locator) =>
  headings.evaluateAll((elements) =>
    elements.map((heading) =>
      [...heading.childNodes]
        .filter((node) => !(node instanceof HTMLElement && node.getAttribute("aria-hidden") === "true"))
        .map((node) => node.textContent ?? "")
        .join("")
        .trim(),
    ),
  );

for (const locale of LOCALES) {
  test(`${locale}: the role, Shop's destination and the Members Club's offer, without a badge`, async ({ page }) => {
    await page.goto(PATH(locale));
    await expect(page.locator("main").getByText(COPY[locale].tagline, { exact: true }).first()).toBeVisible();
    await expect(page.locator(CLUB).first()).toHaveText(COPY[locale].club);
    // Shop's second line says where it leads; in Arabic the line still runs right to left (it opens with U+200F).
    const destination = page.locator(SHOP).first().locator("span[dir=auto]").nth(1);
    await expect(destination).toContainText("buchan.store");
    expect(await destination.evaluate((element) => getComputedStyle(element).direction)).toBe(locale === "ar" ? "rtl" : "ltr");
  });

  test(`${locale}: five sections, Shop opened by the rain card and closed by what an order costs`, async ({ page }) => {
    await page.goto(PATH(locale));
    const body = page.locator("[data-desk-body]");
    expect(await headingNames(body.locator("h2"))).toEqual(COPY[locale].sections);
    const shop = body.locator("section").first();
    const links = await shop.locator("a:visible").evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute("href")));
    // The rain card's jacket, then BUCHAN's three own clips, each leading to the product it shows (ADR 0094, the clips'
    // own spec: own-clips-app), then the four products.
    const products = [
      PRODUCT("cheetah-rain-jacket-water-reactive"),
      PRODUCT("water-reactive-cheetah-rain-jacket-pink"),
      PRODUCT("water-reactive-cheetah-puffer-brown"),
      PRODUCT("reversible-buchan-fleece-brown-black"),
      PRODUCT("water-reactive-cheetah-rain-jacket-burgundy"),
      PRODUCT("buchan-bracelet"),
      PRODUCT("buchan-bram-fleece"),
      PRODUCT("reversible-beanie-black-1"),
    ];
    // The section's way to every product (ADR 0094, audit item 25): at the end of its title's row on the canvas, the
    // section's last link everywhere else.
    const all = "https://buchan.store/collections/all";
    expect(links).toEqual((page.viewportSize()?.width ?? 0) >= 1120 ? [all, ...products] : [...products, all]);
    // Regular prices only, on the four product tiles (the clips carry none): €139, €34, €129, €34.
    const prices = await shop.locator("ul > li[data-block] a").evaluateAll((anchors) => anchors.map((anchor) => (anchor.textContent.match(/\d+/g) ?? []).join(" ")));
    expect(prices.map((text) => text.split(" ").at(-1))).toEqual(["139", "34", "129", "34"]);
    // The line under the products, directly below them, in the page's muted text.
    const line = shop.getByText(COPY[locale].shipping);
    await expect(line).toBeVisible();
    const grid = await shop.locator("ul:has(li[data-block])").boundingBox();
    const under = await line.boundingBox();
    expect(under?.y ?? 0).toBeGreaterThanOrEqual((grid?.y ?? Infinity) + (grid?.height ?? 0));
  });

  test(`${locale}: the collaborations close About, the shoes linked to their shorts`, async ({ page }) => {
    await page.goto(PATH(locale));
    const about = page.locator("[data-desk-body] section").nth(3);
    await expect(about.getByText(COPY[locale].collaborations, { exact: true })).toBeVisible();
    // In this order, whatever else a name's tile says.
    const text = await about.evaluate((element) => element.textContent);
    const at = ["Joost Klein", "America Today", "ACID", "KBC"].map((name) => text.indexOf(name));
    expect(at.every((index) => index > text.indexOf(COPY[locale].collaborations))).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    await expect(about.getByRole("link", { name: "Joost Klein" })).toHaveAttribute("href", "https://www.youtube.com/shorts/1FZKItC8NYw");
    await expect(about.getByRole("link", { name: "ACID" })).toHaveAttribute("href", "https://www.youtube.com/shorts/GCsu4zFa_9E");
    // Each with what it was, under its name (audit item 10): the capsule's 13 stores, the sponsored post said as one.
    await expect(about.getByText(COPY[locale].capsule, { exact: true })).toBeVisible();
    await expect(about.getByText(COPY[locale].sponsored, { exact: true })).toBeVisible();
  });

  test(`${locale}: after Contact & more, the footer leads to his media kit, which names the same partners and proof (ADR 0095)`, async ({ page }) => {
    await page.goto(PATH(locale));
    // Outside the sections: the page's own five stay as they are, and the kit's way in is in the footer, once.
    expect(await headingNames(page.locator("[data-desk-body] h2"))).toEqual(COPY[locale].sections);
    await expect(page.locator("[data-desk-body] a[data-kit-link]")).toHaveCount(0);
    const link = page.locator("footer a[data-kit-link]");
    await expect(link).toHaveCount(1);
    await page.goto((await link.getAttribute("href")) ?? "");
    // The kit's collaborations are the page's, in its own order (the ones on record with their year first), and the
    // shoes keep their shorts as proof.
    const rows = page.locator("#collaborations li");
    await expect(rows).toHaveCount(4);
    const names = await rows.evaluateAll((items) => items.map((item) => item.textContent));
    expect(["America Today", "KBC", "Joost Klein", "ACID"].map((name) => names.findIndex((text) => text.includes(name)))).toEqual([0, 1, 2, 3]);
    await expect(rows.nth(2).locator("a")).toHaveAttribute("href", "https://www.youtube.com/shorts/1FZKItC8NYw");
    await expect(rows.nth(3).locator("a")).toHaveAttribute("href", "https://www.youtube.com/shorts/GCsu4zFa_9E");
  });

  for (const width of [360, 390]) {
    test(`${locale} at ${String(width)} px: the shorts open with the proof, whole, and show no view counts`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(PATH(locale));
      // The Videos section's shorts (its third section); Shop's own clips are short-sized too, and come first.
      const cards = page.locator("[data-desk-body] section").nth(2).locator("li:has(.aspect-short)");
      await expect(cards).toHaveCount(5);
      const first = cards.first().locator(":scope > p");
      await expect(first).toHaveText(COPY[locale].firstShort);
      // Not cut by its two-line clamp: the keyword leads, and the whole title shows.
      expect(await first.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(4);
      await expect(cards.locator(".bottom-2")).toHaveCount(0);
    });
  }
}
