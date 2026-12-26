# 0124 — One creator page in several languages

**Status.** Accepted (2026-12-12). The migration `20261212150000_page_languages.sql` is local only (migration item 27,
go-live step 8l in `docs/SUPABASE_SETUP.md`). The AI suggestion stays off wherever the AI builder is off.

It builds on:
- [0008](0008-public-page-rendering.md): the creator page budgets;
- [0062](0062-black-and-grey-dashboard.md): the dashboard's palette;
- [0065](0065-ai-page-builder.md): the AI's limits, quota and provider;
- [0067](0067-going-live.md): ISR on `/u`, with blocks filtered twice;
- [0081](0081-cookie-free-analytics.md): nothing is kept on the visitor's device;
- [0095](0095-media-kit.md): the media kit;
- [0098](0098-manual-publishing.md): the published copy;
- [0121](0121-hide-credit.md): the newest `public_page()`;
- [0125](0125-custom-domains.md): a page on its creator's own domain (decision 2).

## Context

A page has one language (`profile.locale`): its texts and the chrome around them, such as the footer, the dates and
the buttons. Many of our creators speak to two audiences: a German artist touring abroad, an Arabic-speaking coach in
Germany, a studio with international clients. Until now such a creator had two options, and neither was good:
- keep two accounts, with two addresses and two sets of numbers;
- write every line twice on one page.

Linkyo already speaks de, en and ar. What was missing:
- a page that holds its texts in those languages;
- an address for each language;
- a way to pick the visitor's language without a cookie and without a script.

Creator pages must stay as they are: no cookie, no web storage, nothing loaded from a third party, and at most 35 KB of
page code. `/app`'s first load has almost no room left.

## Decisions

### 1. The data: translations inside the page document

- **Where:** `profile.translations` in the page document, keyed by language (`de`, `en`, `ar`). Each language holds:
  - `profile`: the profile's texts, by key;
  - `blocks`: block id → text key → text;
  - `ai: true` once an AI suggestion was taken (AI Act Art. 50).
- **The module:** `@linkyo/blocks/translations` (`packages/blocks/src/translations.ts`) is a subpath with no Zod. It is
  never exported from the package's index.
- **No table, no column.** Translations are content, like `mediaKit` (ADR 0095). They:
  - save with the page;
  - are published with it, because manual publishing copies the whole document (ADR 0098);
  - are kept in its versions (ADR 0120);
  - are exported and deleted with the account.

  Nothing new is stored about a person.
- **Keyed by the text, not the field.** A translation's key is the fingerprint of the original text (`textKey`, FNV-1a
  in base 36), inside its scope (the profile, or one block). Two things follow:
  - sorting a block's shows never moves a translated city onto another show;
  - a changed original falls back to itself instead of showing an outdated translation. The dashboard then shows the
    field as empty again.
- **What may be translated** (`TRANSLATABLE`, `TRANSLATABLE_PROFILE`): titles, subtitles, descriptions, bios, a show's
  name and city, a project's story, a booking block's title and similar texts. Each comes with its field's own maximum.
- **What stays in the main language:** the name, addresses, prices, dates, pictures, platforms, codes, the names
  of people, works and brands, and the services a page offers for booking (ADR 0110: the account's data, not the page's).
- **Fallback:** a text without a translation shows in the main language.
- **Tolerant reading** (`readTranslations`): a bad entry drops alone, then a bad language, then a bad map. A bad map
  never drops the profile.
- **Caps** (`TRANSLATION_LIMITS`), per language:
  - 2,000 characters per text;
  - 24 profile entries;
  - 200 blocks;
  - 250 entries per block;
  - 1,000 entries in total.
- **The schema** gains one line, `translations: z.custom<Translations>().optional()`. It is a type only, so it adds no
  code to whoever loads the schema. Every reader goes through `translationsOf`.
- **Byte-for-byte:** a page without translations is stored, published and served exactly as before.
  `withoutLanguage` on the last language removes the key.
- **The shown page** (`shownPage(page, language)`):
  - the page with each translated text in place;
  - `profile.locale` set to the language, so the chrome, the `<html lang dir>` and the dates follow;
  - `translations` removed.

  The main language is shown when the language is not one of the page's. A language counts as one of the page's
  (`pageLanguages`) once it has at least one text. Until then the dashboard lists it as "not visible yet".

