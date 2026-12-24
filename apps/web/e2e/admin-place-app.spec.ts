import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";

/**
 * The team console keeps somebody's place (D6): filters, tabs and pages stand in the address, so Back, a reload and a
 * link show the same list again. What was typed into the search never goes there. In the demo, on a phone and a laptop.
 */
const TEAM_CODE = "linkyo-team-4827";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const t = de.admin;

async function owner(page: Page) {
  const name = `place-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await page.goto(`/de/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL("**/de/app/welcome");
  await page.goto("/de/admin");
  await page.locator("#team-code").fill(TEAM_CODE);
  await page.locator("form button[type=submit]").click();
  // The team area is open once the gate's form is gone and the navigation is there.
  await expect(page.locator("#team-code")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: t.nav.label }).locator("visible=true").first()).toBeVisible();
}

const customers = (page: Page): Locator => page.getByRole("list", { name: t.customers.title, exact: true });
const chips = (page: Page): Locator => page.getByRole("group", { name: de.ui.filter.activeList });
const pager = (page: Page): Locator => page.getByRole("navigation", { name: t.customers.pagination });
const pageOf = (page: number) => new RegExp(`^Seite ${String(page)} von \\d+$`);
const query = (page: Page) => new URL(page.url()).search;
/** The first customer shown: the same one again means the same list at the same place. */
const first = (page: Page) => customers(page).getByRole("link").first();
const back = (page: Page) => page.locator("main").getByRole("link", { name: `${de.app.back}: ${t.customer.back}` });

/** Opens the first customer of the list and waits for their page. */
async function openFirst(page: Page): Promise<string> {
  const name = (await first(page).textContent()) ?? "";
  expect(name).not.toBe("");
  await first(page).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  return name;
}

test("customers: a filter and a page survive a visit to one of them, a reload, and not the navigation's link", async ({ page }) => {
  await owner(page);
  await page.goto("/de/admin/customers");
  await page.getByRole("button", { name: de.ui.filter.title, exact: true }).click();
  const sheet = page.getByRole("dialog", { name: de.ui.filter.title });
  await sheet.getByRole("button", { name: t.customers.plans.free, exact: true }).click();
  await sheet.getByRole("button", { name: /Kunden zeigen$/ }).click();
  await expect(chips(page)).toContainText(t.customers.plans.free);
  await pager(page).getByRole("button", { name: t.customers.next }).click();
  await expect(pager(page)).toContainText("Seite 2 von");
  await expect.poll(() => query(page)).toBe("?plan=free&page=2");

  const same = async (name: string, how: string) => {
    await expect(pager(page).getByText(pageOf(2)), how).toBeVisible();
    await expect(chips(page), how).toContainText(t.customers.plans.free);
    await expect(first(page), how).toHaveText(name);
    expect(query(page), how).toBe("?plan=free&page=2");
  };
  // The browser's Back, then the page's own way back.
  await same(await openFirst(page).then(async (name) => (await page.goBack(), name)), "Back");
  await same(await openFirst(page).then(async (name) => (await back(page).click(), name)), t.customer.back);
  const name = (await first(page).textContent()) ?? "";
  await page.reload();
  await same(name, "a reload");

  // One filter less starts at the first page again; the rest of the address is left alone.
  await pager(page).getByRole("button", { name: t.customers.previous }).click();
  await expect.poll(() => query(page)).toBe("?plan=free");
  await pager(page).getByRole("button", { name: t.customers.next }).click();
  await expect(pager(page)).toContainText("Seite 2 von");
  await chips(page).getByRole("button", { name: de.ui.filter.remove.replace("{filter}", t.customers.plans.free) }).click();
  await expect.poll(() => query(page)).toBe("");
  await expect(pager(page)).toContainText("Seite 1 von");

  // The navigation's link is a fresh start, also from the list itself.
  await pager(page).getByRole("button", { name: t.customers.next }).click();
  await expect.poll(() => query(page)).toBe("?page=2");
  await page.getByRole("navigation", { name: t.nav.label }).getByRole("link", { name: t.nav.customers }).locator("visible=true").click();
  await expect(pager(page)).toContainText("Seite 1 von");
  expect(query(page)).toBe("");
});

