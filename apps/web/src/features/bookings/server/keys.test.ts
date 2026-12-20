import { describe, expect, it } from "vitest";

import { ipHash } from "@/lib/server/ip-hash";

import { bookingIpKey, emailKeys, emailKeysUnder } from "./keys";

const MORNING = new Date("2027-03-01T08:00:00Z");

describe("the IP key of bookings (ADR 0110 §10, EW10)", () => {
  it("counts every address of one IPv6 /64 under one key, and another /64 under another", () => {
    const key = bookingIpKey("2001:db8:0:1::1", MORNING);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(bookingIpKey("2001:db8:0:1:ffff:ffff:ffff:ffff", MORNING)).toBe(key);
    expect(bookingIpKey("2001:0DB8:0000:0001:0:0:0:2", MORNING)).toBe(key);
    expect(bookingIpKey("2001:db8:0:2::1", MORNING)).not.toBe(key);
    expect(bookingIpKey("2001:db8:1:1::1", MORNING)).not.toBe(key);
  });

  it("keys an IPv4 address whole, written plainly or mapped into IPv6", () => {
    const key = bookingIpKey("203.0.113.7", MORNING);
    expect(bookingIpKey("::ffff:203.0.113.7", MORNING)).toBe(key);
    expect(bookingIpKey(" 203.0.113.7 ", MORNING)).toBe(key);
    expect(bookingIpKey("203.0.113.8", MORNING)).not.toBe(key);
  });

  it("has no key without an address or for the machine itself", () => {
    for (const ip of ["", "  ", "127.0.0.1", "::1", "localhost"]) expect(bookingIpKey(ip, MORNING), ip).toBeNull();
  });

  it("stays the same all Berlin day and changes at Berlin midnight", () => {
    const key = bookingIpKey("203.0.113.7", MORNING);
    expect(bookingIpKey("203.0.113.7", new Date("2027-03-01T22:59:00Z"))).toBe(key);
    expect(bookingIpKey("203.0.113.7", new Date("2027-03-01T23:01:00Z"))).not.toBe(key);
  });

  it("is never the IP hash other features keep for the same address", () => {
    expect(bookingIpKey("203.0.113.7", MORNING)).not.toBe(ipHash("203.0.113.7", MORNING));
  });
});

describe("the e-mail keys of bookings (ADR 0110 §10)", () => {
  const secrets = { current: "a-new-booking-secret-of-forty-bytes-00002", previous: null };
  const MILA = "6a1f3c7e-2b4d-4e8f-9a0b-1c2d3e4f5a6b";
  const CHILI = "7b2e4d8f-3c5e-4f90-8b1c-2d3e4f5a6b7c";

  it("gives two 64-hex HMACs, the same for every spelling of one mailbox", () => {
    const keys = emailKeys(secrets, MILA, "mila.mustermann@gmail.com");
    expect(keys?.account).toMatch(/^[0-9a-f]{64}$/);
    expect(keys?.global).toMatch(/^[0-9a-f]{64}$/);
    expect(keys?.account).not.toBe(keys?.global);
    expect(emailKeys(secrets, MILA, " Mila.Mustermann+termin@GoogleMail.com")).toEqual(keys);
    expect(emailKeys(secrets, MILA, "mila.mustermann@example.com")).not.toEqual(keys);
  });

  it("keys an address per account, and the same across accounts only for the global cap", () => {
    const mila = emailKeys(secrets, MILA, "kim@example.com");
    const chili = emailKeys(secrets, CHILI, "kim@example.com");
    expect(chili?.account).not.toBe(mila?.account);
    expect(chili?.global).toBe(mila?.global);
    expect(emailKeys(secrets, MILA.toUpperCase(), "kim@example.com")).toEqual(mila);
  });

  it("changes with the secret, answers the previous secret's on request, and has none for no address", () => {
    const old = "an-old-booking-secret-of-forty-bytes-0001";
    expect(emailKeysUnder(old, MILA, "kim@example.com")).not.toEqual(emailKeys(secrets, MILA, "kim@example.com"));
    expect(emailKeys({ current: old, previous: null }, MILA, "kim@example.com")).toEqual(emailKeysUnder(old, MILA, "kim@example.com"));
    expect(emailKeys(secrets, MILA, "kim")).toBeNull();
  });
});
