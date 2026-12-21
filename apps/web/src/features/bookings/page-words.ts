import type { BookingContext } from "@linkyo/blocks/booking";
import { createTranslator } from "next-intl";

import type german from "@/messages/de.json";

/**
 * The derived action's words and the contact kinds' words in a language (`booking.action`, `creator.portfolio`): read
 * from the messages as the request config does (src/i18n/request.ts), for the page's language, not the request's.
 */
export async function bookingWords(locale: string): Promise<BookingContext["words"]> {
  const messages = ((await import(`../../messages/${locale}.json`)) as { default: typeof german }).default;
  const action = createTranslator({ locale, messages, namespace: "booking.action" });
  const portfolio = createTranslator({ locale, messages, namespace: "creator.portfolio" });
  return {
    action: action("title"),
    bar: action("bar"),
    subtitle: action("subtitle"),
    kinds: {
      email: portfolio("contactEmail"),
      phone: portfolio("contactPhone"),
      whatsapp: portfolio("contactWhatsapp"),
      calendar: portfolio("contactCalendar"),
      cv: portfolio("cv"),
      link: portfolio("linkView"),
    },
  };
}
