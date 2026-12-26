# 0143 — Paid appointments: the right to withdraw, and "Vertrag widerrufen" without an account

**Status.** Accepted (2026-12-25). Amends [0110](0110-appointments.md) §3, §4, §8, §9, §11, §15 to §17 and §24, and
[0142](0142-owner-releases-legal-texts.md) (the second version of the contract, an address for each version of the AGB
part). The withdrawal from contracts with Linkyo itself (`/widerruf`, [0066](0066-selling-in-germany.md)) stays as it is.

**Context.** Who books an appointment with a price on `/<username>/termin` makes a contract with the creator, usually as a
consumer and at a distance. German law then asks for the price, the terms and the trader before the order, for the notice
of withdrawal and its model form, for the contract on a durable medium, and since 19 June 2026 for a withdrawal function
on the page itself (§§ 312d, 312f, 312g, 312j, 355 to 357a BGB, Art. 246a EGBGB). The contract is the creator's; the page,
the e-mails and the proof are Linkyo's work for them.

## Decisions

### Before the order

1. **Online there are fixed prices and free appointments.** The total stands right above the button (§ 312j (2) BGB),
   which "ab" and "auf Anfrage" cannot give. `booking_services_save` refuses both. A price of that kind that is stored
   already stays, not bookable, until the creator gives a fixed one; the other services of the list can be saved
   meanwhile.
2. **What a paid service needs:** a telephone number in the public legal notice (`legal_has_phone`) and words on how to
   pay (`payment_note`), which the booking page shows from the first step on (§ 312j (1)). Until both are there only the
   free options are offered; `my_bookings_state().paid` says what is missing, and the dashboard leads to it.
3. **One choice per service: may the contract be withdrawn from?** `booking_services.withdrawal` is `standard` (14 days,
   the preset), `leisure` (§ 312g (2) no. 9) or `urgent` (no. 11). The dashboard shows the law's own words for an
   exception (`EXCEPTION_LAW`, handed over by the server page, never in a browser file). `urgent` counts only for a visit;
   every other option of that service keeps the 14 days.
4. **The order on the page:** the summary with the terms, the fields, who the trader is, the right to withdraw in one open
   sentence with the German notice, the hint on its early end and the model form behind one tap (`<details>`, server
   HTML), how the contract comes about, the box for the early start, the order (service with the creator's whole
   description, place, date, minutes, total), the button. Nothing stands between the order and the button. The privacy
   notice of a paid one also says what stays as proof, for how long and why. A free appointment looks as before.
5. **The early start is asked for with a box that nobody ticks for the visitor**, for every paid service with the right,
   whatever the date: the request to begin before the period ends, and the knowledge that the right ends with the service
   (§ 356 (5), § 357a (2)). The server stores the words it drew and when they were sent.
6. **What is seen is what is agreed.** Every paid option carries a digest (`agreed`) over all that the page shows of it:
   name, description, minutes, place, price, right, whether the creator confirms first, terms, payment, cut-off and
   contact data. `booking_create` compares it; when something changed meanwhile it books nothing (`linkyo:changed`, 409),
   and the step comes back as it is now, with everything typed kept and the box empty.
7. **Only the button orders.** Enter in a field sends a free appointment and never a paid one.

### The contract

8. **`booking_agreements`** keeps one row per paid booking of a visitor: words and description, price, trader and terms as
   shown, the version of the notice, the words of the early start and their time, the day of the contract and the end of
   the right. A later change of the service, the terms or the legal notice touches none of it. A move keeps the agreed
   price, and until when the visitor may move or cancel is always the agreed time (`booking_cutoff_minutes`).
9. **The confirmation is the durable medium** (§ 312f (2)): description, price, trader with telephone, terms, the visitor's
   statement, the last day of the right, the notice and the form in full, as HTML and as text. The creator's words are in it
   to the letter, also the name of the service and the place. The HTML makes no link of an address in them and adds nothing
   to it, so it can be copied; the subject and the calendar entry have none. After an acceptance it is written even where
   the address has had its e-mails for the day.
10. **The end of the right:** the day of the contract plus 14 days, moved on while that day is a Saturday, a Sunday or a
    holiday in any of the 16 states (`booking_withdraw_until`). The database keeps the first moment after it; people
    always read the last day itself (`withdraw-until.ts`).

### "Vertrag widerrufen"

11. **One form at one address**, `/<lang>/termin?widerruf=<username>`: name, which appointment, where the receipt goes,
    and "Widerruf bestätigen" (§ 356a). No account, no code, no reason, no captcha, no hidden field, and the list of
    blocked addresses does not apply. It works without JavaScript. From a personal link it comes filled in. It says who takes
    the data and how long they stay, with a link to the privacy policy. Where no answer came it says that nobody knows
    whether the declaration arrived, and that sending it again does no harm.
12. **Its link stands** on every step of the booking page, also while it is closed, as a button above the legal links; in
    the footer of the creator's page, its projects and its media kit, and on a paused page, while a paid appointment is
    offered or a period runs; on the code form and at the foot of `/termin`; on "Dein Termin" while the right may run; in
    the e-mails about a paid appointment; and as an address in the notice.
13. **Every declaration is taken**, whatever the date. `booking_withdraw` reads the time of arrival before anything else,
    stores the declaration in `booking_withdrawals`, sends the receipt and tells the creator. The end of the period
    decides the effect, never whether a declaration is taken.