### 2. Addresses and the visitor's language: no cookie, no script

Each language has its own address: `linkyo.app/<lang>/<username>`, and the same in front of a project or the media kit.
`/de/<route>` never means a creator: every first-level route of the site is a reserved name or too short to be a
username (`reserved.test.ts`).

**The proxy** (`proxy.ts`, about 10 lines in `ownHost`, inside the `supabaseEnabled` block) turns the public address
into an internal key in `[username]`:
- `/en/mila…` → `/u/mila~en…`. This is a fixed language: the same answer for everyone, no `Vary`.
- `/mila…` → `/u/mila~~en-de…`. This is the visitor's first two of de, en and ar from `Accept-Language`, in order:
  - by `q`, then by the order sent;
  - regions fold into their language;
  - `q=0` refuses a language.

  Two are enough: a page has at most three languages and always its main one.
- `/mila…` with no `Accept-Language` → `/u/mila`, as before.
- The proxy marks the plain address `Vary: RSC, Next-Router-State-Tree, Next-Router-Prefetch,
  Next-Router-Segment-Prefetch, Accept-Language` (`CREATOR_VARY`: Next.js's own list first, so nothing of it goes
  missing where the proxy's headers win). The proxy cannot know whether the page has a second language, so every
  plain address says so. A page in one language answers the same either way.
- **Where the header arrives:** Next.js 16 sets its own `Vary` on every App Router page it renders
  (`res.setHeader('Vary', …)` in its app-page runtime), so under `next start` the visitor never sees the proxy's
  value. On Vercel the proxy's headers are merged into the answer at the edge; whether `Accept-Language` arrives there
  is a go-live check (`docs/SUPABASE_SETUP.md`, step 8l). The cache itself never depends on it (below).
- The application's PDFs (`/mila/cv`) are unchanged and have no language address of their own.
- **An address nobody has** (26 December 2026, with the merge): with real accounts one word under a language could be a
  name, so a mistyped address of the site (`/ar/preise-neu`) now reaches `/u` as well. The creator pages' 404 therefore
  speaks the language the address names (`missingLanguage`), says so in its title, and next to "Eigene Seite erstellen"
  it has the way to the home page. Its server HTML carries `lang`, `dir` and the sentences: the page throws inside a
  `Suspense` boundary, as `[locale]/[...rest]` does. The fallback (`missing-words.tsx`) has no client component, because
  one named in the page's file comes with every creator page (195 B gzip, over the ratchet of ADR 0137); it keeps the
  room of the logo and the buttons free, and a plain way home stands there without scripts.

The pure helpers are in `lib/creator-language.ts`.

**On a creator's own domain** ([ADR 0125](0125-custom-domains.md)): only while host routing is switched on. Switched
off, the proxy answers every host as linkyo.app, language addresses included (`proxy.test.ts` compares them). On
`www.mila-musik.de` (and on `mila.linkyo.app` with subdomains on), `domainRoute` in `features/custom-domains/routing.ts`
reads a language first, and the proxy then makes the same internal keys as on linkyo.app (`creatorTarget`):
- `/en` and `/en/<part>` (a project, the media kit) → `/u/mila~en…`: the same answer for everyone, no `Vary`.
- `/` and `/<part>` → `/u/mila~~en-de…` from Accept-Language, with `CREATOR_VARY`, exactly as `linkyo.app/mila…`. Both
  hosts share each key's cached copy.
- The page's own links stay relative, because one cached copy serves both hosts: `/en/mila/hafenlicht` and the
  switcher's `/en/mila`. On the host they 308 to `/en/hafenlicht` and `/en`, as `/mila…` already 308s to `/…`. Capital
  letters and the media kit's other words are handled as on linkyo.app.
- A language the page does not offer: the route's relative redirect to `/mila` (one cached answer for both hosts),
  which the host 308s to `/`. That is two hops, on the host only.
- `/<lang>/fans/sent` is matched before the language rule and still 307s to the site. Other fan pages, another
  creator's links and three parts after a language are a bare 404.
- The PDFs have no language address there either: `/en/cv` is a 404.
- One word after a language is the creator's own namespace in that language, as one word is without it: `/de/app` is
  their project `app` in German or their 404, never a route of ours. ADR 0125's tests had `/de/app`, `/de/login` and
  `/de/preise` as bare 404s; they now expect that rewrite.
- Without Pro the host forwards (307) to the same language on linkyo.app: `/en/hafenlicht` →
  `linkyo.app/en/mila/hafenlicht` (`linkyoPath`).
- **No project at a language's address.** `de`, `en` and `ar` join `RESERVED_PROJECT_SLUGS`: the schema refuses them,
  the editor's `slugProblem` says why, and `slugFor` gives a project called "AR" the fallback word. On the host the
  language is read first anyway, so a project stored there earlier could never hide the page in that language. On
  linkyo.app, `/mila/en` stops being a project address. Before release, run ADR 0089's read-only query with
  `'de', 'en', 'ar'` in place of its six words, against both `sites.page` and `site_releases.page`. For each row, the
  owner renames the project; its old address cannot forward.
- **Canonical, hreflang and `og:url`** use the origin the page's canonical uses (`canonicalLanguageUrl` in
  `features/custom-domains/page-address.ts`): the creator's domain while `public_domain()` names it
  (`https://www.mila-musik.de/en`), else linkyo.app (`https://linkyo.app/en/mila`). `x-default` is the plain address
  on that origin (`https://www.mila-musik.de`). This holds for both hosts, so `linkyo.app/en/mila` names the domain
  as canonical while it is active.
