# D2 rest — build contract (D2.3 to D2.7)

Replaces `1-d2-kit.md` and `2-d2-theme-motion.md`. Written on 2026-12-23 and tried on a copy of `work/b8` at `18095e32`.
`C=/tmp/claude-0/s/479666850261/scratchpad/dspec/code`. Paths without a prefix are under `apps/web/src/`.

## 1. Goal

Every screen is built from the kit and the tokens of D2.1 and D2.2, one meaning has one icon, and the browser's own bars
follow the chosen look. After this, lint refuses a hand-built card and a direct `lucide-react` import, so D3 to D6 cannot
drift away again.

All edits are done by scripts that were run from start to end. The work of the builders is to run them, look at the
result, and repair what the pictures and the browser tests show.

## 2. Decisions

| Item | Today | Decision and reason |
|---|---|---|
| `SelectField`, dashboard `TextArea` | 42 and 42 uses | **Build.** Kit `Select` and `TextArea`. The dashboard keeps a thin `TextAreaInput` for its counter words; `/melden` and `/kuendigen` use the kit directly and stop loading the dashboard's form module. |
| `SwitchRow` and `SwitchListRow` | 27 and 13 uses | **Build.** One `SwitchRow`; with an `icon` it is the row of a grouped list. |
| Hand-built surfaces | 131 (the programme says 99) | **Build.** 130 become `Card` or `EmptyState`; section 6 lists what stays. |
| Repeated type classes | 141 repeat what their type role sets | **Build**, 138 of them. 129 sit on plain elements, the rest on links or in `cn()`; none is on a kit component whose own weight would come back. |
| One `SectionHeader` | five copies, all on the website | **Build** `features/marketing/section-header.tsx`. The dashboard already has one (`Panel`, `ListGroup`). |
| Console switches that change the whole content | 5 `Segmented` | **Build** as `Tabs`: customer, orders, reports, referrals, prepared page. Filters stay `Segmented`. |
| Icons by meaning | 198 files take glyphs from `lucide-react` | **Build.** 20 stay: tables of pictograms, Laufbahn, Chili. Rare meanings are single exports in `packages/ui/src/glyphs.ts`, because `icons` is one object that every page with an icon loads whole. |
| Theme | bars ignore the choice; no Automatic on the website | **Build.** Repeated here in the browser with the final script: dark choice, reload, link, second tab, Back all right; creator page unchanged; no console error. No ADR speaks against Automatic. |
| `/design`, ADR, skills | out of date | **Build.** "Design system v3" is already ADR 0127, so it gets a section, not a new number. |
| Fade between website pages; `ViewTransition` in the dashboard | — | **Not built**, section 10. |
| Tab motion; lighter dark buttons | — | **Owner**, section 9. |

The booking screens are included, against the programme's text: 38 direct icon imports and 20 hand-built surfaces there would
have kept both lint rules from ever becoming errors.

## 3. Before the start (lead)

Two gates are red on `work/b8` without D2. Settle them first, or D2 cannot show green.

1. **Unit test** `features/creator/desktop-qr-imports.test.ts` (1 of 12 fails): it does not understand
   `foot={chili ? "plain" : "dock"}`. Ready fix, tried, 12 of 12 pass: `git apply $C/d2-gate/desktop-qr-test.patch`.
2. **Route budget** `/[locale]/p/[slug]`: 34,972 B of page code against the ratchet of 33,900. ADR 0110 already records it as
   over. The lead decides: raise the ratchet with a line in an ADR, or make the page lighter. The hard limit of 35,000 B
   leaves 28 B. By the import graph D2 adds nothing there; the build has to confirm it.

Then make the "before" build of section 8 from the commit D2 starts on.

## 4. Builders, files, order

```
G:  design → kit → fields → theme            (one builder, four commits, merged into work/d2)
        ├─ W: marketing, rest                 ┐
        ├─ D: app, bookings                   ├ at the same time, one commit per package
        └─ A: admin, creator                  ┘
G:  close                                    (last commit)
```

One command per package, from any folder: **`REPO=<checkout> $C/d2.sh <package>`**. The checkout needs its dependencies.

