# D3 — website and sign-up funnel: build contract

Replaces `3-d3-home-pricing.md` and `4-d3-funnel-pages.md`. Base: `link-prod` at `72282de0` **with all of D2 applied** (trial copy
of `1-d2-kit.md` and `2-d2-theme-motion.md`). Paths without a prefix are under `apps/web/src/`, `e2e/` is `apps/web/e2e/`.
`dspec/` is `/tmp/claude-0/s/479666850261/scratchpad/dspec/`.

Beside this file: `code/d3/` (one command per package), `D3-WORDS.md` (all final words in de, en, ar),
`try/d3-final/repo`, branch `d3` (everything put together, one commit per package).

## 1. Goal, and what ships

A website whose first screens say what Linkyo is, whose prices tell the truth, and a funnel in which every button leads on.

| Ships now, no answer needed | Waits for the owner (section 6) |
|---|---|
| `/en/features`, `/ar/help` … with permanent redirects; `/sicherheit` out of the search engines | the well-known people in the hero, the search and the gallery |
| "Diese Adresse ist frei." while typing; the button works with an empty field; no password on the public sign-in | the form directly under the sentence on phones |
| one Free card with what exists today, `/preise`, five questions | the shorter home page (≤ 8 screens) |
| own-language example strip, one start line, language and light/dark in footer and menu | the people search in the header |
| what is planned, listed once (`/funktionen#geplant`); help with the same answers | a visible "E-Mail" label |
| booking section and contact form, both invisible on production until their switch is on | |

## 2. What the check of the two drafts changed

Everything below was run or measured, not argued.

| Found | Consequence |
|---|---|
| Four of the five funnel patches **do not apply after D2** (`git apply --check`); `split-sections.mjs` wrote lucide imports and a second section title that D2 already has | All rebuilt on D2's result. Tried in several orders: the same tree each time |
| **Dead end on the live site, in neither draft:** "Kostenlos registrieren" with an empty field answers with the rules for addresses | An empty field goes to `/signup`; an address was never needed there (ADR 0039) |
| **The contact row for `production-shape.spec.ts` would turn CI red.** In the forced run it passes, and `check-production-shape-forced.mjs` fails on every row that passes | It stands in one test with the plan count, which does fail there |
| **H1 at 800 on phones breaks ADR 0038.** At 360 px "Alles, was du erschaffst." needs 323 px and has 320: three lines instead of two (live site) | Not built |
| `/preise` said "Nicht enthalten" for AI drafts in Free. Once Pro is sold every account has one (`FREE_DRAFTS = 1`) | The cell says "1 Entwurf, einmalig" then |
| The home answer about data led to `/sicherheit`, which shows "[vom Anwalt zu prüfen]" to every reader | It leads to the help article instead |
| The booking section was estimated at 700 px on a phone; built it was 1,110 | Its picture shows from 1024 px; now 697 px |
| "Sehen meine Besucher ein Banner?" was made vague to avoid the word cookie | Today's clear question stays; the short promise in the hero says "Ohne Tracker" instead |
| `features/app/settings/review-texts.test.ts` reads `sections.tsx` as text; neither draft named it | Moved along with the file |
| Both drafts edit `stub-app`, `production-shape` and `site-pages-app` specs, `seo.ts`, and say different things about `/preise` in en/ar and the link to `/#faq` | One order of packages; `/pricing` exists from the first day; help loses the link |

## 3. Packages, order, ownership

```
D2 merged  →  slugs  →  accounts ∥ ground  →  prices  →  bookings ∥ frame ∥ gallery ∥ help  →  contact  →  closing
```

One command each: `REPO=<checkout> /tmp/claude-0/s/479666850261/scratchpad/dspec/code/d3/package.sh <name>`. It applies code and
words, stages the code and commits nothing. One package is one commit and one merge. **Work side by side only where `∥` stands: there no file is shared** (checked).

