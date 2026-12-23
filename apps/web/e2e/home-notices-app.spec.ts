import type { Block } from "@linkyo/blocks";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { bookingsOn } from "./bookings";
import { changeDemoBookings, demoBookingsStored } from "./home-notices";
import { createRealAccount, realEnabled, signIn, test, uniqueName } from "./real";

/**
 * Home says one thing at a time (D5): the one notice above the next step, in a fixed order (a proposal, a request that
 * lapses, a page we prepared, private changes), then under the step one offer (manual publishing, Linkyo as an app), so
 * the next step's button stays in a phone's first screen in every state. And Home in two columns on tablets.
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
const LOCALES = ["de", "en", "ar"] as const;
const STORAGE_KEY = "linkyo.demo.v1";
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } as const;
/** The next step's button starts above this line on a phone; 440 for the two edges (a greeting or a step of more lines). */
const FIRST_SCREEN = 400;
const EDGE = 440;

/** Chrome's install offer, as the browser fires it after load. */
const OFFER = `addEventListener("load", () => {
  const offer = new Event("beforeinstallprompt", { cancelable: true });
  offer.prompt = () => Promise.resolve();
  offer.userChoice = Promise.resolve({ outcome: "accepted" });
  dispatchEvent(offer);
});`;

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

const link = (id: string, title: string): Block => ({ id, type: "link", title, url: `https://example.com/${id}`, visible: true, highlight: false });
const PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

const h1 = (page: Page) => page.locator("#main h1").first();
const notices = (page: Page) => page.locator("[data-home-notice]");
const step = (page: Page) => page.locator("main section:has(#home-next)");
const stepButton = (page: Page) => step(page).getByRole("button").first();
const hint = (page: Page) => page.locator("[data-install-hint]");
const hintUsed = (page: Page) => page.evaluate(() => window.localStorage.getItem("linkyo.installHint"));

async function signedIn(page: Page, locale: Locale) {
  const name = `h-${unique()}`;
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: MESSAGES[locale].app.welcome.skip, exact: true }).click();
  await page.waitForURL(`**/${locale}/app`);
  await expect(h1(page)).toBeVisible();
  // Manual publishing goes on by itself in a new account (ADR 0098): only then is the site at rest.
  await expect.poll(() => page.evaluate((key) => (window.localStorage.getItem(key) ?? "").includes('"release":'), STORAGE_KEY)).toBe(true);
  await demoBookingsStored(page);
}

interface State {
  name: string;
  blocks?: Block[];
  /** Blocks only the working copy has: changes still private. */
  unpublished?: Block[];
  /** A page our team prepared, not looked at yet. */
  prepared?: boolean;
  /** An account from before manual publishing: no release, and its offer not answered yet. */
  before?: boolean;
  photo?: boolean;
  bio?: string;
  /** The demo's bookings (with bookings on); the sample as it is without. */
  bookings?: Parameters<typeof changeDemoBookings>[1];
}

/**
 * Home with the demo account in a state of its own. The state is written on another screen, so the Home before it does
 * not react to it half-way (and use up the install hint, which shows once).
 */
