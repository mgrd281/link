import { TEMPLATE_IDS, templatesFor } from "@linkyo/tokens/creator";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { enterDemoCode } from "./auth";
import { bookingsOn } from "./bookings";

/**
 * The polish pass after Stage 3 (creator dashboard): one guard per defect the scorers found, each
 * measured as geometry so it fails without its fix.
 *
 * - D1: Design never scrolls the page by itself (at 1440 and 1920).
 * - D2: on a phone the pinned preview is at most a quarter of the screen, framed by a hairline (not
 *   the black bezel), and follows the part being changed.
 * - D3: every control of Home, Seite, Arbeiten, Design and Settings is reached at 44 × 44 px on a
 *   phone (hit-tested, so a `::before` counts), and a sheet's two header buttons sit at one margin.
 * - D4: the Seite, plan and section glyphs say what they mean; the welcome kinds are one style.
 * - D5: no dead areas on laptops: one start edge, Arbeiten fills its column, Plan and Konto in columns.
 * - D6: weekday names that differ, whole words on the Add sheet's cards, toasts that cover nothing.
 *
 * Each block below is named after its defect (D1 … D6).
 *
 * Demo mode: everything lives in this browser's storage. The file name keeps it out of the mobile
 * project (see playwright.config.ts): it runs once, in the desktop project, with the viewport (and,
 * for phones, touch) each test sets for itself.
 */

const STORAGE_KEY = "linkyo.demo.v1";
let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

const heading = (page: Page) => page.locator("#main h1").first();

async function signedIn(page: Page, locale: "de" | "en" | "ar" = "en", name = `dp-${unique()}`) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: { de: "Später", en: "Skip for now", ar: "لاحقًا" }[locale] }).click();
  await page.waitForURL(`**/${locale}/app`);
  await expect(heading(page)).toBeVisible();
}

interface Seed {
  kind?: string;
  template?: string;
  projects?: number;
  links?: number;
  ready?: boolean;
  /** The number of a project whose cover has no description: its card on Arbeiten has one row more than the others. */
  noAlt?: number;
}

/** A demo page: links and projects (a cover each), and (ready) a photo and a bio. */
async function seed(page: Page, { kind, template, projects = 0, links = 3, ready = true, noAlt = -1 }: Seed) {
  await page.evaluate(
    ([key, options]) => {
      const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as {
        session: { accountId: string };
        sites: Record<string, { kind?: string; theme: Record<string, unknown>; page: { blocks: unknown[]; profile: Record<string, unknown> } }>;
      };
      const site = db.sites[db.session.accountId];
      if (!site) throw new Error("no site");
      const block = (id: string, extra: Record<string, unknown>) => ({ id, visible: true, highlight: false, ...extra });
      const cover = (alt: string) => ({ src: "sample:mila-avatar", alt, tone: "dark", w: 800, h: 1000 });
      site.page.blocks = [
        ...Array.from({ length: options.links }, (_, i) => block(`l-${i}`, { type: "link", title: `Link ${i + 1}`, url: `https://example.com/${i}` })),
        ...Array.from({ length: options.projects }, (_, i) =>
          block(`p-${i}`, {
            type: "project",
            slug: `arbeit-${i + 1}`,
            title: `Arbeit ${i + 1}`,
            summary: "Ein Satz über diese Arbeit.",
            year: { from: 2020 + i },
            cover: cover(i === options.noAlt ? "" : `Bild ${i + 1}`),
          }),
        ),
      ];
      if (options.ready) {
        site.page.profile.bio = "Bilder und Räume.";
        // A 1×1 picture: the page counts as having a photo without loading anything.
        site.page.profile.avatar = { src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", alt: "" };
      }
      if (options.kind) site.kind = options.kind;
      if (options.template) site.theme = { template: options.template };
      window.localStorage.setItem(key, JSON.stringify(db));
    },
    [STORAGE_KEY, { kind, template, projects, links, ready, noAlt }] as const,
  );
  await page.reload();
  await expect(heading(page)).toBeVisible();
}

/** A phone, as a finger meets it: 390 × 844 with touch (so `pointer: coarse` grows the small targets). */
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } as const;

// ─── D1: Design does not move the page ─────────────────────────────────────────────────────────

test.describe("D1: Design keeps the page where it is", () => {
  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
  ] as const) {
    test(`at ${String(width)} the page is still at the top a second after Design opens, and after each filter`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await signedIn(page);
      // One of the last looks is chosen: its card used to sit in the grid's last row, below the window.
      await seed(page, { template: "laufbahn" });
      // Smooth scrolling is what people get: the old picker moved the page with it.
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto("/en/app/design");
      await expect(heading(page)).toHaveText("Design");
      const cards = page.locator("#main fieldset label:has(input[name=poster-template])");
      await expect(cards).toHaveCount(TEMPLATE_IDS.length);
      const chosen = cards.filter({ has: page.locator("input:checked") });
      await expect(chosen).toHaveCount(1);
      await page.waitForTimeout(1000);
      const scrolled = await page.evaluate(() => window.scrollY);
      expect(scrolled, "the page scrolled by itself").toBe(0);
      // The chosen look stands first (D5), whole in the window.
      await expect(cards.first().locator("input")).toBeChecked();
      await expect(chosen).toBeInViewport({ ratio: 1 });
      // A smooth scroll that starts late (a busy page) is caught too.
      await page.waitForTimeout(1500);
      expect(await page.evaluate(() => window.scrollY), "the page scrolled by itself, late").toBe(0);
      // The title, the filter and the first row are where they were.
      await expect(heading(page)).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole("radio", { name: "All", exact: true })).toBeInViewport({ ratio: 1 });
      // The filter does not move the page either.
      await page.getByRole("radio", { name: "Portfolio", exact: true }).click();
      await expect(cards).toHaveCount(templatesFor("portfolio").length);
      await page.waitForTimeout(600);
      expect(await page.evaluate(() => window.scrollY), "the filter scrolled the page").toBe(0);
      await page.getByRole("radio", { name: "All", exact: true }).click();
      await expect(cards).toHaveCount(TEMPLATE_IDS.length);
      await page.waitForTimeout(600);
      expect(await page.evaluate(() => window.scrollY), "the filter scrolled the page back").toBe(0);
    });
  }
});

