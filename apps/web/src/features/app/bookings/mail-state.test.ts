import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { readMail } from "./read";
import type { BookingDetail, BookingMail } from "./types";
import { canResend, MAIL_LOOK, MAIL_WORDS, mailWord, type MailWord } from "./ui";

/*
 * Each e-mail's state in the booking's detail (ADR 0110 §12; plan B5 MAIL-1, after the merge with B6), read from
 * `my_booking_notifications` field by field: queued ("Wartet"), sent and taken by the mail service ("Unterwegs"),
 * delivered, undeliverable, failed, too late ("Nicht gesendet (zu spät)"), replaced, and "unknown": nobody can tell
 * whether it went out, so the owner is asked to check and nothing is sent again.
 */

const NOW = Date.parse("2027-03-01T09:00:00Z");
const LATER = "2027-03-02T09:00:00.000Z";

const mail = (over: Partial<BookingMail> = {}): BookingMail => ({
  id: "m1",
  kind: "confirmation",
  recipient: "visitor",
  state: "queued",
  delivery: null,
  sequence: 0,
  createdAt: "2027-03-01T08:00:00.000Z",
  expiresAt: LATER,
  ...over,
});

const detail = { sequence: 0, visitorEmail: "lea@example.com" } satisfies Pick<BookingDetail, "sequence" | "visitorEmail">;

describe("an e-mail's state as the database answers it", () => {
  it("reads every state the scheduler writes, the new 'unknown' included", () => {
    for (const state of ["queued", "sent", "failed", "expired", "superseded", "unknown"] as const) {
      expect(readMail({ id: "m1", kind: "confirmation", recipient: "visitor", state, delivery: null, sequence: 0 })?.state).toBe(state);
    }
    expect(readMail({ id: "m1", kind: "confirmation", recipient: "visitor", state: "sent", delivery: "accepted" })?.delivery).toBe("accepted");
  });
});

describe("an e-mail's state in words", () => {
  it("says 'Unterwegs' once the mail service took it, and 'Zugestellt' only when it says so", () => {
    expect(mailWord(mail())).toBe("queued");
    expect(mailWord(mail({ state: "sent", delivery: "accepted" }))).toBe("accepted");
    expect(mailWord(mail({ state: "sent", delivery: "delivered" }))).toBe("delivered");
    expect(mailWord(mail({ state: "sent", delivery: "undeliverable" }))).toBe("undeliverable");
    expect(mailWord(mail({ state: "sent", delivery: null }))).toBe("sent");
    expect(mailWord(mail({ state: "failed" }))).toBe("failed");
    expect(mailWord(mail({ state: "expired" }))).toBe("expired");
    expect(mailWord(mail({ state: "superseded" }))).toBe("superseded");
    expect(mailWord(mail({ state: "unknown" }))).toBe("unknown");
  });

  it("gives every word a glyph and a fill, and a word in de, en and ar", () => {
    const words = (messages: typeof de) => messages.app.bookings.mail.state as Record<string, string>;
    for (const word of MAIL_WORDS) {
      expect(MAIL_LOOK[word], word).toBeDefined();
      for (const messages of [de, en, ar]) expect(words(messages)[word], word).toBeTruthy();
    }
    expect(Object.keys(words(de)).sort()).toEqual([...MAIL_WORDS].sort());
  });

  it("holds the words the owner reads (simple, no provider's name)", () => {
    const pick = (word: MailWord) => [de, en, ar].map((messages) => (messages.app.bookings.mail.state as Record<string, string>)[word]);
    expect(pick("queued")).toEqual(["Wartet", "Waiting", "بالانتظار"]);
    expect(pick("accepted")).toEqual(["Unterwegs", "On its way", "في الطريق"]);
    expect(pick("expired")).toEqual(["Nicht gesendet (zu spät)", "Not sent (too late)", "لم تُرسل (فات الأوان)"]);
    expect(pick("unknown")).toEqual(["Unklar", "Unclear", "غير معروف"]);
    // Beside a booking chip that reads "مؤكد" (confirmed), the unclear e-mail never reads "unconfirmed" (B5 review F8).
    expect(pick("unknown")[2]?.replace(/[\u064b-\u0652]/g, "")).not.toContain(ar.booking.status.confirmed.replace(/[\u064b-\u0652]/g, ""));
    for (const messages of [de, en, ar]) {
      const text = JSON.stringify(messages.app.bookings.mail);
      expect(text).not.toMatch(/\bTEM\b|outbox|Scaleway|Postausgang/i);
    }
  });

  it("asks the owner to check an unclear e-mail and says it is not sent again, for the person and for the owner", () => {
    for (const messages of [de, en, ar]) {
      const unknown = messages.app.bookings.mail.unknown;
      expect(unknown.them).toContain("{name}");
      expect(unknown.you).not.toContain("{name}");
    }
    expect(de.app.bookings.mail.unknown.them).toContain("nicht noch einmal");
    expect(en.app.bookings.mail.unknown.them).toContain("won't be sent again");
  });
});

describe("Erneut senden", () => {
  it("is offered for a visitor's e-mail that failed, came too late or bounced, while it still makes sense", () => {
    for (const over of [{ state: "failed" as const }, { state: "expired" as const }, { state: "sent" as const, delivery: "undeliverable" as const }]) {
      expect(canResend(mail(over), detail, NOW), JSON.stringify(over)).toBe(true);
    }
  });

  it("is never offered for an unclear e-mail: it may have gone out, so nothing is sent again", () => {
    expect(canResend(mail({ state: "unknown" }), detail, NOW)).toBe(false);
  });

  it("is not offered for one waiting, on its way or delivered, nor for an old sequence, the owner's own, a past expiry or no address", () => {
    expect(canResend(mail(), detail, NOW)).toBe(false);
    expect(canResend(mail({ state: "sent", delivery: "accepted" }), detail, NOW)).toBe(false);
    expect(canResend(mail({ state: "sent", delivery: "delivered" }), detail, NOW)).toBe(false);
    expect(canResend(mail({ state: "failed", sequence: 1 }), detail, NOW)).toBe(false);
    expect(canResend(mail({ state: "failed", recipient: "owner", kind: "owner_new" }), detail, NOW)).toBe(false);
    expect(canResend(mail({ state: "failed", kind: "reminder" }), detail, NOW)).toBe(false);
    expect(canResend(mail({ state: "failed", expiresAt: "2027-03-01T08:59:00.000Z" }), detail, NOW)).toBe(false);
    expect(canResend(mail({ state: "failed" }), { ...detail, visitorEmail: null }, NOW)).toBe(false);
  });
});