| Builder | Package | Files | What is in it |
|---|---|---|---|
| **G** | `design` | 8 | `/design`: page, `foundations.tsx`, `motion-icons.tsx`, `components/site-header.tsx`, the three message files, one description in `tokens.json` |
| | `kit` | 22 | `packages/ui`, `packages/config`, `features/app/console-guard.test.ts` |
| | `fields` | 72 | fields, switch rows, pictogram tables in files of their own |
| | `theme` | 8 | theme script and its test, `theme-switch.tsx`, `use-browser-color.ts`, both owner views, `settings-screen.tsx`, `e2e/theme-app.spec.ts` |
| **W** | `marketing` | 29 | website, search, examples, help, error shells |
| | `rest` | 33 | accounts, payments, reports, legal forms, AI, `/design` specimens |
| **D** | `app` | 78 | dashboard without bookings |
| | `bookings` | 14 | bookings in dashboard, console and for visitors |
| **A** | `admin` | 35 | team console, 10 browser specs, new `e2e/console-tabs-app.spec.ts` |
| | `creator` | 50 | creator pages, media kit, direction boards, `previews/preview-chrome.tsx`: icon imports only |
| **G** | `close` | 10 | both rules become errors, longer ban list, `icons-rtl-app.spec.ts`, three skills, ADR 0127, 0076, README |

- **No file is in two of the packages that run at the same time, nor in one of them and `close`** (checked). The exact lists are in
  `dspec/data/d2/files-<package>.txt`. A builder repairs only files of his own list. A fault in the kit goes to G.
- The four packages of G run in this order only: `design` does not fit after the card codemod, `theme` needs the icons of `kit`.
  The lanes give the same tree in any order (tried forwards and backwards).
- The rules only warn until `close`, so every commit leaves a working product. The whole phase is merged once, as one branch.
- Commit messages: `refactor(web): …` per package; `feat(ui)` for `kit`, `feat(web)` for `theme`, `feat(config)` for `close`.
- **If the code has moved on**, a script stops and names the place. `kit` stops before it writes anything. `design`, `theme` and
  `close` may stop halfway: `git checkout -- .`, repair the edit, run again. A lane's hand work is one patch
  (`$C/d2-kit/patches/<package>.patch`): apply it with `--reject`, do the rest by hand, then run the lines after it in
  `$C/d2-kit/owner.sh`.
- New code that arrives during D2 (another branch, a late fix): merge it, then
  `REPO=… node $C/d2-kit/codemod-icons.mjs <area>` and `codemod-cards.mjs <area>` convert just that (area names: `areaOf` in `lib.mjs`).
- `REPO=<copy> $C/d2-try.sh` replays everything on a throw-away copy (`$C/d2-kit/make-copy.sh` makes one). The finished tree of the last
  run, one commit per package, lies in `dspec/try/final/tip`, branch `final`; `dspec/` is the folder above `C`.

## 5. What the kit gains

- `Card`: `as` (section, ul, li …), size `none`, tones `elevated` and `empty` (dashed). `muted` loses its invisible frame.
- `EmptyState`: `size="lg"` for a screen's first step.
- `Tabs`: `count`, `formatCount`, `scroll`, and its parts `TabsRoot`, `TabStrip`, `TabPanel` for a strip that stands apart from its
  panels.
- `Select size="auto"`: 16 px text on laptops too. `TextArea`: `onValueChange`. `FieldShell`: the counter no longer pushes the
  field down.
- `glyphs.ts`: 90 single meanings, such as `upIcon`, `hostingIcon`, `themeAutoIcon`. `icons` keeps 92; six that no screen read
  moved over.
- `DIRECTIONAL`: the 15 glyphs the product draws instead of 55. A test fails when a screen draws an arrow it does not know.
- Lint: `linkyo/no-hand-built-card` and `linkyo/icons-from-kit`. Exceptions with reasons stand in
  `packages/config/eslint/kit-exceptions.js`. A table of pictograms is a file whose name ends in `-icons.ts`.

## 6. Where the picture changes

Everything else must look the same. For 124 converted cards the class lists before and after were compared: equal, except for the
added text colour. That colour was then checked in the running demo: 796 cards on about 50 pages, German, 390 and 1440 px, light and
dark. Only four places, all on `/design`, inherit another colour, and there the codemod keeps it.

