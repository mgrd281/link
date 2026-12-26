import AxeBuilder from "@axe-core/playwright";
import type { Page, Request as PlaywrightRequest } from "@playwright/test";

import { createRealAccount, createTeamMember, expect, realEnabled, seedPage, service, signInTeam, teamClientAs, test, uniqueName } from "./real";

/**
 * Loading times of real visits (H3.2) on real accounts: a page sends one report when it is left, with no cookie and no
 * name, and the team reads the figures in Analysen. The switch is read when the pages are built, so the build and the
 * server both need it; without it every test here skips:
 *
 *   LINKYO_WEB_VITALS=on … npx playwright test e2e/vitals-real-app.spec.ts
 */
const ON = process.env.LINKYO_WEB_VITALS === "on";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const isReport = (request: PlaywrightRequest) => request.method() === "POST" && new URL(request.url()).pathname === "/api/collect" && (request.postData() ?? "").includes('"t":"w"');

/** The kinds of pages in some reports, in the order they were sent. */
const kinds = (sent: PlaywrightRequest[]) => sent.map((request) => (JSON.parse(request.postData() ?? "{}") as { p?: string }).p);

/** Every loading-time report this page's context sends from now on. */
function reports(page: Page): PlaywrightRequest[] {
  const seen: PlaywrightRequest[] = [];
  page.context().on("request", (request) => {
    if (isReport(request)) seen.push(request);
  });
  return seen;
}

/**
 * Leaves the page as a person does who switches to another tab or app: hidden. (A request a page makes while it is
 * unloaded is real, but no test can see it; the first test checks one of those in the database.)
 */
