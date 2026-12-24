import { mkdirSync } from "node:fs";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

import { enterDemoCode } from "./auth";

/**
 * The team console on a phone (Stage 3, WP3.4: A-11, A-12, A-17, A-19, A-20, A-23, S-05), in the demo:
 * readable card rows instead of clipped tables, filters in a sheet, the first row high on the screen,
 * the registry's icons, trends on the KPI tiles, Arabic mirrored with Latin names isolated. Runs on
 * the phone project (and the laptop checks on desktop). `ADMIN_PHONE_SHOTS=<dir>` also saves the
 * review pictures (phone 390 × 844 and laptop 1440 × 900, 1×, de and ar).
 */

const TEAM_CODE = "linkyo-team-4827";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SHOTS = process.env.ADMIN_PHONE_SHOTS ?? "";
const PHONE = { width: 390, height: 844 };

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Signs up and opens the team area with the team code: the account becomes the owner (named after its username). */
async function owner(page: Page, locale: "de" | "en" | "ar" = "de", name = `team-${unique()}`) {
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.goto(`/${locale}/admin`);
  await page.locator("#team-code").fill(TEAM_CODE);
  await page.locator("form button[type=submit]").click();
  await expect(page.locator("main [data-kpis]")).toBeVisible();
  return name;
}

