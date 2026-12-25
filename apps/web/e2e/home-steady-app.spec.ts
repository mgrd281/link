import { expect, test, type Page } from "@playwright/test";

import { enterDemoCode } from "./auth";
import { bookingsOn } from "./bookings";
import { changeDemoBookings, demoBookingsStored } from "./home-notices";
import { keepBack } from "./late-files";
import { heightFor, MATRIX_MOTIONS } from "./matrix";

/**
 * Home with bookings stands still while it loads (H1): the booking step and the notice of a request that lapses come
 * after the page, with an answer of the database. Their places are held from the first drawing, by what was there at the
 * last visit on this device, and given back without a jump when there is nothing to say: with a glide, or with a short
 * fade where somebody wants less motion. Measured as the browser counts layout shifts (CLS); it was 0.261 at 390 px and
 * 0.288 at 320 px. Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.
 * What this device keeps, and what it expects without it: src/features/app/home/booking-places.test.ts.
 */

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

interface Watched {
  /** `what` moved most, for the report; `beside`: all of it in the phone beside Home, whose page has files of its own to wait for. */
  shifts: { value: number; at: number; what: string; beside: boolean }[];
  /** Where the next step's card stood, in every frame since it was there; the same place twice running counts once. */
  tops: number[];
  /** How many steps it listed, the same way. */
  steps: number[];
}

/** From the next page on: the layout shifts nobody's input explains, and where the next step's card stands. */
async function watch(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen: { shifts: { value: number; at: number; what: string; beside: boolean }[]; tops: number[]; steps: number[] } = { shifts: [], tops: [], steps: [] };
    Object.assign(window, { linkyoSteady: seen });
    const name = (element: Element | null | undefined) => (element ? `${element.tagName.toLowerCase()}: ${(element.getAttribute("class") ?? element.textContent).slice(0, 80)}` : "gone");
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: { node?: Node | null }[] })[]) {
        if (entry.hadRecentInput) continue;
        const moved = (entry.sources ?? []).map(({ node }) => (node instanceof Element ? node : node?.parentElement));
        const beside = moved.length > 0 && moved.every((element) => element?.closest("[data-preview-aside]"));
        seen.shifts.push({ value: entry.value, at: Math.round(entry.startTime), what: moved.map(name).join(" | "), beside });
      }
    }).observe({ type: "layout-shift", buffered: true });
    const look = () => {
      const card = document.querySelector("main section:has(#home-next)");
      if (card) {
        const top = Math.round(card.getBoundingClientRect().top);
        const steps = card.querySelectorAll("li").length;
        if (top !== seen.tops.at(-1)) seen.tops.push(top);
        if (steps !== seen.steps.at(-1)) seen.steps.push(steps);
      }
      requestAnimationFrame(look);
    };
    look();
  });
}
const watched = (page: Page) => page.evaluate(() => (window as unknown as { linkyoSteady: Watched }).linkyoSteady);

/** The answers are as far away as on a phone's network: what comes later than the page does so in a frame of its own. */
async function slowly(page: Page, latency = 150): Promise<void> {
  const client = await page.context().newCDPSession(page);
  await client.send("Network.emulateNetworkConditions", { offline: false, latency, downloadThroughput: -1, uploadThroughput: -1 });
}

const PLACES = "linkyo.app.homeBookings.";
const places = (page: Page) =>
  page.evaluate((prefix) => {
    const key = Object.keys(window.localStorage).find((name) => name.startsWith(prefix));
    return key ? (JSON.parse(window.localStorage.getItem(key) ?? "null") as Record<string, unknown> | null) : null;
  }, PLACES);
/** What this device knows of the last visit becomes something else, or nothing. */
const setPlaces = (page: Page, change: Record<string, unknown> | null) =>
  page.evaluate(
    ([prefix, next]) => {
      for (const key of Object.keys(window.localStorage).filter((name) => name.startsWith(prefix))) {
        if (next === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, JSON.stringify({ ...(JSON.parse(window.localStorage.getItem(key) ?? "{}") as object), ...next }));
      }
    },
    [PLACES, change] as const,
  );
/** On another screen, so that the Home before does not write down what it still shows. */
const elsewhere = async (page: Page) => {
  await page.goto("/de/app/settings");
  await expect(page.locator("#main h1").first()).toBeVisible();
};

