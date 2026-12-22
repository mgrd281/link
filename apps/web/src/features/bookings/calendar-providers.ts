/**
 * The calendar services an owner can link an account of, instead of pasting an iCal address (ADR 0110 §13, plan B9).
 * None yet: a service is returned only once this build is configured for it, and Optionen › Kalender draws a control
 * only for what is returned here, so nothing offers a link that does not work.
 */
export function calendarProviders(): readonly ("google" | "microsoft")[] {
  return [];
}
