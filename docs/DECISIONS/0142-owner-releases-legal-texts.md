# 0142 — The owner releases the legal texts, and the contract for data processing has versions

**Status.** Accepted (2026-12-25). Amends [0066](0066-selling-in-germany.md), [0067](0067-going-live.md) and
[0074](0074-dead-ends-and-launch-gate.md) (the variable's name, the mark and the banner) and
[0110](0110-appointments.md) §8, §14 and §17 (the marked words of the bookings).

**Context.** Linkyo's legal texts are in the code and on the site from the first day. A page needs to say which of its
sentences are final, a build must not go public with one that is not, and a creator who accepts the contract for data
processing must be able to read later exactly what was accepted.

## Decisions

1. **The owner releases legal texts.** A text is final when the owner says so. `LEGAL_REVIEWED` is now
   **`LEGAL_RELEASED`**: the owner sets it to `1` once all texts are released. Payments (`NEXT_PUBLIC_PAYMENTS=live`) and
   `LAUNCH=1` need it as before (`features/legal/live-guard.ts`); the old name has no effect any more.
2. **Released by name.** On 2026-12-25:
   - the contract for data processing, `/avv` (`features/legal/avv.ts`);
   - the section "Terminbuchung auf Creator-Seiten" of the Datenschutz (`features/legal/booking-privacy.ts`), with that
     page's lines on it, on the check values against abuse and on the storage periods in its other sections (`texts.ts`);
   - the part "Terminbuchung" of the AGB (`features/legal/booking-terms.ts`);
   - the words of the bookings in the form, in the dashboard and in the e-mails. The list `legal-words.ts` is gone.
3. **One mark.** A sentence that is not released carries `[noch nicht freigegeben]` where it stands, and its page says
   "Entwurf" on top (`REVIEW` in `texts.ts`; for the informational pages, the report form and its e-mails the lists in
   `features/marketing/pages/review.ts`). The mark is taken off with the release and never without it.
4. **The contract has versions**, named after the day they are published: `AVV_VERSIONS` and `AVV_NEWEST`
   (`features/legal/avv-versions.ts`), one row each in `booking_dpa_versions`. One version covers two texts, the contract
   and the AGB part "Terminbuchung", and one acceptance agrees to both. `/avv` shows the newest, `/avv/<version>` each of
   them; `/agb#terminbuchung` shows the newest, and since [0143](0143-withdrawal-for-appointments.md)
   `/agb/terminbuchung/<version>` each of them. A text that was on the site is never changed, and the contract stays
   readable at its address; a test holds the hash of both texts (`avv.test.ts`).
5. **Nobody accepts what they cannot read.** The dashboard offers a version only when this build has its text
   (`features/app/bookings/dpa-terms.tsx`): the contract in short in the dashboard's language, the way to both whole
   texts, and what "Akzeptieren" means, in one component for Optionen and the setup sheet.
6. **The texts are German, and the German text is binding.** The pages and the dashboard say so in English and Arabic.
7. **What a text says about the product is true in the code first.** The periods, the recipients and the numbers in the
   texts are compared with the code by tests (`texts.test.ts`, `flow-notice.test.ts`), so a change of one asks for the
   other.

## A new version of the contract

1. The new text beside the old one: a builder for the version in `avv.ts` and `booking-terms.ts`, the entry at the end of
   `AVV_VERSIONS`, `AVV_NEWEST`, and the text's hash in `avv.test.ts`. The old version's text stays as it is and keeps both
   its addresses, `/avv/<version>` and `/agb/terminbuchung/<version>`; the dashboard links those of the version it shows
   (`dpa-terms.tsx`).
2. A migration with the version's row in `booking_dpa_versions`. It runs once the text is on the live site.
3. An e-mail to every account that uses bookings, 30 days before another company gets data.
4. The earlier version counts for 30 more days from the day its successor was published (`booking_dpa_until`). The
   dashboard shows "Neue Fassung …" and the way to accept; after that the bookings pause until it is accepted.

The launch check compares the newest version in the database with the newest text in the checkout and with the version that
the live pages `/de/avv` and `/de/agb` name.

## Rejected

- **A banner without a mark in the text:** the reader sees that something is open, not what.
- **A version for each of the two texts:** two acceptances for one switch, and a state in which only one of them counts.
- **The version in the database alone:** a dashboard older than the migration would ask for the acceptance of a text it
  cannot show.

## Consequences

- One place says what is released: the texts themselves. `launchMarkers()` lists what is left, and the launch check of the
  bookings reads the same marks on the live pages.
- Earlier decision records keep the words of their day; where one names a review of the texts, this record says who
  releases them now.
