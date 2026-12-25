# 0130 — A page address is checked while it is typed

**Status.** Accepted (2026-12-23), for D3.5 of [the programme](../PROGRAMME.md). Adds a row to the limits of
[0090](0090-csp-and-limits.md); see also the notes in [0035](0035-sign-in-by-code.md) and
[0039](0039-signup-one-field.md).

**Context.** The home page's form took any well-formed name and said nothing about it. That it was taken came one screen
later, after the e-mail address. "Kostenlos registrieren" with an empty field answered with the rules for addresses, a dead
end on the live site, although nobody needs an address to sign up (0039). A name typed as people write it ("Nora Müller"), or
the address pasted from the browser (`https://linkyo.app/nora`), was refused with a sentence that did not say why.

**Decision.**

1. **`GET /api/username?name=`** answers `{ "status": "ok" | "usernameTaken" | "reservedUsername" | "invalidUsername" }`. 404 in
   a build without real accounts, 429 past 60 requests per address in 10 minutes, 502 when the database does not answer within
   4 s. Nothing is stored or logged, `Cache-Control: no-store`.
2. **It is an answer, never a reservation.** `/api/auth/code` and `handle_new_user` decide when the account is made.
   `/api/auth/code` no longer says "taken" when the database did not answer: nobody should give up a name because it was busy.
3. **No answer holds nobody up.** The demo, no connection, 429 and 502 all show the rules line as before, and the button works.
4. **A page the team prepared reads as taken, like any other,** and takes as long: the database is asked about it all the same.
   (Answering at once told it apart: 11 ms against 46 ms, measured on a local build.)
5. **The browser asks 400 ms after the last letter,** once per name. The line under the field has room for the longest answer in
   every language, so nothing below it moves (320 px measured).
6. **An empty field goes on to `/signup`.** An address is chosen in the welcome flow.
7. **What people type is read as what they mean** (`addressFromTyped`, `features/account/username.ts`): a name becomes the word its
   address would be ("Nora Müller" is `nora-muller`), Linkyo's own address loses everything but the name, a leading "@" goes. The
   line then names the address in words ("Deine Adresse wird …", then "… ist frei."), because it is not what stands in the field.
   Another site's address, an e-mail address and letters the Latin alphabet does not spell ("متجر سارة") stay refused, with the
   rules: an address is never guessed from them.
8. **The password leaves the public sign-in.** 0035 decided "no passwords"; the button now shows only at
   `/login?next=/<locale>/admin…`, where the team's gate sends people. The route stays, for the team and the iPhone app.
9. **The form has no room of its own for a legal sentence.** The sign-up's sentence about the terms is one the owner releases
   ([0142](0142-owner-releases-legal-texts.md)): it shows no mark on the page, but a `LAUNCH=1` build counts it (`features/marketing/pages/review.ts`).
10. **A public form works before the page's scripts do.** What a visitor or a password manager puts into a field that early is handed
    to React once it is awake (`useEarlyInput`, `src/lib/early-input.ts`): the address form, sign-up, sign-in, the help search, `/kontakt`,
    `/melden`, `/kuendigen`, `/widerruf`, and the times and the code of the booking flow (the playground does the same in its own effect).
    The address form sent that early is a plain GET form to `/signup?name=`, which reads the name with `addressFromTyped` too; its
    `pattern` holds an e-mail address back. Sign-up, sign-in, `/kontakt`, `/melden`, `/kuendigen` and `/widerruf` have
    `method="dialog"`: sent early they do nothing, so their words stay in the fields and out of the address bar. A box or radio button
    counts as changed by its tick alone: the declaration of good faith on `/melden` is never ticked for anyone.
    `e2e/early-input-app.spec.ts` holds the scripts back and tries it.
    - Otherwise by design: the booking forms work without scripts (a GET with the day and the time, then a POST to the server).
    - `/templates` takes over its search and its list of designs in an effect of its own, because the address may choose a design too.
    - The newsletter example on creator pages has `method="dialog"` alone (2026-12-24; those pages have few bytes to spare): its field
      is the browser's own, so React leaves what stands in it, and only a form sent that early took it away with a reload.

**Consequences.**

- The route tells nothing a visitor could not see (a taken address answers 200 at `linkyo.app/<name>`); the limit keeps it from being
  a fast list. It counts per server instance and trusts the first `x-forwarded-for` entry, as every limit of 0090 does.
- A change to the rules of an address belongs in `usernamePattern` and `localUsernameStatus`; the form, the route and the sign-up read
  the same two.

**Verified.** `e2e/early-input-app.spec.ts` (de, en, ar; each of its cases fails without the change), `username.test.ts`,
`username-check.test.ts`, the route's tests in `app/api/username`, `e2e/home.spec.ts` (demo), and `e2e/claim-stub-app.spec.ts` on
a build with a stand-in for the database: free, taken, reserved, a made address, 429 and 502 in de, en and ar at 320 px with the
form's height unchanged, axe without a finding. That spec needs the stub build; since 2026-12-24 CI's job `e2e-stub` runs it.