async function home(page: Page, locale: Locale, { name, blocks = [], unpublished = [], prepared = false, before = false, photo = false, bio = "", bookings }: State) {
  await page.goto(`/${locale}/app/settings`);
  await expect(h1(page)).toBeVisible();
  if (bookings) await changeDemoBookings(page, bookings);
  await page.evaluate(
    ([key, state]) => {
      const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as {
        session: { accountId: string };
        sites: Record<string, { page: { profile: Record<string, unknown>; blocks: unknown[] }; theme: unknown; release?: unknown; prepared?: unknown }>;
      };
      const site = db.sites[db.session.accountId];
      if (!site) throw new Error("no site");
      const profile = { ...site.page.profile, displayName: state.name, bio: state.bio, avatar: state.photo ? { src: state.picture, alt: "" } : site.page.profile.avatar };
      site.page = { ...site.page, profile, blocks: [...state.blocks, ...state.unpublished] };
      if (state.before) {
        delete site.release;
        for (const entry of Object.keys(window.localStorage)) if (entry.startsWith("linkyo.app.publishingIntro.")) window.localStorage.removeItem(entry);
      } else {
        const { visibility: _visibility, mediaKit: _mediaKit, ...shared } = profile as Record<string, unknown>;
        site.release = { page: { profile: shared, blocks: state.blocks }, theme: site.theme, publishedAt: new Date(Date.now() - 3_600_000).toISOString() };
      }
      if (state.prepared) site.prepared = { at: new Date().toISOString(), seen: false };
      else delete site.prepared;
      window.localStorage.setItem(key, JSON.stringify(db));
      window.localStorage.removeItem("linkyo.installHint");
    },
    [STORAGE_KEY, { name, blocks, unpublished, prepared, before, photo, bio, picture: PIXEL }] as const,
  );
  await page.goto(`/${locale}/app`);
  await expect(h1(page)).toBeVisible();
}

/** The one notice is `kind` (none: null), and the next step's button is where a phone shows it without a scroll. */
async function expectHome(page: Page, kind: string | null, below = FIRST_SCREEN) {
  if (kind === null) await expect(notices(page)).toHaveCount(0);
  else {
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page)).toHaveAttribute("data-home-notice", kind);
  }
  await expect(stepButton(page)).toBeVisible();
  const { button, scrolled } = await stepButton(page).evaluate((element) => ({ button: element.getBoundingClientRect().top, scrolled: window.scrollY }));
  expect(scrolled, `${kind ?? "no notice"}: nothing scrolled`).toBe(0);
  expect(button, `${kind ?? "no notice"}: the next step's button`).toBeLessThan(below);
}