| Package | Builds | Owns while it runs |
|---|---|---|
| **slugs** (alone) | item 10, `/sicherheit` | `i18n/pathnames.ts`, `proxy.ts`, `next.config.ts`, `lib/seo.ts`, `help/href.ts`, the link lines of header, footer and site pages, 12 specs |
| **accounts** | item 5 | `app/api/username/*`, `app/api/auth/code/route.ts`, `features/account/*`, `claim-form.tsx`, `pages/review.ts`, `address-screen.tsx`, `welcome-screen.tsx`, e2e `app`, `supabase`, `app-sync-app`, `stub-app`, `claim-stub-app` |
| **ground** | items 3 and 7 | `sections.tsx` (goes) and the six files it becomes, `section-header.tsx`, `promises*.ts`, `hero.tsx`, `features.tsx`, `band.tsx`, `home.tsx`, `footer.tsx`, `client-messages.ts`, e2e `home` and the four new files its tests move to |
| **prices** (alone) | item 4 | `pricing.ts`, `pricing-summary.tsx`, `faq.tsx`, `structured-data.ts`, `pages/pricing-page.tsx`, `app/[locale]/{page,preise/*}`, `seo.ts`, `pathnames.ts`, `rules.ts`, one migration, `lighthouserc.json`, e2e `pricing*`, `checkout-app`, `stub-app`, `routes`, `site-pages-app` |
| **bookings** | item 3, planned list | `bookings-section.tsx`, `home.tsx`, `pages/features-page.tsx`, e2e `production-shape`, `bookings-site-real-app` |
| **frame** | item 6 | `header.tsx`, `mobile-menu.tsx`, `footer.tsx`, `locale-switch.tsx`, `legal-page.tsx` (its frame, no text), e2e `site-frame`, `header-alignment` |
| **gallery** | item 8 | `examples.ts`, its test, `strip.tsx` |
| **help** | item 9 | `features/help/*`, `pages/help-page.tsx`, e2e `site-pages-app` |
| **contact** | item 9 | `features/contact/*`, `app/api/contact/*`, `app/[locale]/kontakt/*`, `pages/contact-page.tsx`, e-mail template, `limits.test.ts`, `client-messages.ts`, `ci.yml`, e2e `contact-real-app`, `production-shape` |
| **closing** (builder of ground) | records | section 7, last paragraph |

- The table names the main files. The exact list of a package is `grep '^diff' code/d3/patches/*-<name>.patch`; for slugs also the two codemods.
- **bookings follows prices the same day.** Between the two the planned lines stand nowhere, and `/preise` links to an anchor that does not exist yet.
- **contact may be left for later** without touching the rest: its form cannot open before the lawyer's text is in.
- **Message files are never edited by hand.** `apply-words.mjs <messages dir> <part>` writes one part (`accounts`, `trust`, `prices`,
  `gallery`, `frame`, `bookings`, `help`, `contact`) and changes nothing the second time. After a merge conflict: take the other side, run your part again.
- **When the code has moved on**, a patch applies whole or not at all: `git apply --reject`, then the `.rej` files by hand. The
  codemods stop before writing. If `sections.tsx` changed, `split-sections.mjs` cuts it anew.

### What a builder does after the command

The code is written, type-checked and linted, and its unit tests pass. What it has **not** seen is a Next build, a browser test and a person's
eye. So: build, run the specs named in section 5, correct them where the first run shows an error, look at the pictures (SA-2), read the budgets, commit.

Not in the patches, by hand: the budget line for the HTML of `/preise` (prices, `scripts/check-route-budgets.mjs`, 60,000 B like the
home page), and the ADRs, skills and docs (closing).

## 4. The decisions, with reasons

### Addresses (slugs)

- The folder keeps the German word; the address is the visitor's: `/features`, `/help`, `/contact`, `/about`, `/security` and, with
  prices, `/pricing` for en and ar. **One table**, `i18n/pathnames.ts`, feeds proxy, redirects, sitemap and links.
- Not in `routing.ts` as the programme says: every browser file that reads `routing`, the dashboard's shell included, would carry the table.
- Old words answer 308 with query and anchor kept, from `next.config.ts`; next-intl's own redirect is a 307, which moves no ranking. Pages stay prerendered.
- **From now on every link to one of these pages is `sitePath(locale, "/hilfe")`.** `pathnames.test.ts` fails on a raw one.
- `/sicherheit`: `noindex, follow` and not in the sitemap while the lawyer's marks are visible; still public and linked. Afterwards empty `UNDER_REVIEW` in `lib/seo.ts`.

### Accounts

