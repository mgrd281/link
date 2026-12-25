import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

/** Every string under a node, flattened. */
function strings(node: unknown): string[] {
  if (typeof node === "string") return [node];
  if (typeof node !== "object" || node === null) return [];
  return Object.values(node).flatMap(strings);
}

describe("the words of the button that books (ADR 0110 §8)", () => {
  it("hold ADR §8's table: the § 312j words by price and approval", () => {
    expect(de.booking.submit).toEqual({ book: "Termin buchen", request: "Anfrage senden", bookPaid: "Zahlungspflichtig buchen", requestPaid: "Zahlungspflichtig anfragen" });
    expect(en.booking.submit).toEqual({ book: "Book", request: "Send request", bookPaid: "Book with obligation to pay", requestPaid: "Request with obligation to pay" });
    expect(ar.booking.submit).toEqual({ book: "احجز موعدًا", request: "أرسل طلب الحجز", bookPaid: "احجز مع الالتزام بالدفع", requestPaid: "أرسل طلب الحجز مع الالتزام بالدفع عند التأكيد" });
  });

  it("never read as a binding order in Arabic: request words do not start with the order verb", () => {
    for (const word of [ar.booking.submit.request, ar.booking.submit.requestPaid]) expect(word.startsWith("اطلب")).toBe(false);
  });

  it("share no string with the checkout", () => {
    for (const messages of [de, en, ar]) {
      const checkout = new Set(strings(messages.checkout));
      for (const word of strings(messages.booking)) expect(checkout.has(word), word).toBe(false);
    }
  });
});