/** The texts of a card that are cut off: by an ellipsis or a hidden overflow, or by standing outside the card. */
const cutText = (card: Locator) =>
  card.evaluate((root) => {
    const box = root.getBoundingClientRect();
    return [root, ...root.querySelectorAll("*")]
      .filter((element) => element instanceof HTMLElement && !element.closest(".sr-only") && element.clientWidth > 0)
      .filter((element) => {
        if (getComputedStyle(element).overflowX !== "visible" && element.scrollWidth > element.clientWidth + 1) return true;
        const texts = [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
        return texts.some((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          const text = range.getBoundingClientRect();
          return text.left < box.left - 1 || text.right > box.right + 1;
        });
      })
      .map((element) => `${element.tagName} ${element.textContent.slice(0, 40)}`);
  });

/** Under the next step, never above it. */
const expectUnderStep = async (page: Page, card: Locator) => {
  await expect(card).toBeVisible();
  const [above, under] = [await step(page).boundingBox(), await card.boundingBox()];
  expect(under?.y ?? 0).toBeGreaterThanOrEqual((above?.y ?? 0) + (above?.height ?? 0));
};

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

/** Focus did not fall to the page itself when the control that had it went away. */
const expectFocusKept = (page: Page) => expect.poll(() => page.evaluate(() => document.activeElement !== null && document.activeElement !== document.body)).toBe(true);

test.describe("one notice at a time, on a phone", () => {
  test.skip(realEnabled, "Demo mode; the @real tests below cover the proposal.");
  test.use(PHONE);
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "A phone's screen: the mobile project runs it.");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(OFFER);
  });

  for (const locale of LOCALES) {
    test(`everything waits at once: the notices go in turn, then the install hint (${locale})`, async ({ page }) => {
      test.setTimeout(120_000);
      const m = MESSAGES[locale].app;
      await signedIn(page, locale);
      await home(page, locale, { name: "Mila", unpublished: [link("l-new", "Tour 2027")], prepared: true });

      if (bookingsOn) {
        // The sample's request lapses in ten minutes: its time, whose it is, and the way to it.
        await expectHome(page, "request");
        await expect(notices(page).getByRole("heading")).toHaveText(/\d{2}:\d{2}/);
        await expect(notices(page).getByRole("link")).toHaveAttribute("href", new RegExp(`^/${locale}/app/bookings\\?booking=`));
        await expect(hint(page)).toHaveCount(0);
        expect(await axe(page)).toEqual([]);
        await changeDemoBookings(page, { empty: true });
        await page.reload();
      }

      await expectHome(page, "prepared");
      await expect(notices(page).getByRole("link", { name: m.home.preparedTitle, exact: true })).toHaveAttribute("href", `/${locale}/app/preview`);
      await expect(hint(page)).toHaveCount(0);
      expect(await axe(page)).toEqual([]);
      if (!bookingsOn) expect(await page.locator("main").innerText()).not.toMatch({ de: /Buchung|Termin/, en: /[Bb]ook(?!mark)/, ar: /حجز|موعد/ }[locale]);

      // Its X: a full target for a finger, above the row's own door; focus stays on the screen.
      const close = notices(page).getByRole("button", { name: m.home.preparedDismiss, exact: true });
      const reach = await close.evaluate((button) => {
        const { left, top, width, height } = button.getBoundingClientRect();
        const hits = (dx: number, dy: number) => button.contains(document.elementFromPoint(left + width / 2 + dx, top + height / 2 + dy));
        return [hits(0, 0), hits(21, 0), hits(-21, 0), hits(0, 21), hits(0, -21)];
      });
      expect(reach).toEqual([true, true, true, true, true]);
      await close.focus();
      await page.keyboard.press("Enter");

      await expectHome(page, "changes");
      await expectFocusKept(page);
      await expect(hint(page)).toHaveCount(0);
      expect(await hintUsed(page)).toBeNull();
      expect(await axe(page)).toEqual([]);
      // The whole row opens the sheet: a press on its text, away from the title (the door's surface lies above it).
      const text = await notices(page).locator("p").boundingBox();
      if (!text) throw new Error("no text");
      await page.mouse.click(text.x + text.width / 2, text.y + text.height - 4);
      const sheet = page.getByRole("dialog").filter({ has: page.locator("[data-publish-sheet]") });
      await expect(sheet).toBeVisible();
      await expect(sheet.getByRole("link", { name: new RegExp(m.publishing.sheet.preview) })).toBeVisible();
      await sheet.getByRole("button", { name: m.publishing.sheet.confirm, exact: true }).locator("visible=true").first().click();

      await expectHome(page, null);
      await expectUnderStep(page, hint(page));
      expect(await hintUsed(page)).toBe("shown");
      expect(await axe(page)).toEqual([]);
    });
  }

  test("an account from before manual publishing: the notice, then its offer, then the install hint", async ({ page }) => {
    test.setTimeout(120_000);
    const m = de.app;
    await signedIn(page, "de");
    await home(page, "de", { name: "Mila", prepared: true, before: true, bookings: { empty: true } });
    await expectHome(page, "prepared");
    const offer = page.locator("section").filter({ has: page.getByRole("heading", { name: m.publishing.intro.title }) });
    await expect(offer).toHaveCount(0);
    await notices(page).getByRole("button", { name: m.home.preparedDismiss, exact: true }).click();

    await expectHome(page, null);
    await expectUnderStep(page, offer);
    await expect(hint(page)).toHaveCount(0);
    expect(await hintUsed(page)).toBeNull();
    // The placeholder's buttons work once the offer's own code is there.
    const dismiss = offer.getByRole("button", { name: m.publishing.intro.dismiss, exact: true });
    await expect(dismiss).not.toHaveAttribute("aria-disabled", "true");
    await dismiss.click();

    await expect(offer).toHaveCount(0);
    await expectHome(page, null);
    await expectUnderStep(page, hint(page));
  });

  test("a prepared page is no news once its owner has looked at it by any door", async ({ page }) => {
    await signedIn(page, "de");
    await home(page, "de", { name: "Mila", prepared: true, bookings: { empty: true } });
    await expectHome(page, "prepared");
    // Not by the notice: the eye in the bar, a bookmark.
    await page.goto("/de/app/preview");
    await expect(page.locator("main")).toBeVisible();
    await expect.poll(() => page.evaluate((key) => (window.localStorage.getItem(key) ?? "").includes('"seen":true'), STORAGE_KEY)).toBe(true);
    await page.goto("/de/app");
    await expectHome(page, null);
  });

  test("on a paused page the notice about changes does not say what visitors see", async ({ page }) => {
    await signedIn(page, "de");
    await home(page, "de", { name: "Mila", unpublished: [link("l-new", "Tour 2027")], bookings: { empty: true } });
    await page.goto("/de/app/settings/visibility");
    await page.getByRole("switch", { name: de.app.visibility.pause }).click();
    await expect(page.getByRole("switch", { name: de.app.visibility.pause })).toBeChecked();
    await expect.poll(() => page.evaluate((key) => (window.localStorage.getItem(key) ?? "").includes('"paused":true'), STORAGE_KEY)).toBe(true);
    await page.goto("/de/app");
    await expectHome(page, "changes");
    await expect(notices(page)).toContainText(de.app.publishing.notice.paused);
  });

  for (const [locale, name] of [
    ["de", "Maximiliane Hohenberg-Winterst"],
    ["ar", "عبد الرحمن بن محمد آل الشيخ علي"],
  ] as const) {
    test(`a greeting on two lines keeps the button in reach, with a notice (${locale})`, async ({ page }) => {
      await signedIn(page, locale);
      await home(page, locale, { name, prepared: true, bookings: { empty: true } });
      await expect(h1(page)).toContainText(name);
      await expectHome(page, "prepared", EDGE);
    });
  }

  test("nothing can be published: the notice says why, and a press does nothing", async ({ page }) => {
    await signedIn(page, "de");
    await home(page, "de", { name: "Mila", unpublished: [link("l-new", "Tour 2027")], bookings: { empty: true } });
    await expectHome(page, "changes");
    // The legal notice waits for its own save: until then nothing can be published.
    await page.goto("/de/app/settings/legal");
    await page.getByLabel(de.app.settings.legalName, { exact: true }).fill("Mila Berg");
    // Back by the tab bar: a soft navigation keeps the unsaved notice.
    await page.locator("[data-tabbar]").getByRole("link", { name: de.app.nav.home }).press("Enter");
    await page.waitForURL(/\/de\/app$/);
    await expect(notices(page).locator("p")).toHaveText(de.app.save.unsavedLegal);
    const door = notices(page).getByRole("button");
    await expect(door).toHaveAttribute("aria-disabled", "true");
    await door.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(door).toBeFocused();
  });

  test("the health step of bookings, three lines long, keeps its button in reach", async ({ page }) => {
    test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
    await signedIn(page, "de");
    await home(page, "de", { name: "Mila", blocks: [link("a", "Eins"), link("b", "Zwei"), link("c", "Drei")], prepared: true, photo: true, bio: "Sängerin", bookings: { empty: true, health: "yes" } });
    await expect(step(page).getByRole("heading")).toHaveText(de.app.bookings.home.healthTask.title);
    await expectHome(page, "prepared", EDGE);
  });
});