// ─── D2: the pinned preview on a phone ─────────────────────────────────────────────────────────

/** The mean brightness (0 black … 1 white) of the outermost pixel ring of an element, corners left out. */
async function ringBrightness(page: Page, target: Locator): Promise<number> {
  const picture = (await target.screenshot()).toString("base64");
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("no canvas");
    context.drawImage(image, 0, 0);
    const { width, height } = canvas;
    const margin = Math.round(Math.min(width, height) * 0.2);
    const at = (x: number, y: number) => {
      const [r = 0, g = 0, b = 0] = context.getImageData(x, y, 1, 1).data;
      return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    };
    const samples: number[] = [];
    for (let x = margin; x < width - margin; x += 2) samples.push(at(x, 0), at(x, height - 1));
    for (let y = margin; y < height - margin; y += 2) samples.push(at(0, y), at(width - 1, y));
    return samples.reduce((sum, value) => sum + value, 0) / samples.length;
  }, picture);
}

test.describe("D2: the pinned preview on a phone", () => {
  test.use(PHONE);

  test("a quarter of the screen at most, a hairline frame instead of the black bezel, and it follows Buttons and Font", async ({ page }) => {
    await signedIn(page);
    await seed(page, { kind: "music", template: "nocturne", links: 3 });
    await page.goto("/en/app/design");
    const wrap = page.locator("[data-sticky-preview]");
    await expect(wrap).toBeVisible();
    const frame = wrap.locator("> div").first();
    const outer = await wrap.boundingBox();
    const box = await frame.boundingBox();
    if (!outer || !box) throw new Error("no preview");
    // At most a quarter of the 844 px screen, the page's own room included.
    expect.soft(box.height, "the frame").toBeLessThanOrEqual(PHONE.viewport.height * 0.25);
    expect.soft(outer.height, "the pinned band").toBeLessThanOrEqual(PHONE.viewport.height * 0.25);
    // A hairline frame, not the 8 px black bezel: nothing between the edge and the page, a light edge.
    const look = await frame.evaluate((element) => {
      const style = getComputedStyle(element);
      return { border: Number.parseFloat(style.borderTopWidth), padding: Number.parseFloat(style.paddingTop) };
    });
    expect.soft(look.border, "border width").toBeLessThanOrEqual(2);
    expect.soft(look.padding, "padding (the bezel)").toBe(0);
    expect.soft(await ringBrightness(page, frame), "the frame is not the darkest large area of a light screen").toBeGreaterThan(0.55);

    // The preview shows the part being changed: Buttons brings the first button into view, Font the name (on a photo
    // look the page's top is the photo alone, which no typeface changes).
    const scroller = wrap.getByRole("region");
    const shows = (selector: string) =>
      scroller.evaluate((area, wanted) => {
        const part = area.querySelector(wanted);
        if (!part) return "not on the page";
        const a = part.getBoundingClientRect();
        const b = area.getBoundingClientRect();
        return a.top >= b.top - 1 && a.bottom <= b.bottom + 1 ? "in view" : `out of view (${String(Math.round(a.top - b.top))} to ${String(Math.round(a.bottom - b.top))} of ${String(Math.round(b.height))})`;
      }, selector);
    const FIRST = '[data-block-ids~="l-0"]';
    expect(await shows(FIRST), "the first button starts out of view").not.toBe("in view");
    await page.locator('[data-tab="buttons"]').click();
    await expect.poll(() => shows(FIRST)).toBe("in view");
    await page.locator('[data-tab="fonts"]').click();
    await expect.poll(() => shows("h1")).toBe("in view");
  });
});

// ─── D3: targets and symmetry on phones ────────────────────────────────────────────────────────

interface Target {
  tag: string;
  name: string;
  drawn: [number, number];
  /** What a finger reaches: the run of points around the centre that land on the element (its `::before` counts). */
  hit: [number, number];
}

/**
 * Every control in `scope` (the page, or a sheet) with its drawn size and its hit area. The hit area is
 * measured the way a finger meets it: `elementFromPoint` along the centre lines, so a `::before` that
 * grows a small control counts, and a neighbour that takes the area over does not.
 */