- The report form's address stays on linkyo.app, in the language shown (`reportAddress`), like the footer's other
  links to Linkyo's site. The link card prints the plain address of the domain (`shownPageAddress`).

**The cache cannot be poisoned.** The proxy rewrites before any cache is read, and each key is its own ISR entry, so
one visitor's choice never reaches another visitor.
There are at most 13 keys per name (`creatorKeys`: the plain one, 3 fixed, and 9 rankings). `revalidateCreatorPages` and
`/api/maintenance/refresh-pages` drop every one of them.

**The route** (`loadCreatorView` in `features/creator/page-language.ts`, server only):
- It reads the page once per request and key, and picks the language:
  - the fixed one, if the page offers it;
  - for the plain address, the visitor's first that the page has, else the main language.
- A fixed language the page does not offer redirects to the plain address. This covers a page in one language and
  `/ar/mila` on a de + en page.
- `/u/[username]`'s layout sets `<html lang dir>` from the language shown.
- The not-found pages of a project and of the media kit lead back to the address that was asked for
  (`creatorKeyPath` in `lib/creator-key.ts`, with no imports, read in their islands): `/en/mila` from a language's
  address, `/mila` from the plain one, never the internal key.

**Search engines and link cards:**
- each language's address is its own canonical;
- `hreflang` names every language, with the plain address as `x-default`;
- `og:locale` is the language shown, with `og:locale:alternate` for the others;
- each language has its own link card (`/u/mila~en/opengraph-image`), so a shared English address shows English texts;
- the page, a project and the media kit name their card under the card key in their metadata (`cardKey`;
  `projectCardImage` for a project), never under a visitor's ranking, so the plain address does not get nine card
  addresses;
- the main language keeps its card at the plain key, as before;
- a page in one language keeps its one address and no alternates.

**The switcher** is part of the footer (`CreatorFooter`, server HTML, no island):
- a `<nav>` named "Sprache" / "Language" / "اللغة" (`creator.languages.label`, never sent to a client);
- one link per language, each in its own name and language (`lang`, `hreflang`, `dir`);
- the shown language has `aria-current="page"` and bold type;
- a project page's links lead to the same project.

It shows only on a page with a second language. The links are plain links: there is no cookie, and nothing is
remembered. The address is the choice.

**Elsewhere:**
- **Statistics:** the beacon counts a visit from one language to another of the same page as a step, not as a
  referrer.
- **Fan sign-ups** answer in the form's language. The confirmation e-mail is in the language the visitor saw.