| Where | Change | Lane |
|---|---|---|
| Browser bar on the website and in the dashboard | takes the chosen look instead of the device's | G |
| Website footer, header of `/design` and `/directions` | third button, Automatic; it is the chosen one while nothing is stored | G |
| `/design` | no "Phase 0" badge (also gone on `/directions`), 17 type roles, new sentences, muted card 2 px smaller | G |
| Selects with nothing chosen | the empty choice is grey instead of black | G |
| Multi-line fields without a message | 8 px less space below | G |
| 6 selects on laptops: console report dialog, customer list (2), customer dialog, bookings (2) | 16 instead of 14 px text | G |
| The five console strips | panel fades in (kit `Tabs`; not with reduced motion). **Arrow keys open the next tab at once**; until now they only moved the focus | A |
| Reports and referrals on phones | strip fills the width | A |
| Orders strip | as wide as its words; 44 px high targets on phones instead of 36 | A |
| Prepared page, strip on phones | "Einladung & Freigabe" is shown whole; today it is cut off | A |
| 5 empty boxes in the console | glyph in a tile, bold words, 16 px higher. The creators list: title 5 px lower | A |
| Activity log, contract ended | the glyph used in the contract list | A |
| Empty Work screen | 4 px lower box | D |
| `/portfolio`, section titles from 1024 px | 40 px at 800 instead of 36 px at 700 | W |
| `/ueber-uns`, sections | 4 px more between title and sentence | W |
| Home (third promise), `/ueber-uns`, `/sicherheit` | server instead of map pin, letters instead of globe for "languages" | W |
| 19 places in all lanes | a duplicate glyph gives way: open outside, share, edit, refresh, sort, computer | all |

**Stays as it is:** surfaces of creator pages, media kit and direction boards; the two in `previews` and the four in `legal`;
`Panel`, `ListGroup`, `FieldGroup` (one component each); Home's proposal card (the first load of `/app` is full); the visitor's
manage page (its island may weigh 12 KB, and `Card` brings the kit); the sortable row in the editor (its frame shows states);
pictures in a label around a radio. `text-small font-medium` stays too: `text-label` has another line height and would move every
form. No Chili or Laufbahn file is opened, and no legal text changes: in `features/legal` only imports and one field.

## 7. Words

Only `/design` changes (`design.*`; `common.phase` is deleted; `color.violetHint` becomes `color.tealHint`, same words). The
website's Automatic uses `common.theme.system`, which exists: Automatisch, Automatic, تلقائي.

| Key | de | en | ar |
|---|---|---|---|
| `stats.pairs` | Kontrastprüfungen je Creator-Palette | contrast checks per creator palette | فحص تباين لكل لوحة ألوان |
| `color.description` | Weiß, tiefes Ink und ein tiefes Petrol. Das Dashboard bleibt schwarz und grau. Spark ist selten: nur für Live und Feiermomente. | White, deep ink and one deep teal. The dashboard stays black and grey. Spark is rare: live moments and celebration only. | أبيض، وحبر عميق، وأزرق بترولي عميق. وتبقى لوحة التحكم بالأسود والرمادي. Spark نادر: للحظات البث المباشر والاحتفال فقط. |
| `type.scaleNote` | Vier Rollen wachsen mit der Breite des Fensters: display-hero, display, h1 und h2. Alle anderen bleiben fest. | Four roles grow with the width of the window: display-hero, display, h1 and h2. All others stay fixed. | أربعة أدوار تكبر مع عرض النافذة: display-hero وdisplay وh1 وh2. أما البقية فثابتة. |
| `type.familiesNote` | Auf arabischen Seiten kommt IBM Plex Sans Arabic zuerst: Plex zeichnet die arabischen Buchstaben, Geist die lateinischen und die Ziffern. Ein einzelnes arabisches Wort auf einer anderen Seite nimmt die Schrift des Systems. | On Arabic pages IBM Plex Sans Arabic comes first: Plex draws the Arabic letters, Geist the Latin ones and the digits. A single Arabic word on any other page takes the system's face. | في الصفحات العربية يأتي IBM Plex Sans Arabic أولًا: يرسم Plex الحروف العربية، ويرسم Geist الحروف اللاتينية والأرقام. أما الكلمة العربية المفردة في صفحة بلغة أخرى فتأخذ خط النظام. |
| `layout.radiusNote` | Neuer Code nimmt die Rolle (control, card, panel, sheet, chip), nicht die Stufe. | New code takes the role (control, card, panel, sheet, chip), not the step. | الكود الجديد يستخدم الدور (control وcard وpanel وsheet وchip) لا الدرجة. |
| `motion.description` | Bewegung erklärt, sie schmückt nie. Mit „Bewegung reduzieren“ bewegt sich nichts mehr, höchstens blendet etwas über. | Motion explains, never decorates. With Reduce Motion nothing moves; at most something fades. | الحركة تشرح ولا تزيّن. مع «تقليل الحركة» لا يتحرك شيء، وأقصى ما يحدث تلاشٍ خفيف. |
| `motion.principle3` | Sheets kommen mit der Feder von iOS herein und gehen schneller, als sie kamen. | Sheets come in on the iOS spring and leave faster than they came. | تدخل النوافذ المنزلقة بحركة نابض iOS، وتخرج أسرع مما دخلت. |
| `motion.principle4` | Seiten: Nur Creator-Seiten blenden ineinander über. Die Website wechselt sofort, und im Dashboard schieben sich nur die Unterseiten der Einstellungen herein. | Pages: only creator pages fade into each other. The website changes at once, and in the dashboard only the panes of Settings slide in. | الصفحات: صفحات المبدعين وحدها تتلاشى واحدة في الأخرى. صفحات الموقع تتغيّر فورًا، وفي لوحة التحكم لا تنزلق إلا الصفحات الفرعية للإعدادات. |

