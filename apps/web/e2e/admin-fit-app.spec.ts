import { expect, test, type Locator, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

import { enterDemoCode } from "./auth";

/**
 * The team console holds its content (D6): with letters twice their size no screen is wider than its window, no name,
 * e-mail or IP address is cut from a small phone to a laptop, and in Arabic the Latin ones stand at the right.
 * Then the presses: whatever a press takes away, the focus stays on the screen, a new page is read from its start, and
 * two quick presses are two. In the demo; the desktop project sets the windows itself.
 */
const TEAM_CODE = "linkyo-team-4827";
const t = de.admin;

async function owner(page: Page) {
  // Thirty letters without a break, the longest username: the hardest name for every list it stands in.
  const name = `fit-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.padEnd(30, "x");
  await page.goto(`/de/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL("**/de/app/welcome");
  await page.goto("/de/admin");
  await page.locator("#team-code").fill(TEAM_CODE);
  await page.locator("form button[type=submit]").click();
  await expect(page.locator("#team-code")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: t.nav.label }).locator("visible=true").first()).toBeVisible();
}

/** Every screen of the console in the demo, a customer's tabs among them. */
async function screens(page: Page): Promise<string[]> {
  await page.goto("/de/admin/customers");
  const href = (await page.locator('main a[href*="/admin/customers/cus_"]').first().getAttribute("href")) ?? "";
  const customer = href.replace(/^.*\/admin/, "");
  expect(customer).toContain("/customers/cus_");
  return ["", "/customers", "/subscriptions", "/analytics", "/security", "/security?filter=blocked", "/creators", "/templates", "/referrals", "/reports", "/team", "/activity", customer, ...["billing", "security", "notes", "invites"].map((tab) => `${customer}?tab=${tab}`)];
}

const settled = async (page: Page) => {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("main [aria-busy=true]")).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
};

/** By how much the page is wider than its window, and the outermost things that stick out. */
const overflow = (page: Page) =>
  page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    if (scrollWidth <= clientWidth) return null;
    const out = [...document.querySelectorAll("body *")].filter((box) => {
      const { left, right, width } = box.getBoundingClientRect();
      if (width === 0 || (right <= clientWidth + 1 && left >= -1)) return false;
      // A strip that scrolls by itself holds what is wider than it.
      for (let up = box.parentElement; up; up = up.parentElement) if (getComputedStyle(up).overflowX !== "visible") return false;
      return true;
    });
    return `${String(scrollWidth - clientWidth)} px: ${[...new Set(out.map((box) => `${box.tagName.toLowerCase()} "${box.textContent.trim().slice(0, 30)}"`))].slice(0, 6).join(", ")}`;
  });

/** Words that are cut: a box that clips its own text. Fields scroll their text, and a line only for the ear is no line. */
const cut = (page: Page) =>
  page.evaluate(() => {
    const words = new Set<string>();
    const walk = document.createTreeWalker(document.querySelector("main") ?? document.body, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const text = node.textContent?.trim() ?? "";
      const own = node.parentElement;
      if (text === "" || !own?.checkVisibility({ visibilityProperty: true }) || own.closest("select, .sr-only, [data-preview], svg") || own.getBoundingClientRect().width <= 1) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const line = range.getBoundingClientRect();
      for (let box: Element | null = own; box && box.tagName !== "MAIN"; box = box.parentElement) {
        const { overflowX, textOverflow } = getComputedStyle(box);
        // What scrolls can be read by scrolling.
        if (overflowX === "auto" || overflowX === "scroll") break;
        if (textOverflow !== "ellipsis" && overflowX === "visible") continue;
        const { left, right } = box.getBoundingClientRect();
        if (line.right > right + 1 || line.left < left - 1) words.add(text.slice(0, 48));
      }
    }
    return [...words];
  });

