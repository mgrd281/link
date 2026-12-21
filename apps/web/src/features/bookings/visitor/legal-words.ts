/**
 * The flow's words a lawyer reviews before bookings go live (ADR 0110 §8 and §17; plan O.2): the § 312j BGB button
 * words by price and approval, the payment line, the cancellation terms and the notice in the creator's name. Each is
 * marked `[vom Anwalt zu prüfen]` here, beside its message key, so no marker ever reaches a visitor's screen; slice 8's
 * launch guard counts these markers and refuses to launch while any is left.
 */
export const LAWYER_REVIEW = "[vom Anwalt zu prüfen]";

export const REVIEWED_WORDS: Readonly<Record<string, typeof LAWYER_REVIEW>> = {
  "booking.submit.book": LAWYER_REVIEW,
  "booking.submit.request": LAWYER_REVIEW,
  "booking.submit.bookPaid": LAWYER_REVIEW,
  "booking.submit.requestPaid": LAWYER_REVIEW,
  "booking.flow.details.payment": LAWYER_REVIEW,
  "booking.flow.details.cutoffNone": LAWYER_REVIEW,
  "booking.flow.details.cutoffMinutes": LAWYER_REVIEW,
  "booking.flow.details.cutoffHours": LAWYER_REVIEW,
  "booking.flow.details.cutoffDays": LAWYER_REVIEW,
  "booking.flow.notice.short": LAWYER_REVIEW,
  "booking.flow.notice.controller": LAWYER_REVIEW,
  "booking.flow.notice.processor": LAWYER_REVIEW,
  "booking.flow.notice.purpose": LAWYER_REVIEW,
  "booking.flow.notice.recipients": LAWYER_REVIEW,
  "booking.flow.notice.retention": LAWYER_REVIEW,
  "booking.flow.notice.rights": LAWYER_REVIEW,
  "booking.flow.notice.privacy": LAWYER_REVIEW,
};