`stats.pairs` shows a number counted from `auditPalette` instead of "76.000", which was typed in.

## 8. Tests and gates

### After every package

The last line of `d2.sh` for a lane is `{}`: no finding of the two rules. Then `pnpm lint`, `pnpm typecheck`, `pnpm test`.
On the copy, with all packages in: `packages/ui` 140 tests, `packages/config` 123, web 6,548 passed, 6 skipped and the one of
section 3; types without an error in 268 changed files; ESLint without an error in every changed file; no change in the
generated iOS tokens.

### Budgets (G after `theme`, again at the end)

`node scripts/check-route-budgets.mjs` on the demo build without bookings. Before D2, from a build of 2026-12-23:

| Route | Now | Limit |
|---|---|---|
| `/app` | 338,531 B | 339,228 |
| `/app/editor`, `/design`, `/settings`, `/media-kit` | 519.4, 490.7, 480.8, 494.1 KB | 526.2, 497.2, 488.7, 499.6 |
| `/signup` | 342.7 KB | 346.8 |
| `/u/[username]`, page code | 32,095 B | 32,100 |
| manage page, island | 9.4 KB | 12 |
| HTML of `/de` | 56.6 KB | 60 |

The shared icon chunk (in the first load of 69 routes) should lose about 2 KB, and the new kit pieces cost less than that. This is
an estimate from the sources. Creator pages, booking flow and manage page gain no import from the kit in their first load
(checked in the import graph). If `/u/[username]` grows, find the chunk that moved; do not raise the number. In the last
commit G lowers a ratchet whose route fell by more than 1 KB. INP: the probe in `e2e/perf.ts` on
`/app` and `/app/editor`, not slower than before.

### Pictures, before and after

Two demo builds with `NEXT_PUBLIC_BOOKINGS=1`, each with its own `NEXT_DIST_DIR`, **served one after the other on the same port**
(the signed-in browser is tied to the address).

```bash
node $C/d2-kit/picture/state.cjs http://localhost:3300 state.json                                          # once, on the "before" server
node $C/d2-kit/picture/pages.cjs http://localhost:3300 before $C/d2-kit/picture/routes/<package>.txt --state state.json
node $C/d2-kit/picture/pages.cjs http://localhost:3300 after  $C/d2-kit/picture/routes/<package>.txt --state state.json
python3 $C/d2-kit/picture/pages-diff.py before after marked
```

- 54 routes in de, en and ar, 390 and 1440 px, light and dark: 648 pictures, about 23 minutes a side at the measured rate.
- Tried on a demo build with itself: 109 of 110 equal. The one difference (`/directions/stage`, 104 pixels) is noise.
- **Every other difference must be a row of section 6.** If not, it is a fault. The baseline set `s3` of SA-8 stays byte-equal.
- **SA-2:** `routes/sa2.txt` with `--widths 320,360,390,768,1024,1440,1920`; a person looks at them.
- By eye as well: the five strips at 320 px in de and ar with the last tab open, the empty boxes, `/design` on a phone.
- Orders do not exist in a plain demo build. Their strip is looked at in the real or the stub build.