function probeTargets(scopeSelector: string): Target[] {
  const scope = document.querySelector(scopeSelector);
  if (!scope) throw new Error(`no ${scopeSelector}`);
  const interactive =
    "a[href], button, summary, select, textarea, input:not([type=hidden]), [role=button], [role=tab], [role=switch], [role=radio], [role=checkbox], [role=menuitem], [role=link], label:has(input), [tabindex]:not([tabindex='-1'])";
  const reach = 40;
  const found: Target[] = [];
  const hits = (element: Element, x: number, y: number) => {
    const hit = document.elementFromPoint(x, y);
    return !!hit && (hit === element || element.contains(hit) || (element.tagName === "LABEL" && hit.closest("label") === element));
  };
  const run = (element: Element, cx: number, cy: number, horizontal: boolean, limit: number): number => {
    const at = (d: number) => (horizontal ? hits(element, cx + d, cy) : hits(element, cx, cy + d));
    if (!at(0)) return 0;
    let low = 0;
    let high = 0;
    while (low > -limit && at(low - 1)) low--;
    while (high < limit && at(high + 1)) high++;
    return high - low + 1;
  };
  for (const element of scope.querySelectorAll(interactive)) {
    // The preview is a picture of the page, and a sr-only skip link is not a target.
    if (element.closest("[inert], [aria-hidden=true], [data-sticky-preview], [data-preview-aside]")) continue;
    if (element.matches(":disabled, [aria-disabled=true]")) continue;
    const style = getComputedStyle(element);
    if (style.visibility === "hidden" || style.display === "none" || style.pointerEvents === "none") continue;
    if (element.getBoundingClientRect().width <= 2 || element.getBoundingClientRect().height <= 2) continue;
    // A radio, a checkbox or a colour input inside a label: the label is the target.
    if (element.tagName === "INPUT" && element.closest("label") && !element.matches("[type=text],[type=email],[type=url],[type=tel],[type=search],[type=password],[type=number]")) continue;
    element.scrollIntoView({ block: "center", inline: "nearest" });
    const box = element.getBoundingClientRect();
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    if (cy < 0 || cy > innerHeight || cx < 0 || cx > innerWidth) continue;
    found.push({
      tag: element.tagName.toLowerCase() + (element.getAttribute("role") ? `[${element.getAttribute("role") ?? ""}]` : ""),
      name: (element.getAttribute("aria-label") ?? element.textContent).replace(/\s+/g, " ").trim().slice(0, 40),
      drawn: [Math.round(box.width), Math.round(box.height)],
      hit: [run(element, cx, cy, true, Math.ceil(box.width / 2 + reach)), run(element, cx, cy, false, Math.ceil(box.height / 2 + reach))],
    });
  }
  return found;
}

/** The few controls that are allowed to stay under 44 px, and why. Nothing else is. */
const SMALL_ALLOWED: { name: RegExp; why: string }[] = [];

async function expectBigTargets(page: Page, label: string, scope = "body") {
  const small = (await page.evaluate(probeTargets, scope)).filter((target) => (target.hit[0] < 44 || target.hit[1] < 44) && !SMALL_ALLOWED.some((entry) => entry.name.test(target.name)));
  // Soft: one run lists the small controls of every screen, not only of the first one.
  expect.soft(
    small.map((target) => `${target.tag} "${target.name}" is drawn ${target.drawn.join("×")} and reached at ${target.hit.join("×")}`),
    `${label}: controls under 44 × 44 px`,
  ).toEqual([]);
}

