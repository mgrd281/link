import { tokens } from "@linkyo/tokens";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { enterDemoCode, loginStands } from "./auth";
import { bookingsOn } from "./bookings";
import { actions, closeSheet, fromMore, openBooking, PANES, PANE_PATH, ready, toasts, visibleButton } from "./bookings-dashboard";

/**
 * The creator dashboard is black and grey (ADR 0062): data-console="frame" on the shell gives the
 * window the console palette, so its sheets, dialogs, menus and toasts (rendered in <body>) follow.
 * Everything else (website, sign-up, log-in, creator pages, the team area) keeps Linkyo Teal.
 * Expected values come from the tokens (tokens.semantic.*.console), never from literal colours.
 */

const s = tokens.semantic;
/** Linkyo Teal, the brand anchor outside the dashboard. */
const TEAL = s.primary.light.toLowerCase();
const consoleLight = s.primary.console.light.toLowerCase();
const consoleDark = s.primary.console.dark.toLowerCase();

/** "#1C1C1F" → "rgb(28, 28, 31)", as getComputedStyle reports it. */
const rgb = (hex: string) => {
  const n = (at: number) => Number.parseInt(hex.slice(at, at + 2), 16);
  return `rgb(${n(1)}, ${n(3)}, ${n(5)})`;
};

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

const SKIP = { de: "Später", en: "Skip for now", ar: "لاحقًا" } as const;
/** The demo team code (as in admin.spec.ts): whoever enters it first owns the team area. */
const TEAM_CODE = "linkyo-team-4827";

/** Sign up in demo mode (as in app.spec.ts); ends on the welcome flow. */
async function signUp(page: Page, locale: keyof typeof SKIP = "en") {
  const name = `mono-${unique()}`;
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(`linkyo.app/${name}`)).toBeVisible();
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  return name;
}

/** Sign up and skip the welcome flow. */
async function signedIn(page: Page, locale: keyof typeof SKIP = "en") {
  const name = await signUp(page, locale);
  await page.getByRole("button", { name: SKIP[locale] }).click();
  await page.waitForURL(`**/${locale}/app`);
  return name;
}

const addButton = (page: Page) => page.getByRole("button", { name: "Add", exact: true }).first();

/** A custom property as the element computes it ("#1c1c1f"). */
const cssVar = (target: Locator, name: string) => target.evaluate((element, property) => getComputedStyle(element).getPropertyValue(property).trim().toLowerCase(), name);
const rootVar = (page: Page, name: string) => cssVar(page.locator("html"), name);

/** A filled primary button in the dashboard's content. */
const primaryButton = (page: Page) => page.locator("#main").locator("button.bg-primary, a.bg-primary").first();

/**
 * The palette's own classes (a scale such as `bg-gray-100`, or ink, paper and white) and the tints, which the dashboard
 * never uses (ADR 0062): names from the tokens, found in Buchungen's place, its sheets and dialogs and the toasts.
 */
const PALETTE = new RegExp(
  `(?:^|:)[a-z]+-(?:${Object.entries(tokens.color as Record<string, unknown>)
    .filter(([name]) => !name.startsWith("$"))
    .map(([name, scale]) => (typeof scale === "object" && scale !== null && Object.keys(scale).some((step) => /^\d+$/.test(step)) ? `${name}-\\d+` : name))
    .join("|")})(?:/\\d+)?$|(?:^|[:-])tint-`,
);
const paletteClasses = (page: Page) =>
  page.evaluate((source) => {
    const pattern = new RegExp(source);
    const found = new Set<string>();
    for (const element of document.querySelectorAll("[data-bookings-place], [data-bookings-place] *, [role=dialog] *, [role=alertdialog] *, [role=menu] *, [role=region] *"))
      for (const name of element.classList) if (pattern.test(name)) found.add(name);
    return [...found];
  }, PALETTE.source);