### Browser tests

| Lane | Demo build | Needs more |
|---|---|---|
| G | `theme-app` (new), `pwa-app`, `console-theme-app`, `app-mode-app`, `kit-v3-app`, `design-system-v2-app`, `portfolio-viewer-app` | — |
| W | `home`, `site-pages-app`, `search`, `templates`, `portfolio-landing-app`, `ai-build-app`, `a11y`, `legal-a11y` | real: `contracts-app`, `checkout-app` |
| D | `app`, `editor`, `dashboard-polish`, `dashboard-layout-app`, `settings-fixes-app`, `publishing-app`, `portfolio-welcome-app`, `media-kit-editor-app`, `long-lists-app` | with bookings: `bookings-dashboard-app`, `bookings-setup-app`, `booking-flow-app`, `booking-manage-app` |
| A | `admin`, `admin-phone-app`, `admin-polish-app`, `console-tabs-app` (new), `reports-app`, `creator-polish-app`, `laufbahn`, `media-kit-app` | with bookings: `admin-bookings-app`. Real: `orders-app`, `team-fixes-app`, `admin-money-app`, `reports-app`, `bookings-admin-real-app`, `team-mfa-global-app`. Stub (commands at the top of `stub-app.spec.ts`): `admin-hosted-app`, `admin-orders-phone-app` |
| G, close | `icons-rtl-app`, `touch-targets` | the whole suite once: demo, bookings, `@real`, production shape |

- 31 lines in the console's specs now ask for `tab` instead of `radio`. Several of those specs run only with the local Supabase
  stack or the stub, so **a green demo run does not prove lane A**.
- `console-tabs-app` covers SA-3 and SA-4 for the strips: 320 px, de and ar, 44 px targets, arrow keys mirrored, one named panel, no
  motion when reduced, axe, forced colours. Its steps were run on today's build with `radio` in place of `tab`: 4 of 4 pass.
  `theme-app` was written and type-checked, not run.
- `portfolio-viewer-app`, "page cross-fade", stays unchanged: it already asserts that the website does not fade.

### Accepted when

Lint has no finding of the two rules as errors; 0 axe violations; every picture difference is named; budgets hold; the look is right
on page and bar after choice, reload, link, second tab and Back; creator pages keep their `theme-color` byte for byte; ADR 0127
"Verified" holds the real numbers (`grep -n "«" docs/DECISIONS/0127-design-system-v3.md` finds nothing).

By hand in the last commit: a "**Status**" line with date and commits under the phase in `docs/PROGRAMME.md`, as the phases before
did, and the lowered ratchets in `scripts/check-route-budgets.mjs`.

## 9. Questions for the owner

**1. Should the dashboard also move when one changes the tab in the tab bar, and on other pushed screens?** (decision 19, ADR 0061)
ADR 0061 allows motion in four cases. Meanwhile: nothing is added. Recommendation: keep ADR 0061; in a trial the browser's
transition swallowed 3 of 6 quick taps. A yes is a package of its own
later; nothing built here has to be undone for it.

**2. Should filled buttons in dark mode be one step lighter?** (decision 9, ADR 0032 and 0007; teal 600 → 500)
Against the dark page the fill stands at 2.35:1 today and would reach 3.35:1. It is a gain in looks, not a repair: a button with a
readable label does not need 3:1 for its fill. Meanwhile: teal 600 stays. Recommendation: yes, with two corrections to the programme:

- its hover, teal 450, does not exist. Proposed `#1B7E86` (4.12:1 on the page, white label 4.80:1);
- on menus and dialogs teal 500 reaches 2.88:1, so the test can promise 3:1 only for the page, the muted page and cards.

A yes is one small package later: `tokens.json`, `packages/tokens/test/tokens.test.ts`, the generated iOS colours, notes in 0032, 0007
and 0127. The dashboard has its own palette and does not change.

## 10. Dropped, and why

