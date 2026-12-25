import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Db } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));
const creator = vi.hoisted(() => ({ mail: vi.fn<(customer: string, cancelled: number) => Promise<boolean | null>>() }));
vi.mock("./creator-mail", () => ({ mailCancelledCreator: creator.mail }));

const { runTeamAction } = await import("./server");

/*
 * When the creator hears of a mass cancellation: after the database cancelled something, once, and whatever becomes of
 * the e-mail the cancellation stands. The e-mail itself is in creator-mail.test.ts, the route in its own test.
 */

const CUSTOMER = "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f";
const steps: string[] = [];
const database = (data: unknown, error: unknown = null) =>
  ({
    rpc: (name: string) => {
      steps.push(name);
      return Promise.resolve({ data, error });
    },
  }) as unknown as Db;
const cancel = (db: Db) => runTeamAction(db, { action: "cancelFuture", customer: CUSTOMER });

beforeEach(() => {
  steps.length = 0;
  creator.mail.mockReset().mockImplementation(() => {
    steps.push("mail");
    return Promise.resolve(true);
  });
});

describe("cancelling every future booking", () => {
  it("writes to the creator once, after the bookings are cancelled, with their number", async () => {
    expect(await cancel(database({ cancelled: 4 }))).toEqual({ status: 200, body: { ok: true, cancelled: 4, creatorMailed: true }, mails: [] });
    expect(steps).toEqual(["admin_bookings_cancel_future", "mail"]);
    expect(creator.mail.mock.calls).toEqual([[CUSTOMER, 4]]);
  });

  it("says when that e-mail did not go out, and when nobody can tell, and is still done", async () => {
    for (const creatorMailed of [false, null]) {
      creator.mail.mockResolvedValue(creatorMailed);
      expect(await cancel(database({ cancelled: 1 }))).toEqual({ status: 200, body: { ok: true, cancelled: 1, creatorMailed }, mails: [] });
    }
  });

  it("writes to nobody where nothing was cancelled or the database refused", async () => {
    for (const nothing of [{ cancelled: 0 }, {}, null]) expect((await cancel(database(nothing))).body).toEqual({ ok: true, cancelled: 0 });
    expect(await cancel(database(null, { code: "P0001", message: "linkyo:state", details: "notStopped" }))).toMatchObject({ status: 409 });
    expect(await cancel(database(null, { code: "42501", message: "linkyo:stepUpRequired" }))).toMatchObject({ status: 403 });
    expect(creator.mail).not.toHaveBeenCalled();
  });

  it("is the only action that does: one booking cancelled mails the two people of that booking", async () => {
    const one = await runTeamAction(database({ mailed: true, notifications: [] }), { action: "cancel", reference: "LY-7K3M9Q", reason: "legal" });
    expect(one.body).toEqual({ ok: true, mailed: true });
    expect(creator.mail).not.toHaveBeenCalled();
  });
});