/** Adds a link from the Add sheet (as in app.spec.ts) and returns its visibility switch. */
async function addLink(page: Page, title: string) {
  await page.goto("/en/app/editor");
  await addButton(page).click();
  await page.getByRole("dialog", { name: "Add to your page" }).getByRole("button", { name: /^Link Any website/ }).click();
  const edit = page.getByRole("dialog", { name: "Add Link" });
  await edit.getByLabel("Title", { exact: true }).fill(title);
  await edit.getByLabel("Link", { exact: true }).fill("https://example.com/booking");
  await edit.getByRole("button", { name: "Add to page" }).click();
  await expect(edit).toBeHidden();
  return page.getByRole("switch", { name: `Show ${title} on your page` });
}

test.describe("black-and-grey dashboard (ADR 0062)", () => {
  test("the dashboard and everything it opens are black and grey", async ({ page }) => {
    await signUp(page);
    // The welcome flow is part of the dashboard.
    await expect.poll(() => rootVar(page, "--color-primary")).toBe(consoleLight);
    await page.getByRole("button", { name: SKIP.en }).click();
    await page.waitForURL("**/en/app");

    await expect.poll(() => rootVar(page, "--color-primary")).toBe(consoleLight);
    await expect.poll(() => rootVar(page, "--color-canvas-muted")).toBe(s.canvasMuted.console.light.toLowerCase());
    await expect(primaryButton(page)).toHaveCSS("background-color", rgb(s.primary.console.light));
    await expect(primaryButton(page)).toHaveCSS("color", rgb(s.primaryFg.console.light));

    // The Add sheet renders in <body>, outside the shell: it inherits the palette from :root.
    await addButton(page).click();
    const sheet = page.getByRole("dialog", { name: "Add to your page" });
    await expect(sheet).toBeVisible();
    expect(await sheet.evaluate((element) => element.closest("[data-console]"))).toBeNull();
    expect(await cssVar(sheet, "--color-primary")).toBe(consoleLight);
    expect(await cssVar(sheet, "--color-tinted")).toBe(s.tinted.console.light.toLowerCase());
  });

  test.describe("in dark mode", () => {
    test.use({ colorScheme: "dark" });

    test("dark mode: white primary, black label, black knob on an on switch", async ({ page }) => {
      await signedIn(page);
      await expect.poll(() => rootVar(page, "--color-primary")).toBe(consoleDark);
      await expect(primaryButton(page)).toHaveCSS("background-color", rgb(s.primary.console.dark));
      await expect(primaryButton(page)).toHaveCSS("color", rgb(s.primaryFg.console.dark));

      const visible = await addLink(page, "Book me");
      await expect(visible).toHaveAttribute("aria-checked", "true");
      await expect(visible).toHaveCSS("background-color", rgb(s.primary.console.dark));
      // The thumb takes primary-fg when on: ink on the white track.
      await expect(visible.locator("span")).toHaveCSS("background-color", rgb(s.primaryFg.console.dark));

      await addButton(page).click();
      const sheet = page.getByRole("dialog", { name: "Add to your page" });
      await expect(sheet).toBeVisible();
      expect(await cssVar(sheet, "--color-primary")).toBe(consoleDark);
    });

    test("the user's own choice wins over the system's dark mode", async ({ page }) => {
      await signedIn(page, "de");
      await expect.poll(() => rootVar(page, "--color-primary")).toBe(consoleDark);
      await page.goto("/de/app/settings");
      await page.getByRole("radio", { name: "Hell", exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
      await expect.poll(() => rootVar(page, "--color-primary")).toBe(consoleLight);
      await expect.poll(() => rootVar(page, "--color-canvas-muted")).toBe(s.canvasMuted.console.light.toLowerCase());
    });
  });

  test("the page preview keeps the creator's colours", async ({ page, isMobile }) => {
    test.skip(isMobile, "the preview column shows from the desk breakpoint");
    await page.setViewportSize({ width: 1280, height: 800 });
    await signedIn(page);
    await page.goto("/en/app/editor");
    // A new account publishes by hand (ADR 0098): the column shows the page with its private changes.
    const inPreview = page.getByRole("complementary", { name: "Preview of your changes" }).locator(".poster-scope");
    await expect(inPreview).toHaveCount(1);
    await expect.poll(() => rootVar(page, "--color-primary")).toBe(consoleLight);
    const accent = await cssVar(inPreview, "--creator-accent");
    const background = await inPreview.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(accent).not.toBe("");

    // The full page, as visitors see it: same colours; teal around it, grey only on the owner's bar.
    await page.goto("/en/app/preview");
    const full = page.locator(".poster-scope").first();
    await expect(full).toBeVisible();
    expect(await cssVar(full, "--creator-accent")).toBe(accent);
    expect(await full.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(background);
    await expect.poll(() => rootVar(page, "--color-primary")).toBe(TEAL);
    const bar = page.locator('nav[data-console="local"]');
    expect(await cssVar(bar, "--color-primary")).toBe(consoleLight);
    await expect(bar.getByRole("link", { name: "Edit" })).toHaveCSS("background-color", rgb(s.primary.console.light));
  });

  test("from View my page, the publish sheet, the discard question and the toast are black and grey; the page keeps its colours (ADR 0098)", async ({ page }) => {
    await signedIn(page);
    const full = page.locator(".poster-scope").first();
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      const grey = scheme === "light" ? consoleLight : consoleDark;
      // A change visitors do not see yet: a link in the working copy only.
      await page.evaluate((id) => {
        const db = JSON.parse(window.localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: { blocks: unknown[] } }> };
        db.sites[db.session.accountId]?.page.blocks.push({ id, type: "link", title: `Link ${id}`, url: `https://example.com/${id}`, visible: true, highlight: false });
        window.localStorage.setItem("linkyo.demo.v1", JSON.stringify(db));
      }, `l-${scheme}`);
      await page.goto("/en/app/preview");
      const strip = page.locator("[data-publish-return]");
      await expect(strip).toBeVisible();
      // The window is the website's (teal); the strip and everything it opens are the console's.
      await expect.poll(() => rootVar(page, "--color-primary"), scheme).toBe(s.primary[scheme].toLowerCase());
      expect(await cssVar(strip, "--color-primary"), `${scheme}: strip`).toBe(grey);
      const accent = await cssVar(full, "--creator-accent");
      expect(accent).not.toBe("");

      await strip.getByRole("button", { name: "Publish changes", exact: true }).click();
      const sheet = page.getByRole("dialog").filter({ has: page.locator("[data-publish-sheet]") });
      await expect(sheet).toBeVisible();
      expect(await cssVar(sheet, "--color-primary"), `${scheme}: sheet`).toBe(grey);

      await sheet.getByRole("button", { name: "Discard changes", exact: true }).locator("visible=true").first().click();
      const question = page.getByRole("alertdialog", { name: "Discard changes?" });
      await expect(question).toBeVisible();
      expect(await cssVar(question, "--color-primary"), `${scheme}: discard question`).toBe(grey);
      await page.keyboard.press("Escape");
      await expect(question).toBeHidden();

      await sheet.getByRole("button", { name: "Publish", exact: true }).locator("visible=true").first().click();
      const toast = page.locator("ol li").filter({ hasText: "Published" });
      await expect(toast).toBeVisible();
      expect(await cssVar(toast, "--color-primary"), `${scheme}: toast`).toBe(grey);
      // The creator's page under the strip keeps its own colours.
      expect(await cssVar(full, "--creator-accent")).toBe(accent);
    }
  });

  test("the media kit's editor is grey, its kit keeps the page's colours, and its full view has a grey bar only (ADR 0095)", async ({ page, isMobile }) => {
    test.skip(isMobile, "the kit's preview column shows from the desk breakpoint");
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page);
    await page.goto("/en/app/media-kit");
    await expect(page.locator("#main h1").first()).toHaveText("Media kit");
    await expect.poll(() => rootVar(page, "--color-primary")).toBe(consoleLight);
    const kit = page.getByRole("complementary", { name: "Media kit preview" }).locator("[data-media-kit]");
    await expect(kit).toHaveCount(1);
    const accent = await cssVar(kit, "--creator-accent");
    expect(accent).not.toBe("");
    // A switch off is grey, never teal.
    const off = page.getByRole("switch", { name: "Show my media kit" });
    await expect(off).toHaveAttribute("aria-checked", "false");
    expect(await off.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe(rgb(TEAL.toUpperCase()));

    // The full view, as brands see it: the kit's own colours; grey only on the owner's bar above it.
    await page.goto("/en/app/preview/media-kit");
    const full = page.locator("[data-media-kit]");
    await expect(full).toBeVisible();
    expect(await cssVar(full, "--creator-accent")).toBe(accent);
    const bar = page.locator('nav[data-console="local"]');
    expect(await cssVar(bar, "--color-primary")).toBe(consoleLight);
  });

  test("the events sheet's tour-dates panel is black and grey: its field, buttons and switches (ADR 0104)", async ({ page }) => {
    await signedIn(page);
    // A block connected to the demo's sample artist, and one to connect from.
    await page.evaluate(() => {
      const db = JSON.parse(window.localStorage.getItem("linkyo.demo.v1") ?? "{}") as {
        session: { accountId: string };
        sites: Record<string, { page: { blocks: unknown[] } }>;
        eventFeeds?: Record<string, unknown[]>;
      };
      const id = db.session.accountId;
      const day = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
      const own = { date: day, time: "20:00", city: "Leipzig", venue: "Halle am Fluss", url: "https://tickets.example.com/leipzig", status: "onsale" };
      const feed = { provider: "ticketmaster", id: "sample-nachtfalter", name: "Nachtfalter" };
      db.sites[id]?.page.blocks.push(
        { id: "ev-feed", type: "events", title: "Tour", visible: true, highlight: false, items: [], feed },
        { id: "ev-new", type: "events", title: "More dates", visible: true, highlight: false, items: [own] },
      );
      db.eventFeeds = { ...db.eventFeeds, [id]: [{ ...feed, url: null, connectedAt: new Date().toISOString() }] };
      window.localStorage.setItem("linkyo.demo.v1", JSON.stringify(db));
    });
    const panel = (sheet: Locator) => sheet.locator("fieldset").filter({ has: page.locator("legend", { hasText: "Dates from Ticketmaster" }) }).last();
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      const grey = scheme === "light" ? consoleLight : consoleDark;

      await page.goto("/en/app/editor?edit=ev-new");
      let sheet = page.getByRole("dialog", { name: "Edit Events" });
      await expect(panel(sheet)).toBeVisible();
      expect(await cssVar(panel(sheet), "--color-primary"), `${scheme}: panel`).toBe(grey);
      await sheet.getByRole("searchbox").fill("Nacht");
      await sheet.getByRole("button", { name: "Search", exact: true }).click();
      // The result's Connect is the console's filled button, never teal.
      const connect = sheet.getByRole("button", { name: /^Connect: / });
      await expect(connect).toBeVisible();
      await expect(connect).toHaveCSS("background-color", rgb(s.primary.console[scheme]));

      await page.goto("/en/app/editor?edit=ev-feed");
      sheet = page.getByRole("dialog", { name: "Edit Events" });
      const on = panel(sheet).getByRole("switch").first();
      await expect(on).toHaveAttribute("aria-checked", "true");
      expect(await cssVar(panel(sheet), "--color-primary"), `${scheme}: connected panel`).toBe(grey);
      // A synced date that is on: grey, never Linkyo Teal.
      const fill = await on.evaluate((element) => getComputedStyle(element).backgroundColor);
      expect(fill, `${scheme}: switch on`).not.toBe(rgb(TEAL.toUpperCase()));
      expect(fill, `${scheme}: switch on`).not.toBe(rgb(s.primary[scheme]));
    }
  });

  test("Buchungen is black and grey: its four panes, the detail, the move view and a toast; no palette or tint class; the week tells its kinds apart by fill and hatch, with words (plan B6)", async ({ page, isMobile }) => {
    test.skip(!bookingsOn, "Buchungen exist only in a build with NEXT_PUBLIC_BOOKINGS=1.");
    // The demo's sample lies around today, so the day is pinned as in bookings-dashboard-app.spec.ts: run on
    // 22 December 2026, Sara Haddad's Thursday was the 25th, a holiday, and the move view had no time to offer.
    await page.clock.install({ time: new Date("2027-05-10T07:20:00Z") });
    await signedIn(page, "de");
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      const grey = scheme === "light" ? consoleLight : consoleDark;
      for (const pane of PANES) {
        await page.goto(`/de/app/bookings${PANE_PATH[pane]}`);
        await ready(page, pane);
        expect(await cssVar(page.locator("[data-bookings-place]"), "--color-primary"), `${scheme}: ${pane}`).toBe(grey);
        expect(await paletteClasses(page), `${scheme}: ${pane}`).toEqual([]);
      }
      await page.goto("/de/app/bookings");
      await ready(page, "overview");
      // Status chips: a glyph and a word, never a colour alone.
      const chips = page.locator("[data-agenda] [data-status]");
      await expect(chips.first()).toBeVisible();
      for (const chip of await chips.all()) {
        await expect(chip.locator("svg")).toHaveCount(1);
        expect(((await chip.textContent()) ?? "").trim()).not.toBe("");
      }
      // The detail sheet (in <body>) and the move view pushed in it.
      const sheet = await openBooking(page, "Sara Haddad");
      expect(await cssVar(sheet, "--color-primary"), `${scheme}: detail`).toBe(grey);
      expect(await paletteClasses(page), `${scheme}: detail`).toEqual([]);
      await actions(sheet).getByRole("button", { name: "Verschieben" }).click();
      await expect(sheet.locator("[data-move-view] input[name=move-times]").first()).toBeAttached();
      expect(await paletteClasses(page), `${scheme}: move`).toEqual([]);
      await visibleButton(sheet, "Zurück").click();
      await closeSheet(sheet);
      // A toast: the export's.
      await fromMore(page, "Als CSV exportieren");
      const toast = toasts(page).filter({ hasText: "exportiert" });
      await expect(toast).toBeVisible();
      expect(await cssVar(toast, "--color-primary"), `${scheme}: toast`).toBe(grey);
      expect(await paletteClasses(page), `${scheme}: toast`).toEqual([]);
      if (isMobile) continue;
      // The week (from lg): each kind of time has a look of its own (a grey step, the hatch or both), the same in
      // the legend as in the cells, and every cell and booking says what it is.
      const looks = await page.locator("[data-week-view] ul[role=list] li > span[aria-hidden]").evaluateAll((swatches) =>
        swatches.map((swatch) => {
          const style = getComputedStyle(swatch);
          return `${style.backgroundColor} ${style.backgroundImage} ${style.borderStyle}`;
        }),
      );
      expect(looks.length, scheme).toBe(8);
      expect(new Set(looks).size, `${scheme}: ${looks.join(" | ")}`).toBe(looks.length);
      for (const cell of await page.locator("[data-time-grid] [data-cell]").all()) expect(((await cell.textContent()) ?? "").trim()).not.toBe("");
      for (const booking of await page.locator("[data-time-grid] [data-grid-booking]").all()) {
        await expect(booking.locator("svg")).toHaveCount(1);
        await expect(booking).toContainText(/Bestätigt|Anfrage/);
      }
    }
  });

  test("leaving the dashboard brings the teal back", async ({ page }) => {
    expect(TEAL).toBe("#00454c");
    await signedIn(page);
    await expect.poll(() => rootVar(page, "--color-primary")).toBe(consoleLight);

    // The team area keeps Linkyo Teal.
    await page.goto("/en/admin");
    await page.locator("#team-code").fill(TEAM_CODE);
    await page.locator("form button[type=submit]").click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Hi");
    await expect.poll(() => rootVar(page, "--color-primary")).toBe(TEAL);
    expect(await page.locator("[data-console]").count()).toBe(0);

    await page.goto("/en/app/settings");
    await page.getByRole("button", { name: "Log out" }).last().click();
    await page.waitForURL("**/en/login?next=*");
    await loginStands(page);
    await expect.poll(() => rootVar(page, "--color-primary")).toBe(TEAL);
    await expect.poll(() => rootVar(page, "--color-canvas-muted")).toBe(s.canvasMuted.light.toLowerCase());

    for (const path of ["/en", "/en/signup"]) {
      await page.goto(path);
      await expect.poll(() => rootVar(page, "--color-primary"), path).toBe(TEAL);
      expect(await page.locator("[data-console]").count(), path).toBe(0);
    }
  });

  test("the splash is already grey: the server HTML carries the frame marker", async ({ request }) => {
    const response = await request.get("/en/app");
    expect(response.ok()).toBe(true);
    expect(await response.text()).toContain('data-console="frame"');
  });
});
