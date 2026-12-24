import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { enterDemoCode } from "./auth";

/** The template gallery (/templates) and its example pages. */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** The typeface files a page fetches, by address, with their size. Call before the first navigation. */
function typefaces(page: Page): { names: () => string[]; bytes: () => Promise<number> } {
  const files = new Map<string, Promise<number>>();
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.endsWith(".woff2")) files.set(pathname, response.body().then((body) => body.length));
  });
  return {
    names: () => [...files.keys()].map((path) => path.split("/").at(-1) ?? path),
    bytes: async () => (await Promise.all(files.values())).reduce((sum, size) => sum + size, 0),
  };
}

/** The gallery's list of designs (it stands twice, once for phones; only the one on screen has a role). */
const designs = (page: Page, label = "Filter by design") => page.getByRole("combobox", { name: label });
/** The number a design or a category carries: "Nocturne · 21", "All21". */
const figure = (text: string | null) => Number(text?.match(/(\d+)\s*$/)?.[1]);
/** Everything has come to rest: nobody reads a card halfway through its entrance. */
const atRest = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity));

test.describe("template gallery", () => {
  test("shows all templates, filters by category and is accessible", async ({ page }) => {
    await page.goto("/en/templates");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/among \d+ example pages/);
    const cards = page.getByRole("button", { name: /^Preview / });
    // The grid shows the first twelve; the line under it counts them all.
    const total = Number((await page.getByText(/^12 of \d+ example pages$/).textContent())?.match(/of (\d+)/)?.[1]);
    expect(total).toBeGreaterThanOrEqual(40);
    await page.getByRole("button", { name: /^Local businesses/ }).click();
    await expect(page.getByRole("button", { name: /^Local businesses/ })).toHaveAttribute("aria-pressed", "true");
    await expect(cards.first()).toBeVisible();
    expect(await cards.count()).toBeLessThan(20);
    await expect(page.getByRole("button", { name: /^Preview Bäckerei Sonnenkorn – / }).last()).toBeVisible();
    // Contrast is measured at rest: a card caught halfway through its entrance fade is not what people read.
    await page.waitForFunction(() =>
      document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
    );
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
  });

  test("search, language and category narrow the grid; nothing found offers a reset", async ({ page }) => {
    await page.goto("/en/templates");
    const cards = page.getByRole("button", { name: /^Preview / });
    const all = await cards.count();
    const search = page.getByRole("searchbox", { name: "Search templates" });
    await search.fill("backerei");
    await expect(page.getByRole("button", { name: /^Preview Bäckerei Sonnenkorn – / })).toBeVisible();
    expect(await cards.count()).toBeLessThan(5);
    await search.fill("");
    await expect(cards).toHaveCount(all);

    await page.getByRole("radiogroup", { name: "Page language" }).getByRole("radio", { name: /^Arabic/ }).click();
    await expect(page.getByRole("button", { name: /^Preview آدم نور – / })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Preview Bäckerei Sonnenkorn – / })).toHaveCount(0);
    // The category chips count what the other filters leave.
    await expect(page.getByRole("button", { name: /^Local businesses/ })).toContainText(/\d/);

    await search.fill("zzzz nothing");
    await expect(page.getByText("No matching template")).toBeVisible();
    await page.getByRole("button", { name: "Show all templates" }).click();
    await expect(cards).toHaveCount(all);
    await expect(search).toHaveValue("");
  });

  test("the grid shows twelve, then twelve more on demand; focus moves to the first new card; a filter starts over", async ({ page }) => {
    await page.goto("/en/templates");
    const grid = page.locator("#gallery ul").first();
    const cards = grid.getByRole("button", { name: /^Preview / });
    await expect(cards).toHaveCount(12);
    const progress = page.getByText(/^12 of \d+ example pages$/);
    await expect(progress).toBeVisible();
    const total = Number((await progress.textContent())?.match(/of (\d+)/)?.[1]);
    expect(total).toBeGreaterThan(24);
    await page.getByRole("button", { name: "Show 12 more example pages" }).click();
    await expect(cards).toHaveCount(24);
    await expect(page.getByText(`24 of ${total} example pages`)).toBeVisible();
    // Keyboards carry on at the first new card.
    await expect(cards.nth(12)).toBeFocused();
    // A filter starts over at twelve (or fewer).
    await page.getByRole("radiogroup", { name: "Page language" }).getByRole("radio", { name: /^German/ }).click();
    expect(await cards.count()).toBeLessThanOrEqual(12);
    // To the end: no button once everything is shown.
    await page.getByRole("radiogroup", { name: "Page language" }).getByRole("radio", { name: "All languages" }).click();
    for (let shown = 12; shown < total; shown += 12) await page.getByRole("button", { name: /^Show \d+ more example pages?$/ }).click();
    await expect(cards).toHaveCount(total);
    await expect(page.getByRole("button", { name: /^Show \d+ more example pages?$/ })).toHaveCount(0);
  });

  test("the preview flips through the examples and closes with Escape", async ({ page }) => {
    await page.goto("/en/templates");
    await page.getByRole("button", { name: /^Local businesses/ }).click();
    await page.getByRole("button", { name: /^Preview Bäckerei Sonnenkorn – / }).click();
    const dialog = page.getByRole("dialog");
    const frame = dialog.locator("iframe");
    await expect(frame).toHaveAttribute("src", "/de/p/baeckerei-sonnenkorn");
    // Focus is on the dialog (not inside the page frame), so the keys work right away.
    await page.keyboard.press("ArrowRight");
    await expect(frame).not.toHaveAttribute("src", "/de/p/baeckerei-sonnenkorn");
    await page.keyboard.press("ArrowLeft");
    await expect(frame).toHaveAttribute("src", "/de/p/baeckerei-sonnenkorn");
    await dialog.getByRole("button", { name: "Next template" }).first().click();
    await expect(frame).not.toHaveAttribute("src", "/de/p/baeckerei-sonnenkorn");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("the wall of pages is the sign-in screen's, standing still; nothing overflows", async ({ page }) => {
    await page.goto("/en/templates");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    // The same tilted wall of page captures as beside the sign-in form, but nothing in it moves.
    const wall = page.locator(".mk-wall").first();
    await expect(wall).toBeVisible();
    await expect(wall.locator("img").first()).toBeVisible();
    expect(await page.locator(".mk-marquee-y").count()).toBe(0);
    await expect(page.getByRole("button", { name: /^(Pause|Play) motion$/ })).toHaveCount(0);
  });

  test("a previewed page scrolls down by itself, and stops for good when the visitor scrolls", async ({ page }) => {
    await page.goto("/en/templates");
    await page.getByRole("button", { name: /^Preview / }).first().click();
    const frame = page.locator('iframe[title^="Page preview"]');
    const scrolled = () => frame.evaluate((element) => (element as HTMLIFrameElement).contentWindow?.scrollY ?? 0);
    await expect.poll(scrolled, { timeout: 10_000 }).toBeGreaterThan(80);
    // The visitor takes over: one turn of the wheel in the page, and it stays where they leave it.
    const box = await frame.boundingBox();
    if (!box) throw new Error("no preview frame");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(400);
    const at = await scrolled();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(1200);
    expect(Math.abs((await scrolled()) - at)).toBeLessThan(4);
  });

  test("with reduced motion a previewed page stays at the top", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/en/templates");
    await page.getByRole("button", { name: /^Preview / }).first().click();
    const frame = page.locator('iframe[title^="Page preview"]');
    await expect(frame).toBeVisible();
    await page.waitForTimeout(2500);
    expect(await frame.evaluate((element) => (element as HTMLIFrameElement).contentWindow?.scrollY ?? 0)).toBe(0);
  });

  test("well-known people are listed too, labelled as concepts, and start with their look", async ({ page }) => {
    await page.goto("/en/templates");
    await page.getByRole("button", { name: /^Famous people/ }).click();
    const found = Number((await page.getByText(/^\d+ example pages?$/).textContent())?.match(/\d+/)?.[0]);
    expect(found).toBeGreaterThanOrEqual(13);
    // Twelve at first, the rest one tap away.
    await page.getByRole("button", { name: /^Show \d+ more example pages?$/ }).click();
    await page.getByRole("button", { name: /^Preview Lionel Messi – / }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator('iframe[title="Page preview: Lionel Messi"]')).toHaveAttribute("src", "/en/p/messi");
    await expect(dialog.getByText("Unofficial concept from public sources")).toBeVisible();
    await expect(dialog.getByRole("link", { name: /Use this template/ })).toHaveAttribute("href", "/en/signup?kind=other&look=messi");
  });

  test("preview a page, then start with exactly that template", async ({ page }) => {
    await page.goto("/en/templates");
    await page.getByRole("searchbox", { name: "Search templates" }).fill("Sonnenkorn");
    await page.getByRole("button", { name: /^Preview Bäckerei Sonnenkorn – / }).last().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator('iframe[title="Page preview: Bäckerei Sonnenkorn"]')).toHaveAttribute("src", "/de/p/baeckerei-sonnenkorn");
    const use = dialog.getByRole("link", { name: "Use this template" });
    await expect(use).toHaveAttribute("href", "/en/signup?kind=shop&look=baeckerei-sonnenkorn");
    await use.click();
    await page.waitForURL("**/en/signup?kind=shop&look=baeckerei-sonnenkorn");
    await page.waitForLoadState("networkidle");
    const name = `bake-${Date.now().toString(36)}`;
    await page.locator("#signup-email").fill(`${name}@example.com`);
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    await page.waitForURL("**/en/app/welcome");
    await expect(page.getByRole("radio", { name: /^Local shop/ })).toBeChecked();
  });

  test("a Portfolio chip holds the portfolio pages; a link can open the gallery on it; the counts use one vocabulary", async ({ page, isMobile }) => {
    await page.goto("/de/templates?category=portfolio#gallery");
    const chip = page.getByRole("button", { name: /^Portfolio/ });
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(Number(await chip.locator("span").last().textContent())).toBeGreaterThanOrEqual(6);
    const cards = page.getByRole("button", { name: /^.+ ansehen – Portfolio, Seite auf / });
    expect(await cards.count()).toBeGreaterThanOrEqual(6);
    await expect(page.getByRole("button", { name: /^Ronja Feldkamp ansehen – Portfolio/ }).first()).toBeVisible();
    // "14 Designs · 91 Beispielseiten": designs and example pages, never "Vorlagen" for either. A phone leaves them out.
    const stats = page.getByRole("list", { name: "Auf einen Blick" });
    if (isMobile) await expect(stats).toHaveCount(0);
    else {
      await expect(stats).toContainText(/\d+\s*Designs/);
      await expect(stats).toContainText(/\d+\s*Beispielseiten/);
    }
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /^\d+ Designs und \d+ Beispielseiten/);
    // The example page names its category on its chip.
    await page.goto("/de/p/ronja-feldkamp");
    await expect(page.getByText("Beispiel · Portfolio").first()).toBeVisible();
  });

  test("a link can open the gallery on one design; choosing and starting over leave the address as it is", async ({ page }) => {
    await page.goto("/en/templates?design=nocturne");
    const list = designs(page);
    await expect(list).toHaveValue("nocturne");
    const cards = page.getByRole("button", { name: /^Preview / });
    const all = page.getByRole("button", { name: /^All/ });
    // The chips count what the design leaves, and the design says the same number.
    const nocturne = figure(await list.locator("option[value=nocturne]").textContent());
    expect(nocturne).toBeGreaterThan(12);
    await expect.poll(async () => figure(await all.textContent())).toBe(nocturne);
    await expect(page.getByText(`12 of ${String(nocturne)} example pages`)).toBeVisible();
    // Another one: the grid follows, the address stays (as with the category).
    const aura = figure(await list.locator("option[value=aura]").textContent());
    await list.selectOption("aura");
    await expect(cards).toHaveCount(aura);
    await expect.poll(async () => figure(await all.textContent())).toBe(aura);
    expect(new URL(page.url()).search).toBe("?design=nocturne");
    // Nothing found: starting over shows every page, not the design the address names.
    await page.getByRole("searchbox", { name: "Search templates" }).fill("zzzz nothing");
    await page.getByRole("button", { name: "Show all templates" }).click();
    await expect(list).toHaveValue("");
    await expect(cards).toHaveCount(12);
    expect(figure(await all.textContent())).toBeGreaterThan(80);
    // An address with a design no page has opens the whole gallery.
    await page.goto("/en/templates?design=nope");
    await expect(list).toHaveValue("");
    await expect(cards).toHaveCount(12);
  });

  test("the designs count what the other filters leave; one without a page cannot be chosen", async ({ page }) => {
    await page.goto("/en/templates");
    const list = designs(page);
    await expect(list.locator("option").first()).toHaveText("All designs");
    // By name, each with its number; together they are all pages.
    const options = async () => (await list.locator("option:not([value=''])").allTextContents()).map((text) => text.split(" · "));
    const names = (await options()).map(([name]) => name);
    expect(names).toEqual(names.toSorted());
    const total = async () => (await options()).reduce((sum, [, count]) => sum + Number(count), 0);
    expect(await total()).toBe(figure(await page.getByRole("button", { name: /^All/ }).textContent()));
    // One category: its number is shared out over the designs, and a design without a page in it is off.
    const people = page.getByRole("button", { name: /^Famous people/ });
    await people.click();
    await expect.poll(total).toBe(figure(await people.textContent()));
    await expect(list.locator("option[value=bloom]")).toHaveText("Bloom · 0");
    expect(await list.locator("option[value=bloom]").evaluate((option: HTMLOptionElement) => option.disabled)).toBe(true);
    // A design in the category: both hold, and the category chips follow the design.
    await list.selectOption("daylight");
    const cards = page.getByRole("button", { name: /^Preview / });
    const shown = figure(await list.locator("option[value=daylight]").textContent());
    await expect(cards).toHaveCount(shown);
    await expect.poll(async () => figure(await people.textContent())).toBe(shown);
    // The search narrows them too.
    await page.getByRole("searchbox", { name: "Search templates" }).fill("Messi");
    await expect.poll(total).toBe(1);
  });

  test("words typed and a design picked before the page's script runs count as soon as it does", async ({ page }) => {
    let start: () => void = () => undefined;
    const started = new Promise<void>((resolve) => (start = resolve));
    await page.route("**/_next/static/**/*.js", async (route) => {
      await started;
      await route.continue();
    });
    await page.goto("/en/templates", { waitUntil: "commit" });
    const cards = page.getByRole("button", { name: /^Preview / });
    const search = page.getByRole("searchbox", { name: "Search templates" });
    await search.fill("Moritz");
    await designs(page).selectOption("daylight");
    await expect(cards).toHaveCount(12);
    start();
    // One page is called Moritz, and it is not made with Daylight: both choices hold, so nothing is found.
    await expect(page.getByRole("button", { name: "Show all templates" })).toBeVisible();
    await expect(search).toHaveValue("Moritz");
    await expect(designs(page)).toHaveValue("daylight");
    await designs(page).selectOption("");
    await expect(page.getByRole("button", { name: /^Preview Moritz Albrecht – / })).toBeVisible();
    expect(await cards.count()).toBeLessThan(5);
  });

  test("coming back to the gallery, the list still says and shows the chosen design", async ({ page }) => {
    await page.goto("/en/templates");
    const list = designs(page);
    const cards = page.getByRole("button", { name: /^Preview / });
    const aura = figure(await list.locator("option[value=aura]").textContent());
    expect(aura).toBeLessThan(12);
    await expect(async () => {
      await list.selectOption("");
      await list.selectOption("aura");
      await expect(cards).toHaveCount(aura, { timeout: 500 });
    }).toPass();
    await page.goto("/de/p/moritz-albrecht");
    await page.goBack();
    // Whether the browser puts the choice back or starts afresh: the list and the grid agree.
    await page.waitForLoadState("load");
    const agree = async () => {
      const value = await list.inputValue();
      return (await cards.count()) === (value === "" ? 12 : aura) && ["", "aura"].includes(value);
    };
    // The way back can take seconds on a busy machine: `next start` has six connections, and pictures are still being made.
    await expect.poll(agree, { timeout: 15_000 }).toBe(true);
    await expect(list).toHaveValue("aura");
    await expect(cards).toHaveCount(aura);
  });

  for (const [width, height] of [[390, 844], [1440, 900]] as const) {
    test(`the preview names the page's design, right above its main button, at ${String(width)} px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/de/templates?design=studio");
      // The address counts once the page's script runs; a card tapped before that is not there any more.
      await expect(designs(page, "Nach Design filtern")).toHaveValue("studio");
      await page.getByRole("button", { name: /^.+ ansehen – / }).first().click();
      const dialog = page.getByRole("dialog");
      const line = dialog.getByText(/^Design:/);
      await expect(line).toHaveText("Design: Studio");
      await expect(line).toBeInViewport();
      // Both at the same moment: on a phone the sheet may still be on its way up.
      const button = await dialog.getByRole("link", { name: "Diese Vorlage nutzen" }).elementHandle();
      const gap = await line.evaluate((above, below) => below.getBoundingClientRect().top - above.getBoundingClientRect().bottom, button);
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThanOrEqual(20);
      // The next page brings its own.
      await page.keyboard.press("Escape");
      await designs(page, "Nach Design filtern").selectOption("bloom");
      await page.getByRole("button", { name: /^.+ ansehen – / }).first().click();
      await expect(line).toHaveText("Design: Bloom");
      await atRest(page);
      const results = await new AxeBuilder({ page }).withTags(WCAG).exclude("iframe").analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
    });
  }

  test("on a phone the intro has one button and no figures; the number of pages shows once something is chosen", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/de/templates");
    const intro = page.locator("main header").first();
    await expect(intro.getByRole("link", { name: "Kostenlos registrieren" })).toBeVisible();
    await expect(intro.getByRole("link")).toHaveCount(1);
    await expect(page.getByRole("list", { name: "Auf einen Blick" })).toHaveCount(0);
    // The heading says how many there are; the line under "Wähl eine Vorlage" stays for screen readers only.
    const count = page.locator("#gallery p[aria-live]");
    const seen = async () => ((await count.boundingBox())?.width ?? 0) > 1;
    await expect(count).toHaveText(/^\d+ Beispielseiten$/);
    expect(await seen()).toBe(false);
    const list = designs(page, "Nach Design filtern");
    // The list is as wide as the search field above it, comes right after it with the keyboard, and is easy to hit.
    const [field, box] = [await page.locator("#examples-search-phone").boundingBox(), await list.boundingBox()];
    if (!field || !box) throw new Error("the search or the list is not drawn");
    expect(box.width).toBeCloseTo(field.width, 0);
    expect(box.y).toBeGreaterThan(field.y + field.height);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await page.locator("#examples-search-phone").focus();
    await page.keyboard.press("Tab");
    await expect(list).toBeFocused();
    await list.selectOption("aura");
    await expect(count).toHaveText(/^\d+ Beispielseiten$/);
    expect(await seen()).toBe(true);
    await list.selectOption("");
    await expect.poll(seen).toBe(false);
    // The other three show it as well.
    await page.getByRole("button", { name: /^Musik/ }).click();
    await expect.poll(seen).toBe(true);
    await page.getByRole("button", { name: /^Alle/ }).click();
    await expect.poll(seen).toBe(false);
    await page.getByRole("radiogroup", { name: "Sprache der Seite" }).getByRole("radio", { name: /^Englisch/ }).click();
    await expect.poll(seen).toBe(true);
    await page.getByRole("radiogroup", { name: "Sprache der Seite" }).getByRole("radio", { name: "Alle Sprachen" }).click();
    await page.locator("#examples-search-phone").fill("Coach");
    await expect.poll(seen).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });

  for (const [locale, label] of [["en", "Filter by design"], ["ar", "التصفية حسب التصميم"]] as const) {
    test(`${locale}: the gallery on one design is accessible`, async ({ page }) => {
      await page.goto(`/${locale}/templates?design=daylight`);
      await expect(designs(page, label)).toHaveValue("daylight");
      await atRest(page);
      const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    });
  }

  test("the page loads Linkyo's typeface and the Arabic one only; the cards near the view get their own once the visitor moves", async ({ page }) => {
    const fonts = typefaces(page);
    await page.goto("/de/templates", { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForLoadState("networkidle");
    expect(await fonts.bytes(), fonts.names().join(", ")).toBeLessThanOrEqual(200_000);
    const cards = page.locator("#gallery ul").first().locator(":scope > li");
    expect(await cards.evaluateAll((list) => list.filter((card) => card.dataset.fonts !== "later").length)).toBe(0);
    const before = new Set(fonts.names());
    const name = cards.first().locator("p.font-creator-display");
    const family = () => name.evaluate((element) => getComputedStyle(element).fontFamily);
    const plain = await family();
    await name.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
    await expect(cards.first()).not.toHaveAttribute("data-fonts");
    expect(await family()).not.toBe(plain);
    await expect.poll(() => fonts.names().filter((file) => !before.has(file)).length).toBeGreaterThan(0);
    // Only cards near the view: the last ones of a long grid wait.
    await page.getByRole("button", { name: /^\d+ weitere Beispielseiten$/ }).click();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(cards).toHaveCount(24);
    // A new set of cards starts over, and cards near the view come in with their own at once: the visitor is moving.
    await page.getByRole("button", { name: /^Musik/ }).click();
    await expect(cards.first()).not.toHaveAttribute("data-fonts");
  });

  test("the browser tab of an example names the person", async ({ page }) => {
    await page.goto("/de/p/lou-ferreira");
    await expect(page).toHaveTitle(/^Lou Ferreira · Beispielseite für .+ · Linkyo$/);
    await page.goto("/en/p/mara-vale");
    await expect(page).toHaveTitle(/^Mara Vale · Example page for .+ · Linkyo$/);
    await page.goto("/ar/p/adam-nour");
    await expect(page).toHaveTitle(/^آدم نور · صفحة مثال لـ.+ · Linkyo$/);
  });

  test("example pages are labelled as examples and not indexed", async ({ page }) => {
    await page.goto("/de/p/baeckerei-sonnenkorn");
    await expect(page.getByText("Beispiel · Läden & Praxen").first()).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await page.goto("/ar/p/adam-nour");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("آدم نور");
  });

  test("the site menu leads to the gallery", async ({ page, isMobile }) => {
    test.skip(isMobile, "The desktop menu holds the link; the phone menu is covered by the marketing tests.");
    await page.goto("/en");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Templates" }).click();
    await page.waitForURL("**/en/templates");
  });

  test("closing the preview brings focus back to the card of the page last shown", async ({ page }) => {
    await page.goto("/en/templates");
    const cards = page.locator("#gallery ul").first().getByRole("button", { name: /^Preview / });
    await cards.nth(2).focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("ArrowRight");
    // Prev and next are announced for screen readers.
    await expect(dialog.getByRole("status")).toContainText(/\d+ of \d+/);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(cards.nth(3)).toBeFocused();
  });

  test("the self-scrolling preview has a pause button (WCAG 2.2.2)", async ({ page }) => {
    await page.goto("/en/templates");
    await page.getByRole("button", { name: /^Preview / }).first().click();
    const dialog = page.getByRole("dialog");
    const frame = dialog.locator('iframe[title^="Page preview"]');
    const scrolled = () => frame.evaluate((element) => (element as HTMLIFrameElement).contentWindow?.scrollY ?? 0);
    await expect.poll(scrolled, { timeout: 10_000 }).toBeGreaterThan(40);
    await dialog.getByRole("button", { name: "Pause auto-scroll" }).first().click();
    const at = await scrolled();
    await page.waitForTimeout(1200);
    expect(Math.abs((await scrolled()) - at)).toBeLessThan(4);
    await expect(dialog.getByRole("button", { name: "Auto-scroll the page" }).first()).toBeVisible();
  });

  test("the pause button works from the keyboard too, and starts the page again", async ({ page }) => {
    await page.goto("/en/templates");
    await page.getByRole("button", { name: /^Preview / }).first().click();
    const dialog = page.getByRole("dialog");
    const frame = dialog.locator('iframe[title^="Page preview"]');
    const scrolled = () => frame.evaluate((element) => (element as HTMLIFrameElement).contentWindow?.scrollY ?? 0);
    await expect.poll(scrolled, { timeout: 10_000 }).toBeGreaterThan(40);
    await dialog.getByRole("button", { name: "Pause auto-scroll" }).first().focus();
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("button", { name: "Auto-scroll the page" }).first()).toBeFocused();
    const at = await scrolled();
    await page.waitForTimeout(1200);
    expect(Math.abs((await scrolled()) - at)).toBeLessThan(4);
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("button", { name: "Pause auto-scroll" }).first()).toBeFocused();
    await expect.poll(scrolled, { timeout: 10_000 }).toBeGreaterThan(at + 20);
  });

  test("inside the preview, the page's own month tabs keep the arrow keys", async ({ page }) => {
    await page.goto("/en/templates");
    await page.getByRole("searchbox", { name: "Search templates" }).fill("Rafael");
    await page.getByRole("button", { name: /^Preview Rafael Duarte – / }).click();
    const dialog = page.getByRole("dialog");
    const tabs = dialog.frameLocator('iframe[title="Page preview: Rafael Duarte"]').getByRole("tab");
    // The page in the frame has a script of its own: a key pressed before it runs does nothing (seen once on a busy machine).
    await expect(async () => {
      await tabs.first().focus();
      await page.keyboard.press("ArrowRight");
      await expect(tabs.nth(1)).toBeFocused({ timeout: 1_000 });
    }).toPass();
    // Still the same page: the arrow moved the tab, not the gallery.
    await expect(dialog.locator('iframe[title="Page preview: Rafael Duarte"]')).toBeVisible();
  });

  test("a page's hero keeps the face of an off-centre photo in view (focal point)", async ({ page }) => {
    await page.goto("/de/p/hanna-berger");
    await expect(page.getByRole("img", { name: "Hanna Berger" }).first()).toHaveCSS("object-position", "72% 38%");
  });

  test("search finds pages by profession in any language", async ({ page }) => {
    await page.goto("/en/templates");
    const search = page.getByRole("searchbox", { name: "Search templates" });
    // The lawyer's page is written in German; "lawyer" still finds it.
    await search.fill("lawyer");
    await expect(page.getByRole("button", { name: /^Preview Moritz Albrecht – / })).toBeVisible();
    await search.fill("Entwickler");
    await expect(page.getByRole("button", { name: /^Preview Arjun Mehta – / })).toBeVisible();
  });

  test("in Arabic the gallery opens with an Arabic page and the language filter runs right to left", async ({ page }) => {
    await page.goto("/ar/templates");
    const first = page.locator("#gallery ul").first().locator("li").first();
    await expect(first.locator("[lang]").first()).toHaveAttribute("lang", "ar");
    await expect(page.getByRole("radiogroup", { name: "لغة الصفحة" })).toHaveAttribute("dir", "rtl");
  });

  test("scrolled down, the filters stick flush under the header on a solid band, with no card between them", async ({ page }) => {
    await page.goto("/en/templates");
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight / 2, behavior: "instant" }));
    const filters = page.locator("[data-filters]");
    await expect(filters.getByRole("button", { name: /^All/ })).toBeVisible();
    const header = await page.getByRole("banner").boundingBox();
    const band = await filters.boundingBox();
    expect(header && band && Math.abs(band.y - (header.y + header.height))).toBeLessThanOrEqual(1);
    // Just under the header there is the filter band itself, not a card showing through a gap.
    const underHeader = await page.evaluate((y) => {
      const element = document.elementFromPoint(window.innerWidth / 2, y);
      return element?.closest("[data-filters]") !== null;
    }, (header?.y ?? 0) + (header?.height ?? 0) + 1);
    expect(underHeader).toBe(true);
    expect(await filters.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
    // Flat: nothing on the page draws a shadow (ADR 0037).
    const shadowed = await page.evaluate(() =>
      [...document.querySelectorAll("body *")].filter((element) => getComputedStyle(element).boxShadow !== "none").length,
    );
    expect(shadowed).toBe(0);
  });
});

test.describe("moving pictures", () => {
  test("a hero clip loops silently over the photo and stays still for reduced motion", async ({ page }, testInfo) => {
    // A phone plays the clip's smaller file (H1).
    const file = `/media/motion/timo${testInfo.project.name === "mobile" ? "-phone" : ""}.mp4`;
    await page.goto("/de/p/timo-lacht");
    const clip = page.locator("header video").first();
    await expect(clip).toHaveAttribute("src", file);
    await expect(clip).toHaveAttribute("aria-hidden", "true");
    expect(await clip.evaluate((video: HTMLVideoElement) => [video.muted, video.loop, video.playsInline])).toEqual([true, true, true]);
    // The photo stays underneath as poster and still version.
    await expect(page.locator("header img").first()).toBeVisible();
    const response = await page.request.get(file);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("video/mp4");

    // It plays on its own, and the visitor can stop it (WCAG 2.2.2).
    const pause = page.getByRole("button", { name: "Bewegtes Bild anhalten" });
    await expect(pause).toBeVisible();
    await pause.click();
    await expect(page.getByRole("button", { name: "Bewegtes Bild abspielen" })).toBeVisible();
    expect(await clip.evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);

    // Reduced motion: the still photo first; the clip plays only when asked to.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload();
    const still = page.locator("header video").first();
    await expect(still).toHaveCSS("opacity", "0");
    expect(await still.evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
    await page.getByRole("button", { name: "Bewegtes Bild abspielen" }).click();
    await expect(page.getByRole("button", { name: "Bewegtes Bild anhalten" })).toBeVisible();
  });
});

test.describe("mono template", () => {
  test("Nela Voss: black-and-white portrait, bare social icons, titles in capitals", async ({ page }) => {
    await page.goto("/de/p/nela-voss");
    await expect(page.getByRole("heading", { level: 1, name: "Nela Voss" })).toBeVisible();
    // The portrait is shown in black and white, whatever the photo's colors.
    await expect(page.locator("header img").first()).toHaveCSS("filter", /grayscale/);
    // Social profiles are bare glyphs (no tile behind them) with a full touch target.
    const instagram = page.locator("header").getByRole("link", { name: "Instagram" });
    await expect(instagram).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    const box = await instagram.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    // Sections titled in capitals; releases with their own covers; the two-up merch line.
    await expect(page.getByRole("heading", { level: 2, name: "Letzter Release" })).toHaveCSS("text-transform", "uppercase");
    await expect(page.getByText("Glas & Gold (Radio Edit)")).toBeVisible();
    await expect(page.getByRole("link", { name: /White Line Hoodie/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Black Line Hoodie/ })).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
  });
});

test.describe("link previews", () => {
  test("every page shares with its own preview card (photo, name, address)", async ({ page, request }) => {
    await page.goto("/en/p/mara-vale");
    const image = await page.locator('meta[property="og:image"]').getAttribute("content");
    expect(image).toMatch(/\/en\/p\/mara-vale\/opengraph-image/);
    await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute("content", "1200");
    // Messengers print these under the card: the person's name first, their own line, no internal wording.
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", /^Mara Vale · /);
    await expect(page.locator('meta[property="og:description"]')).not.toHaveAttribute("content", /Design ?system/i);
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content", /\S/);
    const response = await request.get(new URL(image ?? "", page.url()).pathname);
    expect(response.status()).toBe(200);
    // A JPEG (E-07): with the photo it is larger than a card with initials, and under WhatsApp's 300 KB.
    expect(response.headers()["content-type"]).toBe("image/jpeg");
    expect((await response.body()).length).toBeGreaterThan(50_000);
    expect((await response.body()).length).toBeLessThan(300_000);
    // The site itself has a card too.
    const home = await request.get("/de/opengraph-image");
    expect(home.headers()["content-type"]).toBe("image/jpeg");
  });
});

test.describe("apps and skills on example pages", () => {
  test("an app explainer: one button opens the visitor's own store, codes copy in one tap, partner apps are ads", async ({ page, context }, info) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    // Still frames for axe (sections fade in as they scroll into view).
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/de/p/merve-aksoy");
    // The featured app shows the official badges: App Store first, then Google Play, each to its own store.
    const appStore = page.getByRole("link", { name: "Laden im App Store: Fokuskreis" });
    const googlePlay = page.getByRole("link", { name: "Jetzt bei Google Play: Fokuskreis" });
    await expect(appStore).toHaveAttribute("href", "https://example.com/merve-aksoy/apps/fokuskreis/appstore");
    await expect(googlePlay).toHaveAttribute("href", "https://example.com/merve-aksoy/apps/fokuskreis/googleplay");
    expect((await appStore.boundingBox())?.x ?? 1).toBeLessThan((await googlePlay.boundingBox())?.x ?? 0);
    // Apple allows one App Store badge per layout: the other apps get a "Get" button, and the marks are credited.
    await expect(page.getByRole("link", { name: /^Laden im App Store: / })).toHaveCount(1);
    await expect(page.getByText(/Apple, das Apple Logo und App Store sind Marken der Apple Inc\./)).toBeVisible();
    // The phone project is an Android phone: its button opens Google Play; a computer gets the first store.
    const android = info.project.name === "mobile";
    const [mine, other] = android ? ["Sprachfuchs bei Google Play laden", "Sprachfuchs im App Store laden"] : ["Sprachfuchs im App Store laden", "Sprachfuchs bei Google Play laden"];
    await expect(page.getByRole("link", { name: mine })).toHaveAttribute("href", `https://example.com/merve-aksoy/apps/sprachfuchs/${android ? "googleplay" : "appstore"}`);
    // The other store stays one tap away; an app only in the App Store opens there for everyone.
    await expect(page.getByRole("link", { name: other })).toBeVisible();
    await expect(page.getByRole("link", { name: "Schlafwelle im App Store laden" })).toBeVisible();
    // Partner codes are advertising, labelled right by the app's name (and read out with it).
    await expect(page.getByText("Anzeige", { exact: true })).toHaveCount(2);
    await expect(page.getByText("Bewertung 4,8 von 5")).toBeAttached();
    await page.getByRole("button", { name: "Code MERVE30 für Fokuskreis kopieren" }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("MERVE30");
    // Screen readers hear it too (a polite live region in the button).
    await expect(page.getByText("Kopiert", { exact: true }).first()).toBeAttached();
    // From the top: the compact bar is away there (it comes once the hero has gone by, ADR 0094).
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
  });

  test("a skills author: install commands copy in one tap; stars, language and license are readable", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/en/p/arjun-mehta");
    const card = page.getByRole("article").filter({ hasText: "Brand voice" });
    await expect(card.getByText("Skill", { exact: true })).toBeVisible();
    await expect(card.getByText("2,140 stars on GitHub")).toBeAttached();
    await expect(card.getByText("arjun-mehta/brand-voice", { exact: true })).toBeVisible();
    await card.getByRole("button", { name: "Copy the install command for Brand voice" }).click();
    // Fictional pages hand out example.com commands only: nobody installs a stranger's code from a demo.
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("npx skills add https://example.com/arjun-mehta/brand-voice");
    await expect(card.getByRole("link", { name: "View on GitHub" })).toHaveAttribute("href", "https://example.com/arjun-mehta/brand-voice");
    // A collection is a repository, not a skill.
    await expect(page.getByRole("article").filter({ hasText: "Agent skills" }).getByText("Skill", { exact: true })).toHaveCount(0);
    // From the top: the compact bar is away there (it comes once the hero has gone by, ADR 0094).
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
  });
});
