import type { APIRequestContext, Page } from "@playwright/test";

import { account as accountPanel, button, customerTab, events, fact, futureField, futureSwitch, openSuspend, say, T, toasts, W } from "./admin-bookings";
import { bookingByReference, bookingRequest, hourIn, nextAddress, outboxOf, ownPage, removeBookingAccount, seedBookingAccount, type BookingAccount } from "./bookings";
import { field, literal, session } from "./db";
import { createTeamMember, expect, readCapturedMail, signInTeam, totp, type CapturedMail, type TeamMember } from "./real";
import { codeBox, MFA } from "./team-mfa";

/**
 * What the real specs of "Buchungen" in the team console share (bookings-admin-real-app.spec.ts and
 * admin-bookings-global-real.spec.ts): creators seeded in SQL, visitors who book through the public route, the captured
 * e-mails and the log; and the two walks that must read the same whether or not the team's second step is a must.
 */

export const VISITOR = "Vera Besucherin";
export const REASON = "Verkauft Termine, die es nicht gibt.";

export const stepUp = (page: Page) => page.getByRole("alertdialog", { name: MFA.stepUp.title, exact: true });
export const typeCode = (page: Page, member: TeamMember) => codeBox(stepUp(page)).fill(totp(member.secret));
export const recordAt = (reference: string) => `/de/admin/bookings/${reference}`;

const opened: BookingAccount[] = [];
/** A creator who takes bookings around the clock; deleted after the test. */
export async function creator(options: Parameters<typeof seedBookingAccount>[0] = {}): Promise<BookingAccount> {
  const account = await seedBookingAccount({ prefix: "team", ...options });
  opened.push(account);
  return account;
}
/** After each test: the accounts creator() made. */
export async function removeCreators(): Promise<void> {
  for (const account of opened.splice(0)) await removeBookingAccount(account);
}

export interface Booked {
  reference: string;
  email: string;
  startsAt: string;
  /** The answer's status: 201, or the refusal. */
  status: number;
}
/** Somebody books on the creator's page. */
export async function book(request: APIRequestContext, baseURL: string | undefined, account: BookingAccount, overrides: Record<string, unknown> = {}): Promise<Booked> {
  const data = bookingRequest(account, { name: VISITOR, ...overrides });
  const answer = await request.post(`/api/bookings/${account.username}`, { headers: ownPage(baseURL, nextAddress()), data });
  const body = (await answer.json()) as { booking?: { reference: string } };
  return { reference: body.booking?.reference ?? "", email: String(data.email), startsAt: String(data.startsAt), status: answer.status() };
}

/** The e-mails one address got with this tag, once there are `count` of them. */
export async function mailsTo(to: string, tag: string, count: number): Promise<CapturedMail[]> {
  await expect.poll(async () => (await readCapturedMail({ to, tag })).length, { timeout: 20_000, message: `${tag} to ${to}` }).toBe(count);
  return readCapturedMail({ to, tag });
}
export const runJob = async (request: APIRequestContext) => {
  const answer = await request.post("/api/maintenance/bookings", { headers: { authorization: `Bearer ${process.env.MAINTENANCE_SECRET ?? "local-maint"}` } });
  expect(answer.ok(), `the job: ${String(answer.status())}`).toBe(true);
};

/** What this member did with bookings, oldest first: "action target details". */
export async function logged(member: Pick<TeamMember, "id">): Promise<string[]> {
  const read = await session(`select 'log', action || ' ' || target || ' ' || details::text from public.audit_log where actor_id = ${literal(member.id)} and action like 'booking.%' order by id;`);
  expect(read.code, read.messages).toBe(0);
  return read.rows.map((row) => row.slice("log|".length));
}
export const statusOf = async (reference: string) => (await bookingByReference(reference)).status;
export const accountStatus = async (account: BookingAccount) => field(await session(`select 'status', status from public.profiles where id = ${literal(account.id)};`), "status");

interface Stage {
  page: Page;
  request: APIRequestContext;
  baseURL: string | undefined;
}

/** R2: the confirmation goes out once more, and the history says who sent it. */
export async function sendsAgain({ page, request, baseURL }: Stage): Promise<void> {
  const host = await creator();
  const visit = await book(request, baseURL, host);
  await mailsTo(visit.email, "booking-confirmation", 1);
  const admin = await createTeamMember("bk-admin", "admin");
  await signInTeam(page, admin, recordAt(visit.reference));
  await button(page, say("mails.resendLabel", { kind: W.mails.kinds.confirmation })).click();
  await expect(toasts(page).filter({ hasText: W.mails.resent })).toBeVisible();
  await expect(events(page).last()).toContainText(W.history.actions.resent);
  await expect(events(page).last()).toContainText(W.history.actors.team);
  const [, again] = await mailsTo(visit.email, "booking-confirmation", 2);
  expect(again?.text).toContain(visit.reference);
  expect(await logged(admin)).toEqual([`booking.resend ${visit.reference} {"kind": "confirmation"}`]);
}

/** R10: a suspension is in force before the code is typed; then, with the switch turned on, every future booking is cancelled and the job tells the visitors. */
export async function suspendsAndCancels({ page, request, baseURL }: Stage): Promise<void> {
  const host = await creator();
  const visits = [await book(request, baseURL, host, { startsAt: hourIn(3) }), await book(request, baseURL, host, { startsAt: hourIn(4) })];
  for (const visit of visits) await mailsTo(visit.email, "booking-confirmation", 1);
  const admin = await createTeamMember("bk-admin", "admin");
  await signInTeam(page, admin, `/de/admin/customers/${host.id}`, { minutesAgo: 11 });
  const dialog = await openSuspend(page, REASON);
  await expect(futureSwitch(page)).not.toBeChecked();
  await expect(futureField(page)).toContainText("Es sind 2 Buchungen.");
  await futureSwitch(page).click();
  await button(dialog, T.customer.actions.suspend).click();
  await expect(stepUp(page)).toBeVisible();
  expect(await accountStatus(host)).toBe("suspended");
  expect(await Promise.all(visits.map(({ reference }) => statusOf(reference)))).toEqual(["confirmed", "confirmed"]);

  // From the stop until the answer the page says what is still running; then the result stands in its place.
  const running = toasts(page).filter({ hasText: W.future.running });
  await expect(running).toBeVisible();
  await typeCode(page, admin);
  await expect(toasts(page).filter({ hasText: say("future.done", { count: 2 }) })).toBeVisible();
  await expect(running).toHaveCount(0);
  for (const { reference } of visits) {
    const { id, status } = await bookingByReference(reference);
    expect(status).toBe("cancelled_owner");
    const [row] = (await outboxOf(id)).filter(({ kind }) => kind === "cancelled");
    // Not claimed by the request; another spec's job may have sent it already.
    expect(row?.state === "sent" || row?.claimed === false, JSON.stringify(row)).toBe(true);
  }
  expect(await logged(admin)).toEqual([`booking.cancel_future ${host.username} {"count": 2}`]);
  await runJob(request);
  for (const visit of visits) await mailsTo(visit.email, "booking-cancelled", 1);
  await customerTab(page, "bookings").click();
  await expect(fact(accountPanel(page), "upcoming")).toContainText("0");
  await expect(fact(accountPanel(page), "state")).toContainText(W.tab.stopped);
  await customerTab(page, "notes").click();
  await expect(page.locator("#main")).toContainText("die künftigen Buchungen abgesagt");
}
