import type { Page } from "@playwright/test";

import { bookingsOn } from "./bookings";

/*
 * Home's one notice (D5), shared by the specs that need Home in a state of their own. In a demo with bookings the
 * sample has a request that lapses in ten minutes, so its notice comes before every other one.
 */

/** Home has read the demo's bookings once, and so stored the sample. No-op without bookings. */
export async function demoBookingsStored(page: Page): Promise<void> {
  if (!bookingsOn) return;
  await page.waitForFunction(() => Object.keys(window.localStorage).some((key) => key.startsWith("linkyo.demoBookings.")));
}

/** Changes the demo account's bookings in this browser. No-op without bookings. */
export async function changeDemoBookings(page: Page, change: { empty?: boolean; health?: "yes" }): Promise<void> {
  if (!bookingsOn) return;
  await demoBookingsStored(page);
  await page.evaluate(({ empty, health }) => {
    for (const key of Object.keys(window.localStorage).filter((name) => name.startsWith("linkyo.demoBookings."))) {
      const data = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { bookings: unknown[]; settings: { healthAnswer: string | null } };
      if (empty) data.bookings = [];
      if (health) data.settings.healthAnswer = health;
      window.localStorage.setItem(key, JSON.stringify(data));
    }
  }, change);
}

/**
 * Home of the demo without its bookings, so without a request that lapses: Home's other notices and offers get their
 * turn. They are taken away on another screen: a Home that saw it happen would show the install hint, once, unseen.
 */
export async function withoutBookings(page: Page): Promise<void> {
  if (!bookingsOn) return;
  await demoBookingsStored(page);
  // A new account's manual publishing goes on by itself (ADR 0098): not cut off half-way.
  await page.waitForFunction(() => (window.localStorage.getItem("linkyo.demo.v1") ?? "").includes('"release":'));
  const home = page.url();
  await page.goto(home.replace(/\/app$/, "/app/settings"));
  await changeDemoBookings(page, { empty: true });
  await page.goto(home);
}
