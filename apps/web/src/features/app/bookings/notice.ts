/**
 * The one-time notice after bookings are switched on (ADR 0110 §7, plan B6 item 6): "Auf deiner Seite erscheint „Termin
 * buchen“ oben und in der Leiste · Ändern". Without it the bar of every creator with an unset `barAction` would change
 * silently. Shown once per account and browser: the first switch-on (the setup's finish or Optionen) takes it.
 */
const key = (account: string) => `linkyo.bookingNotice.${account}`;

/** True the first time it is asked for this account (and remembers that it was); false after, and without storage. */
export function takeBookingNotice(account: string): boolean {
  try {
    if (window.localStorage.getItem(key(account)) !== null) return false;
    window.localStorage.setItem(key(account), new Date().toISOString());
    return true;
  } catch {
    return false;
  }
}
