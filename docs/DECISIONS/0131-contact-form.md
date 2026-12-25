# 0131 — A contact form that opens only when its mail arrives

**Status.** Accepted (2026-12-23), for D3.9 of [the programme](../PROGRAMME.md); closed on production until its two conditions hold.
Adds a row to the limits of [0090](0090-csp-and-limits.md).

**Context.** `/kontakt` named an e-mail address and nothing else. On a phone without a mail program that link leads nowhere. A form that
sends nothing would be worse, and a form without a word about it in the privacy policy would break Art. 13 GDPR.

**Decision.**

1. **Two conditions, both fixed at build time, both asked again by the route** (`contactFormOpen`, `features/contact/open.ts`): e-mail
   really goes out (`EMAIL_TRANSPORT=tem`) **and** the privacy policy has a section whose heading starts with "Kontakt". Until then the
   page shows the address as before and `POST /api/contact` answers 409. The tests' mailbox (`capture`) needs no policy: it never leaves
   the machine.
2. **One e-mail to Linkyo, nothing stored.** The message goes to `COMPANY.email` with the sender's address as Reply-To. Nothing is ever
   sent to the address that was typed: anybody could type somebody else's. A failure is logged without address or words.
3. **Three fields:** a name if one likes, the address to answer to, 10 to 4,000 characters. No account, no cookie, no picture puzzle.
   Programs that fill in every field give themselves away with one no person sees (`more`).
4. **Refused before it is sent:** control and direction characters and an empty part in the domain, at the field and in the route with
   the same function (`contactProblems`). From the name and the message such characters are dropped.
5. **Limits:** 5 an hour per address, 3 per e-mail address, 100 a day for the whole instance, because the sender's quota
   is shared with booking and contract e-mails. A request from another site is refused before it is counted. The body
   stops at 32 KB. **Update (2026-12-24, [0139](0139-limits-for-the-whole-site.md)):** all three count once for the
   whole site, so the 100 a day are Linkyo's, not one server's. "Nothing stored" holds for the message; the limits keep
   a check value of the client address and of the e-mail address for a day at most.
6. **No lost words.** Every refusal but the fields' own names the e-mail address as the way on, and the text stays in the form.
7. **The focus stands in view.** The wrong field, and after sending the heading "Deine Nachricht ist gesendet", take the focus below the
   sticky header (`scroll-padding` for `[data-contact-form]` and `[data-contact-done]` in `globals.css`, WCAG 2.4.11).

**Consequences.**

- Adding a "Kontakt" section to the policy opens the form wherever `tem` is set. The unit test that says the section is missing goes with
  that text, and the owner names the period after which messages are deleted ([0142](0142-owner-releases-legal-texts.md)).
- Two copies of one message sent past the form, straight to the route and at the same moment, are two e-mails: the form sends once, the
  limits hold the rest. The day's 100 also count an e-mail the service refused.

**Verified.** `app/api/contact` and `features/contact` unit tests, `limits.test.ts`, one row of `e2e/production-shape.spec.ts` (closed there)
and `e2e/contact-real-app.spec.ts` with the tests' mailbox: de, en and ar at 320 px, the e-mail as captured, axe without a finding, the
focused field below the header at four window sizes and the heading after sending at five. Not checked: a real e-mail through the hosted
service.
