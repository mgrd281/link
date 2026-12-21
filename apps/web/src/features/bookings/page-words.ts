import type { BookingContext } from "@linkyo/blocks/booking";

import type german from "@/messages/de.json";

/**
 * The derived action's words and the contact kinds' words in a language (`booking.action`, `creator.portfolio`), for
 * the page's language, not the request's. Plain strings without arguments, so they are read from the messages as they
 * are: next-intl's `createTranslator` here would pull its core into the dashboard's first load, as the previews' merge
 * (app/bookings/preview-merge.ts) reads them in the browser too.
 */
export async function bookingWords(locale: string): Promise<BookingContext["words"]> {
  const { booking, creator } = ((await import(`../../messages/${locale}.json`)) as { default: typeof german }).default;
  const action = booking.action;
  const portfolio = creator.portfolio;
  return {
    action: action.title,
    bar: action.bar,
    subtitle: action.subtitle,
    kinds: {
      email: portfolio.contactEmail,
      phone: portfolio.contactPhone,
      whatsapp: portfolio.contactWhatsapp,
      calendar: portfolio.contactCalendar,
      cv: portfolio.cv,
      link: portfolio.linkView,
    },
  };
}
