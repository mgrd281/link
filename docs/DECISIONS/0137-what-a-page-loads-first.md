# 0137 — What a page loads first

**Status.** Accepted (2026-12-23), built as phase H1 of [the programme](../PROGRAMME.md) by 2026-12-24. It adds to
[0008](0008-public-page-rendering.md) (page code and its budgets), [0085](0085-home-page-speed.md) (the home page),
[0134](0134-a-creator-page-loads-its-own-typefaces.md) (typefaces) and the ratchets of [0110](0110-appointments.md) §24. No
database change, no new route, nothing sent to anybody new.

**Context.** Before the phase the example page (`/[locale]/p/[slug]`) stood 54 B under its hard limit of page code, sign-up loaded
340 KB of script for one field, and a phone on the home page fetched 556 KB of script in its first five seconds. The pages
themselves needed what they had. But much that nobody had asked for travelled along: a parser for message forms Linkyo does not
use, every schema with Zod, the list of Linkyo's own pictures, the pages behind links nobody had pressed, the account library
before there was an account, the website's styles on creators' pages, and clips made for laptops on phones.

**Decision.** A page's first load holds what its first screen draws and does. The rest comes when somebody is about to need it.

### Code every page had

1. **Linkyo's own message formatter in the browser** (`src/i18n/format-message-browser.ts`, 1.1 KB gzip in place of 10).
   `next.config.ts` puts it in the place of `use-intl/format-message` for browser code only (Turbopack's `resolveAlias` with the
   condition `browser`); the server, the e-mails and the tests keep next-intl's. It reads text, `{name}`, `<tag>…</tag>`,
   `{n, plural, …}` with `=0` and `#`, and `{x, select, …}`, nested. It refuses the rest with an error, which next-intl treats as
   ever: reported, and the key stands in the text's place. `format-message-browser.test.ts` reads **every message of the three
   languages** through both, with every kind of value a page hands over, and expects the same text. In `next dev` a value that was
   forgotten is reported.
2. **Rules without the schemas** (`packages/blocks`). The lists and limits the schemas are built from stand in `rules.ts`,
   `hasAiContent` and `isBlockActive` in `project.ts`; `schema.ts` and `ai-plan.ts` are the only files that load Zod.
   `"sideEffects": false` tells the build that a name brings only the file that declares it (`test/without-zod.test.ts`).
3. **`import * as z from "zod"`**, never `import { z }`: that name is one object with all of Zod in it, its messages in fifty
   languages too. A default import, `{ z }` from `zod/v4`, `export … from "zod"` and `import("zod")` bring the whole object just
   the same. `src/lib/zod-import.test.ts` refuses all of them but one: the server's part of one customer's page.
