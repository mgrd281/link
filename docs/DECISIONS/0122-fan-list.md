# 0122 — The fan list: visitors' e-mail addresses with double opt-in

**Status.** Accepted (2026-12-11) for the build; **switched off in production until e-mail can be sent** (no sending
domain is chosen yet, so `EMAIL_TRANSPORT=tem` cannot run, and `LINKYO_FANS` is unset on Vercel). The migration
`20261212110000_fan_list.sql` is local only (go-live order step 8e in `docs/SUPABASE_SETUP.md`). Builds on
[0008](0008-public-page-rendering.md) (creator page budgets), [0062](0062-black-and-grey-dashboard.md) (the dashboard's
palette), [0067](0067-going-live.md) (ISR on `/u`, blocks filtered twice), [0081](0081-cookie-free-analytics.md)
(nothing on the visitor's device), [0090](0090-csp-and-limits.md) (route limits) and
[0073](0073-team-money-through-stripe.md) (`deliver()`; the sender is Scaleway TEM, [0010](0010-hosting-and-data-residency.md)).

**Context.** The sign-up block (block type `newsletter`) has been in the block set since Phase 0, but it was a picture
of a form: example pages and previews showed it and said that nothing was sent, and real pages left it out
(`withoutNewsletters`, D-07) because there was nowhere for an address to go. Creators asked for the one thing a link
in bio is often used for: collecting their fans' addresses, keeping them, and exporting them to the tool they write
their newsletter in. Germany-first means the list must be lawful from the first address:
- consent that names who receives the address and for what (Art. 6(1)(a), Art. 7, Art. 13 DSGVO);
- double opt-in (the practice German courts expect for advertising e-mail, § 7 UWG);
- a way to leave at any time without signing in (Art. 7(3));
- the creator as controller and Linkyo as processor (Art. 28).

Creator pages must stay as they are: no cookie, no web storage, nothing loaded from a third party, at most 35 KB of
page code.

## Decisions

### 1. A first-party form that works without JavaScript

The block draws a plain HTML form, `method="post" action="/api/fans/subscribe"`, with these fields:
- one e-mail field (`maxLength` 254, `dir="ltr"`, `autocomplete="email"`);
- hidden `page`, `block`, `locale` and `back`;
- a trap field (`website`) inside a `hidden` wrapper, which people never see and scripts fill in.

Without JavaScript the route answers `303` to a calm result page, `/<locale>/fans/sent?state=…&back=…`. That page has
one heading, one `role="status"` line, a way back to the creator page (`backPath`: only a path on this site), and
`robots: noindex`.

With JavaScript the island (`NewsletterFormIsland` in `directions/shared/players.tsx`) posts the same fields as JSON
with `credentials: "omit"` and answers in place. The posting code (`directions/shared/fan-submit.ts`) is not part of the
page: the island imports it when the field is first focused, or at the latest on submit. The hidden fields, the line
under the field and the answers' words are drawn on the server (`islands.tsx`) and passed to the island:
- `sent` replaces the form with a status;
- a problem keeps the form and shows a `role="alert"` line tied to the field.

The look is the same in every template, because the block still renders through the shared `NewsletterForm`. The
creator page sets no cookie and stores nothing in the browser, and the address goes to our own route only.

The words under the field are the consent sentence (`creator.fans.consent`): who receives the address (the creator,
by name, in a `<bdi>`), what for (their news), that the visitor can leave at any time, and that Linkyo sends the
confirmation e-mail on the creator's behalf. Below it is a link to the page's own privacy section (`#fan-privacy`,
`FanPrivacy`, drawn into `CreatorLegal` just above the imprint). That section and the consent are server-drawn; the
form's answers are handed to the island as text, so `creator.fans` is left out of the creator pages' messages
(`client-messages.ts`) and only a page with a real form carries those words.

The editor gives the block three things:
- a title;
- a short promise (`description`, at most 200 characters);
- the button's own words (`button`, a new optional field of at most 30 characters, `packages/blocks/src/schema.ts`).

### 2. The server decides everything; no enumeration

`POST /api/fans/subscribe` (`app/api/fans/subscribe/route.ts`, the logic in `features/fans/server/subscribe.ts`) does
these steps in order:
1. It refuses a cross-site post (`Sec-Fetch-Site: cross-site`; 403).
2. It counts the route limits (ADR 0090, in-memory HMAC per instance; loopback never counted), all from
   `FAN_ROUTE_LIMITS`:
   - 10 an hour per client address hash;
   - 60 an hour per page;
   - 5 an hour per e-mail address.
3. It reads at most 2 KB of body (`FAN_MAX_BODY`).
4. It answers:
   - `sample` for a sample (`sample=1`, which carries no address at all; since the merge with ADR 0130 no form of ours
     posts it any more, see section 6);
   - `sent` for a filled-in trap, storing nothing;
   - `invalid` for an address that cannot be one (`cleanFanEmail`: trimmed, lower case, 6 to 254 characters, one `@`,
     a dotted domain with a top-level label, no spaces or control characters).
5. It reads the page as visitors see it (`loadPublicPage`) and calls `fan_subscribe` as the service role.

The database answers `mail`, `wait`, `listed`, `full`, `busy` or `unknown`. The visitor sees `sent` for `mail`, `wait`
and `listed` alike, so nobody can test whether an address is on a list. Only `mail` sends an e-mail: a new address, or
one still pending whose last e-mail is older than 10 minutes (`FAN_RESEND_MINUTES`).

Every answer is one of `SIGN_UP_STATES` (`sent`, `sample`, `invalid`, `full`, `busy`, `limited`, `unavailable`,
`failed`). A form post gets a `303` to the result page and the island gets JSON; a limited answer carries
`Retry-After`.

### 3. Double opt-in with hashed, expiring links

`fanTokens()` (`features/fans/tokens.ts`) makes two tokens:
- the confirmation token: 32 random bytes, base64url;
- the unsubscribe token: derived from the confirmation token one way (sha256 with a fixed label).

The page behind the confirmation link can show the unsubscribe link too, but an unsubscribe link reveals nothing that
confirms. The database keeps only the sha256 of each, so a copy of the table opens no link. A new sign-up of the same
address makes new links, and the old ones stop working.

The confirmation link works for 7 days (`FAN_CONFIRM_DAYS`, `confirm_until`). Opening it changes nothing: a mail
scanner that follows links confirms nobody. The page `/<locale>/fans/confirm?t=…` shows a button that posts to
`/api/fans/confirm`, which leads back to the page, which then says "confirmed" and names the creator. The unsubscribe
link works the same way (`/<locale>/fans/unsubscribe`, `POST /api/fans/unsubscribe`):
- it needs no sign-in;
- it never depends on the switch;
- it deletes the address at once (the row keeps only "someone left" for 30 days, `FAN_UNSUBSCRIBED_DAYS`).

Both buttons go through one handler, `linkButton` (`features/fans/server/link-button.ts`): a cross-site post gets a
403; otherwise the answer is always a 303 back to the button's page, never an empty body. Too many tries from one client
address (30 an hour, `FAN_ROUTE_LIMITS.links`, ADR 0090) do nothing, and lead back to the page in the form's language
with `wait=<minutes>` (whole minutes until the window ends, 1 to 60). The page keeps its button and adds a
`role="status"` note above it ("Von hier kamen gerade zu viele Versuche. Bitte versuch es in 12 Minuten noch
einmal.", `fans.wait`). The page reads `wait` only as such a number (`pageWait`) and only where the button still
applies (pending, still listed).

The e-mail (`features/email/templates/fan-confirm.ts`, tag `fan-confirm`):
- goes through the existing sender (`deliver`, ADR 0073) in the page's language, de, en or ar with `dir="rtl"`;
- is "from" Linkyo with the display name "<creator> über Linkyo" / "<creator> via Linkyo" (`fromName`, cleaned by
  `senderName`: no control characters, quotes or angle brackets, at most 64);
- says who is responsible for the list (`email.fans.behalf`), carries the confirm button, and carries the unsubscribe
  link;
- loads no remote pictures.

`EMAIL_TRANSPORT=capture` writes the whole message, with `fromName`, to `EMAIL_CAPTURE_DIR`.

### 4. The table: rows only the server writes

`fan_subscribers` holds one row per account and address while it has one (a unique index on
`(profile_id, email) where email is not null`). Columns:
- `email` (lower case; null once unsubscribed);
- `status`: `pending`, `confirmed` or `unsubscribed`;
- `source_block` and `locale`;
- `consent_version` and `consent_hash`: the sha256 of version, language and the sentence exactly as shown with the
  creator's name, so the creator can prove what was agreed to without a copy per row;
- `consented_at`, `confirmed_at` and `unsubscribed_at`;
- the two link hashes, `confirm_until` and `mailed_at`.

Check constraints keep the states consistent (an address exactly until unsubscribed, a time for each state, a pending
row always has a link).

RLS is on:
- owners select their **confirmed** rows through a column grant (never a hash, the expiry or the mail bookkeeping) and
  delete any of their rows;
- `anon` and `authenticated` have nothing else.

The functions are `security definer` with `search_path = ''`:
- `fan_subscribe`:
  - only for a page `public_page()` returns (not paused) that shows this block and has a complete legal notice;
  - under a per-account advisory lock;
  - the cap of 10,000 pending and confirmed rows per account (`FAN_LIST_CAP`, every plan);
  - 100 new rows per page and hour (`FAN_PAGE_HOURLY`, counted in rows, so every server instance shares it);
- `fan_link`, `fan_confirm`, `fan_unsubscribe` and `fan_page_name`, all service role only;
- `my_fan_counts()` for the owner;
- `admin_fan_counts(customer)` for the team with `customers.view`: numbers only, never an address;
- `fans_sweep()` (pg_cron `linkyo-fans-sweep`, `23 3 * * *`), which deletes pending rows after `confirm_until` and
  unsubscribed rows after 30 days.

Every number but the 30 days is an argument the server passes in from `features/fans/limits.ts`. The 30 days are
mirrored, and `limits.test.ts` reads the newest migration that defines `fans_sweep` and `my_fan_counts`.

The page name `fans` is reserved (`RESERVED_USERNAMES` and `reserved_usernames`), because `/<locale>/fans/*` is a
first-level route.

### 5. The dashboard's Fans screen

`/app/fans` is a route of its own (`app/[locale]/app/(shell)/fans/page.tsx`, `features/app/fans/fans-screen.tsx`), so
the dashboard's first load carries none of it. `ROUTES` gives it `parent: "origin"` and `section: "page"`. The way in:
- Stats (`FansLink` on every state of the screen);
- the sign-up block's form ("Open fan list");
- ⌘K ("Fan list", with search words).

The screen holds:
- the numbers (confirmed, waiting, left in the last 30 days, of the cap);
- the double opt-in explained in two sentences;
- the confirmed list: address, date and source block, newest first, 50 at a time with "Show more";
- deleting one entry, behind a dialog, with a toast;
- the CSV export;
- an empty state.

The CSV (`fansCsv` in `features/fans/list.ts`; the screen adds a UTF-8 BOM) quotes every cell. A cell starting with
`=`, `+`, `-`, `@`, a tab or a carriage return gets a leading `'`, and quotes are doubled. It holds every confirmed
row, up to the cap.
`GET /api/fans` reads as the creator (RLS) and `DELETE /api/fans` deletes one row by id as the creator.

The Add sheet, the palette and the editor ask `GET /api/fans/status` once per visit (`useFanListAvailable`):
- they offer the sign-up block only while the list is on;
- the editor's row badge says why a block is not on the page ("Not visible yet" while the list is off, "Needs legal
  notice" while the imprint is incomplete; `signUpsState`, mirroring `toPublicPage`).

### 6. The demo

The demo's forms are samples: the field has no `name`, and no request leaves the page, with or without JavaScript.
Until 25 December 2026 the sample without JavaScript posted `sample=1` and got a result page. Since the merge with
ADR 0130 (item 10) it is `method="dialog"`, so a browser does nothing with it and keeps what was typed; only a real form
posts. The route still answers `sample` before it reads anything else.
The demo's Fans screen shows six sample fans (`features/app/fans/sample.ts`, `example.com` addresses), labelled
"Beispieldaten", with a working CSV export and delete (in memory). No real address is ever stored in the demo.

### 7. Legal

- **Creator = controller, Linkyo = processor.** The AGB gain an annex, "Anlage: Auftragsverarbeitung für die
  Fan-Liste (Art. 28 DSGVO)" (`#avv`), in every build: the subject and duration, data, instructions, confidentiality,
  sub-processors (Supabase, Vercel, the EU mail provider), support, deletion and audits, marked `REVIEW.check` and
  `REVIEW.transfer` for the lawyer.
- **The creator page's privacy section** (`FanPrivacy`, `#fan-privacy`, de, en and ar) names the creator as
  responsible, lists what is stored (the address, the times of sign-up, e-mail and confirmation, the page's language,
  the consent's version and check value) and how to leave, and links to Linkyo's Datenschutz.
- **Linkyo's Datenschutz** gains the section "Fan-Listen auf Creator-Seiten" (`#fan-list`) and a retention line, only
  while the list is on (`LegalOptions.fans`, `legalOptions()` reads `fanListEnabled()` at build time; the live guard
  takes every switch's fullest form). `texts.test.ts` maps every column of the newest `create table
  public.fan_subscribers` to words in that section (`id`, `profile_id` and `status` are bookkeeping).
- **The account**: the data export includes `fanList` (every confirmed row: address, source, language, signed up,
  confirmed; `SupabaseAccountStore.fanList`). Deleting the account deletes the list (foreign key `on delete cascade`).
  The help article "Konto löschen" says both.
- **Never to the AI provider or analytics**: no AI path reads the table, the beacon counts nothing about the form, and
  the team sees counts only.

### 8. The switch: on only once e-mail goes out

`fanListEnabled()` (`features/fans/server/config.ts`) is true only with all three of:
- real accounts (Supabase);
- `LINKYO_FANS=on`, a server variable that is never `NEXT_PUBLIC_`;
- a transport that delivers: `tem`, or `capture` off Vercel (the tests' mailbox).

A sign-up is only complete once the visitor clicks the link we mail. Without a delivering transport the form would
promise an e-mail that never comes, so the form stays off the page. While the list is off:
- real pages leave sign-up blocks out, as before (`toPublicPage(…, { fans })`, which also requires a complete legal
  notice, because the consent must name the controller);
- the Add sheet does not offer the block;
- the editor marks existing blocks;
- the subscribe route answers `unavailable` (409 as JSON, the result page for a form).

Confirming and unsubscribing still work, so a fan can always leave. `turbo.json` lists `LINKYO_FANS` as a build
variable, because the Datenschutz is static. `playwright.config.ts` starts `next start` with `LINKYO_FANS=on` unless
the run sets it.

### 9. Pricing: the fan list is on every plan

Collecting confirmed addresses (up to 10,000 per account) and exporting them is on every plan, so the website and the
plan screen say so, following the switch the way tour dates do (ADR 0104):
- **`/preise` and the home page's comparison** (`pricingPlans` in `features/marketing/pricing.ts`): a Free line
  `pricing.free.lines.fans` ("Fan-Liste mit Double-Opt-in: bis zu 10.000 Adressen, Export als CSV"; the cap is
  `fanCap` in `pricingValues`, from `FAN_LIST_CAP`). Its `when` is "now" while `siteState().fans` (`fanListEnabled()`)
  is true and "planned" otherwise, the live demo included (its forms are samples, like its sample artists). Free's
  order (PLAN I-13) puts it right after tour dates, both coming from the page's blocks: templates, links, media,
  tourDates, fans, publishing, statistics, imprint.
- **Pro** keeps only what is really still planned for it: `pricing.pro.lines.broadcasts`, "E-Mails an deine Fan-Liste
  senden" (sending to the list from Linkyo), "planned". The old "E-Mail-Liste" line (`pricing.pro.lines.list`) is gone.
  The FAQ's paid answer (`real.faqFreePaid`) and the team console's Pro hint (`admin.subscriptions.proHint`) say the
  same.
- **The dashboard's plan screen** (`Settings › Plan`, `IncludesGroup`) lists only what is true today. Free's list
  gains "Fan-Liste: bis zu 10.000 bestätigte Adressen, Export als CSV" while real creator pages take sign-ups
  (`useFanListAvailable`, real accounts only). Pro's "Alles aus Kostenlos" holds it.

## Tests

- **Unit** (`features/fans/*.test.ts`, `features/fans/server/*.test.ts`, `app/api/fans/subscribe/route.test.ts`):
  - address validation (lengths, shapes, control characters);
  - the tokens (format, derivation, hashes);
  - the states and `backPath`;
  - the CSV (injection, quotes) and `parseCounts`;
  - the consent hash pinned per language (`consent.test.ts`: changing the sentence fails until `CONSENT_VERSION`
    moves);
  - the limits mirrored in SQL;
  - the switch;
  - every sign-up outcome, including no enumeration, the trap, a failed mail and rpc errors;
  - the route: 303 vs JSON, cross-site 403, sample never counted or stored, 409, 400 oversize, 429 with `Retry-After`
    per address and per e-mail, loopback not counted;
  - the link buttons (`link-button.test.ts`): back to the page in the row's language (the form's for an unknown link),
    cross-site 403, too many tries → the calm page with `wait` and nothing done (both routes, at
    `FAN_ROUTE_LIMITS.links`), loopback not counted, `waitMinutes` and `pageWait`.
- **Elsewhere:**
  - `fan-confirm.test.ts`: the e-mail's blocks, locales, escaping, no remote loads, no underline or shadow;
  - `email.test.ts`: the TEM sender's `from.name`;
  - `public-page.test.ts`: the block only with the switch and a complete legal notice, not when paused or scheduled
    out;
  - `schema-newsletter.test.ts`;
  - `supabase-store.test.ts`: the export's `fanList`;
  - `texts.test.ts` and `live-guard.test.ts`: the Datenschutz section, the retention, the AGB annex;
  - `add-search.test.ts`;
  - `pricing.test.ts` (the Free line in every switch state, "planned" in the demo, the order, Pro's broadcasts line,
    the cap from `limits.ts`, the FAQ), `site-state.test.ts` and `structured-data.test.ts`;
  - the poster golden markup, refreshed for exactly the 124 sample pages with a sign-up block.
- **pgTAP** `supabase/tests/fan_list.test.sql`:
  - RLS and column grants for owner, other user, anon and team;
  - every `fan_subscribe` outcome, including the cap, the hourly limit, a paused page, a hidden block and incomplete
    legal;
  - confirm, unsubscribe, the counts, the team's counts with and without `customers.view`;
  - the sweep, the cascade, the reserved name.

  `ai.test.sql` lists the new cron job and `public_pages.test.sql` counts 70 reserved names.
- **Playwright, demo** (`e2e/fans-app.spec.ts`, desktop and mobile):
  - without JavaScript on `/de/p/journalist` and `/ar/p/matbakh-reem`: the form sends nothing and keeps the address; the
    result page of a posted sample, no cookies, axe;
  - an unknown state and a foreign back path;
  - with JavaScript: no non-GET request;
  - the Fans screen in de and ar: the sample note, the CSV, delete with dialog and toast, axe light and dark, nothing
    sideways;
  - Stats → Fans, and the editor's fields.
- **Playwright, `@real`** (`e2e/fans-real.spec.ts`, desktop; `E2E_SUPABASE=1 E2E_MOCKS=1 EMAIL_TRANSPORT=capture
  EMAIL_CAPTURE_DIR`):
  - subscribe, read the captured e-mail, confirm, see the fan in the dashboard, export the CSV, unsubscribe through the
    e-mail's link;
  - the same flow without JavaScript;
  - no second e-mail for the same address, and the trap stores nothing;
  - an Arabic page, e-mail and confirmation page;
  - no form and a 409 without a complete legal notice.

  `public-page-app.spec.ts`'s Add-sheet case follows the switch.

## Budgets

Measured on the demo build with `check-route-budgets.mjs`, on top of ADR 0120/0121 (2026-12-12).

- **`/[locale]/app` first load:** 335,269 B of the 335,368 B line. The Fans screen is its own route, and
  `availability.ts`, `sign-up-state.ts`, `fans-link.tsx` and `sign-up-note.tsx` are imported only by the lazily loaded
  Add sheet, palette and block form and by the Stats, editor and plan routes. On the first load, about 60 B:
  - one `ROUTES` entry and its `RouteTitle` (`nav.fans`) in `routes.ts`;
  - the schema's optional `button` field;
  - the reserved name `"fans"` in `@linkyo/blocks/rules`.
- **Creator page code** (`/u/[username]`, `/[locale]/p/[slug]`, ≤ 35 KB): `/[locale]/p/[slug]` 34,329 B,
  `/u/[username]` 32,561 B. A first build with the whole submit path in `players.tsx` measured 34,766 B for `/p`, too
  close to the line for the next feature. So the island keeps only the field, the button and the answer's state:
  - the posting code (`fan-submit.ts`, about 0.4 KB) is a chunk of its own, imported on the field's first focus or on
    submit, and never by example pages, which post nothing;
  - the form's and the field's fixed attributes, the hidden fields, the line underneath and the answers (with their
    words) are drawn on the server (`islands.tsx`) and passed to the island as props;
  - the consent and the privacy section are server-drawn too (`islands.tsx` and `fan-privacy.tsx` are server modules).

## Rollback

Set `LINKYO_FANS` off (or unset) and redeploy. Pages drop the block, the dashboard stops offering it, and the routes
answer `unavailable`, while unsubscribe links keep working. To remove the data, run the migration header's rollback:
unschedule `linkyo-fans-sweep`, drop the seven functions and the table. The code reads a missing function or table as
"not available" (`PGRST202`, `42883`, `42P01`, `PGRST205`). The reserved name and the schema field can stay.

## Open points

- **Sending domain (the gate).** Production needs `EMAIL_TRANSPORT=tem` with a verified sending domain (Scaleway TEM,
  ADR 0010).
  Until then `LINKYO_FANS` stays unset on Vercel.
- **Lawyer review** of the AGB annex, the Datenschutz section, the creator page's notice and the consent sentence
  (all marked `REVIEW`). A wording change moves `CONSENT_VERSION` and the pinned hashes.
- **Pricing words: closed (2026-12-11).** The lead decided the list is on every plan: Free line following the switch,
  Pro narrowed to sending e-mails to the list (decision 9).
- **Follow-ups**, out of scope here:
  - broadcasts (sending to the list from Linkyo);
  - "notify me" for a release or a show;
  - tags and segments;
  - sync to Mailchimp or Brevo;
  - `List-Unsubscribe` and `List-Unsubscribe-Post` headers once the list sends more than the confirmation;
  - a team console line with `admin_fan_counts` (the function exists, no UI yet);
  - the welcome flow offering the sign-up block to real accounts (it still asks only in the demo, `starterFields`);
