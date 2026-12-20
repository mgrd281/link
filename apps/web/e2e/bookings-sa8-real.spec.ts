import type { Block } from "@linkyo/blocks";
import type { Page } from "@playwright/test";

import en from "../src/messages/en.json" with { type: "json" };

import { bookingsOn } from "./bookings";
import { field, literal, session } from "./db";
import { createRealAccount, expect, realEnabled, seedPage, test, uniqueName } from "./real";

/**
 * SA-8 for bookings (plan phase B3): until the owner's bookings step, the hosted database is migrated up to
 * `20261207100000_event_feeds.sql` and no further. On a local database in that state the creator page must stay as it
 * is with either build:
 *
 * - bookings on: the page's second read, `public_page_extras()`, answers PGRST202; the loader reads
 *   `public_event_feeds()` instead, so the tour dates are unchanged (own and synced, in date order, with the
 *   attribution), and no offer shows: `/<name>/termin` says bookings are not possible right now;
 * - bookings off: the same dates, and `public_page_extras()` is never asked. A stand-in of that name exists only
 *   during the test (PostgREST answers PGRST202 for a missing function without reaching the database, so only a
 *   function that exists can count its calls), and pg_stat_statements counts no call of it.
 *
 * Runs only with E2E_SA8=1, against the local stack reset to that version and back afterwards:
 *
 *   flock /tmp/linkyo-db.lock -c 'npx -y supabase@2.122.1 db reset --version 20261207100000'
 *   E2E_SA8=1 E2E_SUPABASE=1 … npx playwright test bookings-sa8-real --project desktop   (a build with the flag, one without)
 *   flock /tmp/linkyo-db.lock -c 'pnpm db:reset'
 */

const SA8 = process.env.E2E_SA8 === "1";
test.skip(!realEnabled || !SA8, "SA-8: needs E2E_SA8=1 and a local database migrated only up to 20261207100000_event_feeds.sql.");

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const dayFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** How often each function has run so far (pg_stat_statements; the local stack records every statement). */
async function calls(): Promise<{ extras: number; feeds: number }> {
  const read = await session(`
select 'extras', coalesce(sum(calls), 0) from pg_stat_statements where query like '%"public"."public_page_extras"(%';
select 'feeds', coalesce(sum(calls), 0) from pg_stat_statements where query like '%"public"."public_event_feeds"(%';
`);
  expect(read.code, read.messages).toBe(0);
  return { extras: Number(field(read, "extras")), feeds: Number(field(read, "feeds")) };
}

/** An account whose page has an events block with one own date (+8 days) and a connected artist with one show (+5). */
async function tourAccount(prefix: string) {
  const { username, email } = uniqueName(prefix);
  const feed = `sa8${username.slice(-10)}`;
  const block = {
    id: "ev-1",
    type: "events",
    visible: true,
    highlight: false,
    title: "Tour",
    items: [{ date: dayFromNow(8), time: "20:00", city: "Bremen", venue: "Halle am Fluss", url: "https://tickets.example.com/bremen", status: "onsale" }],
    feed: { provider: "ticketmaster", id: feed, name: "Nachtfalter" },
  };
  const owner = await createRealAccount({ email, username, locale: "en", onboarded: true, page: seedPage(username, "en", { displayName: "Mira Okafor" }, [block] as unknown as Block[]) });
  const show = { id: `${feed}s1`, date: dayFromNow(5), time: "19:30", city: "Leipzig", venue: "Werk 2", url: `https://www.ticketmaster.de/event/${feed}s1`, status: "onsale" };
  const seeded = await session(`
insert into public.event_feeds (profile_id, provider, external_id, name, items, upstream_total, status, synced_at, attempted_at, next_sync_at)
  values (${literal(owner.id)}, 'ticketmaster', ${literal(feed)}, 'Nachtfalter', ${literal(JSON.stringify([show]))}::jsonb, 1, 'ok',
    now() - interval '1 hour', now() - interval '1 hour', now() + interval '6 hours');`);
  expect(seeded.code, seeded.messages).toBe(0);
  return owner;
}