### 3. The dashboard: Sprachen (`/app/languages`)

- **A route of its own:** `app/[locale]/app/(shell)/languages/page.tsx` and `features/app/languages/*`. It is pushed
  over the tab it was opened from (`ROUTES`: `parent: "origin"`, `section: "page"`, and grown).
- **The ways in:**
  - Settings › "Weitere Sprachen", with the count;
  - ⌘K (`go-languages`).

  Nothing of the screen is on `/app`'s first load.
- **The list:**
  - the main language, with its address, marked "Hauptsprache";
  - each added language with "12 von 18 übersetzt", or "noch nicht sichtbar" while it has no text, and a remove
    button;
  - an "<Sprache> hinzufügen" row for each language not added yet.
- **Adding:** one undo step, a toast with Undo, and focus moves to the editor's heading.
- **Removing:** behind a `ConfirmDialog` that says how many texts go. Then a toast with Undo, and focus moves back to
  the list's heading.
- **Nothing to translate yet** (a new page without a bio or a block, for example after skipping the welcome flow):
  - one empty state, "Noch nichts zu übersetzen", saying to add a bio or a block first, with a link to the editor
    ("Seite bearbeiten": body coloured, bold, with an icon, as dashboard links are);
  - no progress bar, no "0 von 0" and no AI panel;
  - a language can still be added: its row says "Noch keine Texte zum Übersetzen", and the focus lands on the empty
    state's heading.
- **The editor:** every translatable text, grouped by block, with the profile first. Each row has:
  - the field's word, numbered in lists;
  - the original in its language (`lang`, `dir="auto"`), with an sr-only "Original auf Deutsch";
  - the translation field, with its `lang` and `dir` set from the target language (`TranslationField`). The field
    commits on blur or Enter, or on unmount when changed, so **each field is one undo step**. A visit that changes
    nothing writes nothing.
- **The editor's header:**
  - a progress bar ("Übersetzt (Englisch)", "12 von 18");
  - the language's address in `<bdi dir="ltr">`, or a note while the language is not live yet;
  - a chooser when two languages are added.
- **The preview** shows the page in a language of the creator's choice (`Segmented`, with each language in its own
  name):
  - on wide screens, an aside;
  - on phones, a preview button with a dialog.

  It loads the renderer lazily, with the `creator` and `common` messages of every locale, and is inert.
- **Design:** console palette only (semantic classes). The screen is designed phone first, with 44 px targets, focus
  rings and `prefers-reduced-motion` (no animation of its own). It uses no underline and no shadow. Every word is in
  `app.languages.*` in de, en and ar, and Latin addresses sit in `<bdi>`.

### 4. A suggestion from the AI: it fills only the empty fields and never publishes

**The flow.** "Mit KI übersetzen" sends the empty fields of one language to `POST /api/ai/translate` (Node, at most
120 s):
- The server redacts e-mail addresses and phone numbers (`redactContacts`, now also collecting what it replaced).
- It gives the model the texts as `F1…Fn` with their maxima, and the two languages' names. The dashboard's keys never
  leave the server.
- It makes one call through the existing Claude client (`translateRequest`, effort `low`, structured output
  `translations-v1`, prompt `translate-v1`, 16,000 output tokens, 110 s).
- It reads the answer tolerantly and puts the contacts back in order. A suggestion is dropped if its placeholders do
  not match or it is over its maximum.

**What reaches the dashboard.** The answer is suggestions only. Nothing is stored:
- The screen shows each suggestion under its field, dashed and marked "Vorschlag".
- The owner takes one ("Übernehmen") or all of them, or discards them.
- Taking fills only fields that are still empty. It never overwrites what the creator typed, and it marks the language
  `ai: true`.
- The AI never publishes. A taken text is the owner's own edit: it is saved like any other edit and is live once the
  page is (immediately, or with the next "Veröffentlichen" under manual publishing).

**Quota.** One request counts as one AI draft (`FREE_DRAFTS` 1 for life, `PRO_DRAFTS_PER_MONTH` 5):
- it reserves and settles through `ai_reserve_run` / `ai_settle_run` (`route` `dashboard`, `draft` null, the token
  details), with no new SQL;
