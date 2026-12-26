import type { Block, Page as BlocksPage } from "@linkyo/blocks";
import type { Page } from "@playwright/test";

import { toJson } from "../src/lib/supabase/json";

import { clientAs, createRealAccount, createTeamMember, expect, realEnabled, seedPage, seedRelease, service, teamTokenOf, test, tokenOf, uniqueName, type RealAccount } from "./real";

/**
 * The share cards under `/u` on a production build against the local stack: the card of a page, of a project and of the
 * media kit are drawn once and kept like their page, and every route that changes what visitors see brings a new one, or
 * none, on the very next request (features/creator/revalidate.ts). The release changes in the database, so what a kept
 * card shows cannot be what the database says by then.
 */

const PROJECT: Block = { id: "p1", type: "project", slug: "werkhalle", title: "Werkhalle", summary: "Werkhalle: ein Satz.", story: { problem: "Warum es sie braucht." }, visible: true, highlight: false };
const pageOf = (username: string, displayName: string, extra: Partial<BlocksPage["profile"]> = {}, title = "Werkhalle") =>
  seedPage(username, "de", { displayName, tagline: "Fotografin", mediaKit: { on: true, intro: `${displayName} fotografiert Marken.` }, ...extra }, [{ ...PROJECT, title }]);

/** Every card of a page, by the place it stands for. */
const cardsOf = (name: string) => ({ page: `/u/${name}/opengraph-image`, project: `/u/${name}/werkhalle/opengraph-image`, kit: `/u/${name}/media-kit/opengraph-image` });
type Cards = Record<keyof ReturnType<typeof cardsOf>, { status: number; from: string; kept: string; picture: string }>;

async function askFor(page: Page, name: string): Promise<Cards> {
  const entries = Object.entries(cardsOf(name)).map(async ([card, path]) => {
    const response = await page.request.get(path);
    const headers = response.headers();
    return [card, { status: response.status(), from: headers["x-nextjs-cache"] ?? "none", kept: headers["cache-control"] ?? "", picture: (await response.body()).toString("base64") }] as const;
  });
  return Object.fromEntries(await Promise.all(entries)) as Cards;
}
const the = <Key extends "status" | "from" | "picture">(cards: Cards, key: Key) => ({ page: cards.page[key], project: cards.project[key], kit: cards.kit[key] });
const all = <Value>(value: Value) => ({ page: value, project: value, kit: value });

/** Asked for twice: drawn for the first request, the same three pictures from the cache for the second. */
async function drawnAndKept(page: Page, name: string): Promise<Cards> {
  const drawn = await askFor(page, name);
  expect(the(drawn, "status")).toEqual(all(200));
  expect(the(drawn, "from")).toEqual(all("MISS"));
  const again = await askFor(page, name);
  expect(the(again, "from")).toEqual(all("HIT"));
  expect(the(again, "picture")).toEqual(the(drawn, "picture"));
  return drawn;
}
/** Each card is another picture than before: made from what the page is now. */
function another(before: Cards, after: Cards) {
  for (const card of ["page", "project", "kit"] as const) expect(after[card].picture === before[card].picture, card).toBe(false);
}
async function gone(page: Page, name: string) {
  expect(the(await askFor(page, name), "status")).toEqual(all(404));
}

async function owner(prefix: string): Promise<RealAccount> {
  const { username, email } = uniqueName(prefix);
  return createRealAccount({ email, username, locale: "de", onboarded: true, page: pageOf(username, "Mira Okafor") });
}
/** Writes the page behind the app's back, as a browser's own save does: nothing is dropped. Answers its version. */
async function write(account: RealAccount, page: BlocksPage): Promise<string> {
  const { data, error } = await service().from("sites").update({ page: toJson(page) }).eq("profile_id", account.id).select("updated_at").single();
  if (error) throw new Error(error.message);
  return data.updated_at;
}