/** A new account of the demo; its sample has a request that lapses in ten minutes. Home was seen once. */
async function signedIn(page: Page): Promise<void> {
  const name = `s-${unique()}`;
  await page.goto(`/de/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL("**/de/app/welcome");
  await page.getByRole("button", { name: "Später", exact: true }).click();
  await page.waitForURL("**/de/app");
  await demoBookingsStored(page);
  await page.waitForFunction(() => (window.localStorage.getItem("linkyo.demo.v1") ?? "").includes('"release":'));
  await expect(notice(page)).toBeVisible();
}

const notice = (page: Page) => page.locator("[data-home-notice=request]");
const held = (page: Page) => page.locator("[data-home-place]");

/** Home, opened anew, until everything has answered. */
async function opened(page: Page): Promise<Watched> {
  await watch(page);
  await slowly(page);
  await page.goto("/de/app");
  await expect(page.locator("main section:has(#home-next)")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(600);
  const seen = await watched(page);
  test.info().annotations.push({ type: "shift", description: JSON.stringify(seen) });
  await expect(held(page)).toHaveCount(0);
  return seen;
}
const sum = ({ shifts }: Watched) => shifts.reduce((all, { value }) => all + value, 0);
/** Without what moved in the phone beside it alone. */
const ofHome = ({ shifts, ...seen }: Watched): Watched => ({ ...seen, shifts: shifts.filter(({ beside }) => !beside) });
/** The page has its times on it: an account with bookings, also where this device knows nothing yet. `ready`: and all it needs. */
const withTimes = (page: Page, { ready = false } = {}) =>
  page.evaluate((all) => {
    interface Content {
      blocks: unknown[];
      profile: Record<string, unknown>;
    }
    const db = JSON.parse(window.localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: Content; release?: { page: Content } }> };
    const site = db.sites[db.session.accountId];
    if (!site) throw new Error("no site");
    const block = { visible: true, highlight: false };
    for (const content of [site.page, ...(site.release ? [site.release.page] : [])]) {
      content.blocks = [{ ...block, id: "b-times", type: "booking" }];
      if (!all) continue;
      content.blocks.push(...["a", "b"].map((id) => ({ ...block, id, type: "link", title: id, url: "https://example.com" })));
      Object.assign(content.profile, { bio: "Night drives.", avatar: { src: "sample:mila-avatar", alt: "" } });
    }
    window.localStorage.setItem("linkyo.demo.v1", JSON.stringify(db));
  }, ready);
/** The demo's bookings are what an account has that never set them up. */
const neverSetUp = async (page: Page) => {
  await changeDemoBookings(page, { empty: true });
  await page.evaluate(() => {
    for (const key of Object.keys(window.localStorage).filter((name) => name.startsWith("linkyo.demoBookings."))) {
      const data = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { settings: { revision: number } };
      data.settings.revision = 0;
      window.localStorage.setItem(key, JSON.stringify(data));
    }
  });
};

test.describe("Home stands still while it loads", () => {
  test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");

  for (const width of [390, 320, 1440]) {
    test.describe(`${String(width)} px`, () => {
      test.use({ viewport: { width, height: heightFor(width) } });

      test("with a request that lapses, as at the last visit: nothing moves at all", async ({ page }) => {
        await signedIn(page);
        await expect.poll(() => places(page)).toMatchObject({ until: expect.any(Number) });
        const seen = await opened(page);
        await expect(notice(page)).toBeVisible();
        expect(sum(seen)).toBeLessThan(0.1);
        // The notice and the booking step had their places from the first drawing.
        expect(seen.tops).toHaveLength(1);
        expect(seen.steps).toHaveLength(1);
      });

      test("on a device that knows nothing yet", async ({ page }) => {
        await signedIn(page);
        await elsewhere(page);
        await withTimes(page);
        await setPlaces(page, null);
        const seen = await opened(page);
        await expect(notice(page)).toBeVisible();
        expect(sum(seen)).toBeLessThan(0.1);
        expect(await places(page)).toMatchObject({ step: expect.any(String) });
      });

      test("the request was answered since: its place is given back without a jump", async ({ page }) => {
        await signedIn(page);
        await elsewhere(page);
        await changeDemoBookings(page, { empty: true });
        expect((await places(page))?.notice).toBeGreaterThan(0);
        const seen = await opened(page);
        await expect(notice(page)).toHaveCount(0);
        expect(sum(seen)).toBeLessThan(0.1);
        // It glided: more than the two places it could have jumped between.
        expect(seen.tops.length).toBeGreaterThan(3);
        expect(seen.tops.at(-1)).toBeLessThan(seen.tops[0] ?? 0);
        expect(await places(page)).toMatchObject({ notice: 0, card: 0 });
      });

      test("a new request since: its notice comes in without a jump", async ({ page }) => {
        await signedIn(page);
        await elsewhere(page);
        await setPlaces(page, { notice: 0, card: 0, until: 0 });
        const seen = await opened(page);
        await expect(notice(page)).toBeVisible();
        expect(sum(seen)).toBeLessThan(0.1);
        expect(seen.tops.length).toBeGreaterThan(3);
      });

      test("an account without bookings: no place is held, nothing moves and nothing is kept", async ({ page }) => {
        await signedIn(page);
        await elsewhere(page);
        await neverSetUp(page);
        await setPlaces(page, null);
        const seen = await opened(page);
        await expect(notice(page)).toHaveCount(0);
        expect(sum(seen)).toBeLessThan(0.01);
        expect(seen.tops).toHaveLength(1);
        expect(seen.steps).toHaveLength(1);
        expect(await places(page)).toBeNull();
      });

      for (const [what, prepare] of [
        ["was never set up", neverSetUp],
        // The client that reads the demo's bookings does not load: a read that fails.
        ["cannot be read", (page: Page) => keepBack(page, /linkyo\.demoBookings\./, "refuse")],
      ] as const) {
        test(`times on the page of an account that ${what}: its places are given back once, from then on nothing moves`, async ({ page }) => {
          await signedIn(page);
          await elsewhere(page);
          await prepare(page);
          await withTimes(page);
          await setPlaces(page, null);
          const first = await opened(page);
          expect(sum(first)).toBeLessThan(0.1);
          expect(first.steps).toHaveLength(2);
          await expect.poll(() => places(page)).toMatchObject({ notice: 0, card: 0 });
          const second = await opened(page);
          expect(sum(ofHome(second))).toBeLessThan(0.01);
          expect(second.tops).toHaveLength(1);
          expect(second.steps).toHaveLength(1);
        });
      }

      for (const motion of MATRIX_MOTIONS) {
        test(`Buchungen's file does not come (${motion}): their places are given back without a jump, and Home is there`, async ({ page }) => {
          await page.emulateMedia({ reducedMotion: motion });
          await signedIn(page);
          await expect.poll(() => places(page)).toMatchObject({ until: expect.any(Number) });
          await elsewhere(page);
          const known = await places(page);
          const file = await keepBack(page, /data-home-bookings/, "refuse");
          const seen = await opened(page);
          expect(file.kept.length).toBeGreaterThan(0);
          expect(sum(seen)).toBeLessThan(0.1);
          expect(seen.tops.at(-1)).toBeLessThan(seen.tops[0] ?? 0);
          await expect(notice(page)).toHaveCount(0);
          // It says nothing about the bookings: the next visit expects what the last answer was.
          expect(await places(page)).toEqual(known);
        });
      }
    });

    // The same with less motion: nothing travels, and nothing jumps either. What moved comes up in its new place.
    test.describe(`${String(width)} px, reduced motion`, () => {
      test.use({ viewport: { width, height: heightFor(width) } });

      for (const ready of [false, true]) {
        test(`the request was answered since, on a page that is ${ready ? "" : "not "}ready`, async ({ page }) => {
          await page.emulateMedia({ reducedMotion: "reduce" });
          await signedIn(page);
          await elsewhere(page);
          if (ready) await withTimes(page, { ready });
          await changeDemoBookings(page, { empty: true });
          expect((await places(page))?.notice).toBeGreaterThan(0);
          const seen = await opened(page);
          await expect(notice(page)).toHaveCount(0);
          expect(sum(seen)).toBeLessThan(0.1);
          // Two places, nothing between them: it did not glide.
          expect(seen.tops).toHaveLength(2);
        });

        test(`a new request since, on a page that is ${ready ? "" : "not "}ready`, async ({ page }) => {
          await page.emulateMedia({ reducedMotion: "reduce" });
          await signedIn(page);
          await elsewhere(page);
          if (ready) await withTimes(page, { ready });
          await setPlaces(page, { notice: 0, card: 0, until: 0 });
          const seen = await opened(page);
          await expect(notice(page)).toBeVisible();
          expect(sum(seen)).toBeLessThan(0.1);
        });
      }

      test("what comes up in its new place is there in full a moment later, and the focus stays where it was", async ({ page }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await signedIn(page);
        await elsewhere(page);
        await changeDemoBookings(page, { empty: true });
        // Long enough for a busy machine to look at what is held before the answer is there.
        await slowly(page, 2_500);
        await page.goto("/de/app");
        // The card with the page's address: it stands below what is given back, and is the same one before and after.
        const link = page.locator("[data-home-cards] > div > div").getByRole("button").first();
        await link.focus();
        await expect(held(page).first()).toBeVisible();
        await expect(held(page)).toHaveCount(0);
        await expect(link).toBeFocused();
        await expect.poll(() => page.locator("[data-home-cards]").evaluate((cards) => [cards, ...(cards.firstElementChild?.children ?? [])].every((element) => getComputedStyle(element).opacity === "1"))).toBe(true);
      });
    });
  }

  test("a booking step pressed before the answer is there opens as soon as it is", async ({ page }) => {
    await signedIn(page);
    await elsewhere(page);
    await changeDemoBookings(page, { health: "yes" });
    await page.goto("/de/app");
    await expect.poll(() => places(page)).toMatchObject({ step: "health", done: false });
    await slowly(page, 900);
    await page.goto("/de/app");
    await page.locator("main section:has(#home-next)").getByRole("button", { name: "Bei Gesundheit oder Schweigepflicht" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toBeVisible();
  });
});