async function axe(page: Page, only?: string) {
  const builder = new AxeBuilder({ page }).withTags(WCAG);
  const results = await (only ? builder.include(only) : builder).analyze();
  return results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length}× — ${v.nodes[0]?.target.join(" ")}`);
}

/** Nothing reaches past the screen's edges: no sideways scrolling of the page, no box cut off at the side. */
async function overflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const out: string[] = [];
    if (document.documentElement.scrollWidth > width + 1) out.push(`page scrolls sideways: ${String(document.documentElement.scrollWidth)} > ${String(width)}`);
    for (const element of document.querySelectorAll("main *")) {
      // Inside a box that scrolls sideways on purpose (a segmented strip, a chart's table), a far edge is fine.
      let scroller: Element | null = element.parentElement;
      let inside = false;
      while (scroller && scroller !== document.body) {
        const style = getComputedStyle(scroller);
        if (style.overflowX === "auto" || style.overflowX === "scroll" || style.overflowX === "hidden" || style.overflowX === "clip") {
          inside = true;
          break;
        }
        scroller = scroller.parentElement;
      }
      if (inside) continue;
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.right > width + 1 || box.left < -1) out.push(`${element.tagName.toLowerCase()}.${(element.getAttribute("class") ?? "").slice(0, 60)}: ${String(Math.round(box.left))}–${String(Math.round(box.right))}`);
    }
    return out.slice(0, 5);
  });
}

test.describe("team console on a phone", () => {
  test.beforeEach(async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize(PHONE);
  });

  test("customers: the search stays on top, filters sit in a sheet, the first card is high on the screen", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone layout");
    await owner(page);
    await page.goto("/de/admin/customers");
    // The first row of the list (an account made on this device comes first, then the sample customers).
    const first = page.getByRole("list", { name: de.admin.customers.title }).locator("> li").first();
    await expect(first).toBeVisible();
    const top = await first.evaluate((element) => element.getBoundingClientRect().top);
    expect(top).toBeLessThan(400);
    // No native select on the screen; the filters open in a sheet with chips.
    await expect(page.locator("main select")).toHaveCount(0);
    await page.getByRole("button", { name: de.ui.filter.title, exact: true }).click();
    const sheet = page.getByRole("dialog", { name: de.ui.filter.title });
    await sheet.getByRole("button", { name: "Pro", exact: true }).click();
    await sheet.getByRole("button", { name: /Kunden zeigen$/ }).click();
    await expect(page.getByRole("group", { name: de.ui.filter.activeList })).toContainText("Pro");
    // The search band stays flush under the header while the list scrolls.
    await page.mouse.wheel(0, 1200);
    await expect.poll(() => page.locator("[data-customer-search]").evaluate((element) => Math.round(element.getBoundingClientRect().top))).toBe(64);
    expect(await overflow(page)).toEqual([]);
  });

  test("no clipped columns: sign-ins, subscriptions, roles (de shows „Lesen“), the customer's sign-in log", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone layout");
    await owner(page);
    for (const route of ["/de/admin/security", "/de/admin/subscriptions", "/de/admin/team", "/de/admin/analytics", "/de/admin", "/ar/admin/security", "/ar/admin/team"]) {
      await page.goto(route);
      await expect(page.locator("main h1")).toBeVisible();
      expect(await overflow(page), route).toEqual([]);
    }
    await page.goto("/de/admin/team");
    // "Lesen" (the viewer role) is on screen beside the others, not cut off at the side.
    const viewer = page.locator("[data-permissions-list]").getByText(de.admin.roles.viewer.name, { exact: true }).first();
    await viewer.scrollIntoViewIfNeeded();
    await expect(viewer).toBeInViewport({ ratio: 1 });
    await page.goto("/de/admin/customers");
    await page.locator("main a[href*='/admin/customers/cus_']").first().click();
    await page.getByRole("tab", { name: de.admin.customer.tabs.security }).click();
    await expect(page.locator("main [data-ip]").first()).toBeVisible();
    expect(await overflow(page), "customer sign-ins").toEqual([]);
  });

  test("analytics: the weekly table fades where it hides more weeks, and the keyboard scrolls it (de, ar)", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phones only");
    await owner(page);
    for (const locale of ["de", "ar"] as const) {
      await page.goto(`/${locale}/admin/analytics`);
      const table = page.locator("main .scroll-cue");
      await expect(table).toHaveAttribute("data-more", "end");
      expect(await table.evaluate((element) => getComputedStyle(element).maskImage)).not.toBe("none");
      await expect(table).toHaveAccessibleName(/\S/u);
      await table.focus();
      await page.keyboard.press(locale === "ar" ? "ArrowLeft" : "ArrowRight");
      await expect(table).toHaveAttribute("data-more", "start end");
      await table.evaluate((element) => element.scrollTo({ left: (document.documentElement.dir === "rtl" ? -1 : 1) * element.scrollWidth, behavior: "instant" }));
      await expect(table).toHaveAttribute("data-more", "start");
    }
  });

  test("security fits in about three screens: 25 sign-ins per page, the blocked addresses as a pane", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone layout");
    await owner(page);
    await page.goto("/de/admin/security");
    await expect(page.locator("[data-sign-ins] > li")).toHaveCount(25);
    // Without the demo's own note, which real accounts never see: names and places stand whole on a phone now, so a sign-in
    // from a long country name takes a third line.
    const note = await page.locator("main p", { hasText: "example.com" }).boundingBox();
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(height - (note?.height ?? 0)).toBeLessThanOrEqual(2500);
    // The blocked addresses are reachable from the first screen: the KPI tile opens their pane (its
    // segment may sit past the edge of the sideways strip on a phone).
    const manage = page.getByRole("button", { name: de.admin.security.kpi.manageBlocked });
    const box = await manage.boundingBox();
    expect(box && box.y + box.height <= 844 && box.x >= 0 && box.x + box.width <= 390).toBe(true);
    await manage.click();
    await expect(page.getByRole("radio", { name: new RegExp(`^${de.admin.security.filters.blocked}`) })).toBeChecked();
    await expect(page.getByRole("button", { name: de.admin.security.block, exact: true })).toBeVisible();
    await expect(page.getByRole("radio", { name: new RegExp(`^${de.admin.security.filters.blocked}`) })).toBeFocused();
  });

  test("the editor's header: the tabs have a row of their own and cover nothing", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone layout");
    await owner(page);
    const username = `hdr-${unique()}`;
    await page.goto("/de/admin/creators");
    await page.getByRole("button", { name: de.admin.creators.new }).first().click();
    await page.locator("#new-name").fill("Kopfzeile Test");
    await page.locator("#new-username").fill(username);
    await page.getByRole("button", { name: de.admin.creators.create.submit }).click();
    await page.waitForURL(`**/admin/creators/${username}`);
    const status = await page.locator("[data-editor-status]").boundingBox();
    const tabs = await page.getByRole("tablist", { name: de.admin.creator.tabsLabel }).boundingBox();
    if (!status || !tabs) throw new Error("no header");
    // The tabs start below the status line: nothing overlaps.
    expect(tabs.y).toBeGreaterThanOrEqual(status.y + status.height - 1);
    expect(await overflow(page)).toEqual([]);
  });
});

/** The bottom bar on phones, the sidebar on wide screens. */
const nav = (page: Page) => page.getByRole("navigation", { name: de.admin.nav.label }).locator("visible=true");

/** The one account button: at the foot of the sidebar, in the header of a phone. */
async function openAccount(page: Page) {
  await page.getByRole("button", { name: new RegExp(`^${de.admin.shell.account}`) }).locator("visible=true").click();
  return page.getByRole("menu");
}

async function viewAs(page: Page, role: "editor" | "viewer") {
  await (await openAccount(page)).getByRole("menuitemradio", { name: de.admin.roles[role].name }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

const focusOnMain = (page: Page) => expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe("main");

test.describe("team console: one account button, a search over the sections", () => {
  test.beforeEach(async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize(PHONE);
  });

  test("the account menu holds the role, the appearance and the way to the dashboard", async ({ page }) => {
    const name = await owner(page);
    // The name and the role stand on the button at the foot of the sidebar and nowhere else around the screen.
    await expect(page.locator("aside a[href$='/app'], header a[href$='/app']")).toHaveCount(0);
    const menu = await openAccount(page);
    await expect(menu).toContainText(name);
    await expect(menu).toContainText(de.admin.roles.owner.name);
    await expect(menu.getByRole("menuitem", { name: de.admin.shell.toApp })).toHaveAttribute("href", "/de/app");
    await expect(menu.getByText(de.common.theme.label)).toBeVisible();
    await expect(menu.getByRole("menuitemradio", { name: de.common.theme.system })).toBeChecked();
    // The change is seen behind the open menu.
    await menu.getByRole("menuitemradio", { name: de.common.theme.dark }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(menu.getByRole("menuitemradio", { name: de.common.theme.dark })).toBeChecked();
    // The arrow keys reach every entry, the last one too.
    await page.keyboard.press("End");
    await expect(menu.getByRole("menuitem", { name: de.admin.shell.logout })).toBeFocused();
    // The menu alone: Radix hides the page behind an open one from screen readers, its links included.
    expect(await axe(page, "[role=menu]")).toEqual([]);
    await menu.getByRole("menuitemradio", { name: de.common.theme.system }).click();
    await expect(page.locator("html")).not.toHaveAttribute("data-theme", /./);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
  });

  test("a small phone: every entry of both menus can be reached", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone layout");
    await owner(page);
    await page.setViewportSize({ width: 320, height: 568 });
    for (const open of [() => openAccount(page), async () => (await nav(page).getByRole("button", { name: de.admin.nav.more }).click(), page.getByRole("menu"))]) {
      const menu = await open();
      const box = await menu.boundingBox();
      expect(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= 320 && box.y + box.height <= 568, JSON.stringify(box)).toBe(true);
      const last = menu.getByRole("menuitem").last();
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
    }
  });

  test("the bar has as many equal columns as the role has tabs", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone layout");
    await owner(page);
    const columns = async () => {
      const boxes = await Promise.all((await nav(page).locator("ul > li").all()).map((tab) => tab.boundingBox()));
      return { count: boxes.length, widths: new Set(boxes.map((box) => Math.round(box?.width ?? 0))), total: Math.round(boxes.reduce((sum, box) => sum + (box?.width ?? 0), 0)) };
    };
    expect(await columns()).toEqual({ count: 4, widths: new Set([98]), total: PHONE.width });
    await viewAs(page, "editor");
    expect(await columns()).toEqual({ count: 3, widths: new Set([130]), total: PHONE.width });
    // The short word on the tab is part of the section's name.
    const tab = nav(page).getByRole("link", { name: de.admin.nav.creators });
    await expect(tab.locator("[aria-hidden=true]", { hasText: de.admin.nav.creatorsShort })).toBeVisible();
    // The templates belong to the prepared pages.
    await tab.click();
    await page.getByRole("link", { name: de.admin.creators.templates }).click();
    await page.waitForURL("**/de/admin/templates");
    await expect(nav(page).locator("[aria-current=page]")).toHaveText(new RegExp(de.admin.nav.creators));
  });

  test("the search lists the sections of this role, moves there and gives the focus back", async ({ page, isMobile }) => {
    await owner(page);
    const palette = page.getByRole("dialog", { name: de.app.palette.label });
    const field = palette.getByRole("combobox");
    const button = page.getByRole("button", { name: new RegExp(`^${de.app.palette.open}`) }).locator("visible=true").first();
    const open = () => (isMobile ? button.click() : page.keyboard.press("ControlOrMeta+k"));
    await expect(page.locator("main [data-kpis]")).toBeVisible();

    // Found by another word than its name; the focus goes to the section it opened.
    await button.focus();
    await open();
    await expect(field).toBeFocused();
    await expect(palette.getByRole("option", { name: de.admin.nav.customers, exact: true })).toHaveCount(1);
    await expect(palette.getByRole("option", { name: de.admin.nav.templates, exact: true })).toHaveCount(1);
    await field.fill("Entwürfe");
    await expect(palette.getByRole("option")).toHaveText([de.admin.nav.creators]);
    await page.keyboard.press("Enter");
    await page.waitForURL("**/de/admin/creators");
    await expect(palette).toHaveCount(0);
    await focusOnMain(page);

    // Opened again it starts empty; Escape gives the focus back to where it was.
    await button.focus();
    await open();
    await expect(field).toHaveValue("");
    expect(await axe(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(palette).toHaveCount(0);
    await expect(button).toBeFocused();

    // Rights decide here as in the navigation.
    await viewAs(page, "editor");
    await button.focus();
    await open();
    await expect(palette.getByRole("option", { name: de.admin.nav.creators, exact: true })).toHaveCount(1);
    for (const hidden of [de.admin.nav.customers, de.admin.nav.security, de.admin.nav.subscriptions]) await expect(palette.getByRole("option", { name: hidden, exact: true })).toHaveCount(0);
    if (!isMobile) {
      // The same keys close it; over an open menu they do nothing.
      await page.keyboard.press("ControlOrMeta+k");
      await expect(palette).toHaveCount(0);
      const menu = await openAccount(page);
      await page.keyboard.press("ControlOrMeta+k");
      await expect(menu).toBeVisible();
      await expect(palette).toHaveCount(0);
    }
  });
});

test.describe("team console: icons, trends, Arabic", () => {
  test("navigation glyphs: Contact, UsersRound, UserStar, Gift; the chosen tab is strong and semibold", async ({ page, isMobile }) => {
    await owner(page, "en");
    const glyph = (name: string) =>
      page.getByRole("navigation", { name: "Team area" }).locator("visible=true").getByRole("link", { name, exact: true }).first().locator("svg").getAttribute("class");
    // Customers and prepared pages are two shapes (a contact card, a person with a star), side by side in the tab bar.
    if (isMobile) {
      expect(await glyph("Customers")).toContain("lucide-contact");
      expect(await glyph("Prepared pages")).toContain("lucide-user-star");
      await page.getByRole("navigation", { name: "Team area" }).locator("visible=true").getByRole("button", { name: "More" }).click();
      expect(await page.getByRole("menuitem", { name: "Team" }).locator("svg").getAttribute("class")).toContain("lucide-users-round");
      expect(await page.getByRole("menuitem", { name: "Referrals" }).locator("svg").getAttribute("class")).toContain("lucide-gift");
      await page.keyboard.press("Escape");
    } else {
      expect(await glyph("Customers")).toContain("lucide-contact");
      expect(await glyph("Team")).toContain("lucide-users-round");
      expect(await glyph("Prepared pages")).toContain("lucide-user-star");
      expect(await glyph("Referrals")).toContain("lucide-gift");
    }
    // S-05: the current tab is marked by a strong stroke and a semibold label, never colour alone.
    const current = page.getByRole("navigation", { name: "Team area" }).locator("visible=true").locator("[aria-current=page]").first();
    await expect(current).toHaveCSS("font-weight", "600");
    expect(Number(await current.locator("svg").getAttribute("stroke-width"))).toBeGreaterThan(2);
    // "View as" is in the account menu, not on top of the overview.
    await expect(page.locator("main select")).toHaveCount(0);
    await page.getByRole("button", { name: /^Account/ }).locator("visible=true").first().click();
    await expect(page.getByRole("menuitemradio", { name: "Viewer" })).toBeVisible();
  });

  test("KPI deltas carry an arrow and words, never colour alone", async ({ page }) => {
    await owner(page, "en");
    const chips = page.locator("main [data-kpis] [data-tone]");
    expect(await chips.count()).toBeGreaterThanOrEqual(6);
    for (const chip of await chips.all()) {
      await expect(chip.locator("svg")).toHaveCount(1);
      await expect(chip.locator(".sr-only")).toHaveText(/^(Up|Down|Unchanged): $/);
      await expect(chip.locator("bdi")).toHaveText(/\S/);
    }
    // Revenue this month is a tile of its own; in the demo it is Pro invoices only (no page service without payments).
    await expect(page.locator("[data-revenue-orders=off]")).toBeVisible();
  });

  test("Arabic: the greeting isolates the name, the layout is mirrored", async ({ page, isMobile }) => {
    await owner(page, "ar");
    const heading = await page.locator("main h1").textContent();
    expect(heading).toMatch(/⁨[^⁩]+⁩/);
    expect(await page.evaluate(() => document.documentElement.dir)).toBe("rtl");
    await page.goto("/ar/admin/customers");
    await expect(page.locator("main a[href*='/admin/customers/cus_']").first()).toBeVisible();
    // The demo note's Latin words sit in <bdi>.
    await expect(page.locator("main bdi", { hasText: "example.com" })).toBeVisible();
    // An e-mail address runs left to right by itself: whole on a phone, and in a column of a wide screen its ellipsis falls
    // at its end.
    const email = page.locator("main li span[dir='ltr']", { hasText: "@" }).first();
    await expect(email).toHaveCSS("direction", "ltr");
    await expect(email).toHaveCSS("text-overflow", isMobile ? "clip" : "ellipsis");
    // The sign-in log's pager reads "1–25 من …": the range is isolated left to right, so its first
    // figure stands on the left of the dash, not "25–1".
    await page.goto("/ar/admin/security");
    // So does a Latin city on a sign-in row, which is whole everywhere.
    const city = page.locator("main [data-sign-ins] bdi[data-city]").first();
    if ((await city.count()) > 0) {
      await expect(city).toHaveCSS("direction", "ltr");
      await expect(city).toHaveCSS("text-overflow", "clip");
    }
    const range = page.locator("main nav bdi[dir='ltr']").first();
    await expect(range).toHaveText(/^1–\d+$/);
    const [one, dash] = await range.evaluate((element) => {
      const text = element.firstChild;
      const box = (start: number) => {
        const r = document.createRange();
        r.setStart(text as Node, start);
        r.setEnd(text as Node, start + 1);
        return r.getBoundingClientRect().left;
      };
      return [box(0), box(1)];
    });
    expect(one).toBeLessThan(dash);
  });
});

/**
 * WCAG 1.4.10 Reflow on the Overview's header: the greeting names the owner by their first name, which by default is
 * the username, and a username may be 30 letters without a break. From 320 to 390 px, in German and Arabic, the
 * greeting wraps inside its own box (nothing reaches past the screen, nothing runs under "Neue Seite"), and the lead
 * under it starts below the greeting and beside or above nothing it would cover.
 */
for (const locale of ["de", "ar"] as const) {
  test(`reflow: a 30-letter username in the Overview's greeting, 320 to 390 px, ${locale}`, async ({ page }) => {
    const name = `longname${unique()}`.padEnd(30, "x").slice(0, 30);
    await owner(page, locale, name);
    const messages = locale === "de" ? de : ar;
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const at = `${locale} ${String(width)} px`;
      const box = await page.evaluate((label) => {
        const h1 = document.querySelector("main h1");
        const header = h1?.closest("header");
        const button = [...(header?.querySelectorAll("a") ?? [])].find((link) => link.textContent.trim() === label);
        const lead = h1?.nextElementSibling;
        const rect = (element: Element | null | undefined) => element?.getBoundingClientRect().toJSON() as DOMRect | undefined;
        return {
          h1: rect(h1),
          lead: rect(lead),
          button: rect(button),
          // The words fit their own box: no line is wider than the heading.
          spill: h1 ? h1.scrollWidth - h1.clientWidth : -1,
          leadSpill: lead ? lead.scrollWidth - lead.clientWidth : -1,
          width: document.documentElement.clientWidth,
        };
      }, messages.admin.overview.newPage);
      expect(await overflow(page), at).toEqual([]);
      expect([box.spill, box.leadSpill], at).toEqual([0, 0]);
      if (!box.h1 || !box.lead || !box.button) throw new Error(`${at}: no greeting, lead or "${messages.admin.overview.newPage}"`);
      const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
      expect(overlaps(box.h1, box.button), `${at}: the greeting runs under the button`).toBe(false);
      expect(overlaps(box.lead, box.button), `${at}: the lead runs under the button`).toBe(false);
      expect(box.h1.right <= box.width && box.h1.left >= 0, at).toBe(true);
      // The whole name is said and shown: wrapped, never cut.
      await expect(page.locator("main h1")).toContainText(name);
    }
  });
}