test.describe("Home in two columns on tablets and laptops", () => {
  test.skip(realEnabled, "Demo mode.");
  test.use({ isMobile: false, hasTouch: false });

  for (const locale of ["de", "ar"] as const) {
    test(`building and ready, at 768, 1024 and 1280 (${locale})`, async ({ page, isMobile }, info) => {
      test.skip(isMobile || info.project.name !== "desktop", "Sets its own windows: one run is enough.");
      test.setTimeout(120_000);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width: 768, height: 1024 });
      await signedIn(page, locale);

      /** The two groups stand side by side, the first at the start; nothing is cut and nothing scrolls sideways. */
      const check = async (label: string, first: Locator, second: Locator, whole: Locator[]) => {
        // Again until it holds: the booking step replaces its stand-in once its code is there.
        await expect(async () => {
          const [a, b] = [await first.boundingBox(), await second.boundingBox()];
          if (!a || !b) throw new Error(`${label}: a group is missing`);
          expect(Math.abs(a.y - b.y), `${label}: side by side`).toBeLessThanOrEqual(1);
          expect(locale === "ar" ? b.x + b.width : a.x + a.width, `${label}: beside each other`).toBeLessThan(locale === "ar" ? a.x : b.x);
        }).toPass({ timeout: 15_000 });
        const width = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: document.documentElement.clientWidth }));
        expect(width.scroll, `${label}: no sideways scroll`).toBeLessThanOrEqual(width.inner);
        for (const card of whole) {
          await expect(card, label).toBeVisible();
          expect(await cutText(card), `${label}: nothing cut`).toEqual([]);
        }
      };
      const sizes = [
        [768, 1024],
        [1024, 768],
        [1280, 800],
      ] as const;
      const linkCard = page.locator("main section:has(#home-link)");
      const week = page.locator("main section:has(#stats-title)");
      const invite = page.locator('main li:has(a[href$="/app/invite"])');

      await home(page, locale, { name: "Mila", blocks: [link("a", "Eins")], bookings: { empty: true } });
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await check(`building at ${width}`, step(page), linkCard, [linkCard]);
      }
      await home(page, locale, { name: "Mila", blocks: [link("a", "Eins"), link("b", "Zwei"), link("c", "Drei")], photo: true, bio: "Sängerin aus Berlin" });
      // With bookings on, the sample's open step ("Buchungen noch nicht offen") starts the first column.
      const top = bookingsOn ? step(page) : linkCard;
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await check(`ready at ${width}`, top, week, [linkCard, week, invite]);
      }
      expect(await axe(page)).toEqual([]);
      // One column where there is room for one only.
      await page.setViewportSize({ width: 640, height: 900 });
      const [upper, below] = [await linkCard.boundingBox(), await week.boundingBox()];
      expect(below?.y ?? 0).toBeGreaterThan((upper?.y ?? 0) + (upper?.height ?? 0) - 1);
    });
  }
});