- **Fade between website pages (D2.6).** Measured on the live site with a slow phone: largest content 150 to 200 ms later (five loads),
  60 to 150 ms in a second run here (three loads). A tap during the fade is lost, 400 to 500 ms on that phone. There is no white
  flash to cure, the heroes already have an entrance, and only the plain links would fade.
- **`ViewTransition` in the dashboard's four cases.** In a stand-in list the new order stood after 292 ms instead of 103, and 3 of 6 quick
  taps were lost. It would save 0.7 KB. The motion of today stays.
- **A new ADR "Design system v3", new words for Automatic, making the alias ban an error, `features/app/tabs.tsx`:** exist already, or are
  gone since D2.2.
- **`icons.hosting`, `icons.themeLight` …** as members of `icons`: they are single exports, so that not every page loads them.
- **From the drafts:** six owners with a branch each (the scripts take minutes, the checking takes the time: three lanes); `theme` after
  the lanes (it would have shared four files with them); `FileX` in the last commit (it would have shared a file with lane A).

## 11. For D3 (website and funnel)

- **D3 starts after D2 is merged**, as its final contract (`D3-BUILD-SPEC.md`) says; W and D3 edit many of the same files. All nine of its
  packages were applied to the finished D2 tree of this contract: each fits, and neither lint rule finds anything afterwards.
- If lane W has to repair a file by hand, W names it to the lead: a D3 patch for that file may then need a hand too.
- `section-header.tsx` is the website's one section title; D3 extends it. `ThemeSwitch` always offers three choices; `withSystem` is
  gone, `words` shows the words. Meanings are `hostingIcon` and `themeLightIcon`, not `icons.hosting`.
- D2 touches only `design.*` and `common.phase` in the message files.

## 12. Not checked, and risks

- **No production build with the changes, no whole page after them, no real phone, Safari, Firefox or screen reader.** Whether chunks
  move between routes shows only in the build.
- The picture proof for cards is for the codemod's 124; the six done by hand and the empty boxes rely on the pictures of section 8.
- The card colours were checked in German on the pages a new demo account can reach, not in open sheets and not on orders.
- The measurements of the fade come from headless Chromium on a busy machine; the numbers vary, the direction does not.
- Safari 26 ignores `theme-color` according to a comment in the code, so the bar shows the change in Chrome on Android, the installed
  app and older Safari.
- **Theme script:** only the `media` of the metas is written, never `content`; otherwise React adds a second pair. The code says so.
- These are wide edits: a long-lived branch elsewhere will conflict. Merge it first, then run the scripts.
- `C` lies in a temporary folder of this session. Copy `code/` before the machine goes.

---

## Appendix: text for ADR 0127

`d2.sh close` appends it from `$C/d2-theme/adr-0127-section.md` (heading levels one step higher there), adds the note to 0076 and
updates the README row and three skills. G compares points 1 to 6 with what was really merged and fills in "Verified".

### D2.3–D2.7 — Adoption

Every existing screen moved onto the tokens and the kit above (programme phase "D2 rest").

#### One kit (D2.3)

1. **Fields, switches, cards and headings come from the kit.** `SelectField` and the dashboard's own `TextArea` are gone;
   the dashboard keeps `TextAreaInput`, a thin wrapper that adds its words and its counter. `SwitchRow` and
   `SwitchListRow` are one row (`features/app/switch-row.tsx`). 130 surfaces built from classes became `Card` or
   `EmptyState`. A hand-built card is a lint error (`linkyo/no-hand-built-card`); what is no card stands with its reason
   in `packages/config/eslint/kit-exceptions.js`.
2. **The booking screens went through the same codemods.** Only the visitor's manage page still draws the kit's look by
   hand: its island may weigh 12 KB, and `Card` would bring the kit into it.
3. **What switches the whole content below it is `Tabs`** (in the team console: one customer, orders, reports, referrals,
   a prepared page). What filters a list or sets something stays a `Segmented`. The console gets the one panel fade that
   `Tabs` has had since D2.2; the dashboard gets no motion it did not have.
4. **`Card`, `muted`, has no frame at all.** It carried an invisible one, 1 px on every side; only `/design` used it.

#### One icon per meaning (D2.4)

