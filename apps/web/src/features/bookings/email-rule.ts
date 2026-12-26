/**
 * An address our e-mails and the invites in them can take (lib/ics.ts refuses the same characters), one rule for every
 * booking form; booking_create and booking_withdraw check it once more. A form that let through what no e-mail can be
 * sent to would promise a confirmation that never comes.
 */
export const EMAIL = /^[^\s\p{Cc}@<>"(),;:\\[\]]+@[^\s\p{Cc}@<>"(),;:\\[\]]+\.[^\s\p{Cc}@<>"(),;:\\[\]]{2,}$/u;