test.describe("in every window", () => {
  test.skip(({ isMobile }) => isMobile, "sets its own windows; the desktop project runs it once");
  test.setTimeout(300_000);

  test("with letters twice their size no screen is wider than its window", async ({ page }) => {
    await owner(page);
    const problems: string[] = [];
    const all = await screens(page);
    for (const [locale, width] of [["de", 320], ["de", 390], ["ar", 390], ["de", 1440]] as const) {
      await page.setViewportSize({ width, height: 844 });
      for (const screen of all) {
        await page.goto(`/${locale}/admin${screen}`);
        await settled(page);
        await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
        const out = await overflow(page);
        if (out) problems.push(`${locale} ${String(width)} ${screen || "/"}: ${out}`);
      }
    }
    expect(problems).toEqual([]);
  });

  test("no name, address or number is cut from a small phone to a laptop", async ({ page }) => {
    await owner(page);
    const problems: string[] = [];
    const all = await screens(page);
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const screen of all) {
        await page.goto(`/de/admin${screen}`);
        await settled(page);
        const [words, out] = [await cut(page), await overflow(page)];
        if (words.length > 0) problems.push(`${String(width)} ${screen || "/"}: ${words.slice(0, 5).join(" | ")}${words.length > 5 ? ` and ${String(words.length - 5)} more` : ""}`);
        if (out) problems.push(`${String(width)} ${screen || "/"} is too wide: ${out}`);
      }
    }
    expect(problems).toEqual([]);
  });

  test("Arabic: Latin names and addresses stand at the right, where the line starts", async ({ page }) => {
    await owner(page);
    const problems: string[] = [];
    const all = await screens(page);
    /** Boxes for text from left to right with room beside their words: those stand at the box's right edge. */
    const astray = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('main [dir="ltr"], [role="menu"] [dir="ltr"]')]
          .filter((box) => {
            if (!box.checkVisibility() || box.closest("[role=radiogroup], [data-preview]") || box.querySelector("*:not(bdi, span, a)") || !box.textContent.trim()) return false;
            const style = getComputedStyle(box);
            if (style.display.startsWith("inline") || style.textAlign === "center") return false;
            const range = document.createRange();
            range.selectNodeContents(box);
            const [frame, line] = [box.getBoundingClientRect(), range.getBoundingClientRect()];
            return line.width < frame.width - 8 && frame.right - Number.parseFloat(style.paddingRight) - line.right > 2;
          })
          .map((box) => box.textContent.trim().slice(0, 40)),
      );
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const screen of all) {
        await page.goto(`/ar/admin${screen}`);
        await settled(page);
        const wrong = await astray();
        if (wrong.length > 0) problems.push(`${String(width)} ${screen || "/"}: ${[...new Set(wrong)].slice(0, 5).join(" | ")}`);
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: new RegExp(ar.admin.shell.account) }).locator("visible=true").first().click();
    await expect(page.getByRole("menu")).toBeVisible();
    expect(await astray(), "the account menu").toEqual([]);
    expect(problems).toEqual([]);
  });
});

/** Where the focus is: never on the page itself, which would send a keyboard to its start. */
const focusLost = (page: Page) => page.evaluate(() => document.activeElement === null || document.activeElement === document.body);
const query = (page: Page) => new URL(page.url()).search;
const pagerOf = (page: Page, name: string): Locator => page.getByRole("navigation", { name });

