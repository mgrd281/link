# 0137 — What a page loads first

**Status.** Accepted (2026-12-23), for the package `base` of phase H1 of [the programme](../PROGRAMME.md). It adds to
[0008](0008-public-page-rendering.md) (page code and its budgets) and to the ratchets of [0110](0110-appointments.md) §24. The later
packages of H1 add their parts here (below).

**Context.** The example page (`/[locale]/p/[slug]`) stood 54 B under its hard limit of 35,000 B of page code. The page itself
needed what it had; but three things that no visitor asked for travelled with almost every page:

- next-intl formats messages in the browser with a whole parser and formatter for ICU messages (10 KB gzip). Linkyo's catalogue
  uses four of its forms.
- The generated tokens were one file, so the helper that joins class names (`cn` reads the token names) brought every creator design.
- One name taken from `@linkyo/blocks` brought all of the package, its schemas and Zod with them: `package.json` did not say that
  its modules do nothing on their own. And `import { z } from "zod"` is one object that holds all of Zod, its messages in fifty
  languages too.

**Decision.**

1. **Linkyo's own message formatter in the browser** (`src/i18n/format-message-browser.ts`, 1.1 KB gzip). `next.config.ts` puts it
   in the place of `use-intl/format-message` for browser code only (Turbopack's `resolveAlias` with the condition `browser`); the
   server, the e-mails and the tests keep next-intl's. It reads text, `{name}`, `<tag>…</tag>`, `{n, plural, …}` with `=0` and `#`,
   and `{x, select, …}`, nested. It refuses the rest with an error, which next-intl treats as ever: reported, and the key stands in
   the text's place.
   - `format-message-browser.test.ts` reads **every message of the three languages** through both, with every kind of value a page
     hands over (numbers from 0 to a million, 1.5, texts with markup signs, Arabic names, dates, elements, missing values), and
     expects the same text: 20,988 messages, 123,570 runs. A message one of the two cannot read fails there by its key.
   - In `next dev` a value that was forgotten is reported, as next-intl does.
2. **Rules without the schemas** (`packages/blocks`). The lists and limits the schemas are built from stand in `rules.ts`,
   `hasAiContent` and `isBlockActive` in `project.ts`; `schema.ts` and `ai-plan.ts` are the only files that load Zod.
   `"sideEffects": false` tells the build that a name brings only the file that declares it. `test/without-zod.test.ts` holds it.
3. **`import * as z from "zod"`**, never `import { z }`: a page that does need Zod gets what it calls, and the English messages.
   A default import, `{ z }` from `zod/v4`, `export … from "zod"` and `import("zod")` bring the whole object just the same.
   `src/lib/zod-import.test.ts` refuses all of them, but for a list of the last files that still take it whole: three screens of
   the team, the demo's account store (it asks for Zod later, and in the demo only) and the server's part of one customer's page.
   The list only shrinks.
4. **The tokens in two files**: `tokens.ts` and `creator-tokens.ts`. The package exports the same names. `TEMPLATE_IDS` and
   `isTemplate` stand in `creator/templates.ts` (`@linkyo/tokens/creator/templates`), without the colour engine. The budget check
   of the Laufbahn page and the booking steps ("no design tokens") knows both files. The package's own lint, type check and tests
   wait for its build (`packages/tokens/turbo.json`): git does not keep the generated files, and Turborepo's rule for all
   packages builds only the ones a package depends on, not the package itself.
5. **The example page has no ratchet of its own.** Its page code grows with the pages the team prepares there (Chili Massage's), so
   the ratchet of 33,900 B failed for work that was wanted, and was over by 1 KB for days. The 35 KB of every creator page are its limit
   (`PAGE_CODE_RATCHETS` keeps the public page).
6. **One question for the tests of the next packages:** `firstLoad(page)` (`src/lib/client-closure.ts`) names every file and library a
   page's first load reaches, with the imports that lead there. `isEmail` (Zod's own e-mail pattern, without Zod) and
   `latinDigits` are ready for the forms.

**Measured** (demo build with failure reports, gzip, `node scripts/check-route-budgets.mjs --json`; before: `03772c17`):

| | before | after | |
|---|---|---|---|
| page code `/[locale]/p/[slug]` | 34,946 B | 26,121 B | −8,825 B |
| page code `/u/[username]` | 32,070 B | 23,261 B | −8,809 B |
| page code `/u/[username]/[project]` | 24,342 B | 15,533 B | −8,809 B |
| page code `/u/[username]/media-kit` | 29,097 B | 20,274 B | −8,823 B |
| page code `/[locale]/p/[slug]/termin` | 21,139 B | 12,315 B | −8,824 B |
| first load `/de` | 261,987 B | 249,118 B | −12,869 B |
| first load `/templates` | 328,880 B | 315,972 B | −12,908 B |
| first load `/preise` | 212,706 B | 200,811 B | −11,895 B |
| first load `/signup` | 340,211 B | 281,165 B | −59,046 B |
| first load `/login` | 309,030 B | 245,921 B | −63,109 B |
| first load `/melden` | 306,008 B | 243,192 B | −62,816 B |
| first load `/widerruf` | 314,393 B | 251,892 B | −62,501 B |
| first load `/kuendigen` | 296,442 B | 233,562 B | −62,880 B |
| first load `/app` | 335,143 B | 325,989 B | −9,154 B |
| first load `/app/editor` | 517,490 B | 457,233 B | −60,257 B |
| first load `/app/design` | 467,506 B | 406,946 B | −60,560 B |
| first load `/app/settings` | 480,089 B | 420,055 B | −60,034 B |
| first load `/app/media-kit` | 491,653 B | 430,911 B | −60,742 B |
| first load `/app/bookings` | 388,550 B | 379,388 B | −9,162 B |
| first load `/admin` | 400,696 B | 392,285 B | −8,411 B |
| first load `/admin/orders/[id]` | 587,317 B | 481,457 B | −105,860 B |
| first load `/admin/creators` | 474,768 B | 470,545 B | −4,223 B |

The largest cuts are where a page took one name from `@linkyo/blocks` and Zod came with it: `/app/invite` −105,083 B,
`/app/settings/visibility` −104,234 B, the team's order page −105,860 B. The three screens whose e-mail check still takes the whole of
Zod (`/admin/creators`, one creator, `/admin/team`) lost 3 to 4 KB only; a later package takes them off Zod. The Laufbahn example's
scripts went from 173.9 to 165.1 KB.

**The home page's first 5 s**, sign-up and login fetched ahead: 573,912 → 531,133 B on a laptop, which shows both links, and
556,014 → 505,103 B on a phone, which shows sign-up alone. The two share one script with Zod in it. So they must take Zod the same way:
as long as login still took the whole object, a laptop fetched the small Zod and the whole one, 586,806 B, over the 579,700 B of
`HOME_JS_5S` (`e2e/home-speed-app.spec.ts`). That limit stays for now; the package that stops fetching the two ahead lowers it.

**Dropped.** Compiling the messages at build time (next-intl's `experimental.messages.precompile`): it fails on the lists in our
catalogue and has no `t.raw`, and we use both. `zod/mini`: another way to write every schema, for less than what item 3 gives.

**Consequences.**

- A new message form means: format the value first, or teach the small formatter the form and its test the value.
- An update of next-intl can move `use-intl/format-message`. Then the build carries the old formatter again (the budgets
  notice) or the test does not find the file.
- A list or limit the browser needs goes into `rules.ts`, never into `schema.ts`.
- The ratchets of `/[locale]/app` and `/u/[username]` went down with this package; the editor's, the settings' and sign-up's follow
  when their packages have landed.

**Later packages of H1** add here: no Zod in the first load of any page, Linkyo's picture list out of the dashboard's first load,
links fetched when someone is about to follow them, sign-up without the account library, a style sheet for creator pages, clips for
phones.