test("customers: a search is found again after a visit; what was typed is in no address and no request", async ({ page }) => {
  await owner(page);
  const seen: string[] = [];
  page.on("request", (request) => seen.push(decodeURIComponent(request.url())));
  await page.goto("/de/admin/customers?plan=free");
  const search = page.getByRole("searchbox", { name: t.customers.search });
  await search.pressSequentially("omar");
  await expect.poll(() => query(page)).toBe("?plan=free&q=1");
  await expect(first(page)).toContainText("Omar");
  const hits = await page.getByRole("status").first().textContent();

  for (const how of ["Back", t.customer.back]) {
    const name = await openFirst(page);
    if (how === "Back") await page.goBack();
    else await back(page).click();
    await expect(search, how).toHaveValue("omar");
    await expect(first(page), how).toHaveText(name);
    await expect(page.getByRole("status").first(), how).toHaveText(hits ?? "");
    expect(query(page), how).toBe("?plan=free&q=1");
  }
  // After a reload nobody knows the text any more: an open list, and an address that says so.
  await page.reload();
  await expect(search).toHaveValue("");
  await expect.poll(() => query(page)).toBe("?plan=free");
  expect(seen.filter((url) => /[?&=/]omar\b/i.test(url) && !url.includes("/admin/customers/cus_")), "an address that carries the text").toEqual([]);
});

test("customers: a whole place comes from a link; words it does not know change nothing", async ({ page }) => {
  await owner(page);
  await page.goto("/de/admin/customers?plan=pro&status=past_due,trialing&sort=lastSeen");
  for (const chip of ["Pro", t.customers.filters.past_due, t.customers.filters.trialing]) await expect(chips(page)).toContainText(chip);
  await expect(page.getByRole("status").first()).toContainText(t.customers.sorts.lastSeen);
  // A page past the end is the last one, and Back from there works on it.
  await page.goto("/de/admin/customers?plan=gold&status=nonsense&country=xx&sort=height&page=999");
  await expect(chips(page)).toHaveCount(0);
  await expect(pager(page)).toContainText(/Seite (\d+) von \1/);
  await expect(page.getByRole("status").first()).not.toContainText("·");
  await pager(page).getByRole("button", { name: t.customers.previous }).click();
  await expect(pager(page)).not.toContainText(/Seite (\d+) von \1/);
});

/** Each of these stays through a reload and through Back from another screen. */
const PLACES: { name: string; path: string; change: (page: Page) => Promise<void>; query: string; shows: (page: Page) => Locator; state: ["aria-selected" | "aria-checked", "true"] | null }[] = [
  {
    name: "one customer's tab",
    path: "/de/admin/customers/cus_",
    change: (page) => page.getByRole("tab", { name: t.customer.tabs.security }).click(),
    query: "?tab=security",
    shows: (page) => page.getByRole("tab", { name: t.customer.tabs.security }),
    state: ["aria-selected", "true"],
  },
  {
    name: "reports: decided",
    path: "/de/admin/reports",
    change: (page) => page.getByRole("tab", { name: t.reports.tabs.decided }).click(),
    query: "?tab=decided",
    shows: (page) => page.getByRole("tab", { name: t.reports.tabs.decided }),
    state: ["aria-selected", "true"],
  },
  {
    name: "referrals: to check",
    path: "/de/admin/referrals",
    change: (page) => page.getByRole("tab", { name: /^Zu prüfen/ }).click(),
    query: "?tab=held",
    shows: (page) => page.getByRole("tab", { name: /^Zu prüfen/ }),
    state: ["aria-selected", "true"],
  },
  {
    name: "security: failed sign-ins, page 2",
    path: "/de/admin/security",
    change: async (page) => {
      await page.getByRole("radio", { name: new RegExp(`^${t.security.filters.failed}`) }).click();
      await page.getByRole("navigation", { name: t.security.pagination }).getByRole("button", { name: t.customers.next }).click();
    },
    query: "?filter=failed&page=2",
    shows: (page) => page.getByRole("navigation", { name: t.security.pagination }).getByText(/^26–\d+ von/),
    state: null,
  },
  {
    name: "prepared pages: published ones",
    path: "/de/admin/creators",
    change: (page) => page.getByRole("radio", { name: new RegExp(`^${t.status.published}`) }).click(),
    query: "?status=published",
    shows: (page) => page.getByRole("radio", { name: new RegExp(`^${t.status.published}`) }),
    state: ["aria-checked", "true"],
  },
  {
    name: "subscriptions: running ones",
    path: "/de/admin/subscriptions",
    change: (page) => page.getByRole("radio", { name: new RegExp(`^${t.customers.subscription.active}`) }).click(),
    query: "?status=active",
    shows: (page) => page.getByRole("radio", { name: new RegExp(`^${t.customers.subscription.active}`) }),
    state: ["aria-checked", "true"],
  },
  {
    name: "subscriptions: page 2",
    path: "/de/admin/subscriptions",
    change: (page) => page.getByRole("navigation", { name: t.customers.pagination }).getByRole("button", { name: t.customers.next }).click(),
    query: "?page=2",
    shows: (page) => page.getByText(pageOf(2)),
    state: null,
  },
];