4. **No first load carries Zod.** The checks a screen makes while somebody types are plain functions: `features/app/page-rules.ts`
   (the addresses of project pages, how many blocks and bytes a page holds, the sheets' error keys),
   `features/admin/page-checks.ts` (the team's forms), `isEmail` (`lib/is-email.ts`). The schemas stay where something is saved:
   on the server, and in the sheets that open later. Two unit tests walk every page's imports
   (`features/account/auth/first-load.test.ts`, `features/app/first-load.test.ts`, both with `firstLoad()` of
   `lib/client-closure.ts`), and the budget script looks for Zod in the first load of every route of the finished build.
5. **The tokens in two files**: `tokens.ts` and `creator-tokens.ts`, because `cn` reads the token names and brought every creator
   design with them. `TEMPLATE_IDS` and `isTemplate` stand in `creator/templates.ts`, without the colour engine. The package's own
   lint, type check and tests wait for its build (`packages/tokens/turbo.json`): git does not keep the generated files, and
   Turborepo's rule for all packages builds only the ones a package depends on, not the package itself.

### The dashboard and the team area

6. **Linkyo's list of pictures comes when a page shows one of them.** A starter's or an example's picture is named `sample:…`; the
   list that turns the name into a file is large. A screen of the dashboard asks for it with `useOwnerPicture` and
   `useOwnerPictureSrc` (`features/app/owner-picture.ts`): an owner's own upload stands at once, a `sample:` picture a moment
   later in the same frame. Eight screens that draw a whole page have the list in their first load, by name in the test.
7. **The team's screens take their frame from `features/app/plain-screen.tsx`** (`Screen`, `Panel`, `ColumnGroups`, `BackLink`).
   The one in `screen.tsx` is the dashboard's, with undo and the page's draft behind it.
8. **A large sheet is a file of its own, fetched ahead** (`features/app/sheet-file.ts`): the blocks' "Hinzufügen" and "Bearbeiten"
   with every field they have (`sheets.tsx`), the media kit's six, the profile sheet. The file is fetched in the first idle moment
   after the page has loaded, not with data saving on; the bookings' setup only when somebody asks for it. A press before the file
   is there waits for it. Another press, writing in a field, Escape and the key for the list of shortcuts give the late sheet up;
   a focus that only goes back to where it was does not. A file that does not come gives the toast the import has (`serverError`)
   and a failure report, and the next press asks again. The screen and what was typed stay.

   **The page in the phone beside a screen comes the same way** (`previewFile` in `features/app/preview.tsx`; the kit's too): the
   frame stands at once in its size and only its screen waits. A file that is refused leaves words and "Noch einmal" in the phone.
   A page that fails while it is drawn is caught there, too (`preview-boundary.tsx`), and the next change draws it again. Neither
   takes the screen with it, where words may stand that are not saved yet.
9. **The team area asks who it is once** (`readTeamFor` in `features/admin/live.ts`). The gate shows its own question's answer or
   the splash, never another account's and never an error page before that answer; a list that failed is asked for once more.
   **Every answer it waits for has 30 s** (`inTime`): the session, who somebody is, the list of members, and the customers on a
   database without the console's own reads. A line that went dead then says so, with "Neu laden", where the splash had stood for
   minutes. A list of members that does not come closes nothing: who somebody is was answered.
10. **Home holds a place for what comes late.** The bookings' part of Home has a file and a read of its own.
    `home/booking-places.ts` keeps on the device what stood there last time (key `linkyo.app.homeBookings.<account>`: the step,
    whether it is done, two heights and until when; no name, no booking). Home draws that place empty and fills it. Where the
    answer is another one, the cards glide to their new place (`home/steady.ts`); with reduced motion they fade in there. Cards
    that moved 0.13 to 0.30 (CLS) now move at most 0.028 in every state that was measured.

### Links, sign-up and login

11. **A page is fetched ahead when somebody is about to open it.** For a click nobody made the home page fetches nothing while its
    first screen stands. `IntentLink` (`features/marketing/intent-link.tsx`) fetches its page on hover, focus or the first touch:
    "Anmelden" and sign-up in the header and the menu, "Alle Vorlagen", the logo outside the home page, the ways between sign-up
    and login, sign-up on `/templates`, the whole footer, and so everything on `/kuendigen` and `/widerruf`, where the footer is
    on the screen from the start. The name field of the home page fetches sign-up on its first focus. **Some links further down
    the home page are plain ones, on purpose,** and Next fetches their pages when they come into view: the prices
    (`pricing-summary.tsx`), the questions (`faq.tsx`), the sections about bookings and portfolios (`bookings-section.tsx`,
    `portfolio/band.tsx`) and the way on from the playground. Whoever scrolled there is reading about just that. **The price, by
    decision:** on a line of 4 Mbit/s "Alle Vorlagen" opens after 1.2 to 1.4 s on a phone, where a page fetched for everybody had
    opened after 0.2 s. The logo gains from about 400 ms of resting on it; a finger gains nothing there.
12. **No account library without a session cookie.** `hasSessionCookie()` (`lib/supabase/session-cookie.ts`) says whether anybody
    can be signed in on this device. Without the cookie the account store is "signed out" at once and nothing is loaded
    (`account/deferred-store.ts`); the cookie is looked at again when the page comes back into view. Sign-up and login send their
    requests with `fetch` (`features/account/auth-requests.ts`) and fetch the library while the code is on its way.
    `accessToken()` (`lib/supabase/access-token.ts`) answers null without the cookie, and loads nothing either. **A build carries
    one of the two account stores:** `next.config.ts` puts `features/account/other-store.ts` in the place of the one it never
    makes, so a demo has nothing of the real one and the other way round. The two are imported by their full names, which the
    build looks for (`other-store.test.ts`).
13. **`?look=`, `?kind=` and `?template=` load their code only when the address has one of them** (`account/auth/start-from.ts`).
    "Deine Vorlage ist gewählt" stands there once the list has confirmed the look, not before: an old link may name one that is
    gone.
14. **A file that does not come takes nothing with it.** The little page beside the sign-up form stays away; the form stays.
    Digits corrected while a code is being checked are sent next, and without an answer the code stays in its field.

### Pictures and clips

15. **The wall of pages is one frame and two fillings** (`marketing/tilted-wall.tsx`). `/templates` fills it with the client's
    `Picture` (`PageWall`), sign-up and login with pictures the server draws (`AuthWall`, `PictureMarkup` in
    `marketing/picture-markup.tsx`: no code in the browser). None has a blurred preview: a card is a quiet fill until its picture
    is there. **The server draws a picture only when it loads lazily.** React leaves a preload for every other one in the page's
    data, and whoever fetches the page ahead downloads them.
16. **The deck of the home page asks for five of its nine pictures**, the front one and two to each side. The rest come once a
    pointer, a finger or the keyboard reaches the deck, the chosen page's first; with data saving on, only the chosen one. The
    try-out phone's code comes with the first scroll.
17. **Phones play a smaller clip.** A sample clip over 250,000 B has a second file, `<key>-phone.mp4`, of at most 250,000 B
    (`scripts/clips-phone.sh`; eleven of them, `PHONE_CLIPS` in `features/directions/shared/motion-source.ts`). It plays below
    `md`, or in a window at most `viewport.short` high, because a phone held sideways is wider than `md`. The choice is made once,
    before the first byte. A clip is asked for after the page has loaded and when its block is in view.

### Style sheets and typefaces

18. **A creator page has a style sheet of its own.** `app/creator.css` for `/u/…` and `app/b/[key]/booking.css` for the booking
    flow, both from the shared parts in `app/styles/`; `app/globals.css` for everything under a language, the examples
    `/<locale>/p/…` included: those still load the website's sheet, 30.6 KB in brotli. Older decisions that name a rule in
    `globals.css` mean one of the parts in `app/styles/`. The creator sheets say `source(none)` and name every folder they read
    with `@source`: Tailwind would otherwise write the classes of the whole app. `creator-sources.test.ts` names a folder or a
    class that is missing.
19. **The last error page brings no sheet and no typefaces** (`app/global-error.tsx`). Next asks for a sheet named there on
    *every* page. It puts on the sheets the failed page had asked for and shows its words at once; the full screen comes as a file
    of its own (`features/errors/global-error-screen.tsx`), and only a page that failed before it had asked for any sheet gets
    `globals.css`.
20. **Amiri in two files per weight.** The cut face (57,456 and 57,948 B) has the letters of Arabic, Persian, Urdu, Kurdish,
    Uyghur and Maghrebi writing with their signs; the whole one (108,560 and 99,968 B) stays behind it for any other character, so
    no letter falls to another typeface. `assets/fonts/amiri/subset.sh` cuts it out of the whole one and `fonts.test.ts` holds the
    size and the characters. A page whose name has a typeface of its own is told about that one before Plex.

### What the server keeps of a creator's page

21. **The three link cards under `/u` are kept like the page** (`revalidate = 60`): the page's, a project's and the media kit's.
    They were drawn anew for every messenger that asked. They carry the mark of their page (`features/creator/page-tag.ts`) and go
    with it. What goes out is still `public, max-age=0, must-revalidate`. An address without a page answers 404 with `return`,
    never by throwing, which Next would keep as an error. A card whose photo is only late answers 500 and is not kept: none goes
    out without the face it should have ([0095](0095-media-kit.md), skill `linkyo-share-images`).
22. **Whatever a visitor can see changes with the save.** The dashboard writes the page itself, so no server knew. Now the store
    tells it (`features/account/visitor-news.ts`): after three quiet seconds, at once for a switch, a hidden tab or a way to the
    public page. `revalidateCreatorPages` drops the page, its projects, the kit and all the cards, **and once more six seconds
    later** (`DRAWN`): a card that was being drawn during the change had read the page before it and is kept only after the first
    drop.

**Limits.** `scripts/check-route-budgets.mjs` holds them (0008 has the list): sign-up and login 200 KB of first load, the four
heavy screens of the dashboard 420 KB, the creator sheet 20 KB and the booking sheet 21 KB in brotli (and the creator sheet has to
be there: a page without it only looks light), no Zod in any first load, and what the team area's overview and lists weigh before
compression. Its ratchets stand 2 % over what was measured (page code: 100 B), never above the route's own limit. Sign-up is so
near its 200 KB that its ratchet is that limit. Set anew on the joined tree, all of them went down or stayed but one: `/templates`
from 320,600 to 321,100 B, where the build cuts the files it shares with other pages differently. Growth inside the 2 % (4 to 7
KB) passes: whoever adds to a route compares the numbers of `--json` before and after. The example page has no ratchet: its page
code grows with the pages the team prepares there (Chili Massage's), and a ratchet failed for days for work that was wanted. The
35 KB of every creator page are its limit. `e2e/home-speed-app.spec.ts` holds the home page's first five seconds the same way (the
programme asked for 300,000 B at most).

**Measured.** Bytes of the finished build, gzip at zlib's default level (1 KB = 1,000 bytes), demo build with
`NEXT_PUBLIC_ERROR_REPORTS=1`, the way `scripts/check-route-budgets.mjs --json` counts them; the build with real accounts differs
by at most 5,225 B on these routes, because each build carries its own account store. "Before" is `03772c17` of 23 December,
"formatter" the first package alone (items 1 to 3 and 5), "now" the whole phase on 24 December.

| | before | formatter | now |
|---|---|---|---|
| page code `/u/<name>` | 32,070 | 23,261 | 22,747 |
| page code `/u/<name>/<project>` | 24,342 | 15,533 | 14,930 |
| page code `/u/<name>/media-kit` | 29,097 | 20,274 | 19,745 |
| page code `/<locale>/p/<slug>` | 34,946 | 26,121 | 25,625 |
| page code `/<locale>/p/<slug>/termin` | 21,139 | 12,315 | 11,715 |
| first load `/de` | 261,987 | 249,118 | 249,444 |
| first load `/templates` | 328,880 | 315,972 | 314,711 |
| first load `/preise` | 212,706 | 200,811 | 200,516 |
| first load `/signup` | 340,211 | 281,165 | 197,702 |
| first load `/login` | 309,030 | 245,921 | 194,763 |
| first load `/melden` | 306,008 | 243,192 | 204,177 |
| first load `/widerruf` | 314,393 | 251,892 | 211,003 |
| first load `/kuendigen` | 296,442 | 233,562 | 193,286 |
| first load `/app` | 335,143 | 325,989 | 298,320 |
| first load `/app/editor` | 517,490 | 457,233 | 371,490 |
| first load `/app/design` | 467,506 | 406,946 | 339,234 |
| first load `/app/settings` | 480,089 | 420,055 | 322,430 |
| first load `/app/media-kit` | 491,653 | 430,911 | 342,209 |
| first load `/app/bookings` | 388,550 | 379,388 | 350,350 |
| first load `/admin` | 400,696 | 392,285 | 314,660 |
| first load `/admin/creators` | 474,768 | 470,545 | 286,076 |
| first load `/admin/orders/<id>` | 587,317 | 481,457 | 465,284 |
| script of `/de` in its first 5 s, laptop | 573,912 | 531,133 | 256,859 |
| script of `/de` in its first 5 s, phone | 556,014 | 505,103 | 256,859 |
| style sheets of `/u/<name>`, brotli | 37,960 | 37,960 | 19,618 |
| style sheets of the booking flow, brotli | 37,960 | 37,960 | 20,872 |

The parts, each measured on its package's own build on 24 December: the media kit's six sheets 285,853 → 208,140 B before
compression (90,081 → 59,629 B gzip); the style sheets of a creator page that failed 68,741 → 27,075 B gzip; the HTML of
`/de/templates` 65,229 → 63,271 B and of `/de/preise` 32,166 → 31,188 B gzip. In a browser on a line of 4 Mbit/s: a press on "Alle
Vorlagen" opens after 1.2 to 1.4 s on a phone (0.2 s before) and after 1.1 to 1.5 s on a laptop (0.4 to 0.5 s), the sixth picture
of the deck by finger after 526 ms (1,406 when it was not fetched alone), sign-up from the name field after 310 ms on a phone (944
without the fetch on focus).

### Lighthouse

On another machine, 24 December, nine runs each on the phone preset, the joined phase (`4adb2ca0`) and the live site (`e5622ce2`)
in turn; medians, the live site's in brackets:

| | score | largest picture, simulated | blocking time | loaded |
|---|---|---|---|---|
| `/de` | 85 (81) | 4,119 ms (3,787) | 150 ms (317) | 730 KB (1,191) |
| `/de/templates` | 77 (77) | 5,246 ms (5,166) | 185 ms (205) | 899 KB (1,068) |
| `/de/signup` | 98 (95) | 1,211 ms (1,213) | 155 ms (260) | 362 KB (610) |
| `/de/login` | 97 (96) | 1,209 ms (1,214) | 192 ms (226) | 358 KB (610) |
| `/de/p/ronja-feldkamp/hafenlicht` | 91 (91) | 3,395 ms (3,391) | 72 ms (89) | 786 KB (787) |

**The phase makes the pages lighter and quicker to answer. The largest picture does not come sooner.** What it waits for was
measured on the same machine the same day (`f669b8a9`, nine runs per cell in turns, over HTTPS with brotli; medians in seconds).
"Slow" is a browser on a line really held at 1.47 Mbit/s with 562 ms of delay, "middling" at 9 Mbit/s with 170 ms, both with a
processor four times slower; "simulated" is the number Lighthouse scores.

| | simulated | slow | middling |
|---|---|---|---|
| `/de` | 2.58 | 1.99 | 0.95 |
| `/de/templates` | 3.40 | 2.04 | 0.77 |
| `/de/p/ronja-feldkamp` | 2.43 | 2.11 | 0.88 |

On a line that is really slow the largest element stands there with the first paint. It waits for the document and the style sheet
and shares the line with the typeface and the picture, not for scripts and not for the entrance. The simulation charges it with
work that comes later: without any script it gives `/de` 1.53 s instead of 2.73, and `/de/templates` 1.23 s instead of 3.63
without the typeface's preload. Tried and not taken:

- scripts only after the page has loaded: a better score, and buttons that do nothing until then;
- no preload of the typeface: words change their width (0.016 of layout shift on `/templates`);
- the whole style sheet in the page, or the first screen's rules in the page and the sheet later: `/de` on the slow line 2.77 and
  4.68 s;
- a coarser first picture (0.1 s), no entrance (nothing), fewer pictures fetched ahead (too little to tell).

On creator pages the styles in the page would bring 1.25 s instead of 2.11 on the slow line, for 38 KB more on every visit and no
sheet kept between pages. Next's switch for it (`experimental.inlineCss`) is for the whole site, so it stays off.

**The rule for the limits in `lighthouserc.json`.** Five runs on a quiet machine with the job's own settings. A median of 0.92 or
more gives the limit 0.9 as an error; less gives, after the gallery's cards on `/templates` lost their blurred previews, the
median minus 0.04, rounded down to two digits, never under 0.8, and that number may only go up; under 0.84 the entry stays a
warning at 0.9.

The runs, on 24 December (`ca78e5f5`, another machine that did nothing else; phone, medians and their range): `/de` 88 (78 to 90),
`/de/templates` 77 (75 to 88), `/de/preise` 99, `/de/p/ronja-feldkamp` 92 and its project page 91, `/ar/p/elena-novak` 99,
`/de/p/taylor-swift` 84, `/de/p/jonas-brandt` 91, `/de/p/moritz-albrecht/termin` 98. With the desktop preset `/de` 99 and the
booking flow 100. Accessibility and best practices are 100 everywhere. So the entries are:

- `/de`: an error at 0.84, and a warning over 300 ms of blocking time. With the desktop preset an error at 0.9.
- `/de/templates`: **a warning at 0.9, as before.** Accessibility and best practices are errors at 1.0, there and in the desktop
  file.
- **This differs from the rule's order:** the gallery's cards kept their blurred previews, and nothing was measured without them.
  The late number is the simulation's, as the table above says: a browser on a really slow line draws the page's largest element
  with the first paint. Google's own test (PageSpeed Insights, phone) gave the live site of that day 100 for `/de/templates`, 97
  for `/de` and 99 for `/ar/p/elena-novak`; it was `73a03362`, without the last three packages of the phase.

`lhci` compares the best of its three runs, not the median.

**Dropped.**

- Compiling the messages at build time (next-intl's `experimental.messages.precompile`): it fails on the lists in our catalogue
  and has no `t.raw`, and we use both.
- `zod/mini`: another way to write every schema, and it still loads 15 to 28 KB for checks a page needs only when something is
  saved.
- `?look=`, `?kind=` and `?template=` read on the server: two static pages would be made anew for every visitor.
- New server routes for sign-up: they existed. The inviter's name is one plain request to the function the library asked before.
- A `marketing.css` of its own: inside one root layout two Tailwind sheets load after each other and overrule each other.
- `admin_bootstrap()`, one database function for all the team area asks at the start: the doubled questions were a fault of the
  browser code.
- The home page's pictures at quality 60: people look at exactly these pictures, and the first one would lose 29 KB. The Arabic
  word of the home page as a drawing: its letters load late already.
- Three reserves: the icons in two files (sign-up met its limit without it), the try-out section waking only when it comes near
  (the home page's blocking time is 150 ms, limit 300), and the gallery's cards on `/templates` without their blurred previews.

**Consequences.**

- A new message form means: format the value first, or teach the small formatter the form and its test the value.
- An update of next-intl can move `use-intl/format-message`. Then the build carries the old formatter again (the budgets notice)
  or the test does not find the file.
- A list or limit the browser needs goes into `rules.ts`, never into `schema.ts`; a check while somebody types into
  `page-rules.ts`.
- Code drawn on a creator page from a folder that is new there needs an `@source` line, and a class of the last error page must be
  in the creator sheet too. The unit test names both.
- A new link on a page of the website is an `IntentLink`, unless most people who see it press it (the plain links of item 11 were
  looked at and stay).
- A part that somebody opens in the dashboard goes through `sheet-file.ts` or `previewFile`, never through `next/dynamic` alone: a
  file that is refused there takes the whole view with it.
- A route or a job that changes what visitors see calls `revalidateCreatorPages`; the dashboard's store does it for every save.
- A clip over 250,000 B needs its phone file, or `motion-source.test.ts` fails.

**Open.**

- The largest picture of `/de` and `/de/templates` comes no sooner than before; why, stands under "Lighthouse". No limit fails
  when `/de/templates` gets slower on phones, only a warning shows it.
- The kit's own code is cut into nearly the same files for different routes. The part with the token names stands in 16 files, and
  somebody who goes from the home page to sign-up and on to the dashboard loads three of them besides the one all pages have
  (13.2, 19.1 and 11.6 KB). No single import was found that causes it.
- Words with Pashto, Sindhi or Jawi letters in Amiri are drawn from two files. Nobody who reads Arabic or Urdu has looked at the
  cut faces; 120,002 texts were shaped with both and came out the same.
- The small clips look a little softer on a phone held sideways, most of all the drawn one (`lagerarbeit`).
- Not looked at: Safari, Firefox and a real phone.
