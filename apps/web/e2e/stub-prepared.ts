import { expect, type BrowserContext, type Page } from "@playwright/test";

import { rowOf, teamDatabase } from "../src/features/admin/prepared/team.fixtures";

import { database, signInOwner, type Answer, type Args } from "./stub-team";

/**
 * The team's prepared pages behind an owner at the stand-in (stub-team.ts): the database of the unit tests, whose answers
 * a test may hold back or take away. For admin-prepared-app.spec.ts and admin-prepared-states.spec.ts.
 */
export const SLUG = "mira-k7";

export interface PreparedWorld {
  db: ReturnType<typeof teamDatabase>;
  /** What a function answers instead of doing its work, for as long as it stands here. */
  instead: Map<string, "down" | "away">;
  /** What a function waits for before it answers. */
  until: Map<string, Promise<void>>;
}

/** `name`: what the member is called; `rows`: the pages there are. */
export async function preparedTeam(
  page: Page,
  context: BrowserContext,
  baseURL: string | undefined,
  lang: "de" | "en" | "ar" = "de",
  { name = "Mara Team", rows = [rowOf(SLUG)] }: { name?: string; rows?: ReturnType<typeof rowOf>[] } = {},
): Promise<PreparedWorld> {
  const world: PreparedWorld = { db: teamDatabase(), instead: new Map(), until: new Map() };
  for (const row of rows) world.db.put(row);
  const who = await signInOwner(context, baseURL, lang);
  const functions = ["pages", "page", "create", "save", "status", "verify", "invite", "uninvite"].map((name) => `admin_prepared_${name}`);
  const answer = async (name: string, args: Args): Promise<Answer> => {
    const instead = world.instead.get(name);
    if (instead) return instead;
    const { data, error } = await world.db.rpc(name, args);
    await world.until.get(name);
    return error ? { status: 400, error: { code: "P0001", details: null, hint: null, ...error } } : { value: data };
  };
  await database(page, who, {
    ...Object.fromEntries(functions.map((one) => [one, (args: Args) => answer(one, args)])),
    admin_team: () => ({ value: [{ id: who.id, email: who.email, name, role: "owner", addedAt: "2026-11-01T00:00:00Z" }] }),
  });
  await page.route("**/api/admin/prepared", (route) => route.fulfill({ json: { pages: [], taken: [] } }));
  return world;
}

/** Somebody comes back to this tab after a while. */
export const comeBack = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const real = Date.now;
    Date.now = () => real() + 61_000;
    document.dispatchEvent(new Event("visibilitychange"));
    Date.now = real;
  });

/** They do, and the list is read again. */
export async function later(page: Page, world: PreparedWorld): Promise<void> {
  const before = world.db.asked("admin_prepared_pages").length;
  await comeBack(page);
  await expect.poll(() => world.db.asked("admin_prepared_pages").length).toBeGreaterThan(before);
  // The answer is on the screen, and with it whatever is read because of it.
  await page.waitForTimeout(400);
}
