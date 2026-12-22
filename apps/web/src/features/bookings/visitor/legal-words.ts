/**
 * The words a lawyer reviews before bookings go live (ADR 0110 §8, §14 and §17; plan O.2): in the flow, the § 312j BGB
 * button words by price and approval, the payment line, the cancellation terms and the notice in the creator's name;
 * in the dashboard (plan B6), the AVV's summary, its grace line, the health question with its answer (also in the setup
 * sheet's closing screen), and the hints for the cancellation terms and the payment note; in the booking e-mails (plan
 * B5), the same notice under each one (B5 review F7: its Arabic and German wording is to follow the flow's once the
 * lawyer has seen both). Each is marked `[vom Anwalt zu prüfen]` here, beside its message key, so no marker ever reaches
 * a screen; slice 8's launch guard counts these markers and refuses to launch while any is left.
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
  "email.booking.notice": LAWYER_REVIEW,
  "email.booking.noticeAddress": LAWYER_REVIEW,
  "app.bookings.options.dpa.summary": LAWYER_REVIEW,
  "app.bookings.options.dpa.points.role": LAWYER_REVIEW,
  "app.bookings.options.dpa.points.purpose": LAWYER_REVIEW,
  "app.bookings.options.dpa.points.processors": LAWYER_REVIEW,
  "app.bookings.options.dpa.points.deletion": LAWYER_REVIEW,
  "app.bookings.options.dpa.german": LAWYER_REVIEW,
  "app.bookings.options.dpa.grace": LAWYER_REVIEW,
  "app.bookings.options.health.question": LAWYER_REVIEW,
  "app.bookings.options.health.closed": LAWYER_REVIEW,
  "app.bookings.options.texts.policyHint": LAWYER_REVIEW,
  "app.bookings.options.texts.paymentHint": LAWYER_REVIEW,
  "app.bookings.options.retention.footer": LAWYER_REVIEW,
  "app.bookings.setup.health.title": LAWYER_REVIEW,
  "app.bookings.setup.health.why": LAWYER_REVIEW,
  "app.bookings.setup.legal.errors.dpa": LAWYER_REVIEW,
};
