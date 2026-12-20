import { describe, expect, it } from "vitest";

import {
  bookingSecrets,
  formStart,
  formStartHuman,
  FORM_START_MAX_MS,
  FORM_START_MIN_MS,
  manageCode,
  manageCodeValid,
  manageToken,
  manageTokenValid,
  normaliseManageCode,
  shortId,
  subkey,
  TOKEN_PURPOSES,
  tokenBooking,
  uuidOf,
  type BookingSecrets,
} from "./tokens";

const OLD = "an-old-booking-secret-of-forty-bytes-0001";
const NEW = "a-new-booking-secret-of-forty-bytes-00002";
const STRANGER = "someone-elses-secret-of-forty-bytes-00003";
const BOOKING = "5f0c2f39-8f5e-4d38-9a43-0e7d5b1d2c11";
const OTHER = "0b1e7a52-63d4-4f0e-8e0b-4d9f1d3c8a77";

const before: BookingSecrets = { current: OLD, previous: null };
/** The 30 days after a rotation: the new secret signs, the old one still checks. */
const rotated: BookingSecrets = { current: NEW, previous: OLD };
/** After the 30 days: the previous secret is removed. */
const after: BookingSecrets = { current: NEW, previous: null };

describe("the booking secrets (ADR 0110 §9, §16)", () => {
  it("need BOOKING_TOKEN_SECRET of at least 32 bytes; a short or repeated previous one is ignored", () => {
    expect(bookingSecrets({})).toBeNull();
    expect(bookingSecrets({ BOOKING_TOKEN_SECRET: "x".repeat(31) })).toBeNull();
    expect(bookingSecrets({ BOOKING_TOKEN_SECRET: "x".repeat(32) })).toEqual({ current: "x".repeat(32), previous: null });
    // Bytes, not characters: 11 Arabic letters are 22 bytes, 16 are 32.
    expect(bookingSecrets({ BOOKING_TOKEN_SECRET: "س".repeat(11) })).toBeNull();
    expect(bookingSecrets({ BOOKING_TOKEN_SECRET: "س".repeat(16) })).not.toBeNull();
    expect(bookingSecrets({ BOOKING_TOKEN_SECRET: NEW, BOOKING_TOKEN_SECRET_PREVIOUS: OLD })).toEqual(rotated);
    expect(bookingSecrets({ BOOKING_TOKEN_SECRET: NEW, BOOKING_TOKEN_SECRET_PREVIOUS: "short" })).toEqual(after);
    expect(bookingSecrets({ BOOKING_TOKEN_SECRET: NEW, BOOKING_TOKEN_SECRET_PREVIOUS: NEW })).toEqual(after);
  });

  it("give five different 32-byte subkeys, none of them the secret, and others under another secret", () => {
    const keys = TOKEN_PURPOSES.map((purpose) => subkey(NEW, purpose).toString("hex"));
    expect(new Set(keys).size).toBe(5);
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(keys).not.toContain(Buffer.from(NEW).toString("hex"));
    expect(subkey(OLD, "manage").equals(subkey(NEW, "manage"))).toBe(false);
    expect(subkey(NEW, "manage").equals(subkey(NEW, "manage"))).toBe(true);
  });
});

describe("the booking id in 22 characters", () => {
  it("round-trips a UUID and refuses every other spelling", () => {
    const short = shortId(BOOKING);
    expect(short).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(uuidOf(short)).toBe(BOOKING);
    expect(shortId(BOOKING.toUpperCase())).toBe(short);
    expect(uuidOf(`${short}=`)).toBeNull();
    expect(uuidOf(short.slice(1))).toBeNull();
    expect(uuidOf(`${short.slice(0, 21)}+`)).toBeNull();
    // The last character carries 2 bits of padding: a second spelling of the same bytes is refused.
    const last = short.at(-1) ?? "";
    const sibling = "AQgw".includes(last) ? `${short.slice(0, 21)}${String.fromCharCode(last.charCodeAt(0) + 1)}` : null;
    if (sibling !== null) expect(uuidOf(sibling)).toBeNull();
    expect(() => shortId("not-a-uuid")).toThrow(TypeError);
  });
});

