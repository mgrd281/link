import { describe, expect, it } from "vitest";

import { makeReceipt, readReceipt, RECEIPT_FULL_SECONDS, RECEIPT_SECONDS } from "./receipt";
import type { BookingSecrets } from "./tokens";

const OLD = "an-old-booking-secret-of-forty-bytes-0001";
const NEW = "a-new-booking-secret-of-forty-bytes-00002";
const BOOKING = "5f0c2f39-8f5e-4d38-9a43-0e7d5b1d2c11";
const made = new Date("2027-03-01T09:00:00Z");
const at = (seconds: number) => new Date(made.getTime() + seconds * 1000);

describe("the success view's receipt (ADR 0110 §8: display only)", () => {
  const secrets: BookingSecrets = { current: NEW, previous: null };

  it("shows the full address for two minutes and the booking for an hour, then nothing", () => {
    const receipt = makeReceipt(secrets, BOOKING, made);
    expect(receipt).toMatch(/^[A-Za-z0-9_-]{22}\.[0-9a-z]+\.[0-9a-z]+\.[A-Za-z0-9_-]{43}$/);
    expect(readReceipt(secrets, receipt, made)).toEqual({ id: BOOKING, full: true });
    expect(readReceipt(secrets, receipt, at(RECEIPT_FULL_SECONDS - 1))).toEqual({ id: BOOKING, full: true });
    expect(readReceipt(secrets, receipt, at(RECEIPT_FULL_SECONDS))).toEqual({ id: BOOKING, full: false });
    expect(readReceipt(secrets, receipt, at(RECEIPT_SECONDS - 1))).toEqual({ id: BOOKING, full: false });
    expect(readReceipt(secrets, receipt, at(RECEIPT_SECONDS))).toBeNull();
  });

  it("cannot be stretched: a later expiry or full_until breaks the mac", () => {
    const [id, expiry = "", full = "", mac] = makeReceipt(secrets, BOOKING, made).split(".");
    const longer = (value: string) => (Number.parseInt(value, 36) + 3600).toString(36);
    expect(readReceipt(secrets, [id, longer(expiry), full, mac].join("."), at(10))).toBeNull();
    expect(readReceipt(secrets, [id, expiry, longer(full), mac].join("."), at(10))).toBeNull();
  });

  it("is checked under the previous secret during a rotation and refused under a stranger's", () => {
    const old = makeReceipt({ current: OLD, previous: null }, BOOKING, made);
    expect(readReceipt({ current: NEW, previous: OLD }, old, at(10))).toEqual({ id: BOOKING, full: true });
    expect(readReceipt(secrets, old, at(10))).toBeNull();
    for (const value of [undefined, "", "a.b.c.d", old.slice(1), `${old}x`, 5]) expect(readReceipt(secrets, value, at(10)), String(value)).toBeNull();
  });
});