5. **Screens take a meaning from `@linkyo/ui`, never a glyph from `lucide-react`** (`linkyo/icons-from-kit`, an error).
   `icons` holds the shared vocabulary and is one object, which every page with an icon loads whole. A meaning of one or
   two screens is therefore a single export of `packages/ui/src/glyphs.ts` (`themeLightIcon`, `hostingIcon`, …). The one
   exception is a table of pictograms for content (a page kind, a block type), a file of its own named `*-icons.ts`.
6. **`DIRECTIONAL` lists the 15 glyphs the product draws** instead of 55. `packages/ui/test/directional.test.ts` knows all
   of lucide's directional glyphs and fails when a screen draws one the set does not know, so no arrow stays unmirrored in
   Arabic.

#### Light, dark, Automatic (D2.5)

7. **Three choices everywhere.** The website's switch offered light and dark only, so whoever had touched it once could
   not hand the look back to the device there. It offers Automatic as Settings does, and shows it until somebody picks
   another.
8. **The browser's bars follow the choice.** `theme-color` came in two metas chosen by the device's setting, so a dark page
   on a light phone had a white bar. `lib/theme-script.ts` flips the `media` of that pair ("all" and "not all"), never the
   `content`: React recognises the server's metas by it and would add a second pair.
9. **The same look in every tab and after Back.** The script follows the `storage` event (before, the switch in a second
   tab moved and the page did not) and `pageshow` of a page the browser kept in memory.
10. **A screen with another ground adds a meta, it does not rewrite one** (`useBrowserColor`). The owner's view of the page
    and of the media kit wrote into the light meta of the pair: in dark the bar stayed the dashboard's.
11. Creator pages are untouched: their `theme-color` has no such query, and the script leaves it alone.

#### Page changes (D2.6)

12. **The website does not fade between pages.** `@view-transition { navigation: auto }` was measured on the live site
    (Chromium 159, 390 × 844, five loads each, medians):

    | To | LCP after the first byte, slow phone (CPU ÷ 4): without → with | full speed: without → with |
    |---|---|---|
    | Home | 306 → 503 ms | 188 → 256 ms |
    | Portfolio | 401 → 570 ms | 249 → 251 ms |
    | Templates | 413 → 563 ms | 258 → 240 ms |

    A second run with three loads each gave 60 to 150 ms more on the slow phone. While the fade runs, a tap hits the
    overlay and not the link under it (400 to 500 ms on the slow phone). There is no white flash to cure: the old page
    stays until the next one has something to show. The heroes have an entrance of their own, so there would be two
    motions in a row, and only the plain links (the header, the phone menu) would fade at all.
13. **Creator documents keep their fade** (C-09, `app/creator-motion.css`); the booking flow uses the same one.
14. **The dashboard uses no `ViewTransition`.** The four cases of ADR 0061 keep the motion they have (`use-flip.ts`, the
    push inside the Add sheet, the push into a Settings pane, the save status, which has none). A stand-in list built both
    ways (24 rows, CPU ÷ 4, one run each) had the new order after 292 ms instead of 103, and lost three of six quick
    taps on "move down", because the overlay takes them.
15. **Tab changes and other pushes in the dashboard stay as they are** until the owner answers (ADR 0061; ADR 0110, owner
    decision 20).

#### /design (D2.7)

16. The page says what is true: no "Phase 0" badge, all 17 type roles with their fluid range, `page` and `exit` among the
    durations, the contrast checks counted from `auditPalette` instead of a number typed in, and nothing about a shadow
    level that ADR 0037 removed.

#### What this replaces in ADR 0076

- §3: IBM Plex Sans Arabic declared twice, and two weights per family for the product's own type. It is declared once
  (400 to 700, B1.6) and comes first on Arabic pages. The creator pages' vendored companions keep their two.
- §4: the alias ban as a warning. It is an error, with 17 more names, and a direct import is one too.
- §5: `MEDIA_TRANSPORT` (only tests read it). The rule stays: media glyphs are `solid` and never mirror.
- §6: the list of shared parts; the kit of D2.2 stands on it.

Still in force: the companion per pairing and its `unicode-range`, one glyph per meaning, strokes in real pixels,
self-mirroring glyphs, and the button shapes.

**Verified (D2.3–D2.7).** «date, commit, unit and e2e counts, route budgets before and after, the pages whose pictures
changed»