test.describe("D3: targets and symmetry on phones", () => {
  test.use(PHONE);

  test("Home, Seite, Arbeiten, Design and Settings: every control is reached at 44 × 44 px", async ({ page }) => {
    await signedIn(page);
    // A page that is not ready yet (Home's next step with its finished steps behind a button) and projects (Arbeiten).
    await seed(page, { kind: "designer", template: "werkbogen", projects: 3 });
    await expectBigTargets(page, "Home, building");
    for (const [label, path] of [
      ["Seite", "/en/app/editor"],
      ["Arbeiten", "/en/app/work"],
      ["Settings", "/en/app/settings"],
      ["Media kit", "/en/app/media-kit"],
    ] as const) {
      await page.goto(path);
      await expect(heading(page)).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expectBigTargets(page, label);
    }
    // Design, with a change made, so Undo is on and offered too, in the screen and in the toast it brings.
    await page.goto("/en/app/design");
    await expect(heading(page)).toBeVisible();
    await page.locator("#main fieldset label:has(input[name=poster-template])").nth(1).click();
    await expect(page.getByRole("button", { name: "Undo" }).first()).toBeEnabled();
    const toasts = page.locator("[role=region][aria-label$='(F8)']");
    await expect(toasts.locator("li[data-state=open]")).toHaveCount(1);
    // The toast's own Undo and close, while it shows; then the screen without it (a toast covers what is under it).
    await expectBigTargets(page, "the toast of a change", "[role=region][aria-label$='(F8)']");
    await toasts.getByRole("button", { name: "Close" }).click();
    await expect(toasts.locator("li")).toHaveCount(0);
    await expectBigTargets(page, "Design");
    // Home when the page is ready: the link card, the week, the invite.
    await page.goto("/en/app");
    await seed(page, { kind: "music", template: "nocturne", links: 4 });
    await expectBigTargets(page, "Home, ready");
  });

  // Review of B6: Buchungen's segmented choices kept their 36 px (28 px for the health answer) on a phone.
  for (const locale of ["en", "ar"] as const) {
    test(`Buchungen (${locale}): every control of its four panes is reached at 44 × 44 px`, async ({ page }) => {
      test.skip(!bookingsOn, "Needs a build with NEXT_PUBLIC_BOOKINGS=1.");
      await signedIn(page, locale);
      for (const pane of ["", "/services", "/hours", "/options"]) {
        await page.goto(`/${locale}/app/bookings${pane}`);
        await expect(heading(page)).toBeVisible();
        await expect(page.locator("[data-bookings-place]")).toBeVisible();
        await page.waitForLoadState("networkidle");
        await expectBigTargets(page, `Buchungen${pane || " › Übersicht"} (${locale})`);
      }
    });
  }

  for (const locale of ["en", "ar"] as const) {
    test(`a sheet's header: Cancel and Save sit at the same margin from their edges (${locale})`, async ({ page }) => {
      await signedIn(page, locale);
      await seed(page, { kind: "designer", template: "werkbogen", projects: 2 });
      await page.goto(`/${locale}/app/work`);
      await page.locator("#main ul[aria-label] > li button[aria-label]").first().click();
      const sheet = page.getByRole("dialog");
      await expect(sheet).toBeVisible();
      await expect.poll(() => sheet.evaluate((element) => element.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);
      const margins = await sheet.evaluate((element) => {
        const buttons = [...element.querySelectorAll("header button")].filter((button) => button.getBoundingClientRect().width > 0);
        const edge = (button: Element, filled: boolean) => {
          const range = document.createRange();
          range.selectNodeContents(button);
          // What shows: a filled button's own edge, a quiet button's word.
          const shown = filled ? button.getBoundingClientRect() : range.getBoundingClientRect();
          return { start: shown.left, end: innerWidth - shown.right };
        };
        const quiet = buttons.find((button) => getComputedStyle(button).backgroundColor === "rgba(0, 0, 0, 0)");
        const filled = buttons.find((button) => getComputedStyle(button).backgroundColor !== "rgba(0, 0, 0, 0)");
        if (!quiet || !filled) throw new Error("the sheet's header has no Cancel and Save");
        const a = edge(quiet, false);
        const b = edge(filled, true);
        const rtl = getComputedStyle(element).direction === "rtl";
        // Cancel is on the start side, Save on the end side: in Arabic the other way round on the screen.
        return { cancel: rtl ? a.end : a.start, save: rtl ? b.start : b.end };
      });
      expect(Math.abs(margins.cancel - margins.save), `Cancel ${String(margins.cancel)} px, Save ${String(margins.save)} px`).toBeLessThanOrEqual(1);
    });
  }
});

// ─── D4: icons that say what they mean ─────────────────────────────────────────────────────────

/** lucide draws every glyph with its own class (`lucide-file`); aliases add theirs. */
const glyphOf = (locator: Locator) => locator.first().evaluate((svg) => [...svg.classList].filter((name) => name.startsWith("lucide-")));

test.describe("D4: icons", () => {
  test.use(PHONE);

  test("the welcome kind grid is one style: every kind an outline glyph of its own", async ({ page }) => {
    const name = `dp-${unique()}`;
    await page.goto(`/en/signup?name=${name}`);
    await page.waitForLoadState("networkidle");
    await page.locator("#signup-email").fill(`${name}@example.com`);
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    await page.waitForURL("**/en/app/welcome");
    const tiles = page.locator("fieldset label:has(input[name=kind]) span.size-control-md svg");
    await expect(tiles).toHaveCount(24);
    const drawn = await tiles.evaluateAll((svgs) =>
      svgs.map((svg) => ({
        // lucide draws a line (fill none, stroke); a platform's logo is a filled shape.
        outline: svg.classList.contains("lucide") && svg.getAttribute("fill") === "none" && svg.getAttribute("stroke") === "currentColor",
        glyph: [...svg.classList].find((name) => name.startsWith("lucide-") && !name.startsWith("lucide-svg")) ?? "(a logo)",
        size: Math.round(svg.getBoundingClientRect().width),
      })),
    );
    expect(drawn.filter((item) => !item.outline).map((item) => item.glyph), "kinds drawn as a filled logo").toEqual([]);
    expect(new Set(drawn.map((item) => item.size)).size, "one size for all").toBe(1);
    expect(new Set(drawn.map((item) => item.glyph)).size, "a glyph of its own per kind").toBe(drawn.length);
  });

  test("Seite is a sheet, the free plan a price tag, a section a split box (not a task list, a template, the letter H)", async ({ page }) => {
    await signedIn(page);
    await seed(page, { kind: "music", template: "nocturne", links: 3 });
    // The tab bar and, below, the rail.
    expect(await glyphOf(page.locator("[data-tabbar] a[href$='/app/editor'] svg")), "Seite in the tab bar").toContain("lucide-file");
    await page.goto("/en/app/settings/plan");
    await expect(heading(page)).toBeVisible();
    expect(await glyphOf(page.locator("#main svg.lucide-tag")), "the free plan's row").toContain("lucide-tag");
    await page.goto("/en/app/editor");
    await expect(heading(page)).toBeVisible();
    expect(await glyphOf(page.getByRole("button", { name: "Add section" }).locator("svg")), "Add section").toContain("lucide-rows-2");
    // The Add sheet's tile for a section carries the same glyph.
    await page.locator("[data-tabbar] button").first().click();
    expect(await glyphOf(page.getByRole("dialog").locator('[data-type="header"] svg')), "the Add sheet's section tile").toContain("lucide-rows-2");
  });
});

test("D4: on a laptop the rail shows the same sheet for Seite", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signedIn(page);
  expect(await glyphOf(page.locator("[data-nav] a[href$='/app/editor'] svg")), "Seite in the rail").toContain("lucide-file");
});

// ─── D5: no dead areas on laptops ──────────────────────────────────────────────────────────────

const column = (page: Page) => page.locator("#main [data-screen-column]").first();

