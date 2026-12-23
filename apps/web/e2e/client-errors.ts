import { randomInt } from "node:crypto";

import type { Page, Request } from "@playwright/test";

import { expect } from "./real";

/**
 * A crash of a dashboard screen without a switch in the product (ADR 0128, H3.1): Settings' legal screen words what is
 * still missing with `Intl.ListFormat` on every render, so a browser whose `Intl.ListFormat` throws meets the crash
 * screen there. Shared by client-errors-app (demo), client-errors-real and stub-app.
 */
export const CRASH_ROUTE = "/app/settings/legal";

/** Eight letters no other test uses: the word a stored report is found by. */
export const crashWord = () => Array.from({ length: 8 }, () => String.fromCharCode(97 + randomInt(26))).join("");

/** An error's message with every kind of personal detail in it … */
export const crashMessage = (word: string) => `Broken ${word} for mila@example.com, @mila-sommer, +49 151 23456789, https://linkyo.app/mila?token=abc123 and "Mila Sommer"`;
/** … and what may leave the browser of it. */
export const scrubbedMessage = (word: string) => `Broken ${word} for <email>, <name> <number>, <url> and <text>`;

/** From the next page load on, the legal screen crashes with this message; `mendLegalScreen()` puts the browser right again. */
export async function breakLegalScreen(page: Page, word: string): Promise<void> {
  await page.addInitScript((message) => {
    const { ListFormat } = Intl;
    const broken = function () {
      throw new TypeError(message);
    };
    Object.assign(Intl, { ListFormat: broken });
    Object.assign(window, { __mendIntl: () => Object.assign(Intl, { ListFormat }) });
  }, crashMessage(word));
}

export async function mendLegalScreen(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as { __mendIntl: () => void }).__mendIntl();
  });
}

/** The reports this page sends, from now on. */
export function watchReports(page: Page): Request[] {
  const sent: Request[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/client-error") sent.push(request);
  });
  return sent;
}

/** Throws in a timer and rejects a promise nobody takes, as a page's own code would. */
export async function failTwice(page: Page, word: string): Promise<void> {
  await page.evaluate((message) => {
    setTimeout(() => {
      throw new RangeError(message);
    }, 0);
    void Promise.reject(new TypeError(message));
  }, crashMessage(word));
}

/** The scripts among these that could send a report: they hold the route's address (as check-route-budgets.mjs looks for it). */
async function scriptsThatReport(page: Page, urls: readonly string[]): Promise<string[]> {
  const texts = await Promise.all(urls.map(async (url) => ({ url, text: await (await page.request.get(url)).text() })));
  return texts.filter(({ text }) => text.includes("/api/client-error")).map(({ url }) => url);
}

/**
 * A page of the website or a creator: an error in a timer and a rejected promise send nothing and load no script that
 * could (the listeners are the dashboard's and the team area's alone). Other scripts may still arrive: the links in view
 * fetch their pages' code by themselves, on a busy machine after the failures.
 */
export async function staysSilent(page: Page, address: string, { anyStatus = false } = {}): Promise<void> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.name));
  const response = await page.goto(address);
  if (!anyStatus) expect(response?.status(), address).toBe(200);
  await page.waitForLoadState("networkidle");
  const reports = watchReports(page);
  const scripts: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "script") scripts.push(request.url());
  });
  await failTwice(page, crashWord());
  await expect.poll(() => errors.length, { message: `${address}: both failures reached the page` }).toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(1000);
  expect(await scriptsThatReport(page, scripts), `${address}: no script that reports`).toEqual([]);
  expect(reports, `${address}: no report`).toHaveLength(0);
  page.removeAllListeners("pageerror");
  page.removeAllListeners("request");
}
