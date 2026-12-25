import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

import { AVV_NEWEST } from "../src/features/legal/avv-versions";
import de from "../src/messages/de.json" with { type: "json" };

import { visibleButton } from "./bookings-dashboard";

/*
 * What the set-up specs share (plan B6 items 3 to 7): e2e/bookings-setup-app.spec.ts with the demo's client and
 * e2e/bookings-setup-real-app.spec.ts with real accounts. Taps are counted as ADR 0110 §8 counts them: every tap but
 * text entry (focusing a field and typing).
 */

export const BOOKINGS_ON = "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/** ADR 0110 §14 (DG7): every scripted set-up at most this many taps. */
export const TAP_BUDGET = 15;

type Messages = typeof de;
export type Kind = keyof Messages["app"]["welcome"]["kinds"];

export const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Counts taps (never text entry) on the way through. */
export class Taps {
  count = 0;
  async tap(target: Locator): Promise<void> {
    await target.click();
    this.count += 1;
  }
  async check(target: Locator): Promise<void> {
    await target.check({ force: true });
    this.count += 1;
  }
  /** A tap that is not a click on this page (opening the page from its address, as a link would). */
  counted(): void {
    this.count += 1;
  }
}

export async function expectAccessible(page: Page): Promise<void> {
  // Every time-based animation done (a loop, such as a spinner, never finishes; a scroll-driven one runs while the page
  // is there: the preview's poster hero).
  await expect
    .poll(() => page.evaluate(() => document.getAnimations().filter((animation) => animation.timeline === document.timeline && animation.playState === "running" && animation.effect?.getComputedTiming().iterations !== Infinity).length))
    .toBe(0);
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`)).toEqual([]);
}

export const continueButton = (page: Page) => page.locator("footer").getByRole("button", { name: de.app.welcome.continue, exact: true });
export const finishButton = (page: Page) => page.locator("footer").getByRole("button", { name: de.app.welcome.finish, exact: true });

/** Kind, name and look (not counted: before the booking answer), on to the step with the kind's questions. */
export async function kindNameLook(page: Page, kind: Kind, name: string): Promise<void> {
  const choice = page.getByRole("radio", { name: new RegExp(`^${escape(de.app.welcome.kinds[kind].label)}`) });
  // In the middle of the window: a kind of the last row, scrolled only just into view, lies under the bar at the foot.
  await choice.evaluate((radio) => radio.scrollIntoView({ block: "center", behavior: "instant" }));
  await choice.check({ force: true });
  await continueButton(page).click();
  await page.getByLabel(de.app.welcome.kinds[kind].name, { exact: true }).fill(name);
  await continueButton(page).click();
  await expect(page.locator("#welcome-step")).toHaveText(de.app.welcome.steps.look.title);
  await continueButton(page).click();
  await expect(page.locator("#welcome-step")).toHaveText(de.app.welcome.steps.links.title);
}

export const setupSheet = (page: Page) => page.getByRole("dialog", { name: de.app.bookings.setup.title });
export const setupStep = (page: Page, step: string) => page.locator(`[data-booking-setup="${step}"]`);
export const next = (page: Page) => visibleButton(setupSheet(page), de.app.bookings.setup.next);
export const chip = (page: Page, label: string) => setupSheet(page).getByRole("button", { name: label, exact: true });

/**
 * The two whole texts above "Akzeptieren" (ADR 0142), the contract in its newest version and the booking rules of the
 * AGB in the same one: each opens in a tab of its own at its address and shows that text, so this page and what is typed
 * in it stay.
 */
export async function opensBothTexts(page: Page, place: Locator, words: Messages = de, lang = "de"): Promise<void> {
  const { readContract, readTerms } = words.app.bookings.options.dpa;
  for (const [name, address, start] of [
    [readContract, `/${lang}/avv/${AVV_NEWEST}`, (tab: Page) => tab.getByRole("main").getByText(`Fassung ${AVV_NEWEST}`, { exact: true })],
    [readTerms, `/${lang}/agb/terminbuchung/${AVV_NEWEST}`, (tab: Page) => tab.getByRole("main").getByRole("heading", { level: 1 })],
  ] as const) {
    const link = place.getByRole("link", { name: new RegExp(`^${escape(name)}`) });
    await expect(link).toHaveAttribute("href", address);
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    const opened = page.context().waitForEvent("page");
    await link.click();
    const tab = await opened;
    await expect(tab).toHaveURL(new RegExp(`${escape(address)}$`));
    expect((await page.request.get(address)).status(), address).toBe(200);
    await expect(start(tab), address).toBeInViewport();
    await tab.close();
  }
}

/** The legal step: what is still missing typed in, the contract and the rules accepted, the question answered. */
export async function legal(page: Page, taps: Taps, { address, phone, health = "no" }: { address?: string; phone?: string; health?: "no" | "yes" }): Promise<void> {
  await expect(setupStep(page, "legal")).toBeVisible();
  if (address !== undefined) await setupSheet(page).getByLabel(de.app.settings.legalAddress).fill(address);
  if (phone !== undefined) await setupSheet(page).getByLabel(de.app.settings.legalPhone).fill(phone);
  await taps.tap(setupSheet(page).getByRole("button", { name: de.app.bookings.options.dpa.accept }));
  await taps.tap(setupSheet(page).getByRole("radio", { name: health === "no" ? de.app.bookings.options.health.no : de.app.bookings.options.health.yes }));
}