- it is counted only when at least one suggestion is usable; an empty answer is settled `failed` and not counted;
- a timeout books the worst cost, and a spend-limit error switches the AI off (`disable`), as the builder does.

**Privacy:**
- no photos;
- only the texts of the empty fields;
- contacts are redacted;
- the request names Anthropic (USA) on the screen and in the Datenschutz's AI section.

**Off when the AI is off.** Without real accounts, `AI_ENABLED=1` or `ANTHROPIC_API_KEY`, the route answers 404 and
the panel says the AI translation is off and the texts can be translated by hand. The same holds when the team
switches the AI off (`ai_settings`), and when the allowance is used up ("Du hast gerade keine KI-Entwürfe mehr").

**The demo** asks no AI and sends nothing. "Beispiel zeigen" fills the suggestions with the creator's own texts,
copied and marked "Beispiel: Es wurde keine KI gefragt", and does not mark the language `ai`.

**Marking.** A language with `ai: true` adds `<meta name="ai-generated" content="partial">` to its page, beside
`hasAiContent`.

### 5. SQL: `public_page()` hands out translations only for what it hands out

The migration `20261212150000_page_languages.sql`:
- adds `shown_translations(page jsonb)`, which is pure and internal. It keeps for each site language:
  - its `profile` texts;
  - its `ai` mark;
  - its `blocks` texts only for the ids of the blocks the page still holds after the block filters.

  A hidden or scheduled-out block, or one the team hid, keeps its translated title from visitors exactly as its own
  title. Anything else under `translations` is left out, and a page without the key is returned untouched.
- replaces `public_page()` with the body of `20261212100100_hide_credit.sql` copied whole, plus that one call. The
  signature, `security definer`, `search_path` and grant are unchanged.
- refuses to run without hide_credit's body.

The route mirrors it in TypeScript (`withShownTranslations` in `features/creator/public-page.ts`), which also drops the
texts of sign-up blocks that a page cannot show.

### 6. Examples and the demo

- The demo store keeps translations in the page document like every other edit, so the whole flow works in the demo.
- The example **Nela Voss** (`/de/p/nela-voss`) has English and Arabic (`features/previews/translated-examples.ts`):
  - the gallery's page gets its translations at build time;
  - `/en/p/nela-voss` and `/ar/p/nela-voss` show it in that language;
  - its footer has the switcher.
- The catalogue's "Use this template" copy stays clean: a template has no translations.
- Previews written apart per language (Elijah, the journalist) keep their own pages and no switcher.

### 7. Legal and pricing

- **Datenschutz** (`features/legal/texts.ts`):
  - The AI section names the translation suggestion: which texts, which languages, and that nothing is stored before
    the owner takes it.
  - A new paragraph says that a page with several languages is shown in the visitor's browser language
    (`Accept-Language`), that each language has its own address, and that the header is not stored.
- **Pricing:** all three languages are on every plan. The new Free line "Deine Seite auf Deutsch, Englisch und
  Arabisch zugleich" (`pricing.free.lines.languages`) is "now" in every build state, because the feature needs no key.
  The AI suggestion is part of the existing AI draft allowance, so no new paid line is added.
- **Help:** `help.articles.sprachen` explains "Weitere Sprachen", the visitor's choice, the own addresses without a
  cookie, and "Mit KI übersetzen" where the AI is on.

## Tests

**Unit:**
- `packages/blocks/test/translations.test.ts` (21 tests):
  - reading tolerantly, the caps, the keys;
  - progress, `pageLanguages`, `shownPage`;
  - adding and removing (byte-for-byte), `withTranslations` and pruning.