async function leave(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { get: () => "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(500);
}

/*
 * Headless Chromium calls itself "HeadlessChrome" on the requests of a page that is being closed, whatever the context
 * says, and /api/collect drops robots. The browser's own name is set for this file instead.
 */
test.use({
  launchOptions: {
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
    args: ["--user-agent=Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"],
  },
});

const loaded = async (page: Page, address: string) => {
  await page.goto(address);
  await page.waitForLoadState("networkidle");
};

async function creator(prefix: string, paused = false) {
  const { username, email } = uniqueName(prefix);
  const page = seedPage(username, "de", { displayName: "Ana Lindqvist", bio: "Keramik aus der Werkstatt.", ...(paused ? { visibility: { paused: true } } : {}) }, [
    { id: "shop", type: "link", title: "Zum Laden", url: "https://example.com/shop", visible: true, highlight: false },
  ]);
  await createRealAccount({ email, username, locale: "de", onboarded: true, page, theme: { template: "nocturne" } });
  return username;
}

test.describe("loading times @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
  test.skip(!ON, "Needs LINKYO_WEB_VITALS=on in the build and the server.");

  test("a visit sends one report without a cookie or a name, and shows up in the team's list @real", async ({ page, context }) => {
    test.setTimeout(150_000);
    await context.route("https://example.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Elsewhere</title>" }));
    const username = await creator("vitals");
    const sent = reports(page);

    await loaded(page, "/de/preise");
    await page.locator("main").click({ position: { x: 5, y: 5 } });
    expect(sent, "no request before the page is left").toHaveLength(0);
    await leave(page);
    await expect.poll(() => sent.length).toBe(1);

    await loaded(page, `/${username}`);
    expect(sent, "no request before the page is left").toHaveLength(1);
    await leave(page);
    await expect.poll(() => sent.length).toBe(2);

    // The home page too, whose deck of example pages carries attributes of its own.
    await loaded(page, "/de");
    await leave(page);
    await expect.poll(() => kinds(sent)).toEqual(["/preise", "/u/*", "/"]);
    // And a click from another page to it: the page before is reported although the document stays.
    await loaded(page, "/de/preise");
    await page.locator('header a[href="/de"]').first().click();
    await page.waitForURL((url) => url.pathname === "/de");
    await page.waitForLoadState("networkidle");
    await leave(page);
    await expect.poll(() => kinds(sent).filter((kind) => kind === "/preise")).toHaveLength(2);

    for (const [at, kind] of [[0, "/preise"], [1, "/u/*"], [2, "/"]] as const) {
      const body = JSON.parse(sent[at]?.postData() ?? "{}") as Record<string, unknown>;
      expect(body).toMatchObject({ t: "w", p: kind });
      expect(Object.keys(body).filter((key) => !["t", "p", "l", "i", "c"].includes(key))).toEqual([]);
      expect(Object.keys(body).length).toBeGreaterThan(2);
      const headers = await sent[at]!.allHeaders();
      expect(headers).not.toHaveProperty("cookie");
      expect(headers.referer ?? "").not.toContain(username);
    }
    // And by really going elsewhere: the report of a page being unloaded arrives too.
    const owner = await createTeamMember("vitals-owner", "owner");
    const team = await teamClientAs(owner);
    const measured = async () => {
      const { data } = await team.rpc("admin_web_vitals", { days: 7 });
      const rows = (data as { rows: { route: string; device: string; metric: string; samples: number }[] }).rows;
      return rows.find((row) => row.route === "/agb" && row.device === "all" && row.metric === "cls")?.samples ?? 0;
    };
    const before = await measured();
    await loaded(page, "/de/agb");
    await page.goto("about:blank");
    await expect.poll(measured, { timeout: 15_000 }).toBeGreaterThan(before);

    await loaded(page, `/${username}`);
    expect(await context.cookies()).toEqual([]);
    expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 });

    await expect
      .poll(async () => JSON.stringify((await team.rpc("admin_web_vitals", { days: 7 })).data), { timeout: 15_000 })
      .toContain('"/u/*"');
    const stored = JSON.stringify((await team.rpc("admin_web_vitals", { days: 7 })).data);
    expect(stored).toContain('"/preise"');
    expect(stored).toContain('"route":"/"');
    expect(stored).not.toContain(username);

    await signInTeam(page, owner, "/de/admin/analytics");
    const panel = page.getByRole("region", { name: "Wie schnell Seiten laden" });
    await expect(panel).toBeVisible();
    // The rows first: the button stands under them, only when there are more kinds than fit.
    await expect(panel.getByText("Seiten der Creator", { exact: true })).toBeVisible();
    const more = panel.getByRole("button", { name: /Arten von Seiten zeigen/ });
    if (await more.isVisible()) await more.click();
    await expect(panel.getByText("/preise", { exact: true })).toBeVisible();
    await expect(panel.getByText("Seiten der Creator", { exact: true })).toBeVisible();
    await expect(panel.getByText(/beweisen nichts/)).toBeVisible();
  });

  test("nothing is sent with Do Not Track or Global Privacy Control, or from a paused page, a booking address or an address nobody has @real", async ({ page }) => {
    test.setTimeout(150_000);
    const username = await creator("vitals-quiet");
    const paused = await creator("vitals-paused", true);
    const sent = reports(page);
    // The control: an ordinary page in this very browser does send, so the silence below means something.
    await loaded(page, "/de/preise");
    await leave(page);
    await expect.poll(() => sent.length).toBe(1);
    sent.length = 0;
    // A project and a media kit nobody has count as addresses nobody has, below an example page and below a creator's own.
    const nowhere = ["/de/mira-gibt-es-nicht", "/de/p/gibt-es-nicht", "/de/p/ronja-feldkamp/gibt-es-nicht", "/de/p/ronja-feldkamp/media-kit", `/${username}/gibt-es-nicht`, `/${username}/media-kit`];
    for (const address of [`/${paused}`, `/${username}/termin`, "/de/checkout/pro", ...nowhere]) {
      await loaded(page, address);
      await leave(page);
    }
    // From the not-found page on to another one by a link: the mistyped name still travels nowhere. The second address is
    // drawn by the browser, which runs the script when the page is there. (Three words: one or two under a language could
    // be a creator's page, ADR 0124, whose own "not found" follows below.)
    for (const address of ["/de/mira/gibt/es-nicht", "/de/p/gibt-es-nicht"]) {
      await loaded(page, address);
      await page.getByRole("link", { name: "Vorlagen ansehen" }).click();
      await page.waitForURL("**/de/templates");
      await page.waitForLoadState("networkidle");
      await page.mouse.wheel(0, 600);
      await leave(page);
    }
    expect(sent.map((request) => request.postData())).toEqual([]);
    // The creators' "not found" leads to the home page with a new document: that one says "/", and nothing of the name.
    await loaded(page, "/de/mira-gibt-es-nicht");
    await page.getByRole("link", { name: "Zur Startseite" }).click();
    await page.waitForURL((url) => url.pathname === "/de");
    await page.waitForLoadState("networkidle");
    await leave(page);
    await expect.poll(() => kinds(sent)).toEqual(["/"]);
    expect(sent[0]!.postData()).not.toContain("mira");
    expect((await sent[0]!.allHeaders()).referer ?? "").not.toContain("mira");
    sent.length = 0;

    // Without a session the dashboard and the team area only send on to the log-in: nothing is said about them.
    for (const address of ["/de/app", "/de/admin"]) {
      await page.goto(address);
      await page.waitForURL("**/de/login**");
      await page.waitForLoadState("networkidle");
      await leave(page);
    }
    expect(kinds(sent).filter((kind) => /^\/(app|admin)/.test(kind ?? ""))).toEqual([]);

    for (const signal of ["globalPrivacyControl", "doNotTrack"] as const) {
      const context = await page.context().browser()!.newContext();
      await context.addInitScript((name) => Object.defineProperty(Navigator.prototype, name, { get: () => (name === "doNotTrack" ? "1" : true) }), signal);
      const quiet = await context.newPage();
      const own = reports(quiet);
      for (const address of ["/de/preise", `/${username}`]) {
        await loaded(quiet, new URL(address, test.info().project.use.baseURL).href);
        await leave(quiet);
      }
      expect(own, signal).toHaveLength(0);
      await context.close();
    }
  });

  test("the panel holds at 320 px in three languages, by keyboard, without axe findings @real", async ({ page }) => {
    test.setTimeout(180_000);
    // Twenty-five measurements each, so the values and their ratings are drawn; made-up, into the local stack only.
    for (const route of ["/", "/u/*", "/preise", "/app/settings/*", "/admin/orders/*", "/hilfe", "/agb", "/login", "/signup", "/p/*/media-kit"]) {
      for (let at = 0; at < 25; at += 1) {
        const { error } = await service().rpc("web_vitals_record", { report: { route, device: "mobile", lcp: 4200, inp: 100, cls: 12 } });
        expect(error).toBeNull();
      }
    }
    const owner = await createTeamMember("vitals-panel", "owner");
    await signInTeam(page, owner, "/de/admin/analytics");
    for (const [locale, title] of [["de", "Wie schnell Seiten laden"], ["en", "How fast pages open"], ["ar", "سرعة فتح الصفحات"]] as const) {
      await page.goto(`/${locale}/admin/analytics`);
      const panel = page.getByRole("region", { name: title });
      await expect(panel.getByRole("listitem").first()).toBeVisible();
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        // The colours change with a short transition; axe reads them once they rest.
        await page.waitForTimeout(600);
        const results = await new AxeBuilder({ page }).include("#loading-times-title").include("[aria-labelledby='loading-times-title']").withTags(WCAG).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`), `${locale} ${scheme}`).toEqual([]);
        await panel.screenshot({ path: test.info().outputPath(`panel-${locale}-${scheme}.png`) });
      }
      const size = page.viewportSize()!;
      await page.setViewportSize({ width: 320, height: 800 });
      await panel.scrollIntoViewIfNeeded();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${locale} 320 px`).toBeLessThanOrEqual(0);
      expect(await panel.evaluate((node) => [...node.querySelectorAll("*")].filter((child) => child.scrollWidth > child.clientWidth + 1 && getComputedStyle(child).overflowX === "visible").map((child) => child.textContent.slice(0, 40))), `${locale} 320 px`).toEqual([]);
      await panel.screenshot({ path: test.info().outputPath(`panel-${locale}-320.png`) });
      // All four devices are in view at 320 px: nothing to scroll sideways for.
      const track = panel.getByRole("radio").first().locator("..");
      expect(await track.evaluate((node) => node.scrollWidth - node.clientWidth), `${locale} devices at 320 px`).toBeLessThanOrEqual(0);
      await page.setViewportSize(size);
    }
    // By keyboard: the device with the arrows, then "show all", which keeps the focus.
    await page.goto("/de/admin/analytics");
    const panel = page.getByRole("region", { name: "Wie schnell Seiten laden" });
    await panel.getByRole("radio", { name: "Alle" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(panel.getByRole("radio", { name: "Handy" })).toBeFocused();
    await page.keyboard.press("Space");
    await expect(panel.getByRole("radio", { name: "Handy" })).toBeChecked();
    const more = panel.getByRole("button", { name: /Arten von Seiten zeigen/ });
    await more.focus();
    await page.keyboard.press("Enter");
    const less = panel.getByRole("button", { name: "Weniger zeigen" });
    await expect(less).toBeFocused();
    await expect(less).toHaveAttribute("aria-expanded", "true");
  });
});
