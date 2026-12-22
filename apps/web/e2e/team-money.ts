import { randomUUID } from "node:crypto";

import type { Json } from "../src/lib/supabase/database.types";

import { createRealAccount, expect, seedPage, service, uniqueName, type RealAccount } from "./real";

/**
 * Customers with money, for the team specs (admin-money-app, team-mfa-global-app): Stripe Pro and a page-service order
 * as the webhook and the briefing route write them, and what the local Stripe mock was asked for.
 */

export const MOCK_STRIPE = `http://127.0.0.1:${process.env.MOCK_STRIPE_PORT ?? "54398"}`;
export const DAY = 24 * 3600 * 1000;

export interface StripeCall {
  method: string;
  path: string;
  body: Record<string, unknown>;
  idempotencyKey: string | null;
}

export async function customer(prefix: string, displayName: string): Promise<RealAccount> {
  const { username, email } = uniqueName(prefix);
  return createRealAccount({ email, username, locale: "de", onboarded: true, page: seedPage(username, "de", { displayName }) });
}

/** Stripe Pro as the webhook records it (subscription and one paid invoice), and the same subscription at the mock. */
export async function stripePro(account: RealAccount) {
  const db = service();
  const tag = randomUUID().replaceAll("-", "").slice(0, 16);
  const subscription = `sub_e2e_${tag}`;
  const invoice = `in_e2e_${tag}`;
  const paymentIntent = `pi_e2e_${tag}`;
  const periodEnd = new Date(Date.now() + 20 * DAY);
  periodEnd.setUTCMilliseconds(0);
  expect((await db.rpc("upsert_pro_subscription", { account: account.id, customer: "cus_e2e", subscription, next: "active", period_end: periodEnd.toISOString(), cancel_at_end: false })).error).toBeNull();
  expect((await db.rpc("record_invoice", { id: invoice, account: account.id, subscription, amount: 800, state: "paid", payment_intent: paymentIntent })).error).toBeNull();
  await fetch(`${MOCK_STRIPE}/__subscriptions/${subscription}`, {
    method: "POST",
    body: JSON.stringify({ customer: "cus_e2e", metadata: { profile_id: account.id }, current_period_end: periodEnd.getTime() / 1000 }),
  });
  return { subscription, invoice, paymentIntent, periodEnd };
}

export async function stripeCalls(query: string): Promise<StripeCall[]> {
  const response = await fetch(`${MOCK_STRIPE}/__requests?${query}`);
  return ((await response.json()) as { requests: StripeCall[] }).requests;
}
export const refundsFor = async (paymentIntent: string) => (await stripeCalls(`method=POST&path=${encodeURIComponent("/v1/refunds")}`)).filter((call) => call.body.payment_intent === paymentIntent);
export const updatesOf = (subscription: string) => stripeCalls(`method=POST&path=${encodeURIComponent(`/v1/subscriptions/${subscription}`)}`);

/** A paid, confirmed and briefed page-service order (as the webhook and the briefing route write it). */
export async function seededOrder(account: RealAccount) {
  const db = service();
  const session = `cs_e2e_${randomUUID().replaceAll("-", "")}`;
  await db.rpc("record_checkout_intent", { session, account: account.id, product: "service-start", locale: "de" });
  await db.rpc("record_checkout_consent", {
    session,
    account: account.id,
    early: true,
    consent_text: "Bitte sofort beginnen.",
    start_after: new Date().toISOString(),
    promised_due: new Date(Date.now() + 2 * DAY).toISOString(),
  });
  const made = (await db.rpc("record_service_order", { session, payment_intent: `pi_${session}`, amount: 2499, email: account.email, name: "Mila Berg" })).data as { id: string; number: string };
  const briefing = { links: ["https://instagram.com/mila.berg"], photos: [], wishes: "Bitte schlicht und hell.", pageLocale: "de" };
  await db.rpc("set_order_briefing", { target: made.id, account: account.id, briefing: briefing as unknown as Json, due: new Date(Date.now() + 2 * DAY).toISOString() });
  await db.rpc("mark_confirmation_sent", { target: made.id });
  return made;
}