test.describe("D5: dead areas on laptops", () => {
  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
  ] as const) {
    test(`at ${String(width)}: one start edge, the editor uses the width, Arbeiten fills its column, Plan and Konto stand in columns`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await signedIn(page);
      await seed(page, { kind: "designer", template: "werkbogen", projects: 3, noAlt: 1 });

      // Home, Seite, Arbeiten and Design start at the same edge and are as wide as one another.
      const columns: Record<string, { x: number; w: number }> = {};
      for (const [name, path] of [
        ["Home", "/en/app"],
        ["Seite", "/en/app/editor"],
        ["Arbeiten", "/en/app/work"],
        ["Design", "/en/app/design"],
      ] as const) {
        await page.goto(path);
        await expect(heading(page)).toBeVisible();
        const box = await column(page).boundingBox();
        if (!box) throw new Error(`no column on ${name}`);
        columns[name] = { x: Math.round(box.x), w: Math.round(box.width) };
      }
      expect(new Set(Object.values(columns).map((box) => box.x)).size, `start edges ${JSON.stringify(columns)}`).toBe(1);
      expect(new Set(Object.values(columns).map((box) => box.w)).size, `widths ${JSON.stringify(columns)}`).toBe(1);
      // Settings and the media kit (ADR 0095) open with their section panel, so their column starts after it: at one
      // edge of their own, the same for both.
      const panelled: Record<string, number> = {};
      for (const [name, path] of [
        ["Settings", "/en/app/settings"],
        ["Media kit", "/en/app/media-kit"],
      ] as const) {
        await page.goto(path);
        await expect(heading(page)).toBeVisible();
        const box = await column(page).boundingBox();
        if (!box) throw new Error(`no column on ${name}`);
        panelled[name] = Math.round(box.x);
      }
      expect(new Set(Object.values(panelled)).size, `start edges after the section panel ${JSON.stringify(panelled)}`).toBe(1);
      // At 1920 the column is the content width (1120), not the 840 px one with 290 px of nothing on both sides.
      if (width === 1920) {
        expect(columns.Seite?.w, "the editor's column at 1920").toBeGreaterThanOrEqual(1100);
        const rail = await page.locator("[data-nav]").boundingBox();
        expect((columns.Seite?.x ?? 0) - ((rail?.x ?? 0) + (rail?.width ?? 0)), "the gutter between the rail and the editor").toBeLessThanOrEqual(200);
      }

      // Arbeiten: three covers fill their column (a quarter of it was empty).
      await page.goto("/en/app/work");
      await expect(page.locator("#main ul[aria-label] > li")).toHaveCount(3);
      const row = await page.locator("#main ul[aria-label] > li").evaluateAll((items) => {
        const boxes = items.map((item) => item.getBoundingClientRect());
        return { left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)), widest: Math.max(...boxes.map((b) => b.width)), tops: new Set(boxes.map((b) => Math.round(b.top))).size };
      });
      const work = columns.Arbeiten;
      expect(row.tops, "three covers in one row").toBe(1);
      expect((row.right - row.left) / (work?.w ?? 1), "the share of its column the covers fill").toBeGreaterThanOrEqual(width === 1440 ? 0.99 : 0.95);
      // Never huge: a tile stops at 352 px (--work-tile-max).
      expect(row.widest).toBeLessThanOrEqual(352 + 1);
      // The arrows stand at the cards' feet, on one line however much text sits above them (one card has an extra row).
      const feet = await page.locator("#main ul[aria-label] > li").evaluateAll((items) => items.map((item) => Math.round([...item.querySelectorAll("button")].at(-1)?.getBoundingClientRect().bottom ?? 0)));
      expect(new Set(feet).size, `where the arrows end: ${JSON.stringify(feet)}`).toBe(1);

      // Plan, Konto and the media kit: their groups stand in two columns where the column has the room, and use the width.
      for (const [name, path] of [
        ["Plan", "/en/app/settings/plan"],
        ["Konto", "/en/app/settings/account"],
        // The media kit's editor (ADR 0095): its status and ways in, beside them its content.
        ["Media kit", "/en/app/media-kit"],
      ] as const) {
        await page.goto(path);
        await expect(heading(page)).toBeVisible();
        await page.waitForLoadState("networkidle");
        const info = await page.evaluate(() => {
          const area = document.querySelector("#main [data-screen-column]");
          // Only the groups that are drawn: one that phones alone show (`lg:hidden`) has no box and no column.
          const groups = [...(area?.querySelectorAll(":scope > .\\@container > div > *") ?? [])].map((group) => group.getBoundingClientRect()).filter((box) => box.width > 0);
          const aside = document.querySelector("[data-preview-aside]")?.getBoundingClientRect();
          const box = area?.getBoundingClientRect();
          return {
            columns: new Set(groups.map((g) => Math.round(g.left))).size,
            groups: groups.length,
            column: box ? { x: box.left, w: box.width, right: box.right } : null,
            reach: groups.length ? Math.max(...groups.map((g) => g.right)) : 0,
            asideLeft: aside ? aside.left : innerWidth,
          };
        });
        expect(info.groups, `${name}: groups on the screen`).toBeGreaterThanOrEqual(2);
        if ((info.column?.w ?? 0) >= 840) {
          expect(info.columns, `${name}: two columns in a column ${String(Math.round(info.column?.w ?? 0))} px wide`).toBe(2);
          expect(info.reach, `${name}: the second column runs to the column's end`).toBeGreaterThanOrEqual((info.column?.right ?? 0) - 2);
        }
        // Nothing but a gutter is left between the column and the live page beside it, where there is one (Plan has none).
        if (name === "Konto") expect(info.asideLeft - (info.column?.right ?? 0), `${name}: the gap before the live page`).toBeLessThanOrEqual(width === 1440 ? 40 : 120);
      }
    });
  }
});