async function removeAccount(id: string) {
  const removed = await session(`delete from auth.users where id = ${literal(id)};`);
  expect(removed.code, removed.messages).toBe(0);
}

/** The page's tour dates as drawn, in order, and whether the synced ones are credited. */
async function tourDates(page: Page, username: string): Promise<string[]> {
  const response = await page.goto(`/${username}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByText(en.creator.events.feedSource.replace(/<\/?bdi>/g, "").replace("{name}", "Ticketmaster"), { exact: true })).toBeVisible();
  return page.locator("[data-events] time[datetime]").evaluateAll((times) => times.map((time) => (time.getAttribute("datetime") ?? "").slice(0, 10)));
}

test.beforeAll(async () => {
  const state = await session(`
select 'extras', to_regprocedure('public.public_page_extras(text, integer)') is null;
select 'feeds', to_regprocedure('public.public_event_feeds(text, integer)') is not null;
select 'bookings', to_regclass('public.bookings') is null;`);
  expect(state.code, state.messages).toBe(0);
  expect({ extras: field(state, "extras"), feeds: field(state, "feeds"), bookings: field(state, "bookings") }, "the database is at 20261207100000_event_feeds.sql").toEqual({
    extras: "t",
    feeds: "t",
    bookings: "t",
  });
});

test("bookings on, before the bookings migration: the tour dates are unchanged and no offer shows (SA-8) @real", async ({ page }) => {
  test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
  const owner = await tourAccount("sa8-on");
  try {
    const before = await calls();
    expect(await tourDates(page, owner.username)).toEqual([dayFromNow(5), dayFromNow(8)]);
    // The loader fell back to the feeds' own read (public_page_extras never reached the database: PGRST202).
    expect((await calls()).feeds - before.feeds).toBeGreaterThan(0);
    // The flow's address exists with the flag, and says bookings are not possible: there is no offer to show.
    const flow = await page.goto(`/${owner.username}/termin`);
    expect(flow?.status()).toBe(200);
    await expect(page.locator("main[data-booking-flow=unavailable]")).toBeVisible();
    await expect(page.getByText(en.booking.flow.unavailable, { exact: true })).toBeVisible();
  } finally {
    await removeAccount(owner.id);
  }
});

test("bookings off, before the bookings migration: the tour dates are unchanged and public_page_extras() is never asked (SA-8) @real", async ({ page }) => {
  test.skip(bookingsOn, "Runs on a build without NEXT_PUBLIC_BOOKINGS.");
  test.skip(PUBLISHABLE_KEY === "", "Needs NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (the local stack's).");
  const owner = await tourAccount("sa8-off");
  // A stand-in that only counts: had the build asked for public_page_extras(), PostgREST would now reach it.
  const standIn = await session(`
create function public.public_page_extras(handle text, stale_days integer default 14) returns jsonb
language sql stable set search_path = '' as $$ select '{}'::jsonb $$;
grant execute on function public.public_page_extras(text, integer) to anon, authenticated, service_role;
notify pgrst, 'reload schema';`);
  expect(standIn.code, standIn.messages).toBe(0);
  try {
    // Until PostgREST has read the new schema.
    await expect
      .poll(async () => {
        const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/public_page_extras`, {
          method: "POST",
          headers: { apikey: PUBLISHABLE_KEY, "content-type": "application/json" },
          body: JSON.stringify({ handle: owner.username, stale_days: 14 }),
        });
        return response.status;
      })
      .toBe(200);
    const before = await calls();
    expect(before.extras, "the stand-in answers through PostgREST").toBeGreaterThan(0);
    expect(await tourDates(page, owner.username)).toEqual([dayFromNow(5), dayFromNow(8)]);
    const after = await calls();
    expect(after.feeds - before.feeds).toBeGreaterThan(0);
    expect(after.extras - before.extras).toBe(0);
    // Without the flag there is no booking address.
    expect((await page.goto(`/${owner.username}/termin`))?.status()).toBe(404);
  } finally {
    const dropped = await session(`drop function public.public_page_extras(text, integer); notify pgrst, 'reload schema';`);
    expect(dropped.code, dropped.messages).toBe(0);
    await removeAccount(owner.id);
  }
});
