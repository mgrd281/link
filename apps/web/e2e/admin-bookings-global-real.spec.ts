import { place } from "./admin-bookings";
import { book, creator, logged, removeCreators, sendsAgain, statusOf, suspendsAndCancels } from "./admin-bookings-real";
import { bookingSecretKnown, bookingsOn, nextAddress } from "./bookings";
import { clientAs, createTeamMember, expect, openAs, realEnabled, setMfaRequired, test, tokenOf } from "./real";
import { button, card, MFA } from "./team-mfa";

/**
 * "Buchungen" in the team console while the team's second step is a must (ADR 0128): a member with it works as before,
 * one without it meets the gate, and their session changes nothing at the route. The switch is one for the whole team,
 * so these run alone (`--grep @global --workers=1`, desktop) and switch it off afterwards.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
test.skip(!bookingSecretKnown, "Needs BOOKING_TOKEN_SECRET in this run's environment (the server's).");
test.skip(process.env.EMAIL_TRANSPORT !== "capture", "Needs EMAIL_TRANSPORT=capture (the server's and this run's).");

test.describe("Buchungen in the team console, the second step a must @real @global", () => {
  test.describe.configure({ mode: "serial" });
  test.beforeAll(async () => {
    await setMfaRequired(true);
  });
  test.afterAll(async () => {
    await setMfaRequired(false);
  });
  test.afterEach(removeCreators);

  test("G1: with it, an e-mail goes out again as before @real @global", async ({ page, request, baseURL }) => {
    await sendsAgain({ page, request, baseURL });
  });

  test("G1: with it, a suspension cancels the future bookings as before @real @global", async ({ page, request, baseURL }) => {
    await suspendsAndCancels({ page, request, baseURL });
  });

  test("G2: without it, the gate stands before the place, and the route refuses the session @real @global", async ({ page, request, baseURL }) => {
    const host = await creator();
    const visit = await book(request, baseURL, host);
    const admin = await createTeamMember("bk-admin", "admin");
    const client = await clientAs(admin.email);
    await openAs(page, client, "/de/admin/bookings");
    await expect(card(page, MFA.code.title)).toBeVisible();
    await expect(button(page, MFA.code.skip)).toHaveCount(0);
    await expect(place(page)).toHaveCount(0);

    const headers = { authorization: `Bearer ${await tokenOf(client)}`, "x-forwarded-for": nextAddress() };
    for (const data of [
      { action: "resend", reference: visit.reference, notification: "00000000-0000-4000-8000-000000000000" },
      { action: "cancel", reference: visit.reference, reason: "legal" },
      { action: "cancelFuture", customer: host.id },
    ]) {
      const answer = await request.post("/api/admin/bookings", { headers, data });
      expect([answer.status(), await answer.json()], data.action).toEqual([403, { ok: false, error: "mfaRequired" }]);
    }
    expect((await client.rpc("admin_booking", { ref: visit.reference })).error?.message).toBe("linkyo:mfaRequired");
    expect(await statusOf(visit.reference)).toBe("confirmed");
    expect(await logged(admin)).toEqual([]);
  });
});