test.describe("after a press", () => {
  test("a new page of a list is read from its start, and the focus goes there", async ({ page }) => {
    await owner(page);
    for (const [path, name] of [["/customers", t.customers.pagination], ["/subscriptions", t.customers.pagination], ["/security", t.security.pagination]] as const) {
      await page.goto(`/de/admin${path}`);
      const pager = pagerOf(page, name);
      const next = pager.getByRole("button", { name: t.customers.next });
      await next.scrollIntoViewIfNeeded();
      const before = await page.evaluate(() => window.scrollY);
      await next.click();
      await expect.poll(() => query(page), path).toBe("?page=2");
      await expect.poll(() => page.evaluate(() => window.scrollY), path).toBeLessThan(before);
      expect(await focusLost(page), path).toBe(false);
      // The line that has it is on the screen, below the header that stays.
      const top = await page.evaluate(() => document.activeElement?.getBoundingClientRect().top ?? -1);
      // The browser scrolls to whole pixels: a line that starts between two may lie a fraction above the edge.
      expect(top, path).toBeGreaterThan(-1);
      expect(top, path).toBeLessThan(300);
      // The last page takes the button's use away, not the focus.
      await page.goto(`/de/admin${path}?page=2`);
      await pager.getByRole("button", { name: t.customers.previous }).click();
      await expect.poll(() => query(page), path).toBe("");
      expect(await focusLost(page), path).toBe(false);
    }
  });

  test("two presses in one moment are two: pages and filters", async ({ page }) => {
    await owner(page);
    await page.goto("/de/admin/customers");
    const next = pagerOf(page, t.customers.pagination).getByRole("button", { name: t.customers.next });
    await next.evaluate((element: HTMLElement) => {
      element.click();
      element.click();
    });
    await expect.poll(() => query(page)).toBe("?page=3");
    await expect(pagerOf(page, t.customers.pagination)).toContainText("Seite 3 von");

    await page.goto("/de/admin/customers");
    await page.getByRole("button", { name: de.ui.filter.title, exact: true }).click();
    const sheet = page.getByRole("dialog", { name: de.ui.filter.title });
    const chip = (name: string) => sheet.getByRole("button", { name, exact: true });
    const second = await chip(t.customers.filters.suspended).elementHandle();
    await chip(t.customers.filters.trialing).evaluate((element: HTMLElement, other) => {
      element.click();
      (other as HTMLElement | null)?.click();
    }, second);
    await expect.poll(() => query(page)).toBe("?status=trialing,suspended");
  });

  test("what a press takes away hands the focus on", async ({ page }) => {
    await owner(page);
    // The last filter goes with its chip.
    await page.goto("/de/admin/customers?plan=free");
    await page.getByRole("button", { name: de.ui.filter.remove.replace("{filter}", t.customers.plans.free) }).click();
    await expect.poll(() => query(page)).toBe("");
    await expect.poll(() => focusLost(page)).toBe(false);

    // An address that is blocked by hand, then let go: its row is gone with the button.
    await page.goto("/de/admin/security?filter=blocked");
    await page.getByLabel(t.security.ipLabel, { exact: true }).fill("2001:db8::17");
    await page.getByRole("button", { name: t.security.block, exact: true }).click();
    const row = page.locator("#main").getByRole("listitem").filter({ hasText: "2001:db8::17" });
    await expect(row).toBeVisible();
    // The answer stands clear of the bar at the bottom of a phone.
    const toast = page.getByText("gesperrt", { exact: false }).filter({ hasText: "2001:db8::17" }).last();
    await expect(toast).toBeVisible();
    await expect
      .poll(async () => {
        const bar = await page.locator("[data-team-tabbar]").boundingBox();
        const box = await page.locator("li[data-state=open][data-swipe-direction]").last().boundingBox();
        return bar === null || box === null || box.y + box.height <= bar.y;
      })
      .toBe(true);
    await row.getByRole("button", { name: new RegExp(t.security.unblock) }).click();
    await expect(row).toHaveCount(0);
    await expect.poll(() => focusLost(page)).toBe(false);
  });

  test("the arrow keys show a filter whole that stands outside its strip", async ({ page }) => {
    await owner(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/de/admin/activity");
    const strip = page.getByRole("radiogroup", { name: t.activity.filter });
    await strip.getByRole("radio", { name: t.activity.filters.all, exact: true }).focus();
    for (const key of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "End"]) {
      await page.keyboard.press(key);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const [item, outer] = [document.activeElement?.getBoundingClientRect(), document.activeElement?.parentElement?.getBoundingClientRect()];
            return item && outer ? item.left >= outer.left - 1 && item.right <= outer.right + 1 : false;
          }),
        )
        .toBe(true);
    }
  });
});
