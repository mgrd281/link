import { describe, expect, it } from "vitest";

import { ipHash } from "@/lib/server/ip-hash";

import { bookingIpKey } from "./keys";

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