/** The console's routes for axe: 15 screens and states. */
async function routes(page: Page, locale: "en" | "ar"): Promise<string[]> {
  await page.goto(`/${locale}/admin/customers`);
  const customer = await page.locator("main a[href*='/admin/customers/cus_']").first().getAttribute("href");
  await page.goto(`/${locale}/admin/creators`);
  const published = await page.locator("main a[href*='/admin/creators/']").first().getAttribute("href");
  const strip = (href: string | null) => (href ?? "").replace(/^\/(en|ar|de)/, "");
  return [
    "/admin",
    "/admin/customers",
    "/admin/customers?status=past_due",
    strip(customer),
    "/admin/subscriptions",
    "/admin/subscriptions?status=trialing",
    "/admin/security",
    "/admin/security?filter=blocked",
    "/admin/analytics",
    "/admin/creators",
    strip(published),
    "/admin/templates",
    "/admin/referrals",
    "/admin/team",
    "/admin/activity",
  ].map((route) => `/${locale}${route}`);
}

for (const locale of ["en", "ar"] as const) {
  test(`axe: 15 team console screens, ${locale}`, async ({ page, isMobile }) => {
    test.skip(!isMobile, "the phone project (A-11); desktop axe runs in admin.spec.ts");
    test.setTimeout(240_000);
    await page.setViewportSize(PHONE);
    await owner(page, locale);
    const list = await routes(page, locale);
    expect(new Set(list).size).toBe(15);
    for (const route of list) {
      await page.goto(route);
      await expect(page.locator("main h1").first()).toBeVisible();
      // Fonts and the first frame settle before contrast is measured.
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      expect(await axe(page), route).toEqual([]);
    }
  });
}