describe("the manage token <id>.<mac> (ADR 0110 §9)", () => {
  it("is 66 characters, names its booking, and verifies for that booking and version only", () => {
    const token = manageToken(after, BOOKING, 0);
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/);
    expect(tokenBooking(token)).toBe(BOOKING);
    expect(manageTokenValid(after, token, BOOKING, 0)).toBe(true);
    // A raised token_version revokes it.
    expect(manageTokenValid(after, token, BOOKING, 1)).toBe(false);
  });

  it("rotation: a link made under the previous secret verifies after the rotation, one under neither is refused", () => {
    const made = manageToken(before, BOOKING, 2);
    const madeAfter = manageToken(rotated, BOOKING, 2);
    expect(made).not.toBe(madeAfter);
    // The 30 days: both open.
    expect(manageTokenValid(rotated, made, BOOKING, 2)).toBe(true);
    expect(manageTokenValid(rotated, madeAfter, BOOKING, 2)).toBe(true);
    // Under neither secret: refused, during the rotation and after.
    const forged = manageToken({ current: STRANGER, previous: null }, BOOKING, 2);
    expect(manageTokenValid(rotated, forged, BOOKING, 2)).toBe(false);
    expect(manageTokenValid(after, forged, BOOKING, 2)).toBe(false);
    // Once the previous secret is removed, the old link is refused and the new one still opens.
    expect(manageTokenValid(after, made, BOOKING, 2)).toBe(false);
    expect(manageTokenValid(after, madeAfter, BOOKING, 2)).toBe(true);
  });

  it("refuses a token for another booking id, even with a mac that is valid for that other booking", () => {
    const other = manageToken(rotated, OTHER, 0);
    expect(manageTokenValid(rotated, other, BOOKING, 0)).toBe(false);
    // Another id glued to this booking's mac.
    const mine = manageToken(rotated, BOOKING, 0);
    const glued = `${shortId(OTHER)}.${mine.split(".")[1] ?? ""}`;
    expect(tokenBooking(glued)).toBe(OTHER);
    expect(manageTokenValid(rotated, glued, OTHER, 0)).toBe(false);
    expect(manageTokenValid(rotated, glued, BOOKING, 0)).toBe(false);
  });

  it("reads no booking from anything but the exact shape", () => {
    const token = manageToken(after, BOOKING, 0);
    for (const value of [undefined, null, 7, "", token.slice(1), `${token}x`, token.replace(".", ":"), ` ${token}`, `${token}#`]) {
      expect(tokenBooking(value), String(value)).toBeNull();
      if (typeof value === "string") expect(manageTokenValid(after, value, BOOKING, 0)).toBe(false);
    }
  });
});

describe("the manage code (ADR 0110 §9)", () => {
  it("is 10 Crockford base32 characters, the same for the same booking and version", () => {
    const code = manageCode(after, BOOKING, 0);
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{10}$/);
    expect(manageCode(after, BOOKING, 0)).toBe(code);
    expect(manageCode(after, BOOKING, 1)).not.toBe(code);
    expect(manageCode(after, OTHER, 0)).not.toBe(code);
  });

  it("reads a typed code whatever its case, spaces, hyphens and confused letters", () => {
    expect(normaliseManageCode("abcde-fghjk")).toBe("ABCDEFGHJK");
    expect(normaliseManageCode(" 0123 4567 89 ")).toBe("0123456789");
    expect(normaliseManageCode("OIL0O1L1IO")).toBe("0110011110");
    for (const value of ["ABCDEFGHJ", "ABCDEFGHJKM", "ABCDEFGHJU", "ABCDE_FGHJK", "", 42, null]) expect(normaliseManageCode(value), String(value)).toBeNull();
  });

  it("verifies under the current and the previous secret, and not for another booking or version", () => {
    const old = manageCode(before, BOOKING, 3);
    const typed = `${old.slice(0, 5).toLowerCase()}-${old.slice(5)}`;
    expect(manageCodeValid(rotated, typed, BOOKING, 3)).toBe(true);
    expect(manageCodeValid(after, typed, BOOKING, 3)).toBe(false);
    expect(manageCodeValid(rotated, manageCode(rotated, BOOKING, 3), BOOKING, 3)).toBe(true);
    expect(manageCodeValid(rotated, old, OTHER, 3)).toBe(false);
    expect(manageCodeValid(rotated, old, BOOKING, 4)).toBe(false);
    expect(manageCodeValid(rotated, manageCode({ current: STRANGER, previous: null }, BOOKING, 3), BOOKING, 3)).toBe(false);
    expect(manageCodeValid(rotated, "", BOOKING, 3)).toBe(false);
  });
});

describe("the signed form start (ADR 0110 §10: a soft signal)", () => {
  const shown = new Date("2027-03-01T09:00:00Z");
  const later = (ms: number) => new Date(shown.getTime() + ms);

  it("looks human from 3 seconds to a day after the form was shown, for its own creator", () => {
    const value = formStart(after, "Mila", shown);
    expect(formStartHuman(after, value, "mila", later(FORM_START_MIN_MS))).toBe(true);
    expect(formStartHuman(after, value, "mila", later(FORM_START_MAX_MS))).toBe(true);
    expect(formStartHuman(after, value, "mila", later(FORM_START_MIN_MS - 1))).toBe(false);
    expect(formStartHuman(after, value, "mila", later(FORM_START_MAX_MS + 1))).toBe(false);
    expect(formStartHuman(after, value, "chili", later(10_000))).toBe(false);
  });

  it("is not human when missing, forged or signed under neither secret; a rotation keeps it", () => {
    const value = formStart(before, "mila", shown);
    expect(formStartHuman(rotated, value, "mila", later(10_000))).toBe(true);
    expect(formStartHuman(after, value, "mila", later(10_000))).toBe(false);
    const [issued] = value.split(".");
    for (const forged of [undefined, "", "abc", `${issued ?? ""}.`, `${(shown.getTime() - 60_000).toString(36)}.${value.split(".")[1] ?? ""}`, 12345]) {
      expect(formStartHuman(rotated, forged, "mila", later(10_000)), String(forged)).toBe(false);
    }
  });
});
