import { describe, expect, it } from "vitest";

import { scrubText } from "@/features/errors/client-error/scrub";

import { BookingsError } from "./types";

/**
 * A `BookingsError` that nobody catches ends in a failure report (ADR 0128). Its detail can be Postgres' DETAIL, which
 * repeats a row's values: a visitor's name and address. So the message takes only a word of our own; the screens read
 * the `detail` field, which keeps everything.
 */
describe("a BookingsError's message", () => {
  it("names the reason when it is one of our words", () => {
    for (const word of ["email", "resend", "notify_code", "calendars", "calendar_adds", "reminder_minutes", "dpa", "health"]) {
      const error = new BookingsError("limit", word);
      expect(error.message).toBe(`bookings: limit (${word})`);
      expect(scrubText(error.message)).toBe(error.message);
    }
    expect(new BookingsError("conflict").message).toBe("bookings: conflict");
    expect(new BookingsError("conflict", "").message).toBe("bookings: conflict");
  });

  it("leaves Postgres' DETAIL out and keeps it in `detail`", () => {
    for (const detail of [
      "Failing row contains (3f2a9c1e, Anna Sommer, anna@example.com, 2026-12-24).",
      "Key (email)=(anna@example.com) already exists.",
      "Anna Sommer",
      "email\nAnna",
      "anna@example.com",
    ]) {
      const error = new BookingsError("failed", detail);
      expect(error.message, detail).toBe("bookings: failed");
      expect(error.detail).toBe(detail);
      expect(error.code).toBe("failed");
    }
  });
});