// ─── D6: small craft ───────────────────────────────────────────────────────────────────────────

test.describe("D6: the days under the week chart", () => {
  for (const [label, locale, size] of [
    ["a phone", "de", { width: 390, height: 844 }],
    ["a laptop", "de", { width: 1440, height: 900 }],
    ["a phone", "en", { width: 390, height: 844 }],
    ["a phone", "ar", { width: 390, height: 844 }],
    ["a laptop", "ar", { width: 1440, height: 900 }],
  ] as const) {
    test(`${locale} on ${label}: seven names that tell the days apart, each whole inside its column`, async ({ page }) => {
      await page.setViewportSize(size);
      await signedIn(page, locale);
      await seed(page, { kind: "music", template: "nocturne", links: 4 });
      const names = page.locator("ol.grid-cols-7 li > span[aria-hidden]");
      await expect(names).toHaveCount(7);
      const shown = await names.evaluateAll((spans) =>
        spans.map((span) => ({ text: span.textContent.trim(), whole: span.scrollWidth <= span.clientWidth + 1, column: Math.round(span.getBoundingClientRect().width) })),
      );
      const texts = shown.map((day) => day.text);
      expect(new Set(texts).size, `names ${JSON.stringify(texts)}`).toBe(7);
      for (const day of shown) {
        // (Arabic letters are single code units, so the length counts letters.)
        expect(day.text.length, `"${day.text}" is a lone letter`).toBeGreaterThanOrEqual(2);
        expect(day.whole, `"${day.text}" does not fit its ${String(day.column)} px column`).toBe(true);
      }
      if (locale === "de") for (const text of texts) expect(text).toMatch(/^(Mo|Di|Mi|Do|Fr|Sa|So)$/);
      // A screen reader hears the whole day, not "D".
      const bar = page.locator("ol.grid-cols-7 li [role=img]").first();
      expect((await bar.getAttribute("aria-label"))?.length ?? 0, "the bar's label").toBeGreaterThan(8);
    });
  }
});