14. **A declaration is sure** with the personal link, or with one booking number and the e-mail address of that booking.
    Then, if the right is open and the appointment has not begun, the booking is cancelled at once and its time is free.
    In every other case the booking stays and the creator answers. The status is `cancelled_visitor`; the history says
    "Widerruf eingegangen". What was typed as "which appointment" may hold several numbers; ten of them are looked at.
    A declaration that changed nothing never stands in the way of a later one: while the appointment stands, its page and
    its e-mails lead to the form.
15. **The answer never says whether a booking was found.** Only who came by the personal link reads what became of the
    appointment.
16. **Limits count only what fits no booking surely** (`BOOKING_LIMITS.withdraw…`): 20 declarations a day per connection,
    5 wrong addresses per booking number, 20 texts with a wrong booking number per connection and typed address (after
    either, nothing is sure by a number there that day, and the declaration is passed on all the same), 5 receipts to an
    address that is not the booking's, 10 e-mails to one creator (the others stand in the dashboard) and 100 for all forms
    together that name no active page. Whether the last one applies follows from the form alone, never from what was found.
    The brake in memory leaves out a form with a personal link or a booking number. At a limit the page names the direct way
    to the creator, which is just as valid.
17. **Whom it is for:** a booking number decides before a name; then the page address the form was opened for or a typed
    one. A name that several accounts have had leads to nobody. What leads to nobody goes to Linkyo's contact address, to
    be passed on, with every word as it was typed. In the receipt and the creator's e-mail typed addresses are left out, but
    for a page on Linkyo.
18. **The creator** gets an e-mail and the card "Widerrufe" in Übersicht, with what became of the appointment and the last
    day to pay back, until it is marked as done. The booking's sheet (with the description as it was agreed), the CSV
    (`withdrawUntil`, `withdrawnAt`, the last two of 28 columns) and "Meine Daten exportieren" carry the same facts. While
    the visitor can withdraw, "Dein Termin" says that the creator may charge nothing for a cancellation. Both e-mails of a
    withdrawal are among the team's "E-Mails mit Problemen" when they fail, also those that belong to no booking.

### Keeping, stopping, versions

19. **The proof stays 13 months:** what was agreed from the contract on, a declaration from its arrival on. The longest
    period is 12 months and 14 days (§ 356 (4)). "Meine Angaben löschen", the creator's "Angaben löschen" and the
    retention period leave both, and those screens say so and for how long. A request without a contract goes after 30 days,
    a hold whose code was never typed after one. When the creator deletes the account, the visitors' names and addresses go
    at once; the rest stays until its day, so that a withdrawal still reaches the creator by e-mail.
20. **Bookings are stopped with a switch, not with the flag:** `team_settings.bookings_stopped`, set in the SQL editor. No
    offer is handed out while it is on, so nobody books or moves anything; the form, "Dein Termin", cancellations and
    every e-mail go on. Once a paid appointment has been booked, `NEXT_PUBLIC_BOOKINGS` stays on, because the form has to
    stay reachable.
21. **Version 2027-01-15** of the contract and of the AGB part "Terminbuchung" covers paid bookings and withdrawals. The
    version `2026-12-25` stays word for word. Each version of the AGB part has an address, `/agb/terminbuchung/<version>`,
    as the contract has `/avv/<version>`; the dashboard links the one it shows. The owner releases the texts and words of
    this record with the change that brings them to the site (0142 §1).
22. **The law's texts stay the law's** (`features/legal/visitor-withdrawal.ts`): only the marked places are filled in, a
    test holds every other word, and nothing of Linkyo is in them. They are German; the page explains them in its own
    language.

## The database

- `20270103100000_booking_withdrawal.sql`: both tables (row level security, no policy, readable by the server alone; the
  creator reads through functions), the column `withdrawal`, the switch, and fifteen functions copied whole from their
  newest version. New for the server `booking_withdraw`; for the signed-in creator `my_booking_withdrawals`,
  `my_booking_agreements` and `booking_withdrawal_done`. It comes before the web release that needs it, and that release's
  predecessor goes on working with it.
- `20270104100000_booking_terms_2027_01_15.sql`: the version's row. It comes after the release whose site shows both
  texts.
- `public_page_extras()` answers a word more, `withdraw`: whether a page leads to the form. The web takes bookings for
  ready (`siteState().bookings`) only where that word is there.
- The e-mail kinds `withdrawal` and `owner_withdrawal` belong to no booking (`booking_id` is null), so deleting a
  visitor's details leaves a receipt that still waits.

## Rejected

- **A quote for "auf Anfrage" with an order page of its own:** a piece of work for itself.
- **The box only for appointments within the 14 days:** a request has no period yet and an appointment can be moved.
- **A box "Ich buche als Unternehmer":** a tick decides nothing in law.
- **A status "withdrawn":** the team, the feed, the statistics and the calendar file know `cancelled_visitor`, and the
  history says the rest.
- **Asking for a code before a withdrawal:** a hurdle the law does not know.
- **The notice in English and Arabic:** the German text is the law's; a translation of it would be a text of ours.
- **Refunds through Linkyo:** it takes no money for appointments.

## Consequences

- A creator who wants to sell needs a telephone number in the legal notice, which visitors see.
- Services with several prices get one option for each; a service holds up to 8.
- What it weighs: the booking page's style sheets 20,869 B of 21,000 (20,872 before), step 3's island 11,472 B of 12,000
  (10,858 before), the island of `/termin` 6,110 B of 12,000, the code of `/u/[username]` 22,749 B of 22,900 (22,747
  before), the first load of `/app/bookings` in the demo 355.7 KB of 420, `/admin/bookings` uncompressed 1,006.3 KB of 1,012
  (996.5 before). No limit moved. A confirmation with notice and form is about 11 KB of HTML.
