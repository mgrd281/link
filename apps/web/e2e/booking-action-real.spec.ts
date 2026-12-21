import { literal, session } from "./db";
import { bookingsOn, removeBookingAccount, seedBookingAccount, type BookingAccount } from "./bookings";
import { expect, realEnabled, seedRelease, test } from "./real";

/**
 * The derived "Termin buchen" and the booking block on a real creator page (ADR 0110 §7, plan B4's acceptance "the
 * derived action appears with the offer and disappears when bookings are switched off, also under manual publishing"),
 * against the local stack with bookings on. Each test seeds accounts of its own in SQL (e2e/bookings.ts), so every page
 * is rendered fresh (the creator page's ISR minute never serves an older copy here):
 *
 * - with the offer the action opens the page and is the bar's, though nothing of it is stored in the page;
 * - with bookings switched off it is gone, and so is the creator's own link to the flow and a block's rows (its hours
 *   stay);
 * - under manual publishing (a published copy in `site_releases`) the same holds without "Veröffentlichen": the
 *   action is live data, the copy never names it.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");

const ACTION = '[data-block="booking-action"]';
const bookingBlock = { id: "book", type: "booking", visible: true, highlight: false, title: "Termine", hours: true };

async function switchOff(account: BookingAccount): Promise<void> {
  const done = await session(`update public.booking_settings set enabled = false where profile_id = ${literal(account.id)};`);
  expect(done.code, done.messages).toBe(0);
}

async function storedPages(account: BookingAccount): Promise<string> {
  const read = await session(`select 'pages', (select page::text from public.sites where profile_id = ${literal(account.id)}) || coalesce((select page::text from public.site_releases where profile_id = ${literal(account.id)}), '');`);
  expect(read.code, read.messages).toBe(0);
  return read.rows.join("\n");
}

for (const manual of [false, true]) {
  const mode = manual ? "under manual publishing" : "publishing at once";
  test.describe(`the derived booking action, ${mode} @real`, () => {
    const accounts: BookingAccount[] = [];
    test.afterEach(async () => {
      for (const account of accounts.splice(0)) await removeBookingAccount(account);
    });

    test("appears with the offer, with the block's rows, and is never stored", async ({ page }) => {
      const account = await seedBookingAccount({ prefix: manual ? "bam" : "bao", blocks: [bookingBlock] });
      accounts.push(account);
      if (manual) await seedRelease(account.id);
      const response = await page.goto(`/${account.username}`);
      expect(response?.status()).toBe(200);
      const action = page.locator(ACTION).first();
      await expect(action).toBeAttached();
      await expect(action).toHaveAttribute("href", `/${account.username}/termin`);
      await expect(page.getByText("Termin buchen").first()).toBeAttached();
      const block = page.locator("[data-booking]");
      await expect(block.locator('a[href*="/termin?service="]')).toHaveCount(1);
      // One booking entry per kind: the action is at the top, so the block has no "Alle freien Termine".
      await expect(page.getByRole("link", { name: "Alle freien Termine" })).toHaveCount(0);
      expect(await storedPages(account)).not.toContain("booking-action");
    });

    test("gives way to the creator's own link into the flow: one booking entry at the top", async ({ page, baseURL }) => {
      const account = await seedBookingAccount({ prefix: manual ? "bom" : "boo" });
      accounts.push(account);
      const own = { id: "own", type: "link", visible: true, highlight: false, title: "Online buchen", url: `${baseURL ?? ""}/${account.username}/termin` };
      const linked = await session(
        `update public.sites set page = jsonb_set(page, '{blocks}', (page -> 'blocks') || ${literal(JSON.stringify([own]))}::jsonb) where profile_id = ${literal(account.id)};`,
      );
      expect(linked.code, linked.messages).toBe(0);
      if (manual) await seedRelease(account.id);
      expect((await page.goto(`/${account.username}`))?.status()).toBe(200);
      await expect(page.getByRole("link", { name: /Online buchen/ }).first()).toBeAttached();
      await expect(page.locator(ACTION)).toHaveCount(0);
    });

    test("disappears when bookings are switched off, with the creator's own link and the rows; the hours stay", async ({ page, baseURL }) => {
      const own = { id: "own", type: "link", visible: true, highlight: false, title: "Online buchen" };
      const account = await seedBookingAccount({ prefix: manual ? "bfm" : "bfo", blocks: [bookingBlock] });
      accounts.push(account);
      // The creator's own link into the flow, on Linkyo's own host (the site's address in this run).
      const linked = await session(
        `update public.sites set page = jsonb_set(page, '{blocks}', (page -> 'blocks') || ${literal(JSON.stringify([{ ...own, url: `${baseURL ?? ""}/${account.username}/termin` }]))}::jsonb) where profile_id = ${literal(account.id)};`,
      );
      expect(linked.code, linked.messages).toBe(0);
      if (manual) await seedRelease(account.id);
      await switchOff(account);
      const response = await page.goto(`/${account.username}`);
      expect(response?.status()).toBe(200);
      await expect(page.locator(ACTION)).toHaveCount(0);
      await expect(page.getByText("Termin buchen")).toHaveCount(0);
      await expect(page.getByText("Online buchen")).toHaveCount(0);
      await expect(page.locator('a[href*="/termin?service="]')).toHaveCount(0);
      // The block keeps its week while the hours are there (a salon never loses its opening hours).
      await expect(page.locator("[data-booking]").getByRole("heading", { name: "Buchungszeiten" })).toBeVisible();
      // The page's other link stays.
      await expect(page.getByRole("link", { name: /Web/ }).first()).toBeAttached();
    });
  });
}
