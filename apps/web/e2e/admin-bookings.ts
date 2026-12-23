import type { Locator, Page } from "@playwright/test";
import { createTranslator } from "next-intl";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import type { MatrixLocale } from "./matrix";

/**
 * What the specs of "Buchungen" in the team console share (ADR 0110 §15, programme B8): its words, its parts and the
 * steps a member takes there. The demo: admin-bookings-app.spec.ts; real accounts: bookings-admin-real-app.spec.ts and
 * admin-bookings-global-real.spec.ts.
 */

export const WORDS = { de, en, ar } as const;
/** The console's German words. */
export const T = de.admin;
export const W = de.admin.bookings;

/** A message of `admin.bookings` as the screen reads it, without its `<bdi>` tags. */
export function say(key: string, values: Record<string, string | number> = {}, locale: MatrixLocale = "de"): string {
  const t = createTranslator({ locale, messages: WORDS[locale], namespace: "admin.bookings" });
  return t.markup(key as never, { ...values, bdi: (chunks: string) => chunks } as never);
}

export type Way = "reference" | "page" | "email";
/** The reasons a member chooses from (features/admin/bookings/types.ts). */
export type ReasonCode = keyof Omit<typeof W.reason, "label">;

export const place = (page: Page) => page.locator("[data-bookings]");
export const lookup = (page: Page) => page.locator("[data-lookup]");
export const lookupField = (page: Page) => lookup(page).getByRole("textbox");
export const record = (page: Page) => page.locator("[data-booking]:not([data-booking=loading])");
export const booking = (page: Page, reference: string) => page.locator(`[data-booking="${reference}"]`);
export const account = (page: Page) => page.locator("[data-account-bookings=ready]");
export const fact = (scope: Page | Locator, key: string) => scope.locator(`[data-fact="${key}"]`);
export const contact = (page: Page) => page.locator("[data-contact-panel]");
export const mail = (page: Page, kind: string) => page.locator(`[data-mail="${kind}"]`);
export const events = (page: Page) => page.locator("[data-history] [data-event]");
/** What a stop's dialog says of the future bookings: `switch`, `counting`, `unknown` or `needsStep`. */
export const futureField = (page: Page) => page.locator("[data-future-field]");
export const futureSwitch = (page: Page) => futureField(page).getByRole("switch", { name: new RegExp(`^${W.future.label}`) });
export const question = (page: Page) => page.getByRole("alertdialog");
export const button = (scope: Page | Locator, name: string) => scope.getByRole("button", { name, exact: true });
export const heading = (page: Page, level: number, name: string) => page.locator("#main").getByRole("heading", { level, name, exact: true });
export const toasts = (page: Page) => page.locator("[role=region][aria-label$='(F8)'] li[data-state=open]");

/** Looks something up on the place, which is open. */
export async function lookUp(page: Page, way: Way, text: string, locale: MatrixLocale = "de"): Promise<void> {
  const words = WORDS[locale].admin.bookings.lookup;
  await page.getByRole("radio", { name: words.ways[way], exact: true }).click();
  await lookupField(page).fill(text);
  await button(lookup(page), words.submit).click();
}

/** Answers a dialog that asks "Warum?". */
export async function giveReason(page: Page, reason: ReasonCode, confirm: string): Promise<void> {
  await question(page).getByRole("radio", { name: W.reason[reason], exact: true }).click();
  await button(question(page), confirm).click();
}

/** "Konto sperren" on a customer's page: its dialog, with the reasons filled in. */
export async function openSuspend(page: Page, reason = "Verkauft Karten, die es nicht gibt."): Promise<Locator> {
  await button(page.locator("#main"), T.customer.actions.more).click();
  await page.getByRole("menuitem", { name: T.customer.actions.suspend, exact: true }).click();
  const dialog = question(page);
  await dialog.getByRole("textbox").fill(reason);
  return dialog;
}

/** A tab of a customer's page. */
export const customerTab = (page: Page, tab: keyof typeof T.customer.tabs) => page.getByRole("radiogroup", { name: T.customer.tabs.label }).getByRole("radio", { name: T.customer.tabs[tab], exact: true });

/** What is cut or leaves the screen: the page scrolled sideways, a box past an edge that no strip holds, a text its box hides. */
export const misfits = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const found = document.documentElement.scrollWidth > width + 1 ? [`the page is ${String(document.documentElement.scrollWidth)} px wide of ${String(width)}`] : [];
    const shown = (element: Element) => {
      const box = element.getBoundingClientRect();
      return box.width > 1 && box.height > 1;
    };
    const held = (element: Element): boolean => {
      for (let box = element.parentElement; box && box !== document.body; box = box.parentElement) if (getComputedStyle(box).overflowX !== "visible") return true;
      return false;
    };
    const name = (element: Element) => `${element.tagName.toLowerCase()} "${element.textContent.trim().slice(0, 50)}"`;
    for (const element of document.querySelectorAll("#main *, [role=dialog] *, [role=alertdialog] *")) {
      if (!shown(element)) continue;
      const box = element.getBoundingClientRect();
      if ((box.right > width + 1 || box.left < -1) && !held(element)) found.push(`${name(element)} leaves the screen`);
      const words = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim() !== "");
      const { overflowX, overflowY } = getComputedStyle(element);
      const hides = (value: string) => value === "hidden" || value === "clip";
      if (words && ((hides(overflowX) && element.scrollWidth > element.clientWidth + 1) || (hides(overflowY) && element.scrollHeight > element.clientHeight + 2))) found.push(`${name(element)} is cut`);
    }
    return found.slice(0, 8);
  });

/** Every letter at twice its size and everything else as it is, as "text size 200 %" does in a phone's browser. */
export const largeText = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const sizes = new Map<string, string>();
    const read = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (rule instanceof CSSStyleRule) for (const name of rule.style) if (/^--text-[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) sizes.set(name, rule.style.getPropertyValue(name));
        if (rule instanceof CSSGroupingRule || rule instanceof CSSStyleRule) read(rule.cssRules);
      }
    };
    for (const sheet of document.styleSheets) read(sheet.cssRules);
    for (const [name, size] of sizes) document.documentElement.style.setProperty(name, `calc(2 * (${size}))`);
  });

/**
 * How much of an element is out of the free part of a phone's screen: under the console's header, under its tab bar or
 * past an edge. 0: all of it can be seen. In pixels, of its height.
 */
export const covered = (target: Locator): Promise<number> =>
  target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const [header, tabs] = [document.querySelector("header"), document.querySelector("[data-team-tabbar]")].map((bar) => bar?.getBoundingClientRect());
    const top = header && header.height > 0 ? header.bottom : 0;
    const bottom = tabs && tabs.height > 0 ? tabs.top : window.innerHeight;
    return Math.round(Math.max(0, top - box.top) + Math.max(0, box.bottom - bottom));
  });