- `GET /api/username?name=` answers `ok`, `usernameTaken`, `reservedUsername`, `invalidUsername`; 404 in the demo, 429 past 60 in 10 minutes, 502
  when the database is silent. The store's own check said "ok" when the database failed, and needs supabase-js, which the home page does not load.
- "Unknown" (demo, offline, 429, 502) shows nothing and holds nobody up. Prepared pages read as taken, like any other. The answer reserves nothing: `/api/auth/code` and the trigger decide.
- `/api/auth/code` no longer says "taken" when the database did not answer.
- The password button shows only at `/login?next=/admin…`, where the team gate sends people. No conflict: ADR 0035 decided "no passwords"; the route stays for the team and the iPhone app.
- The terms sentence is a draft for the lawyer. It shows no mark on the page, but a `LAUNCH=1` build counts it.

### Home page (ground, bookings, gallery)

- **One container:** from 1280 px every section and the footer of the home page start on the hero's line. Measured on the built parts: 40 px at 1440, 200 px at 1920, in all three languages. Other pages stay at 1120 px.
- **Three promises**, one wording, one order (free, privacy, data), one glyph each: price tag, shield, server. The gift means "invite" and leaves.
- The hero's words settle in without fading, as the deck does (ADR 0085). Today a slow phone shows the header over an empty screen first.
- **Booking section** after the playground, only with `siteState().bookings`; else nothing of it is in the page. Its sentence and two points are `/funktionen`'s own words. The button opens an example's real flow, which books nothing.
- The strip leads with six pages in the visitor's language. All pictures exist.

### Prices