test.describe("D6: the Add sheet's cards at 390 px", () => {
  test.use(PHONE);

  for (const locale of ["de", "en", "ar"] as const) {
    test(`${locale}: no name broken in the middle of a word, none wider than its card`, async ({ page }) => {
      await signedIn(page, locale);
      await seed(page, { kind: "designer", template: "werkbogen", projects: 1 });
      await page.locator("[data-tabbar] button").first().click();
      const sheet = page.getByRole("dialog");
      await expect(sheet).toBeVisible();
      await expect.poll(() => sheet.evaluate((element) => element.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);
      const problems = await sheet.evaluate((element) => {
        const found: string[] = [];
        for (const name of element.querySelectorAll("[data-type] span.font-semibold, [data-preset] span.font-semibold")) {
          const text = name.firstChild;
          if (text?.nodeType !== Node.TEXT_NODE) continue;
          const words = [...(text.textContent ?? "").matchAll(/\S+/g)];
          for (const word of words) {
            const range = document.createRange();
            range.setStart(text, word.index);
            range.setEnd(text, word.index + word[0].length);
            const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
            if (lines.size > 1) found.push(`"${word[0]}" is split over ${String(lines.size)} lines`);
          }
          if (getComputedStyle(name).hyphens === "auto") found.push(`"${text.textContent ?? ""}" may be hyphenated`);
          if (name.scrollWidth > name.clientWidth + 1) found.push(`"${text.textContent ?? ""}" is wider than its card`);
        }
        return found;
      });
      expect(problems).toEqual([]);
    });
  }

  test("de at 360 and 320: still whole (Kundenstimmen)", async ({ page }) => {
    await signedIn(page, "de");
    await seed(page, { kind: "designer", template: "werkbogen", projects: 1 });
    for (const width of [360, 320]) {
      await page.setViewportSize({ width, height: 700 });
      await page.locator("[data-tabbar] button").first().click();
      const sheet = page.getByRole("dialog");
      await expect(sheet).toBeVisible();
      await expect.poll(() => sheet.evaluate((element) => element.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);
      const quotes = sheet.locator('[data-type="quotes"] span.font-semibold');
      await quotes.scrollIntoViewIfNeeded();
      const split = await quotes.evaluate((name) => {
        const text = name.firstChild;
        if (text?.nodeType !== Node.TEXT_NODE) return -1;
        const range = document.createRange();
        range.selectNodeContents(text);
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      });
      expect(split, `"Kundenstimmen" at ${String(width)} px is on ${String(split)} lines`).toBe(1);
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
    }
  });
});

// A toast over a control hides what was just pressed, or what is pressed next.
const boxesOver = (toast: Locator, scopes: string) =>
  toast.evaluate((element, selector) => {
    const t = element.getBoundingClientRect();
    return [...document.querySelectorAll(selector)]
      .filter((control) => !element.contains(control) && control.getBoundingClientRect().width > 0)
      .filter((control) => {
        const c = control.getBoundingClientRect();
        return c.left < t.right && c.right > t.left && c.top < t.bottom && c.bottom > t.top && c.bottom > 0 && c.top < innerHeight;
      })
      .map((control) => (control.getAttribute("aria-label") ?? control.textContent).replace(/\s+/g, " ").trim().slice(0, 40));
  }, scopes);

test.describe("D6: the toast on a phone", () => {
  test.use({ ...PHONE, permissions: ["clipboard-read", "clipboard-write"] });
  const CONTROLS = "#main a[href], #main button, #main summary, #main [role=switch], #main label:has(input), [data-tabbar] a, [data-tabbar] button";

  test("Link copied stands where it covers no row of Home (and none of the tab bar)", async ({ page }) => {
    await signedIn(page);
    await seed(page, { kind: "music", template: "nocturne", links: 4 });
    await page.getByRole("button", { name: "Copy link" }).scrollIntoViewIfNeeded();
    await page.getByRole("button", { name: "Copy link" }).click();
    const toast = page.locator('li[data-state="open"]', { hasText: "Link copied" });
    await expect(toast).toBeVisible();
    await page.waitForTimeout(500);
    expect(await boxesOver(toast, CONTROLS), "controls under the toast").toEqual([]);
    // Not over the top bar either: it stands below it.
    const bar = await page.locator("header").first().boundingBox();
    const shown = await toast.boundingBox();
    expect((shown?.y ?? 0) + 1, "the toast starts under the top bar").toBeGreaterThanOrEqual(bar ? bar.y + bar.height : 0);
  });

  test("a change on Design: the toast neither covers the card just chosen nor the preview that shows the result", async ({ page }) => {
    await signedIn(page);
    await seed(page, { kind: "music", template: "nocturne", links: 4 });
    await page.goto("/en/app/design");
    await expect(heading(page)).toBeVisible();
    const cards = page.locator("#main fieldset label:has(input[name=poster-template])");
    const card = cards.nth(3);
    await card.scrollIntoViewIfNeeded();
    await card.click();
    const toast = page.locator('li[data-state="open"]').first();
    await expect(toast).toBeVisible();
    await page.waitForTimeout(500);
    const covered = await toast.evaluate((element) => {
      const t = element.getBoundingClientRect();
      const hits = (selector: string) => [...document.querySelectorAll(selector)].some((other) => {
        const o = other.getBoundingClientRect();
        return o.left < t.right && o.right > t.left && o.top < t.bottom && o.bottom > t.top;
      });
      return { preview: hits("[data-sticky-preview]"), chosen: hits("label:has(input[name=poster-template]:checked)") };
    });
    expect(covered, "what the toast covers").toEqual({ preview: false, chosen: false });
  });

  test("with a sheet open the toast stands above it, clear of its header buttons, notch included", async ({ page, context }) => {
    // A short screen, so the sheet is as tall as it may be and the room above it is the least it gets.
    await page.setViewportSize({ width: 390, height: 600 });
    await signedIn(page);
    await seed(page, { kind: "music", template: "nocturne", links: 4 });
    // No system share sheet here: "Share" saves the picture and says so in a toast, with the sheet still open.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
      Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true });
    });
    // A notch: 47 px of safe area on top, as on a recent iPhone.
    const session = await context.newCDPSession(page);
    await session.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
    await page.reload();
    await expect(heading(page)).toBeVisible();
    await page.getByRole("button", { name: /story/i }).scrollIntoViewIfNeeded();
    await page.getByRole("button", { name: /story/i }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await expect.poll(() => sheet.evaluate((element) => element.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);
    await expect(sheet.getByRole("button", { name: "Share" })).toBeEnabled();
    await sheet.getByRole("button", { name: "Share" }).click();
    const toast = page.locator('li[data-state="open"]').first();
    // The picture is made first, which takes seconds on a busy machine.
    await expect(toast).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(500);
    const place = await toast.evaluate((element) => {
      const t = element.getBoundingClientRect();
      const dialog = document.querySelector("[role=dialog]");
      const d = dialog?.getBoundingClientRect();
      const buttons = [...(dialog?.querySelectorAll("button") ?? [])].map((button) => button.getBoundingClientRect()).filter((b) => b.width > 0);
      return {
        toastBottom: Math.round(t.bottom),
        sheetTop: Math.round(d?.top ?? 0),
        under: buttons.filter((b) => b.left < t.right && b.right > t.left && b.top < t.bottom && b.bottom > t.top).length,
      };
    });
    expect(place.under, "the sheet's buttons under the toast").toBe(0);
    expect(place.toastBottom, `the toast ends at ${String(place.toastBottom)}, the sheet starts at ${String(place.sheetTop)}`).toBeLessThanOrEqual(place.sheetTop);
  });
});

// ─── Programme G.3: nothing scrolls sideways at 320 px ─────────────────────────────────────────

/**
 * Every dashboard address of the demo at 320 px (WCAG 1.4.10 Reflow), in de and ar: the page is never wider than the
 * window (`scrollWidth - innerWidth === 0`). The order and proposal pages (`/app/orders/<id>`, `/app/proposals/<id>`)
 * are 404 without payments and are not in the list; Buchungen and its panes are in it in a build with bookings on.
 *
 * KNOWN: the addresses that scroll sideways today, with the phase that empties the list. The test fails on any other
 * address and on a KNOWN address that no longer scrolls, so the list only shrinks.
 */
const APP_ROUTES = [
  "",
  "/editor",
  "/work",
  "/design",
  "/analytics",
  "/media-kit",
  "/invite",
  "/settings",
  "/settings/account",
  "/settings/address",
  "/settings/legal",
  "/settings/plan",
  "/settings/visibility",
  "/settings/publishing",
  "/welcome",
  "/build",
  "/preview",
  "/preview/media-kit",
  ...(bookingsOn ? ["/bookings", "/bookings/services", "/bookings/hours", "/bookings/options"] : []),
] as const;
// Emptied by D1.8 (list.tsx's groups in one column, form.tsx's fields `w-full min-w-0`): every address fits.
const REFLOW_KNOWN: Readonly<Record<"de" | "ar", readonly string[]>> = { de: [], ar: [] };