test("tabs, filters and pages of the other screens stand in the address too", async ({ page }) => {
  await owner(page);
  await page.goto("/de/admin/customers");
  const customer = (await page.locator('main a[href*="/admin/customers/cus_"]').first().getAttribute("href")) ?? "";
  for (const place of PLACES) {
    const path = place.path.endsWith("cus_") ? customer : place.path;
    const there = async (how: string) => {
      await expect(place.shows(page), `${place.name}: ${how}`).toBeVisible();
      if (place.state) await expect(place.shows(page), `${place.name}: ${how}`).toHaveAttribute(...place.state);
      await expect.poll(() => query(page), `${place.name}: ${how}`).toBe(place.query);
    };
    await page.goto(path);
    await place.change(page);
    await there("chosen");
    await page.reload();
    await there("a reload");
    await page.locator('nav a[href$="/admin/customers"]').locator("visible=true").first().click();
    await expect(page.getByRole("heading", { level: 1, name: t.customers.title, exact: true })).toBeVisible();
    await page.goBack();
    await there("Back");
  }
  // A place nobody has: the first tab, the whole list.
  await page.goto(`${customer}?tab=nonsense`);
  await expect(page.getByRole("tab", { name: t.customer.tabs.overview })).toHaveAttribute("aria-selected", "true");
  await page.goto("/de/admin/security?filter=nonsense");
  await expect(page.getByRole("radio", { name: new RegExp(`^${t.security.filters.all}`) })).toBeChecked();
});

test("reports: with letters twice their size a card stays inside a phone, its longest chips too", async ({ page }) => {
  await owner(page);
  for (const [locale, words] of [["de", de], ["en", en], ["ar", ar]] as const)
    for (const width of [320, 390]) {
      const where = `${locale}, ${String(width)} px`;
      const { categories, noAccount } = words.admin.reports;
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/${locale}/admin/reports`);
      const chips = [categories.privacy, noAccount].map((text) => page.locator("[data-report]").getByText(text, { exact: true }).first());
      const plain: number[] = [];
      for (const chip of chips) {
        await expect(chip, where).toBeVisible();
        plain.push(await chip.evaluate((box) => box.getBoundingClientRect().height));
      }
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      for (const [index, chip] of chips.entries()) {
        // The German ones take a second line instead of the room beside the window, and the words stay inside.
        if (locale === "de") await expect.poll(() => chip.evaluate((box) => box.getBoundingClientRect().height), where).toBeGreaterThan((plain[index] ?? 0) * 2);
        const spill = await chip.evaluate((box) => {
          const words = document.createRange();
          words.selectNodeContents(box);
          const [frame, text] = [box.getBoundingClientRect(), words.getBoundingClientRect()];
          return Math.max(frame.left - text.left, text.right - frame.right, frame.top - text.top, text.bottom - frame.bottom);
        });
        expect(spill, `${where}: the words leave the chip`).toBeLessThanOrEqual(0);
      }
      const out = await page.evaluate(() => {
        // A <wbr> only says where a long address may break: it has no box, and reads as standing at the window's edge.
        const beyond = [...document.querySelectorAll("[data-report] *:not(wbr)")].filter((box) => {
          const [inside, card] = [box.getBoundingClientRect(), box.closest("[data-report]")?.getBoundingClientRect()];
          return card !== undefined && (inside.right > card.right + 1 || inside.left < card.left - 1);
        });
        return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth, beyond: beyond.map((box) => box.textContent.slice(0, 40)) };
      });
      expect(out, where).toEqual({ page: 0, beyond: [] });
      const { violations } = await new AxeBuilder({ page }).withTags(WCAG).include("main").analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ") ?? ""}`), where).toEqual([]);
    }
});