- Payments off (production): **one** Free card with the five lines that exist there, one quiet line for what comes later with its prices, one link to `/preise`. No badge, no planned lines. Payments on: three cards, two of them for sale.
- `/preise`: Free card; a real table Free / Pro; the page service; the questions about paying (`#fragen`). Two plan columns of 64 px on a phone, so nothing scrolls sideways at 320.
- "Kommt mit dem Start" becomes "Kommt später": nobody outside knows that Linkyo has not "started".
- JSON-LD: home has Organization, WebSite, SoftwareApplication and the five questions; `/preise` has Organization, the same SoftwareApplication, and the billing questions. No question on both. Bookings in neither.
- `preise` is a creator address today: one name in `rules.ts` and `20261226100000_reserved_preise.sql` (adds only; waits with the owner's others; the site works without it).
- **No conflict with ADR 0084 §4:** the one pricing model stays; the comparison moves to a page of its own. ADR 0132 records it.

### Frame, help, contact

- "Preise" leads to `/preise` everywhere; `/#pricing` keeps working. Footer: language and light/dark/Automatic. Phone menu: light/dark/Automatic as icons (three words do not fit 320 px); measured 91 × 44 px each at 320.
- The legal text starts on the logo's line, so `KNOWN` in `header-alignment.spec.ts` is empty.
- **Help shows the same messages** as the home page and `/preise`, never copies. New articles `kosten` and `app`, both hidden in the iPhone app (no price there, ADR 0087).
- **The contact form opens only when** e-mail really goes out (`tem`) **and** the privacy policy has a section starting with "Kontakt". One e-mail to Linkyo, nothing stored, no reply to the typed address, hidden field, 5 and 3 an hour.

## 5. Tests and gates

**Every package:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, a production build, `node scripts/check-route-budgets.mjs`, then its specs on `desktop` and `mobile`.

| Package | Specs, besides `a11y.spec.ts` for its pages |
|---|---|
| slugs | `localized-slugs-app` (new), `site-pages-app`, `home`, `icons-rtl-app`, `security-headers-app`, `app-mode-app`, `visibility-app`, `header-alignment` |
| accounts | `app`; **by hand, no CI job builds it:** `claim-stub-app` (new) and `stub-app` with the stub build (head of `stub-app.spec.ts`); `@real`: `supabase`, `app-sync-app` |
| ground | `home`, `pricing`, `pricing-app`, `site-frame`, `site-frame-app`, `site-pages-app`, `home-speed-app`, `portfolio-landing-app`, `field-contrast-app` |
| prices | `pricing`, `pricing-app`, `site-pages-app`; `stub-app`; `@real` with payments: `checkout-app`; `flock /tmp/linkyo-db.lock -c 'pnpm db:reset && pnpm db:test'` |
| bookings | production shape and the forced check (below); `@real` with and without the flag: `bookings-site-real-app` |
| frame | `site-frame`, `site-frame-app`, `header-alignment`, `theme-app`, `touch-targets`, `legal-a11y` |
| gallery / help | `home`, `templates` / `site-pages-app`, `app-mode-app` |
| contact | production shape and the forced check; `@real` with `EMAIL_TRANSPORT=capture`: `contact-real-app` (the CI step is in the patch) |

```bash
node scripts/build-production-shape.mjs && E2E_PRODUCTION_SHAPE=1 npx playwright test --project production-shape
node scripts/check-production-shape-forced.mjs        # every row but the build check must fail
```

**Numbers that must hold**

| What | Limit | Known today |
|---|---|---|
| `/de` HTML, gzip | 60,000 B | 57,554 B live; prices should lower it, not measured. The same limit for `/preise` |
| `/[locale]/app` first load | 339,228 B | 338,531 B; D2 takes about 2 KB out; slugs, accounts and help each add a few bytes. Take bytes out, never raise the limit |
| `/signup` first load | 346,800 B | 342,672 B |
| `/u/[username]` page code | 32,100 B | 32,095 B: **5 B free**. Nothing in D3 is meant to touch it |
| words "Cookie" / "Kreditkarte" in the home page, questions closed | 2 / 1 | 7 / 5 on a German phone |
| Lighthouse phone, `/de` and `/de/preise` | 0.9 speed, 1.0 accessibility | now an error, no longer a warning; `/de/templates` stays a warning until D4 |
| axe on changed screens, sideways scroll at 320 | 0 | 0 on the 84 drawings of section 9 |

**On the preview, then on production** (GET only):

```bash
B=https://link-web-one.vercel.app
curl -sI "$B/en/funktionen?utm_source=a%26b" | grep -iE '^(HTTP|location)'     # 308, /en/features?utm_source=a%26b
curl -sI "$B/en/preise" | grep -iE '^(HTTP|location)'                          # 308, /en/pricing
for u in $(curl -s "$B/sitemap.xml" | grep -oP '(?<=<loc>)[^<]+'); do echo "$(curl -s -o /dev/null -w '%{http_code}' "$u") $u"; done | grep -v '^200'
curl -s "$B/sitemap.xml" | grep -c 'sicherheit\|security'                      # 0
curl -s "$B/api/username?name=admin"                                           # {"status":"reservedUsername"}
curl -s "$B/de" | grep -c 'id="bookings"'; curl -s "$B/de/kontakt" | grep -c 'data-contact-form'   # 0 and 0
```

**Going back:** each package is one merge and can be reverted, slugs last. Browsers remember a 308: after a revert of slugs the
new words must stay as redirects to the old ones, or returning visitors reach a 404.

## 6. Questions for the owner

Nothing above depends on an answer. Each yes is a commit and an ADR of its own; 1 and 2 change the same file, so one builder does both, 2 first.

**0. To check, not to decide: do sign-in codes reach a stranger's mailbox today?** Every button of this phase ends at that code.
`docs/SUPABASE_SETUP.md` step 4 calls the mail server "blocked" and says the default one reaches only the project's team. If that is
still so, a better home page sends more people into a dead end, and O.3 comes before D3. One sign-up with a private address answers it.

**1. May the well-known people leave the hero, the people search and the gallery?** (ADR 0043, 0045)
*Why:* advertising with real names and pictures without consent (KUG § 22; the ADR records the advice), and the first thing a new creator misreads. *Meanwhile:* they stay. *Recommended:* yes.
Then: six invented people per language in `STACK` (de `lou-ferreira, moritz-albrecht, noel-amadi, trattoria-lucia, fenja-roth, ronja-feldkamp`;
en `juno-kade, coach-yara, theo-baptiste, mara-vale, novaplays, tobin-achterberg`; ar `layal-mansour, adam-nour, matbakh-reem, salma-rahhal, yazan-khoury, karim-almansour`),
18 tall captures (`capture-example-shots.mjs`, new `tall:<slug>`), words `after-people`; `PEOPLE_LOOKS` leaves search and gallery with its
category and counts; `/p/<name>` stays reachable, noindex, unlinked. Elijah Buchan only with his written consent on file. Test: no name of `stars-data.ts` in `/`, `/templates`, `/portfolio`, `/signup`, `/api/people/*`.

**2. May the sign-up form stand directly under the sentence on phones and tablets, the pages below it?** (ADR 0049)
*Why:* no phone shows an action in its first screen today. Capping the pages, as the programme proposes, does not cure it: tried on the live page the form
still ended at 863 px (of 844) and 747 px (of 667). Under the sentence it ends at 432 px on 360 to 390 px wide phones, at 465 on 320 × 568. *Meanwhile:* order and header stay. *Recommended:* yes.
Then: move `#hero-cta` before the deck in `hero.tsx`, in the document too; laptops do not change, and the header's waiting button stays as the owner decided. `home.spec.ts` "on phones a visitor first learns…" gets the new order and the five sizes; read `home-speed-app` again.

**3. May "Alles, was du brauchst", the portfolio band and the three promise cards leave the home page?** (ADR 0051, 0031, 0075 §8)
*Why:* about 3,700 px of a phone page, told better on `/funktionen` and `/portfolio`. *Meanwhile:* all three stay, and the page is about 11 screens long. *Recommended:* yes: 6.9 screens (measured with the design laid over the live page), about 7.7 with the booking section (added up); the programme's 8 cannot be reached otherwise.
Then: they leave `home.tsx`; the short promises show under the form at every width, words `after-short`; `/funktionen` first takes over the link preview and the story picture. Specs: `home` (sharing, step 4), `try-phone`, `home-speed-app`, `portfolio-landing-app`. Test: ≤ 8 screens at 390 × 844.

**4. May the people search leave the header?** (ADR 0047, 0048)
*Why:* it finds example pages, not creators, which nobody can know; the gallery searches the same pages. *Meanwhile:* it stays. *Recommended:* yes.
Then: `<PeopleSearch />`, `features/search/people-*`, `app/api/people` and their words and tests leave; `search.ts` stays (help uses `fold`).

**5. A visible "E-Mail" label on sign-up and sign-in?** (ADR 0039 chose the hidden one)
*Why:* the placeholder vanishes with the first letter. *Meanwhile:* hidden. *Recommended:* yes; remove `hideLabel` and the placeholder in the two forms.

**For the list the owner has already** (nothing to decide here): *O.2, the lawyer:* the terms sentence; a "Kontakt" section for the privacy
policy with a period for deleting messages. A first draft: *"Schreibst du uns, verarbeiten wir deine E-Mail-Adresse, deinen Namen, wenn du ihn
angibst, und deine Nachricht, um dir zu antworten (Art. 6 Abs. 1 lit. b DSGVO, sonst lit. f). Auf der Website speichern wir sie nicht; sie erreicht uns als E-Mail. Wir löschen sie [Frist], wenn keine gesetzliche Pflicht zur Aufbewahrung besteht."*
*O.3:* the address on the product domain is one line, `features/legal/company.ts`. *Migrations:* `reserved_preise`.

## 7. The words, and the records

All final words: `D3-WORDS.md`. Sentences this check wrote or changed:

| Where | de | en | ar |
|---|---|---|---|
| hero, short | Ohne Tracker | No trackers | بلا أدوات تتبّع |
| home, "Ich habe schon eine Link-Seite. Fange ich von vorn an?" | Nein. Füg beim Einrichten die Adresse deiner bisherigen Seite ein. Von Beacons, bio.link, lnk.bio und Carrd übernehmen wir deine Profile und Links, wenn die Seite das Auslesen erlaubt. Linktree erlaubt es nicht: Dort kopierst du deine Links und fügst sie auf einmal ein. | No. While setting up, paste the address of your current page. From Beacons, bio.link, lnk.bio and Carrd we take over your profiles and links if the page allows reading it. Linktree doesn’t allow it: copy your links there and paste them all at once. | لا. الصق عنوان صفحتك الحالية أثناء الإعداد. ننقل حساباتك وروابطك من Beacons وbio.link وlnk.bio وCarrd إن كانت الصفحة تسمح بقراءتها. أما Linktree فلا يسمح بذلك: انسخ روابطك منه والصقها دفعة واحدة. |
| `/preise`, table | 1 Entwurf, einmalig | 1 draft, once | مسودة واحدة لمرة واحدة |
| `/preise`, page service | Einmalig bezahlt, ohne Abo. Dafür brauchst du ein kostenloses Konto: Dort landet die fertige Seite. | Paid once, no subscription. You need a free account for it: that is where the finished page lands. | تدفع مرة واحدة بلا اشتراك. وتحتاج إلى حساب مجاني، ففيه تجد صفحتك الجاهزة. |
| statistics tile | Die Zählung speichert nichts auf den Geräten deiner Besucher | Counting stores nothing on your visitors’ devices | لا يحفظ العدّ شيئًا على أجهزة زوارك |

The hero's sentence ("Musik, Videos, Termine und Shop …") stays: ADR 0038 decided it word for word. One draft wanted "Shows" for "Termine".

**Closing commit:** ADR **0129** localized slugs (amends 0084, note in 0087: the iPhone app must allow the new help and contact
addresses), **0130** address check (row in 0090; notes in 0035 and 0039), **0131** contact form (row in 0090; only with that package),
**0132** prices, promises and the home page's one line (amends 0084 §4, 0050, 0085). Check that the numbers are still free: the code comments
name 0129 to 0131. Then the README index, the migration in `docs/SUPABASE_SETUP.md`, the skills `linkyo-example-page` (strip per
language), `linkyo-payments` (`/preise`), `linkyo-qa-release` (new specs), and measured numbers in each "Verified".

## 8. Dropped, and why

- **Done already:** language in the phone menu, gallery search, category "Terminbuchung", booking line by `siteState()`, one section title (D2 brings it), new captures for the strip, "AGB" as the one name (only the sign-up sentence differed).
- **"So geht's in 3 Schritten":** the owner refused numbered steps (ADR 0051, first sentence). Not asked again.
- **H1 at 800, the capped deck, the header button from the start:** section 2 and question 2.
- **"Production is a demo":** it has real accounts, so it can say "frei". Only builds without keys stay silent.
- **The second availability check on submit; `pathnames` in `routing.ts`; `prices` and `tarife` as reserved names:** no use, or a cost without one.
- **Left for others:** "Pro kommt mit dem Start" in the dashboard's settings and the welcome title that names Linktree first (D5); "Analytics" beside "Statistik" in the older page texts; `© 2026` typed into the footer; the sentence about processors "in der EU" in the legal text (O.2).

## 9. What was checked, and what was not

**Run on the trial copy (D2 plus all nine packages):**
- After each package: 263 to 291 tests of the website parts, and types of the changed files, 0 errors. So no merge leaves the code broken. After the last small edits the touched tests and all types ran again.
- On the whole: 181 test files with 2,585 passing tests; `features/app` and `app` (1,630 pass; the one failure is the text test of section 2, fixed); `packages/blocks` (635).
- ESLint with the project's rules on the changed files, types of the 24 changed browser specs: clean.
- `/preise` and the lower half of the home page as static pages with the real stylesheet: three languages, 320 to 1920 px, payments
  off and on, dark at 390. 84 drawings: axe 0, no sideways scroll, no cut words, one start line. Pictures of some in `try/d3-final/pictures/`;
  `code/d3/reference/render-pages.test.tsx` and `shoot-pages.cjs` make them again.

**On the live site:** the empty button, 404 for `/de/preise` and `/en/features`, `/sicherheit` indexed, the H1 at six widths. Lengths and form positions are the first draft's measurements.

**Not run:** no Next build, no Playwright spec, no complete lint, type check or test run, no byte count after the change, no Lighthouse, no real phone or screen reader, and no check whether codes arrive.
The new upper home page was never drawn as a whole. D2 was the draft of its authors: if its final contract differs, some patches may need a hand.

**Risks:** the browser specs are new or rewritten; expect corrections, first in `claim-stub-app` (nothing may move) and `app-sync-app`.
`/app` and `/u/[username]` have almost no bytes free. Rate limits count per server instance. English and Arabic addresses may lose search
ranking for some weeks. Adding a "Kontakt" section to the policy opens the form wherever `tem` is set, and the unit test that says the section is missing must go with it.