test.describe("a proposal of our team comes first @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack.");
  test.use(PHONE);

  test("while its answer is on the way the install hint waits, and a proposal keeps it for another day @real", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "A phone's screen: the mobile project runs it.");
    const { username, email } = uniqueName("notice");
    const account = await createRealAccount({ username, email, locale: "de", onboarded: true });
    await page.addInitScript(OFFER);
    // The offer of manual publishing has been answered on this device: nothing but the proposal holds the hint back.
    await page.addInitScript((key) => window.localStorage.setItem(key, "1"), `linkyo.app.publishingIntro.${account.id}`);
    let answer: { id: string; aiAssisted: boolean }[] = [{ id: "6b0b6f0e-1111-4222-8333-444455556666", aiAssisted: true }];
    let free: () => void = () => undefined;
    const held = new Promise<void>((done) => {
      free = done;
    });
    await page.route("**/rest/v1/rpc/my_proposals", async (route) => {
      await held;
      await route.fulfill({ json: answer });
    });
    await signIn(page, email, "/de/app");
    await expect(stepButton(page)).toBeVisible();
    await page.waitForFunction(() => Boolean((window as unknown as { __linkyoInstallPrompt?: unknown }).__linkyoInstallPrompt));
    await page.waitForTimeout(800);
    await expect(hint(page)).toHaveCount(0);
    expect(await hintUsed(page)).toBeNull();

    free();
    await expectHome(page, "proposal");
    await expect(notices(page).getByRole("link", { name: de.app.home.proposal.title, exact: true })).toHaveAttribute("href", "/de/app/proposals/6b0b6f0e-1111-4222-8333-444455556666");
    await expect(notices(page)).toContainText(de.app.home.proposal.bodyAi);
    await expect(hint(page)).toHaveCount(0);
    expect(await hintUsed(page)).toBeNull();

    // Answered with none: now the hint shows, and is used up.
    answer = [];
    await page.reload();
    await expectUnderStep(page, hint(page));
    await expect(notices(page)).toHaveCount(0);
    expect(await hintUsed(page)).toBe("shown");
  });
});