/** Review pictures: overview, customers and security on a phone (de, ar), and the overview on a laptop. */
test.describe("team console: screenshots", () => {
  test.skip(!SHOTS, "ADMIN_PHONE_SHOTS=<dir> saves the review pictures.");

  async function shoot(browser: Browser, baseURL: string | undefined, locale: "de" | "ar", size: "phone" | "laptop", routes: [string, string][]) {
    const viewport = size === "phone" ? PHONE : { width: 1440, height: 900 };
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, ...(size === "phone" ? { isMobile: true, hasTouch: true } : {}), ...(baseURL ? { baseURL } : {}) });
    const page = await context.newPage();
    await owner(page, locale);
    mkdirSync(SHOTS, { recursive: true });
    for (const [name, route] of routes) {
      await page.goto(`/${locale}${route}`);
      await expect(page.locator("main h1").first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.screenshot({ path: path.join(SHOTS, `${name}-${locale}-${size}.png`), fullPage: true });
      await page.screenshot({ path: path.join(SHOTS, `${name}-${locale}-${size}-first-screen.png`) });
    }
    await context.close();
  }

  test("phone de/ar and laptop", async ({ browser, baseURL }, info) => {
    test.skip(info.project.name !== "desktop", "One run makes every size.");
    test.setTimeout(300_000);
    for (const locale of ["de", "ar"] as const) {
      await shoot(browser, baseURL, locale, "phone", [
        ["overview", "/admin"],
        ["customers", "/admin/customers"],
        ["security", "/admin/security"],
        ["team", "/admin/team"],
      ]);
      await shoot(browser, baseURL, locale, "laptop", [
        ["overview", "/admin"],
        ["customers", "/admin/customers"],
      ]);
    }
    // ar.json is read so a missing Arabic key fails here too.
    expect(ar.admin.overview.kpi.revenue.length).toBeGreaterThan(0);
  });
});
