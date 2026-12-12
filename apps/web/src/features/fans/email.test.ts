import { describe, expect, it } from "vitest";

import { cleanFanEmail, FAN_EMAIL_MAX } from "./email";

describe("cleanFanEmail (ADR 0122)", () => {
  it("keeps an address as stored: trimmed and in lower case", () => {
    expect(cleanFanEmail("  Lena.Weber@Example.DE ")).toBe("lena.weber@example.de");
    expect(cleanFanEmail("fan+news@mail.example.com")).toBe("fan+news@mail.example.com");
    expect(cleanFanEmail("o'brien@example.ie")).toBe("o'brien@example.ie");
    // An internationalized domain in its ASCII form.
    expect(cleanFanEmail("info@xn--mller-kva.de")).toBe("info@xn--mller-kva.de");
  });

  it("refuses what cannot be an address", () => {
    for (const value of [
      "",
      "   ",
      "lena",
      "lena@",
      "@example.de",
      "lena@example",
      "lena@@example.de",
      "le na@example.de",
      "lena@exa mple.de",
      ".lena@example.de",
      "lena.@example.de",
      "le..na@example.de",
      "lena@-example.de",
      "lena@example-.de",
      "lena@example..de",
      "lena@example.d3",
      "lena@example.de\nBcc: x@example.com",
      "<lena@example.de>",
      "\"lena\"@example.de",
      "lena@[127.0.0.1]",
      "a@b.c",
    ]) {
      expect(cleanFanEmail(value), JSON.stringify(value)).toBeNull();
    }
    for (const value of [null, undefined, 42, {}, ["lena@example.de"]]) expect(cleanFanEmail(value)).toBeNull();
  });

  it("holds the RFC 5321 lengths: 64 for the local part, 254 in all", () => {
    expect(cleanFanEmail(`${"a".repeat(64)}@example.de`)).not.toBeNull();
    expect(cleanFanEmail(`${"a".repeat(65)}@example.de`)).toBeNull();
    const label = "b".repeat(60);
    const fits = `${"a".repeat(60)}@${label}.${label}.${label}.example.de`;
    expect(fits.length).toBe(FAN_EMAIL_MAX);
    expect(cleanFanEmail(fits)).toBe(fits);
    expect(cleanFanEmail(`a${fits}`)).toBeNull();
  });

  it("is never looser than the table's check (lower case, one @, no spaces, 3 to 254 characters)", () => {
    const table = (email: string) => email.length >= 3 && email.length <= 254 && email === email.toLowerCase() && /^[^@\s]+@[^@\s]+$/.test(email);
    for (const value of ["Lena@Example.de", "x@y.de", "fan+news@mail.example.com", `${"a".repeat(64)}@example.de`]) {
      const clean = cleanFanEmail(value);
      expect(clean === null || table(clean), value).toBe(true);
    }
  });
});