- `lib/creator-language.test.ts`: Accept-Language (q, order, regions, `q=0`, junk, length), the keys and their round
  trip, `shownLanguage`, `creatorTarget`, `localizedCreatorPath` (Next's files under a language are never a name),
  `creatorKeys` (13), and `creatorKeyPath` for every key.
- `proxy.test.ts`: the rewrites, `Vary` only on the plain address, the 308 to lower case under a language, the PDFs
  untouched. On a creator's domain:
  - `/<lang>…` with no `Vary`;
  - `/` and `/<part>` with the same keys and `Vary` as linkyo.app;
  - `/<lang>/<name>…` 308s, capital letters and kit words included;
  - a language the page does not offer ends at `/`;
  - the fan result in each language;
  - 404s;
  - forwarding without Pro;
  - a subdomain;
  - switched off, every language address answers as on linkyo.app.
- `features/custom-domains/routing.test.ts`: `domainRoute` under a language (rewrites, the page's own links, the PDFs,
  the fan result, no project at `/en`), `linkyoPath`.
- `features/creator/page-language.test.ts`: canonical, hreflang and `x-default` on the domain while it is active,
  otherwise on linkyo.app; one language keeps custom domains' own addresses; the report address stays on linkyo.app.
- `packages/blocks`: `de`, `en` and `ar` are reserved project addresses (`schema-portfolio.test.ts`,
  `project.test.ts`).
- **Elsewhere:** `beacon.test.ts`, `subscribe.test.ts`, `public-page.test.ts` and `public-page-anatomy.test.ts` (no
  `translations` leak), `revalidate.test.ts`, and `refresh-pages/route.test.ts`.
- **The AI:**
  - `features/ai/server/translate.test.ts`, against the in-process mock: no e-mail or phone in the request, ids only,
    refusals, busy, spend, an empty answer, the reader, restoring contacts, the request's bounds;
  - `app/api/ai/translate/route.test.ts`: 404 when off, 401, 400, the happy path with reserve and settle and no draft,
    the quota.
- **The dashboard:**
  - `features/app/languages/texts.test.tsx`: grouping, the field words in de, en and ar, a commit is one step and Undo
    restores the same object, an unchanged visit writes nothing, add and remove, `textsToAsk`, taking never overwrites,
    the sample, and the field's `lang`, `dir`, `aria-describedby` and `maxLength`;
  - `features/app/languages/no-texts.test.tsx`: with nothing to translate, de and ar: the empty state, its link to the
    editor, no progress, no number, no AI; a row never says "0 of 0";
  - `routes.test.ts`.
- **Examples:** `features/previews/translated-examples.test.ts` (every original exists and fits its maximum).
- **Pricing:** `pricing.test.ts` (the Free line in every state, its place, never sold).

**pgTAP** (`supabase/tests/page_languages.test.sql`):
- `shown_translations`: a page without the key is returned untouched;
- `public_page()`: hidden and team-hidden blocks lose their translations (back once the team's decision is lifted),
  translations that are not an object are left out, a page without translations answers exactly as before, and under
  manual publishing visitors get the published copy's translations;
- neither visitors nor owners can call the helper;
- the earlier `public_pages`, `media_kit`, `hide_credit` and `manual_publishing` tests still pass.

**Playwright, demo** (`e2e/languages-app.spec.ts`, desktop and mobile, screenshots into `LANG_SHOTS` when set):
- the screen in de and ar, starting from a fresh page with no text:
  - the empty state (no progress bar, no "0 von 0", no AI), adding a language there and undoing it;
  - its link to the editor, where the test adds a link block, then a bio in Settings › Profile;
  - then add English, the focus, progress (2 texts), a typed field, Undo and Redo, the address in `<bdi>`, the sample
    with "Alle übernehmen", the preview in each language, removing behind the dialog;
- no request to another origin and none to `/api/ai/translate`;
- axe;
- `/de/p/nela-voss`'s switcher (name, three links, `aria-current`, `lang`, `hreflang`, `dir`), the English and Arabic
  pages, no cookies, axe;
- `/de/p/lenz` has no switcher.

**Playwright, `@real`** (`e2e/languages-real.spec.ts`, desktop; `E2E_SUPABASE=1 E2E_MOCKS=1 AI_ENABLED=1`):
- Accept-Language picks English, German, or the main language for an unknown language;
- no `Set-Cookie` on the plain address, with two different visitors interleaved twice (the cache never mixes them;
  `Vary` cannot be read under `next start`, see decision 2);
- a language's address: no `Vary` on Accept-Language, its canonical, hreflang and `x-default`;
- `/ar/<name>` leads to the plain address;
- the switcher with axe and no cookies;
- a page in one language has no switcher and no alternates;
- the AI: one call to the mock (`translate-en`), the suggestion with the e-mail put back, nothing stored before
  "Alle übernehmen", then stored, and one counted `ai_runs` row with `translate-v1` and `translations-v1`, with the
  language marked `ai`;
- `e2e/public-page-app.spec.ts` (desktop and mobile; the browser sends `Accept-Language: en-US`): a project's card is
  named under the page's plain key, and the not-found page's way back is the plain address;
- on an active custom domain (`e2e/domains-real.spec.ts`, test 4, with the Vercel stand-in):
  - `/en` in English, with canonical, hreflang, `x-default` and `og:url` on the domain;
  - `/` in English for `Accept-Language: en` and in German for German;
  - the footer's `/en/<name>` 308s to `/en`;
  - `/ar` on a de + en page ends at `/`;
  - the fan result still goes to the site.

## Budgets

Measured with `scripts/check-route-budgets.mjs` on the demo build of this change on top of ADR 0125, 0126 and the
link-details fix (gzip):

- `/[locale]/app` first load: 335,308 B, against 335,291 B before (+17 B), under the 335,368 B ceiling;
- creator page code, under ADR 0008's 35 KB: `/u/[username]` 32,560 B, `/[locale]/p/[slug]` 34,333 B;
- `/[locale]/app/languages` (a route of its own): 445,148 B in total.

**What `/app`'s first load gained:**
- one `ROUTES` entry, its `RouteTitle` (`nav.languages`) and a `GROWN_PATHS` entry in `routes.ts`;
- the schema's `translations: z.custom<Translations>().optional()` (a type-only import).

Everything else is in the Sprachen route, the lazy palette or the Settings route. The `app.languages.*` words reach
`/app` pages as messages (the dashboard gets every namespace): about 4.3 KB (de), 3.9 KB (en) and 6.1 KB (ar) of RSC
payload. They are not JavaScript.

**Creator pages:** the switcher, `@linkyo/blocks/translations`, the host rules and the addresses run on the server and
in the proxy only, and `creator.languages` is kept out of the islands' messages (`client-messages.ts`).

## Rollback

1. Roll back the route code. The proxy then sends `/en/<name>` to the site's 404 again, and `/u` shows the main
   language.
2. Create `public_page()` again as `20261212100100_hide_credit.sql` has it.
3. `drop function public.shown_translations(jsonb);`.

Stored translations stay in the page documents and harm nothing. A later re-deploy shows them again.

## Open points

- **`Vary` on Vercel:** whether the proxy's `Accept-Language` reaches visitors there is checked at go-live (decision 2).
  Under `next start` it does not, because Next.js replaces the header.
- **WCAG 3.1.2** (language of parts): a text that falls back to the main language sits inside a page marked with the
  shown language, without its own `lang`. The renderer would need to know which texts fell back.
- **Not translatable yet:**
  - alt texts;
  - the media kit's own texts (the chrome follows);
  - PDFs (main language only).
- **Lost on the way:** duplicating a block, or `replace` (taking an AI draft, a team proposal, an import), drops the
  translations of the blocks it replaces.
- **Changing the main language** while a translation into the new main language exists leaves a stale entry. It is
  neither shown nor counted, and comes back if the main language is changed back. A cleanup on change is open.
- **The cache:** up to 13 ISR entries per page instead of one.
- **Reserved names:** the usernames `icon`, `apple-icon` and `opengraph-image*` get no language addresses.
- **Plain addresses elsewhere:** the fan e-mail and the QR code use the plain address. It picks the language again,
  which is right for most visitors.
- **Two previews:** the editor's own preview (`/app/editor`) shows the main language only. Only the Sprachen screen's
  preview switches.
- **Suggestions are lost** when switching languages before taking them. They are not stored, by design.
- **Settling:** if `ai_settle_run` fails after a good answer, the suggestions are still shown. The run stays
  `running` until `ai_cleanup` (every 5 minutes) fails it as stale after 10 minutes, so it is not counted.
- **The team's moderation view** shows the main language only.
- **Marking AI translations:** an AI-suggested language is marked per page (`ai-generated` meta), not per text.
