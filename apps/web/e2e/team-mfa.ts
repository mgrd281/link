import { mkdirSync } from "node:fs";
import path from "node:path";

import type { Locator, Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { field, literal, session } from "./db";
import { addTeamMember, createRealAccount, expect, test, totp, uniqueName, type RealAccount, type TeamRole } from "./real";

/**
 * What the two specs of the team's second step share (ADR 0128, H2.1): e2e/team-mfa-app.spec.ts with the switch off,
 * e2e/team-mfa-global-app.spec.ts with it on. A key or a code never goes into an assertion's message.
 */

export const LOCALES = ["de", "en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];
export const WORDS = { de, en, ar } as const;
export const MFA = de.admin.mfa;

/** A message as the screen reads it: without its `<bdi>` tags. */
export const plain = (text: string) => text.replace(/<\/?[a-z]+>/g, "");

/** The same words as an accessible name, where a Latin run in Arabic stands between isolates instead of in <bdi>. */
export const isolated = (text: string) => text.replace(/<bdi>(.*?)<\/bdi>/g, "\u2068$1\u2069");

/** A member without a second step ("<prefix>-<random>"). */
export async function newMember(prefix: string, role: TeamRole): Promise<RealAccount> {
  const account = await createRealAccount({ ...uniqueName(prefix), locale: "de", onboarded: true });
  await addTeamMember(account, role);
  return account;
}

/** The card's heading, by a message of ours. */
export const card = (page: Page, title: string) => page.getByRole("heading", { level: 1, name: plain(title), exact: true });
export const codeBox = (scope: Page | Locator) => scope.locator("input[autocomplete='one-time-code']");
/** The Overview behind the gate (every role has it). */
export const inConsole = (page: Page, locale: Locale = "de") => page.getByRole("heading", { level: 1, name: new RegExp(`^${WORDS[locale].admin.overview.title.replace("{name}", "").trim()}`) });
export const button = (scope: Page | Locator, name: string) => scope.getByRole("button", { name: plain(name), exact: true });

/** The key on the set-up card, as someone would type it into their app. */
export async function shownKey(page: Page): Promise<string> {
  const text = (await page.locator("main code[dir='ltr']").textContent()) ?? "";
  // In groups of four, base32. Said as yes or no: the key itself is nothing for a log.
  expect(/^(?:[A-Z2-7]{4} )+[A-Z2-7]{1,4}$/.test(text), "the key stands in groups of four").toBe(true);
  return text.replaceAll(" ", "");
}

/** Six digits the app does not show now, a moment ago or in a moment. */
export function wrongTotp(secret: string): string {
  const near = [-60_000, -30_000, 0, 30_000, 60_000].map((shift) => totp(secret, Date.now() + shift));
  return ["000000", "111111", "222222", "333333", "444444", "555555"].find((code) => !near.includes(code)) ?? "666666";
}

export async function sql(script: string): Promise<{ rows: string[] }> {
  const result = await session(script);
  expect(result.code, result.messages).toBe(0);
  return result;
}

/** The member's row and factors: which factor is theirs, and how many confirmed and unconfirmed ones Supabase has. */
export async function secondStep(account: RealAccount): Promise<{ registered: string; confirmed: string; factors: number }> {
  const id = literal(account.id);
  const result = await session(`select 'registered', coalesce(mfa_factor_id::text, 'none') from public.team_members where user_id = ${id};
select 'confirmed', coalesce(string_agg(id::text, ','), 'none') from auth.mfa_factors where user_id = ${id} and status = 'verified';
select 'factors', count(*) from auth.mfa_factors where user_id = ${id};`);
  expect(result.code, result.messages).toBe(0);
  return { registered: field(result, "registered"), confirmed: field(result, "confirmed"), factors: Number(field(result, "factors")) };
}

/** A member's row on the Team screen. */
export const teamRow = (page: Page, email: string) => page.locator("section[aria-labelledby='members-title'] li").filter({ hasText: email });
export const resetButton = (row: Locator) => row.getByRole("button", { name: /^Zweiten Schritt von .+ zurücksetzen$/ });

/** `TEAM_MFA_SHOTS=<dir>` also saves pictures of the cards, the dialog and the Team screen (throw-away keys of the local stack). */
const SHOTS = process.env.TEAM_MFA_SHOTS ?? "";
export async function shot(page: Page, name: string, fullPage = true): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}-${test.info().project.name}.png`), fullPage });
}

/** What does not fit: the page scrolled sideways, or an element past either edge that no inner scroller holds. */
export async function sideways(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const found = document.documentElement.scrollWidth > width + 1 ? [`page: ${String(document.documentElement.scrollWidth)} > ${String(width)}`] : [];
    for (const element of document.querySelectorAll("main *")) {
      const box = element.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1 || (box.right <= width + 1 && box.left >= -1)) continue;
      let holder = element.parentElement;
      while (holder && getComputedStyle(holder).overflowX === "visible") holder = holder.parentElement;
      if (!holder || holder === document.body || holder === document.documentElement) found.push(`${element.tagName} ${element.textContent.trim().slice(0, 40)}`);
    }
    return found.slice(0, 5);
  });
}

/** Controls under 44 px on a touch screen, the kit's invisible `::before` target included; a mouse keeps the compact sizes. */
export async function smallTargets(scope: Locator): Promise<string[]> {
  return scope.locator("a[href]:visible, button:visible, input:visible").evaluateAll((controls) =>
    matchMedia("(pointer: coarse)").matches
      ? controls.flatMap((control) => {
          const box = control.getBoundingClientRect();
          const before = getComputedStyle(control, "::before");
          const width = Math.max(box.width, Number.parseFloat(before.width) || 0);
          const height = Math.max(box.height, Number.parseFloat(before.height) || 0);
          return width >= 43.5 && height >= 43.5 ? [] : [`${control.getAttribute("aria-label") ?? control.textContent.trim()}: ${width.toFixed(0)} × ${height.toFixed(0)}`];
        })
      : [],
  );
}