test.describe("the share cards of a creator's page @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack and NEXT_PUBLIC_MANUAL_PUBLISHING=1 (E2E_SUPABASE=1).");

  test("are drawn once and kept like the page, though the page is another one by then @real", async ({ page }) => {
    const mira = await owner("card-kept");
    const cards = await drawnAndKept(page, mira.username);
    // Kept here, not in the browser or on the way: a picture says so itself (next/og), so a dropped one is gone at once.
    for (const card of ["page", "project", "kit"] as const) expect(cards[card].kept, card).toBe("public, max-age=0, must-revalidate");
    await write(mira, pageOf(mira.username, "Mira Lind", {}, "Neue Halle"));
    const later = await askFor(page, mira.username);
    expect(the(later, "from")).toEqual(all("HIT"));
    expect(the(later, "picture")).toEqual(the(cards, "picture"));
  });

  test("are drawn anew after a publish @real", async ({ page }) => {
    const mira = await owner("card-pub");
    await seedRelease(mira.id);
    const before = await drawnAndKept(page, mira.username);
    const expected = await write(mira, pageOf(mira.username, "Mira Lind", {}, "Neue Halle"));
    expect(the(await askFor(page, mira.username), "from")).toEqual(all("HIT"));
    const token = await tokenOf(await clientAs(mira.email));
    const published = await page.request.post("/api/account/publish", { headers: { Authorization: `Bearer ${token}` }, data: { action: "publish", expected } });
    expect(published.status(), await published.text()).toBe(200);
    another(before, await drawnAndKept(page, mira.username));
  });

  test("move with the page: at the new address at once, though somebody asked there too early, and gone at the old one @real", async ({ page }) => {
    const mira = await owner("card-move");
    const next = uniqueName("card-new").username;
    const before = await drawnAndKept(page, mira.username);
    // Too early, twice: this "not found" is kept as well.
    await gone(page, next);
    const early = await askFor(page, next);
    expect(the(early, "status")).toEqual(all(404));
    expect(the(early, "from")).toEqual(all("HIT"));
    for (const card of ["page", "project", "kit"] as const) expect(early[card].kept, card).toMatch(/^s-maxage=60\b/);

    const client = await clientAs(mira.email);
    expect((await client.rpc("change_username", { candidate: next })).data).toBe("ok");
    const moved = await page.request.post("/api/account/revalidate", { headers: { Authorization: `Bearer ${await tokenOf(client)}` }, data: { previous: mira.username } });
    expect(moved.status()).toBe(200);
    // Each card prints the address, so it is another picture.
    another(before, await drawnAndKept(page, next));
    await gone(page, mira.username);
  });

  test("are gone with a suspension, back after it, and gone with the account @real", async ({ page }) => {
    const mira = await owner("card-gone");
    const teamToken = await teamTokenOf(await createTeamMember("card-team", "admin"));
    const setStatus = (next: string) =>
      page.request.post(`/api/admin/customers/${mira.id}/status`, {
        headers: { Authorization: `Bearer ${teamToken}` },
        data: next === "suspended" ? { next, ground: "terms", reason: "Test: the account is suspended for this check." } : { next },
      });
    const before = await drawnAndKept(page, mira.username);
    expect((await setStatus("suspended")).status()).toBe(200);
    await gone(page, mira.username);
    expect((await setStatus("active")).status()).toBe(200);
    expect(the(await drawnAndKept(page, mira.username), "picture")).toEqual(the(before, "picture"));
    const deleted = await page.request.post("/api/account/delete", { headers: { Authorization: `Bearer ${await tokenOf(await clientAs(mira.email))}` } });
    expect(deleted.status()).toBe(200);
    await gone(page, mira.username);
  });

  // The delete route names the addresses the stored copies still have. A project removed by a plain save is in none of them,
  // nor is the page as a visitor's languages ask for it (ADR 0124): their kept answers outlived the account, picture and
  // words. An address in capitals under /u keeps nothing at all: it is never a page (`/<NAME>` leads to `/<name>`).
  test("nothing of an account is left after its deletion: not a project removed before, nor the page kept for a visitor's languages, nor an address in capitals @real", async ({ page }) => {
    const mira = await owner("card-rest");
    const turm: Block = { ...PROJECT, id: "p2", slug: "turm", title: "Turm", was: ["alter-turm"] };
    const whole = pageOf(mira.username, "Mira Okafor");
    await write(mira, { ...whole, blocks: [...whole.blocks, turm] });
    const shouted = mira.username.toUpperCase();
    const ranked = `${mira.username}~~en-ar`;
    const paths = [
      `/${mira.username}/turm`,
      `/${mira.username}/alter-turm`,
      `/u/${mira.username}/turm/opengraph-image`,
      `/u/${ranked}`,
      `/u/${ranked}/turm`,
      `/u/${ranked}/opengraph-image`,
      `/u/${shouted}`,
      `/u/${shouted}/opengraph-image`,
      `/u/${shouted}/turm/opengraph-image`,
    ];
    const ask = async () => Promise.all(paths.map(async (path) => (await page.request.get(path, { maxRedirects: 0 })).status()));
    const shown = [200, 307, 200, 200, 200, 200, 404, 404, 404];
    expect(await ask()).toEqual(shown);
    await write(mira, whole);
    // Kept as they were: the save drops nothing (the page's minute).
    expect(await ask()).toEqual(shown);
    const other = await owner("card-stay");
    const theirs = await drawnAndKept(page, other.username);
    const deleted = await page.request.post("/api/account/delete", { headers: { Authorization: `Bearer ${await tokenOf(await clientAs(mira.email))}` } });
    expect(deleted.status()).toBe(200);
    expect(await ask()).toEqual(paths.map(() => 404));
    // And nobody else's went with them.
    const later = await askFor(page, other.username);
    expect(the(later, "from")).toEqual(all("HIT"));
    expect(the(later, "picture")).toEqual(the(theirs, "picture"));
  });

  test("of a page taken offline: nothing of its work or its kit, and only the name on its own card @real", async ({ page }) => {
    const mira = await owner("card-pause");
    const before = await drawnAndKept(page, mira.username);
    // As Settings › Sichtbarkeit does it: the save, then the call that drops the copies.
    await write(mira, pageOf(mira.username, "Mira Okafor", { visibility: { paused: true } }));
    const dropped = await page.request.post("/api/account/revalidate", { headers: { Authorization: `Bearer ${await tokenOf(await clientAs(mira.email))}` }, data: {} });
    expect(dropped.status()).toBe(200);
    const after = await askFor(page, mira.username);
    expect(the(after, "status")).toEqual({ page: 200, project: 404, kit: 404 });
    expect(after.page.picture === before.page.picture).toBe(false);
  });
});