for (const locale of ["de", "ar"] as const) {
  test(`G.3: every /app address at 320 px in ${locale} fits the window`, async ({ page }) => {
    test.setTimeout(180_000);
    await signedIn(page, locale);
    await seed(page, { projects: 2, links: 3 });
    await page.setViewportSize({ width: 320, height: 568 });
    const overflowing: string[] = [];
    const measured: string[] = [];
    for (const route of APP_ROUTES) {
      await page.goto(`/${locale}/app${route}`);
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      measured.push(`${route || "/"} ${String(extra)} px`);
      if (extra !== 0) overflowing.push(route);
    }
    test.info().annotations.push({ type: "reflow-320", description: measured.join(", ") });
    expect(overflowing, measured.join(", ")).toEqual(REFLOW_KNOWN[locale]);
  });
}

/**
 * Home's title with a 30-letter username (WCAG 1.4.10; review of the carry-over fix that gave the shell's screen title
 * `wrap-anywhere`): "Hallo <name>" has no break of its own, so on a phone the shell's two-line clamp cut the name at
 * the heading's edge. From 320 to 390 px, in de and ar, the name breaks inside the heading: its lines fit its box
 * (scrollWidth = clientWidth), the clamp's second line shows the rest, and nothing reaches past the window.
 */
for (const locale of ["de", "ar"] as const) {
  test(`reflow: a 30-letter username in Home's title, 320 to 390 px, ${locale}`, async ({ page }) => {
    const name = `langername${unique()}`.padEnd(30, "x").slice(0, 30);
    await signedIn(page, locale, name);
    // Home greets by the first name, which is the username with a capital until the creator names themselves.
    await expect(heading(page)).toContainText(name, { ignoreCase: true });
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate(() => document.fonts.ready.then(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))));
      const measured = await heading(page).evaluate((h1) => ({
        spill: h1.scrollWidth - h1.clientWidth,
        right: h1.getBoundingClientRect().right,
        left: h1.getBoundingClientRect().left,
        page: document.documentElement.scrollWidth - window.innerWidth,
        width: window.innerWidth,
      }));
      const at = `${locale} ${String(width)} px: ${JSON.stringify(measured)}`;
      expect(measured.spill, at).toBe(0);
      expect(measured.page, at).toBe(0);
      expect(measured.left >= 0 && measured.right <= measured.width, at).toBe(true);
    }
  });
}

/**
 * The site's own pages with the site header (`components/site-header.tsx`) at 320 px, in de, en and ar, with a mouse
 * and on a touch screen (where the sun and moon are 44 px targets): nothing sticks out past the window's edges unless
 * a scroller of its own clips it (live check of 2026-12-20, F3: /directions and /design scrolled 4 to 6 px sideways,
 * and on a phone the header row needed 342 px, so the moon lay under the language switch), and the header's controls
 * do not overlap.
 */
for (const locale of ["de", "en", "ar"] as const) {
  for (const touch of [false, true]) {
    test(`G.3: /design and /directions at 320 px in ${locale} fit the window, the header included (${touch ? "touch" : "mouse"})`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: 320, height: 800 }, isMobile: touch, hasTouch: touch });
      const page = await context.newPage();
      try {
        for (const route of ["/design", "/directions"]) {
          await page.goto(`/${locale}${route}`);
          await page.waitForLoadState("networkidle");
          await page.evaluate(() => document.fonts.ready.then(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))));
          const measured = await page.evaluate(() => {
            const width = window.innerWidth;
            const clipped = (element: Element) => {
              for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
                if (getComputedStyle(node).overflowX !== "visible") return true;
              }
              return false;
            };
            const out = [...document.body.querySelectorAll("*")]
              .filter((element) => {
                const box = element.getBoundingClientRect();
                // Wider and taller than 1 px: the skip link waits as a 1 px box just outside the window (sr-only).
                return box.width > 1 && box.height > 1 && (box.left < -0.5 || box.right > width + 0.5) && !clipped(element);
              })
              .slice(0, 5)
              .map((element) => {
                const box = element.getBoundingClientRect();
                return `${element.tagName.toLowerCase()} ${String(Math.round(box.left))}..${String(Math.round(box.right))}`;
              });
            // The header's controls: the home link and every button and link of the switches, none on top of another.
            // The site header is the page's first header (the samples further down have headers of their own).
            const bar = document.querySelector("header > div");
            const controls = [...(bar?.querySelectorAll("a, button") ?? [])].filter((element) => element.getBoundingClientRect().width > 0);
            const name = (element: Element) => element.textContent.trim() || (element.getAttribute("aria-label") ?? element.tagName);
            const overlaps: string[] = [];
            controls.forEach((one, index) => {
              const a = one.getBoundingClientRect();
              for (const other of controls.slice(index + 1)) {
                const b = other.getBoundingClientRect();
                const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                if (x > 0.5 && y > 0.5) overlaps.push(`${name(one)} / ${name(other)}`);
              }
            });
            return { extra: document.documentElement.scrollWidth - width, out, overlaps, controls: controls.length };
          });
          expect(measured, `${locale}${route}`).toEqual({ extra: 0, out: [], overlaps: [], controls: 7 });
        }
      } finally {
        await context.close();
      }
    });
  }
}
