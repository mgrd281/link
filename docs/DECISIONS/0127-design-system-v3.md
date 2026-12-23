# 0127 — Design system v3: tokens and kit

**Status.** Accepted (2026-12-20) for D2.1 (tokens v3) and B1.6 (Arabic product type) of
[the programme](../PROGRAMME.md); the D2.2 sections record the kit's first half and its second half (the pickers and the creator tone gallery), and
[D2.3–D2.7](#d23d27--adoption) how every existing screen moved onto them. It replaces parts of [0076](0076-design-system-v2.md) (listed there). D2.1.7 (the dark
primary) is **pending [owner: ADR 0032, 0007]** and not built: today's dark primary stays. Builds on
[0007](0007-brand-accessibility-adjustments.md) (contrast), [0032](0032-brand-teal.md) (the teal),
[0037](0037-no-shadows.md) (flat), [0041](0041-no-underlines.md), [0061](0061-dashboard-restructure.md) (motion in the
dashboard), [0062](0062-black-and-grey-dashboard.md) (the console palette), [0076](0076-design-system-v2.md) (Arabic
faces, icons) and [0110](0110-appointments.md) §18 (selection never rests on the accent alone).

**Context.** The booking screens of ADR 0110 need a kit that does not exist yet, and that kit must take creator themes.
The design-system audit behind the programme found: one `text-small` at 500 doing the work of body text and labels, no
label or eyebrow role, fixed heading sizes that are either too big on phones or too small on a 1440 px website, radius
steps chosen per screen, two declarations of IBM Plex Sans Arabic (`plexArabic` and `arabicPlex`, the same files
twice), Geist ahead of Plex on Arabic pages with Latin tracking applied to Arabic (undone by 47
`rtl:tracking-*` and `rtl:normal-case` classes by hand, in 32 files), dead colours (`violet`, `rose`, `mint`, `lavender` and four
tints) and no guarantee for the creator accent against the creator surface, where the booking flow draws its chosen
day and time.

## Decisions (D2.1 and B1.6)

1. **Type roles.** `text-small` 14/1.45/**400**; new `text-label` 14/1.3/500, `text-eyebrow` 12/1.3/600 with +0.04em
   (capitals only under `:lang(de)` and `:lang(en)`), `text-prose` 16/1.65, `text-title-lg` 24/1.25/700; `text-body`
   16/**1.5**. Fluid roles, written by `build.mjs` as `clamp(min, preferred, max)` from `$extensions.linkyo.fluid`:
   `h2` 24–28 px (`1.3rem + 0.6vw`), `h1` 28–36 px (`1.4rem + 1.2vw`), `display` 40–56 px (`1.5rem + 4vw`: 40 on a phone, about 55 at
   768, 56 from 1024, so the website's desktop headlines keep their size and `display-sm` 40 and `display-xl` 72 stay
   fixed steps), new `display-hero` 44–104 px (`1.4rem + 5vw`). The build throws when a minimum is not below the maximum. iOS has no
   viewport, so a fluid role takes its minimum there (h1 28, h2 24, display 40, display-hero 44).
   Base layer: `:where(h1,h2,h3){text-wrap:var(--wrap-heading, balance)}`, `:where(p){text-wrap:var(--wrap-paragraph,
   pretty)}`.
2. **Radius roles** `control` (md), `card` (lg), `panel` and `sheet` (xl), `chip` (full): `rounded-control` and so on.
3. **Motion:** `duration.page` 200 ms (the creator page's entrance reads it) and `duration.exit` 160 ms, defined for
   D2.2's `Sheet` and D2.6; used only where ADR 0061 and the motion rules allow motion.
4. **Text ramp and high contrast.** `fg-secondary` 64 % → **68 %** (light ≥ 6.7:1 on teal 50, dark ≥ 7.8:1);
   `fg-tertiary` stays 58 % (4.78:1 on teal 50, now tested ≥ 4.5:1). High contrast reaches the system-dark path:
   besides `[data-theme="dark"]`, both outputs carry `@media (prefers-contrast: more) and (prefers-color-scheme: dark)
   { :root:not([data-theme="light"]) { … } }`, so a reader with system dark and "more contrast" gets the dark
   high-contrast values. The light selector became `:root, :root [data-theme="light"]`.
5. **Dead colours removed:** `color.violet`, `color.rose`, `color.mint`, `color.lavender` and `tint-rose`,
   `tint-lavender`, `tint-mint`, `tint-lime` (no use in `apps`, `packages`, iOS views or templates; the iOS colour sets
   went with them). Kept: `tint-teal` (the marketing hero deck), `lime` (the spark) and `fg-disabled`, now described as
   product screens only (creator pages use `creator-fg-muted` plus a word).
6. **The creator tone.** The mapping of kit roles to creator roles is in the `linkyo-design-tokens` skill ("The
   creator tone"). `auditPalette` gains `accent/surface` at 3:1. A theme that misses it is not changed (the engine
   never moves a creator's colour further than AA needs); instead the palette carries `accentEdge`: the accent where it
   passes, `fg` where it does not. It is emitted as `--creator-accent-edge` on every creator root and as the colour
   `creator-accent-edge`, and a chosen item's 2 px border (`border-emphasis border-creator-accent-edge`) uses it, so
   selection never rests on the accent alone. Across the 17 templates in light, dark and vivid, in Latin and Arabic,
   one combination needs the fallback: Laufbahn dark (2.79:1). The creator colour names are registered in
   `packages/ui/src/lib/cn.ts` (`CREATOR_COLORS`, plus `font-creator-*` and `rounded-creator-card`), so
   `tailwind-merge` keeps the last class; a test checks the list against the colours `theme.css` emits.
7. **Creator pages keep their scale.** The fluid website roles would shrink a creator's name on a phone (36 → 28 px)
   and make the editor's preview grow with the window. The theme engine therefore pins `--text-h1` 36 px, `--text-h2`
   28 px, `--text-display` 56 px, body line height 1.55, `text-small` 500 and plain wrapping (`--wrap-*: wrap`) on every
   creator root (`creator.text` in `tokens.json`). Latin creator pages render as before; the markup golden changed in
   every fingerprint only by these style variables, the removed `rtl:` classes and `uppercase-latin` (all 356 dumps
   compared after normalising those three, 0 other differences).
8. **Arabic type (B1.6).** IBM Plex Sans Arabic is declared once (`arabicPlex`, 400/500/600/700, the Arabic block
   only, no metric fallback, no preload); `plexArabic` is an alias of it, not a second declaration.
   `font.family.sans-arabic` and `display-arabic` put Plex first; the build emits
   `html:lang(ar){--font-sans:var(--font-sans-arabic);--font-display:var(--font-display-arabic)}`. Every role's
   letter-spacing is `var(--tracking-<step>)`, and `[lang]:lang(ar)` sets every step to 0em, so Arabic never gets Latin
   tracking (letters must join). Capitals come from `uppercase-latin` (and `text-eyebrow`), which apply only in German
   and English. The 47 hand-written `rtl:tracking-*` and `rtl:normal-case` classes are gone, and the token guard
   (`linkyo/no-raw-design-values`) rejects them. Arabic words on a German or English page (the language names, the
   Languages tile's greeting) take `font-arabic-island`, the system's Arabic face (`font.family.arabic-system`), so a
   German page downloads no Arabic file.

## Visible changes (each named)

| Change | Where | Uses |
| --- | --- | --- |
| `text-small` 500 → 400 | website, sign-up, dashboard, team area; kit field labels, `Select` label, avatar initials (md) and the toast title keep 500 through `font-medium`; menu and command items are 400 | 818 in 223 files |
| `text-body` line height 1.55 → 1.5 | website, dashboard (e-mails keep 1.55 through `leading.normal`) | 303 in 139 files |
| `text-h1` 28 px fixed → 28–36 px | website, dashboard headings | 51 in 31 files |
| `text-h2` 24 px → 24–28 px | website, dashboard | 71 in 51 files |
| `text-display` 56 px → 40–56 px | marketing heroes and section titles on phones and tablets (unchanged from 1024 px); the home hero's phone size moves from `text-h2` to `text-h1`, so it stays 28 px (line height 1.2 → 1.15) | 26 in 16 files |
| `fg-secondary` 64 % → 68 % | every secondary text outside creator pages | 612 in 170 files |
| headings `balance`, paragraphs `pretty` | website, dashboard (not creator pages) | base layer |
| Arabic: Plex first, letter-spacing 0, real 500 and 600 | every `/ar` product screen; on Arabic creator pages the tracking and Latin capitals go, and where the pairing is Plex (Laufbahn, Signal, the Arabic pairing) 500 and 600 are drawn in Plex Medium and SemiBold, where the browser used the 400 and 700 files before | — |
| `/de` and `/en`: Arabic language names and greeting in the system face | the language switch, the Languages tile | 3 |
| iOS: h1 28, h2 24, display 40, small 400, body line height 1.5; dead colour sets removed | `apps/ios` generated design system | — |

The Arabic pages may now ask for up to four Plex files (400 41.8 KB, 500 44.2 KB, 600 44.6 KB, 700 43.2 KB) where they
asked for two; a German page asks for none (it asked for Plex 700, and 400 at 1440, before).

## Found while verifying

- **A text field pushed Arabic phones sideways.** With Plex first in the stack, an `<input>`'s own default width (20
  characters of the first face) grew to 317–379 px, and in a grid track sized by its content (`/ar/design`'s fields at
  390 px) the page scrolled 35 px sideways. The kit's `TextField` and the command palette's input now carry `w-0`
  (their width comes from the row, `flex-1`); every `/ar` website page checked at 360 and 390 px scrolls 0 px sideways.
- **Before/after in a fresh browser:** `/de`, `/en`, `/de/signup`, `/de/login`, `/de/funktionen` and `/de/app` ask for
  Geist and the template faces only, no Arabic file; `/de/templates` still asks for Arabic faces because its gallery
  shows Arabic example pages (as before).

## D2.1.7 (pending)

Dark `primary` teal 500, `primary-hover` teal 450, `primary-pressed` teal 600 with a 3:1 non-text test in both modes
is the brand decision of ADR 0032 and 0007 **[owner]**. Not built; today's dark primary (2.35:1 against the canvas)
stays until the owner answers.

## D2.2 — Kit components (first half)

Built on `claude/blissful-maxwell-on7tl4` on 2026-12-20. Every piece takes its words as props, uses tokens only, has no
shadow, no underline and no `data-console`, and is exported from `packages/ui/src/index.ts`.

**Pieces.**

1. **`FieldShell`** (`field-shell.tsx`): the label, a hint, an error and a polite live region, shared by `TextField`,
   `Select` and the new `TextArea`. An error is a glyph plus words, never colour alone. `describeField()` builds
   `aria-describedby`; `fieldFrame()` draws the frame for both tones. The dashboard's `features/app/form.tsx`
   `TextArea` stays until D2.3.
2. **`TextArea`**: grows from `rows` to `maxRows` (8), then scrolls. A count shows near 80 % of `maxLength` (or always),
   hidden from screen readers; the live region says the limit in words once it is reached. `dir="auto"` for free text,
   `ltr` for `mono`. In the creator tone it takes `rounded-creator-card`, because a theme's pill button radius would turn
   several lines into a stadium.
3. **`Sheet` + `useDragToDismiss`** moved from `features/app/sheet.tsx` into the kit, unchanged in behaviour. The app's
   haptic tick is a prop now (`onDragClose`, the hook's second argument), because haptics live in the app; the
   direction comes from Radix's `Direction` provider instead of next-intl. The thresholds are exported and unit-tested
   (`dragCloses`, `dragOffset`: a quarter of the height, 0.6 px/ms). `initialFocus="sheet"` skips the first field (the
   filter sheet). 17 importers in `apps/web`, the examples gallery and the app-mode test were moved; the old file is gone.
4. **`FilterSheet`** composes `Sheet`: the same trigger, groups and chips, now in the kit's sheet.
5. **`Tabs`** (`tabs.tsx`) on `Segmented`'s track (`lib/track.ts`: one set of classes for both), with the one panel fade
   of the former `features/app/tabs.tsx` (`motion-safe:animate-fade-in`; no second motion). 40 px, 48 px on touch.
   `features/app/tabs.tsx` is gone; `design-screen` and the AI run view import the kit's.
6. **`Card` v3**: `size` sm (`p-4`), md (`p-5`), lg (`p-6`, `rounded-panel`); `tone` surface, muted (a step in the fill,
   no frame) and creator; `interactive` (a stronger frame on hover, the focus ring), `asChild` for links.
7. **`RadioCard`**, promoted from the console's report decision (`Choice`, now gone from `reports-screen.tsx`, which
   uses the kit piece with the same classes). The whole card is the target; there is no control inside a card. An
   unavailable choice is disabled and says why in words. In the product the chosen card is `border-emphasis
   border-primary bg-selected` (2 px, the others 1 px `border-line`) and the system's radio draws its dot in a token
   (`accent-primary`, the console's black and grey under `data-console`), never the browser's blue. In the creator tone
   the radio is visually hidden and the chosen card is `border-emphasis border-creator-accent-edge bg-creator-accent
   text-creator-accent-fg` with a check glyph that holds its place.
8. **`Banner`** (info, success, warning, danger; a glyph each and a step in the fill; `announce` polite, assertive or
   off) and **`EmptyState`** (icon tile, title at a chosen heading level, description, one action, optional dashed
   frame).
9. **Hover fills.** The secondary `Button` and `IconButton` fill with `bg-hover` and firm their frame to `line-input`
   on hover (they lifted to `surface-elevated` before).
10. **Floating surfaces** are framed with `border-line-strong`: `Menu`, `Tooltip` (it had no frame), `CommandPalette`,
    `ConfirmDialog`, the team console's two dropdowns and the analytics chart's tooltip.
11. **`tone="creator"`** on `Button`, `TextField`, `Select`, `TextArea`, `RadioCard`, `Banner`, `EmptyState`, `Skeleton`
    and `Card`: text `creator-fg`; quiet and unavailable items `creator-fg-muted` plus a word, never `fg-disabled`;
    frames `creator-line-strong`; a chosen item as in 7; radii `rounded-creator-card` and `rounded-creator-button`; the
    focus ring in the creator's text colour. A creator button's hover and press are a `currentColor` overlay
    (`after:`), so they work on any theme. A creator field's error is a glyph, words and a `creator-fg` frame (no danger
    red that may fail on a creator's surface). A creator skeleton does not pulse.
12. **Touch.** A framed `IconButton` reached 42 px on touch, because its `::before` extension starts inside the 1 px
    frame; it now extends 4 px a side (46 px; the spacing scale has no 3 px step). Each variant sets its own extension.

**/design.** A section "Bausteine v3" (11; the AI run moved to 12) shows every piece with neutral sample content (a
shirt's sizes, links, a profile; nothing booking: off until live), and a "Creator tone" with each piece inside two
themes' `themeStyle` (Daylight light, and Laufbahn dark, whose chosen card takes the text-coloured edge). The specimens
load as their own island (`kit-v3-lazy.tsx`, `next/dynamic`), so none of them enters `/design`'s first load. Words are
in `design.kitV3.*` in de, en and ar.

**Visible changes (each named).** The secondary button and icon button hover (not seen at rest); `border-line-strong`
on the floating surfaces listed in 10; the customer list's filter sheet now has the dashboard sheet's pull-to-close,
page-in motion and maximum height. Nothing else: screenshots of `/de/app` (home), `/de/app/design` (both tabs),
`/de/app/editor` (with the profile sheet and the add sheet open), `/de/admin` and `/de/admin/reports` (with the decision
sheet open) at 390 and 1440 before and after differ only in the demo account's random name and the report's clock
time; the decision sheet with its radio cards is pixel-identical.

**Taken forward from D2.3 (review of D2.2).** The native radio of the default `RadioCard` kept the browser's accent
colour, as the console's `Choice` did, and the chosen card was told by a 1 px frame and the dot alone. It now takes
`accent-primary` and a 2 px `border-primary` frame (7): a visible change to the team console's report decision sheet
(the chosen card's frame and dot), named here. (The pickers, the creator tone across all 17 templates and SA-2 at every
matrix width followed in the second half, below.)

**Verified (D2.2, first half).**

Measured on `claude/blissful-maxwell-on7tl4` on 2026-12-20, demo build (no Supabase variables), against the head
before the change (`c06e90a`):

- **Gates.** `pnpm lint` (token guard included) and `pnpm typecheck` pass. `pnpm test`: config 88, ui 93 (37 new in
  `packages/ui/test/kit-v3.test.tsx`: the rules each piece keeps, the shell, the textarea's rows and count, the sheet's
  drag thresholds and mirrored step, the filter sheet, tabs on the segmented track with one fade, card variants, both
  radio card tones, banner roles, the creator button, the framed icon button's touch extension, the floating frames),
  blocks 596, tokens 100 and web 4,171 passed (5 skipped), 0 failed. The poster markup golden and the media kit golden
  pass unchanged (no creator page markup moved).
- **Production build.** `next build` passes; no secret in `.next/static`.
- **Route budgets.** `check-route-budgets.mjs` passes; no ratchet moved. None of the new pieces (`Banner`,
  `EmptyState`, `RadioCard` outside the report sheet, the showcase) is in any first load: the showcase is a 4 KB
  dynamic chunk of `/[locale]/design`. Existing pieces grew by their creator tone (`Button`'s overlay variants, the field
  frame), which Turbopack copies into several chunks: median +0.2 KB over 72 routes; editor 517.1 → 517.9 KB of 526.2,
  `/app/design` 488.8 → 489.5 of 497.2, settings 479.4 → 480.2 of 488.7, media kit 491.1 → 492.0 of 499.6, signup
  341.3 → 342.2 of 346.8, `/app` 337.1 → 337.4. The largest: `/admin/customers` 373.3 → 375.5 KB (its filter sheet is
  the kit's `Sheet` now), `/design` 539.3 → 542.1 KB (no ratchet; the same filter sheet in its UI kit section),
  `/app/build` 568.3 → 570.3 and a proposal 555.9 → 557.4.
- **Playwright, `e2e/kit-v3-app.spec.ts`** (desktop and mobile): 57 passed, 1 skipped (the touch measure runs on the
  mobile project only). It covers axe (WCAG 2.2 AA) on the section in de, en and ar, light and dark, with motion both
  ways; with the console palette (`data-console="frame"` set on `main` by the test) in de and ar, light and dark, where
  the primary action also measures without hue; on the open sheet; forced colours in de and ar, light and dark (the
  chosen tab's outline, the plain radio's dot, the creator check and 2 px frame, the keyboard focus outline; axe there
  without its contrast rule, because it reads the author's text colour beside the forced background); the keyboard
  walk (tabs by arrows, mirrored in ar, and End; radio cards skipping the sold-out size; the sheet by Enter, focus
  inside, Escape, focus back); reduced motion (no animation in a tab's panel or the sheet; with motion, one fade); a
  44 × 44 px hit area for every control on a touch phone.
- **Playwright, regression** (desktop and mobile):
  - dashboard (`dashboard-fixes-app`, `dashboard-layout-app`, `dashboard-polish`, `app`, `editor`, `publishing-app`):
    172 passed, 30 skipped, 2 failed. Both failures are `dashboard-fixes-app.spec.ts:82` (two `role="status"` in the
    events form): it fails the same way on `c06e90a` without this change;
  - team console (`admin`, `admin-hosted-app`, `admin-money-app`, `admin-orders-phone-app`, `admin-phone-app`,
    `admin-polish-app`, `reports-app`, `team-fixes-app`): 72 passed, 68 skipped (they need a real Supabase), 0 failed;
  - `design-system-v2-app` (the filter sheet on /design), `console-theme-app`, `field-contrast-app`, `icons-rtl-app`,
    `app-mode-app`, `media-kit-app`, `invite-app`, `a11y`, `touch-targets`, `focus-not-obscured-app`, `ui-fixes-app`,
    `settings-fixes-app`: 1,053 passed, 21 skipped, 9 failed on the first run. Eight were /design's UI kit tests: the
    showcase's `next/dynamic` island with SSR has no Suspense boundary of its own, so its chunk held up the hydration
    of the whole page and a keypress before it was lost. The section now wraps it in `<Suspense>`; the rerun of
    `design-system-v2-app` and the ninth (`media-kit-app.spec.ts:145` on mobile, a 1.5 s wait under load) gave 38 of 38
    passed.
- **Screenshots.** Before and after at 390 and 1440 (named above), compared pixel by pixel and looked at; the filter
  sheet of `/de/admin/customers` after, at 390 and 1440; the /design section in de light, ar dark, the console (de dark,
  ar light at 390) and at 390. Looking at them found the creator `TextArea` drawn as a pill in Laufbahn (fixed: card
  radius) and the framed icon button's 42 px touch area (fixed).

## D2.2 — Kit components (second half: the pickers)

Built on `claude/blissful-maxwell-on7tl4` on 2026-12-20, on the same rules as the first half (words as props, tokens
only, flat, no underline, no `data-console`, exported from `packages/ui/src/index.ts`, 44 px targets, focus ring,
reduced motion means no motion, states that survive forced colours).

**Pieces.**

1. **`lib/days.ts`**: calendar days as `YYYY-MM-DD` strings in UTC arithmetic (no time zone can move a day):
   `shiftDay`, `isoWeekday`, `shiftMonth`, `shiftDayByMonths` (clamped to the month's end), `weekdayOrder`,
   `startOfWeek`, `monthWeeks` (rows of seven, padded) and the APG key model `calendarMove(day, key, { rtl,
   weekStart })`: ← → a day (mirrored in Arabic), ↑ ↓ a week, Home/End the ends of the focused row held to its month
   (a first or last row that starts or ends in blank cells stops at the 1st or the last day, so the keys never turn
   the month), PageUp/PageDown a month (Shift: a year), and `clampDay`.
2. **`TimeSlotGroup`**: a `fieldset` of radios per period (`role="group"`, labelled by the period's name), 44 px, tabular
   figures, three columns, four from 320 px of its own width, six from 640. The caller formats the times
   (`lib/time/zoned.ts`, pinned to the creator's zone) and can give each a spoken range. The chosen time has a check
   glyph and a 2 px frame (others 1 px); an unavailable one is disabled, struck through and says why in a visible word
   it is described by. The chosen look follows the radio itself (`has-checked:` on the label, the check behind
   `group-has-checked/slot:`), never the `value` prop: without `onChange` the value is only the first choice, and in a
   form without JavaScript the frame, the fill and the check move with the browser's own choice.
3. **`Calendar`**: on the server and without JavaScript a plain `<table>` of links (`hrefFor(day)`), with the month's
   arrows as links too; after hydration (`useSyncExternalStore`) the APG date grid: `role="grid"`, one day in the tab
   order (the focused, else the chosen, else today, else the first day that can be chosen), the keys of `calendarMove`,
   Enter and Space choose, crossing a month asks `onMonthChange`. The week starts from B1's `weekStart(locale)`
   (Monday in de, Sunday in en, whose likeliest region is the US, Saturday in ar; pinned, so server and browser agree). Weekday heads are short in de and en, narrow in ar, with the full names
   for screen readers. A day that cannot be chosen is struck through with an en dash below and its word in the name,
   `aria-disabled` and still reachable by the keys; days before `min` or after `max` are quiet text, not struck. The
   chosen day: `aria-current="date"`, `aria-selected`, a check and a 2 px frame on the selected fill; today: no frame
   (frames are the choice's alone, so today never reads as chosen), a bold number and a dot under it in the mark slot
   (a glyph, kept by forced colours; ADR 0110 §18), and its word in the name. A month arrow that cannot be used keeps its place. The month's name is a
   polite live region.
4. **`Stepper`** (an `<ol>` of labels, `aria-current="step"`, done steps with a filled check and their done word (de "erledigt") for
   screen readers, the current one a 2 px ring) and **`SelectionSummary`** beside it, never inside the `<ol>`: the
   choice so far (two lines at most) and one "Ändern" action, a link or a button.
5. **`Combobox`**: the APG combobox with a listbox, on `FieldShell` (label, hint, error, live count of results).
   ↓/↑ open and move, Enter takes, Escape closes then clears, a hidden input carries the value for forms. It filters with
   `filterCommands`; `normalizeQuery` now also folds Arabic (alef forms, alef maqsura, ta marbuta, tatweel, harakat
   through NFD) and Arabic-Indic and Persian digits to Latin, so "الاسكندريه" finds "الإسكندرية" and "munchen" finds "München". The
   active row is an outline (`focus-field`), so forced colours keep it.
6. **`AddToCalendar`**: a `Menu` of text names with neutral glyphs (no third-party logo), each item a link (`href`,
   opens in a new tab) or an action (`onSelect`, the `.ics` download). `Menu` gained `href` items and `tone`.
7. **`tone="creator"`** on `TimeSlotGroup`, `Calendar`, `Stepper`, `SelectionSummary`, `AddToCalendar` and `Menu`,
   with the mapping of D2.1.6 (a creator menu is not portalled, so it keeps the theme's variables).

**/design.** "Bausteine v3" gains the combobox (twelve cities, in every build) and, only with `NEXT_PUBLIC_BOOKINGS=1`
(`bookingsEnabled`, as B1 gates the booking icons), a booking walk with sample data: the stepper and its summary, March
2027 (Sundays closed, four days sold out, today the 8th, the 10th chosen; the URL carries the day and month without
JavaScript), the times of the chosen day in Berlin, and an add-to-calendar menu (Google, Outlook.com, Microsoft 365,
an `.ics` file built by B1's `lib/ics.ts`). On phones the calendar and the times run edge to edge. A new last section, 13
"Creator-Ton in allen Looks" (after the AI run, which stays 12), renders each creator-capable piece in all 17 templates × light, dark, vivid (51 looks,
`data-creator-look`), the booking pieces again only with the flag; it is a client-only island (`next/dynamic`, no SSR),
drawn only once its place comes within a screen of the window, so neither its HTML nor its code is in `/design`'s
first load and a visit that never scrolls there pays nothing for it. Words in `design.kitV3.*` and `design.creatorTone.*`, de,
en and ar. `UI_COMPONENT_MODULES` 30 → 35.

**Production shape.** `e2e/production-shape.spec.ts` has three new rows: `/de`, `/en` and `/ar/design` show no booking
picker (no piece, no grid, none of three of their words) once both islands have rendered. The forced run
(`check-production-shape-forced.mjs`) proves all three fail with the flag on: 53 of 54 rows fail, as they should.

**Found while verifying.**

- **The /design kit island is invisible without JavaScript** (from the first half). Its `next/dynamic` island with SSR
  sits inside the section's `<Suspense>`, so Next streams it as a hidden segment (`<div hidden id="S:0">`) that only a
  script moves into place. The calendar's markup is in the HTML (the e2e test reads it there and counts its links with
  JavaScript off), but a reader without JavaScript does not see the section. A booking page must render the calendar
  in the page's own tree (B4); /design is a showcase, so it stays.
- **The gallery first sat before the AI run** and pushed it down once it rendered (51 looks): a `#ai-run` link
  landed elsewhere and the run, which plays once in view, never started (`ai-specimen-a11y.spec.ts` caught it). It is
  the page's last section now, so it only grows the page's end.
- **The site header runs 4 px past a 320 px window** (the language switcher). Not the kit's; the new spec measures
  its own section against the page's box.
- The Google sign-in guard (`no-google-sign-in.test.ts`) now allows "Google Calendar / Kalender / تقويم Google".
- Without the flag the booking specimens' code is still in `/design`'s lazy chunk (the flag is a module constant,
  which Turbopack does not drop across modules), and their words in the page's messages, as for every message; nothing
  of them renders (the production-shape rows above).

**Verified (D2.2, second half).**

Measured on `claude/blissful-maxwell-on7tl4` on 2026-12-20, demo build, against the head before the change
(`f392a93`):

- **Gates.** `pnpm lint` (token guard included) and `pnpm typecheck` pass. `pnpm test`: config 88, tokens 100, blocks
  596, ui 128 (35 new in `packages/ui/test/kit-v3-pickers.test.tsx`: the rules, the day arithmetic, the key model in de
  and ar, the calendar's server markup and its grid after hydration, the times, the stepper and summary, the combobox
  and the Arabic folding, the add-to-calendar menu) and web 4,171 passed (5 skipped), 0 failed.
- **Production build.** `next build` passes with and without the flag; no secret in `.next/static`.
- **Route budgets.** `check-route-budgets.mjs` passes; no ratchet moved. No new piece is in any first load; `/design`'s
  first load 542.1 → 542.1 KB, its lazy chunks 155.6 → 173.9 KB (the pickers and the gallery). `Menu` (link items, tone)
  and the palette's folding grew the shared chunks: median +0.3 KB over 72 routes; `/app/design` 489.5 → 489.8 of
  497.2, editor 517.9 → 518.2 of 526.2, settings 480.2 → 480.6 of 488.7, media kit 492.0 → 493.2 of 499.6, the team
  console's routes +0.9 to +1.1.
- **Playwright, `e2e/kit-v3-pickers-app.spec.ts`** (flag on, desktop and mobile): 142 passed, 2 skipped (the touch
  measure runs on mobile only, the review pictures on desktop only). It covers axe (WCAG 2.2 AA) on the section at 320,
  360, 390, 768, 1024 and 1440 in de, en and ar, light and dark, with no element of it outside the page; motion both
  ways; the console palette in de and ar; the open listbox and the open menu; the creator tone gallery (51 looks, axe in
  de, en, ar with motion both ways, the Laufbahn dark edge in the text colour); the page in dark; forced colours in de
  and ar, light and dark (Segmented, the combobox's active row, the calendar's chosen, plain, sold-out and today days,
  the times' 2 px and check, the stepper's rings, the focus outline); the APG walk in de and ar (mirrored arrows,
  clamping at `min`, a sold-out day reached but not chosen, Home/End, PageDown/PageUp with the heading, Enter and
  Space, the URL unchanged, the month arrow); the times, combobox and menu by keyboard (the Google link's UTC times);
  the server HTML and JavaScript off; reduced motion (nothing moves) and with motion (only the menu pops in); a
  44 × 44 px hit area for every control on a touch phone, at 412 and 320.
- **Playwright, without the flag** (`kit-v3-pickers-app`, `kit-v3-app`, `design-system-v2-app`, `a11y`,
  `ai-specimen-a11y`, `home`, `icons-rtl-app`, `palette-app`, `security-headers-app`): mobile 568 passed, 16 skipped,
  0 failed; desktop 597 passed, 13 skipped, 3 failed, all three `ai-specimen-a11y.spec.ts:84` (the AI run did not
  start within 40 s). That test is flaky before this change too: run alone three times per locale it failed 1 of 9 at
  `f392a93` and 2 of 9 with this change; the rerun of the four /design specs together after the last change passed
  123 of 123 (7 skipped), the AI run test included. Opened in a plain browser the run starts every time (9 of 9);
  what holds it in the test is not found yet.
- **Production shape**: 54 of 54 rows pass on the production-shape build (twice); with the flags forced on, 53 of 54
  fail (run before the rows scrolled to the gallery; the rows' piece count fails the same way).
- **Screenshots** of every piece at 390 and 1440 in de and ar, light and dark, the console calendar, the section, and
  four creator looks (Daylight light, Laufbahn dark, Nocturne dark, Marquee vivid) in de and ar, looked at. Looking found
  the times' note pulled into their legend (a negative margin; fixed), four slots per period breaking 3 + 1 on a phone
  (four columns from 320 px of the group's own width now, and the specimen edge to edge), days before `min` struck
  through as if closed (fixed), the combobox wider than the fields above it (now one column of their grid), and the
  site header crossing the gallery's pictures (a capture artefact; the spec hides it).

## Verified (D2.1 and B1.6)

Measured on `claude/blissful-maxwell-on7tl4` on 2026-12-20, demo build (no Supabase variables):

- **Gates.** `pnpm lint` (token guard included) and `pnpm typecheck` pass. `pnpm test`: config 88, ui 56, blocks 596,
  tokens 100 and web 4,171 passed (5 skipped), 0 failed. `pnpm check:tokens-drift` (iOS regenerated) exits 0.
- **Goldens (GOLDEN=write, intended).** `markup-golden.json` and `kit-golden.json` were rewritten. All 356 rendered
  dumps (313 pages, 43 kits) differ from the B1 head, and every difference is one of three things: the creator root's
  new style variables (`--creator-accent-edge`, the pinned `--text-*` scale, `--wrap-*`), the removed `rtl:` classes,
  and `uppercase-latin`. With those normalised, 0 dumps differ.
- **Production build.** `next build` passes, and no secret is in `.next/static`. The built CSS has one `@font-face` per
  Plex weight (400, 500, 600 and 700, family `arabicPlex`).
- **Route budgets.** `check-route-budgets.mjs` passes. CSS grew by about 0.3 KB, from the language blocks and the
  tracking variables: `/[locale]/app` 336.9 → 337.1 KB of 350, `/[locale]/signup` 340.9 → 341.3 KB of 346.8 (ratchet),
  editor 516.8 → 517.1 KB of 526.2, and HTML `/de` 55.4 → 55.7 KB of 60. Creator page code fell by 0.1 KB
  (`/[locale]/p/[slug]` 34.1 KB of 35.0).
- **Playwright** (`a11y`, `hero-first-view-app`, `home`, `dashboard-polish` with reflow at 320, `laufbahn`,
  `referral-signup`, `dashboard-layout-app`, `team-fixes-app`, `admin`, `admin-polish-app`, `arabic-type-app`,
  `design-system-v2-app`):
  - desktop: 574 passed, 8 skipped, 3 failed;
  - mobile: 485 passed, 24 skipped, 1 failed;
  - every failure also fails on the D1 baseline, with the same values: `hero-first-view-app` ar Shop at 360×640
    (642.625 > 641), and on desktop `laufbahn` :374 (alt text) and :507 (the still keys);
  - production shape (`production-shape.spec.ts` on `build-production-shape.mjs`): 51 of 51 passed.
- **Arabic.**
  - The arabic-type e2e checks three things:
    - `/de` asks for no file of the Arabic block, although it shows Arabic words;
    - `/ar`'s body and h1 stacks start with `arabicPlex`;
    - `CSS.getPlatformFontsForNode` names IBM Plex Sans Arabic for the h1, its letter-spacing is 0, and each Arabic file
      is asked for once.
  - In a fresh browser at 390 and 1440 px:
    - `/de`, `/en`, `/de/signup`, `/de/login` and `/de/funktionen` ask for no Arabic file;
    - `/ar` and `/ar/signup` ask for Plex 400, 500, 600 and 700.
  - The `/ar` h1 is 28 px at 390 and 56 px at 1440, with letter-spacing `normal` (it was −0.84 px and −1.68 px).
  - Sideways scroll is 0 px on `/ar`, `/ar/signup`, `/ar/login`, `/ar/funktionen`, `/ar/hilfe` and `/de` at 320, 360
    and 390, and on `/ar/design` and `/de/design` at 360 and 390. `/design` scrolls 4 px at 320 in both languages; on
    the B1 head it scrolled 6 px, so this predates the change.
- **Screenshots.** Before and after, at 390 and 1440, of `/de`, `/ar` (fold and full page), `/de/signup`,
  `/ar/signup`, `/ar/app` and `/ar/admin` (demo team code), reviewed:
  - Arabic letters render in Plex, and no word is clipped;
  - the signup and dashboard greetings are 24 px at 390 (`h2`'s phone end; they were 28);
  - the German hero keeps 28 px at 390 and 56 px at 1440.

## Review of B1 + D2.1–D2.2 (fixes)

A review of `eada1ac..c79cd14` found sixteen problems; the fixes, each with a test that fails without it:

- **Creator focus outline (WCAG 2.4.7, 2.4.11).** The creator-tone pieces set `[--color-focus:var(--color-creator-fg)]`;
  `--color-creator-fg` is an `@theme inline` variable declared on `:root` as `var(--creator-fg)`, invalid there and
  inherited invalid, so the outline fell back to none. They now read `var(--creator-fg)` (button, card, calendar, combobox,
  field shell, menu, radio card, stepper, time slots). `src/app/inline-theme-vars.test.ts` refuses a `var()` of any
  `@theme inline` indirection in the kit or the app; `kit-v3-pickers-app` tabs into a creator radio card, field and both
  buttons (and, with bookings on, a day and a time) in Nocturne light, Laufbahn dark and Marquee vivid, de and ar, and
  expects a 2 px solid outline in the look's text colour.
- **Times without JavaScript.** `TimeSlotGroup` drew the chosen look from `value`, so a tap without JavaScript moved
  the radio but not the frame, fill or check. The look is now `has-checked:` on the label and the check shows through
  `group-has-checked/slot:` (2 above). Unit: the labels' classes do not depend on `value`; e2e: a copy of the specimen
  with no React behind it moves frame and check with a click.
- **Home/End** stay in the month (1 above): unit rows for the first and last rows in de and ar, and a year of days.
- **`RadioCard`** in the product: `accent-primary` and a 2 px `border-primary` frame (7 and "Taken forward from D2.3").
- **Today** is a dot and a bold number, no frame (3 above; ADR 0110 §18).
- **Reflow at 320.** The site header's switches stuck out 4 px on `/design` and `/directions`: the row is `gap-2 px-4`
  below 640 px and the switches' group `min-w-0 gap-1`. The creator playground's swatch grid then showed 1 px in de
  (four hex values and a link's words): two columns on a phone and `grid-cols-1` tracks. `dashboard-polish.spec.ts`
  G.3 now also measures `/design` and `/directions` at 320 in de and ar (the page and every element of the header row).
- **Bookings build guard** (ADR 0110 §16): `capture` passes only off Vercel and outside production, and the flag in a
  production build (`VERCEL_ENV=production` or `LAUNCH=1`) without real accounts fails ("Buchungen brauchen echte
  Konten"). `VERCEL` and `VERCEL_ENV` are declared in `turbo.json`. The forced production-shape run (real accounts,
  `tem`) still builds.
- **`weekStart`** is pinned for de, en and ar through their likeliest regions and for AT, CH, US, GB, IE, EG, SA and AE,
  so a server and a browser without `Intl.Locale` week info agree (`en` stays Sunday first); a test deletes the week
  info and expects the same answers.
- **Zones.** `isTimeZone` lets `Intl` judge a name and refuses only bare offsets, so EST5EDT, W-SU or GB-Eire work.
- **Calendar files.** `mailto()` refuses an address with a C0, DEL or C1 character; the fold test checks every
  physical line for a lone surrogate and the bytes for U+FFFD, with the emoji moved across the 75-octet edge (it fails
  with a fold that walks UTF-16 units).
- **Lint.** `RTL_TYPOGRAPHY` also catches `rtl:!tracking-*`, `rtl:tracking-*!`, `[dir=rtl]:`, `[dir="rtl"]:` and
  `in-[[dir=rtl]]:`.
- **CI.** A job `e2e-bookings` builds with `NEXT_PUBLIC_BOOKINGS=1` and runs `kit-v3-pickers-app` and
  `design-system-v2-app` on desktop and mobile; the main e2e job and the production shape stay flag-free
  (`lib/flags.test.ts` reads the workflow).
- **SA-8** had not been run; it is now (below).

**Verified (review fixes).** Measured on `claude/blissful-maxwell-on7tl4` on 2026-12-20:

- `pnpm lint` and `pnpm typecheck` pass; `pnpm test`: config 95, blocks 596, ui 130, tokens 100, web 4,181 passed
  (5 skipped), 0 failed.
- `next build` passes with and without the flag; no secret in `.next/static`. Route budgets pass, no ratchet moved;
  `/design` first load 542.1 KB, its lazy chunks 166.9 KB.
- Playwright, demo build without the flag (`kit-v3-pickers-app`, `kit-v3-app`, `design-system-v2-app`, `reports-app`,
  `a11y`): desktop 539 passed, 11 skipped; mobile 540 passed, 10 skipped; G.3 at 320 (`/design`, `/directions`, de and
  ar) 4 passed on the last build, where it had failed with 1 px in de before the playground's fix.
- Production shape (`VERCEL=1`, `VERCEL_ENV=production`): build passes, 54 of 54 rows pass; forced with real accounts,
  payments, manual publishing, bookings and `tem`, the build still passes and 53 of 54 rows fail as they should.
- Playwright, build with the flag (`kit-v3-pickers-app`, `kit-v3-app`, `design-system-v2-app`): desktop 118 passed,
  2 skipped; mobile 119 passed, 1 skipped.
- **SA-8.** An s3 set written from a worktree of `eada1ac` (demo build, same machine and browser, the ADR 0097 masks),
  compared with this head: 48 of 102 captures byte-equal. The 54 that differ are all named: the 48 Arabic template
  captures (17 poster and 7 portfolio templates, 390 and 1440) and `ar-p-karim-almansour` (390, 1440) differ by the
  Arabic product face (Plex declared once, 400 to 700) and Arabic tracking at 0em (the Daylight live pill's
  letter-spacing 0.56 px → normal; Logbuch's project caption at weight 500 wraps one word more, so the two phone
  captures of Logbuch and Laufbahn's portfolio are 37 and 21 px taller); `de-p-messi` and `de-p-fc-kiezkicker` (390,
  1440) differ only in the concept bar's two icons, `text-fg-secondary` at 68 % (D2.1's ramp; at most 9 of 255 per
  channel). No German template capture changed.

## Carry-over fixes (2026-12-20)

Five defects that earlier phases left open, each reproduced first:

- **Events dialog, three live regions** (`dashboard-fixes-app.spec.ts:82`, desktop and mobile). Two of the three are
  the tour-dates panel's own (its search's result count; what a connect or update did), empty until their moment and
  never speaking at once: not a defect. The defect was beside them: every info or warning note of the panel was a
  `role="status"` as well, so a note that appears with a state ("no dates", "capped", the pasted link's hint) spoke
  over the panel's status line or the Add sheet's ticket notice. Notes carry no live role now; only a problem stays
  `role="alert"`. The test asserts the ticket notice is the one status with words, among exactly three.
- **Arabic Shop under the first view** (`hero-first-view-app.spec.ts:55` ar). Re-measured after tokens v3: at 360 × 640
  Elijah's Shop ended at 642.625 px; its subtitle needs 239 px in Plex Arabic of the 212 px the button gives it, and
  its title stands on `leading-normal` (27.9 px, for the dots below the last line). That line box already holds about
  2.25 px more space below the title than Latin's, so the link's 2 px gap goes in right-to-left text (`rtl:gap-0`,
  `poster/cards.tsx`): the Arabic Shop ends at 640.625 (663.7, 648.9, 664.4 and 915.0 at 375 × 667, 390 × 664,
  390 × 844 and 768 × 1024). de and en are untouched; the markup golden changes in 241 of 313 fingerprints by that class
  alone. SA-8 was not rerun: the Arabic captures with a link button will differ by 2 px per button, the German ones not.
- **plan-app flakes** (`:117`, `:204`). No contrast defect at rest: axe met the pushed pane's `animate-page-in` and the
  closing toast's `animate-fade-out` half-way. The spec's axe calls `settle()` (`e2e/matrix.ts`) first.
- **Greeting with a 30-letter username** (team console Overview). At 320 px "Hallo <name>" widened the page to 439 px
  (de) and 453 px (ar), ran under "Neue Seite" and pulled the lead and the activity rows with it. The screen title (team
  area and dashboard shell) and the activity sentence take `wrap-anywhere`. `admin-phone-app` has a reflow test: de and
  ar, 320, 360 and 390 px, nothing past the screen, greeting and lead within their boxes and clear of the button.
- **Arabic in the monospace face** (`/design`). Geist Mono has no Arabic letters; the system monospace face they fell
  to drew them one by one ("(الإطار بلون النص) داكن ،Laufbahn"). The translated words in `font-mono` across the app now
  take the page's face: the kit's creator-tone captions, the showcase's states and "Variant" column, every Specimen
  label, the button-shape captions, the poster and gallery prototype dashboards' clicks, the stage dashboard's delta,
  and a code box's "Code sample" fallback; the font-pairing specimen sets its Arabic sample in the pairing's Arabic
  companions first (`arabicStacks`), as a creator page does (Tech's body is Geist Mono). Guards:
  `src/app/mono-latin-only.test.ts` (no translator call among a `font-mono` element's own words) and
  `design-system-v2-app` (no element on `/ar/design` with Arabic in its own text starts its stack with a monospace
  face; 50+ elements counted).

**Verified (carry-over fixes).** Measured on `claude/blissful-maxwell-on7tl4` on 2026-12-20, demo build:

- `pnpm lint` (token guard included) and `pnpm typecheck` pass; `pnpm test`: config 95, tokens 100, blocks 596, ui 130,
  web 4,183 passed (5 skipped), 0 failed. `next build` passes; no secret in `.next/static`; route budgets pass, no
  ratchet moved (`/design` 542.2 KB, editor 518.2 KB of 526.2).
- The touched specs (`dashboard-fixes-app`, `hero-first-view-app`, `plan-app`, `admin-phone-app`,
  `design-system-v2-app`), desktop and mobile, three runs: 113 passed, 47 skipped (stub and `@real`), 0 failed each.
- Once each: `event-feeds-app`, `icons-rtl-app`, `console-theme-app`, `dashboard-polish` (G.3 reflow at 320
  included), `admin-polish-app`: 93 passed, 16 skipped; `kit-v3-app` and `a11y`: 897 passed, 1 skipped.
- Production shape (`build-production-shape.mjs`, `VERCEL_ENV=production`): build passes, 54 of 54 rows pass.

## SA-8 rerun (2026-12-20, review of B2 and B3)

The carry-over fixes left SA-8 unrun after 4b8ad37 (the Arabic link gap), and phase L (4bf4700, Laufbahn as server
components) and B2's 691112d (the portfolio sample's booking project at `/terminbuchung`) came after it. Rerun on
`claude/blissful-maxwell-on7tl4` at `c4739ff`, demo build (no Supabase variables, no flag), the same machine and
Chromium (`/opt/pw-browsers/chromium`), against a copy of the s3 set written from `eada1ac`:

    PORT=3100 BASELINE_SET=s3 V8_BASELINE_DIR=<copy of /root/linkyo-s4m-baseline> \
      PW_CHROMIUM_PATH=/opt/pw-browsers/chromium \
      npx playwright test e2e/portfolio-baseline.review.spec.ts --project review --trace off

- **48 of 102 byte-equal**, the same 48 as before: every German template capture (17 poster and 7 portfolio
  templates, 390 and 1440). The 54 that differ are the 54 named above.
- **Against the run recorded above**, 38 of the 54 changed, each named:
  - **Arabic link-button gap** (4b8ad37): 36 captures, the 17 Arabic poster templates on the music sample and
    `ar-p-karim-almansour`, 390 and 1440, are 4 px shorter: two link buttons with a second line, 2 px each. Rows above
    the first such button keep their place, rows below it move up by 2 px and rows below the second by 4 px. In some,
    bands above the first button (a video's caption, the short videos' badges) differ by 1 or 2 of 255 in place. The
    proof: the same head built without `rtl:gap-0` gives all 54 differing captures byte-equal to a run made after
    2847ff6, those bands included.
  - **Laufbahn's figures** (2847ff6, a carry-over fix after the recorded run): `portfolio-laufbahn-ar` 390 and 1440
    differ from it only in the figures row ("3", "40+", "9" keep the display tracking; 1,058 and 1,742 pixels).
- **Unchanged since the recorded run:**
  - **D2.1's role values:** `de-p-messi` and `de-p-fc-kiezkicker` (390, 1440) are byte-equal to it; against `eada1ac`
    only the concept bar's two icons differ (`text-fg-secondary` at 68 %, at most 9 of 255).
  - **`/terminbuchung`** (691112d) changes no capture: the booking project of the portfolio sample is in every
    `portfolio-*` capture, but its address is only the link's target. `portfolio-*-de` are byte-equal to `eada1ac`,
    and `portfolio-*-ar` are byte-equal to the recorded run except Laufbahn's figures.
  - **Laufbahn as server components** (4bf4700) changes no capture: `poster-laufbahn-de` and `portfolio-laufbahn-de`
    are byte-equal to `eada1ac`, and the Arabic Laufbahn captures changed only by the two causes above. Laufbahn's own
    set of 120 is byte-equal too (ADR 0069).
- **The set is stored.** `/root/linkyo-s4m-baseline` holds this s3 set from `eada1ac` (102 PNGs, README and
  `SHA256SUMS`; `sha256sum -c`: 102 OK). The folder the programme names for SA-8 was not on this machine, so the
  earlier run compared against a scratch copy. Compare against a copy, never the folder.

## SA-8 rerun (2026-12-22, release of the clips)

Run on `live-int` (the live release `6965554` merged with the clips at `2301ae4`), demo build, the same machine and
Chromium, against a copy of `/root/linkyo-s4m-baseline` (`sha256sum -c`: 102 OK), on port 3108:

    PORT=3108 BASELINE_SET=s3 V8_BASELINE_DIR=<copy> PW_CHROMIUM_PATH=/opt/pw-browsers/chromium \
      npx playwright test e2e/portfolio-baseline.review.spec.ts --project review --workers=2 --trace off

- **At the merge (`cbc2a40`): 25 of 102 byte-equal, 77 differ.** The 54 named above, and 23 more:
  - **The row of shorts, 4 px past the column** (`f79431e`, from the clips): the 17 German poster templates at 1440,
    where the row's cut card ran 4 px further (to x 1003 for most), and the 17 Arabic ones at 1440 moved by the same
    4 px, mirrored (they are among the 54, but no longer equal to the live release's captures). The list of every row
    of shorts reached 4 px out on both sides from `layout.prose`. Fixed in `7ba92d9` (ADR 0094, "The founder's look
    at the preview", the paragraph on an own clip's pause button after "A row of own clips without products"): the list
    reaches out only on its start side and the last card keeps the 4 px as its margin, so the row ends on the column's
    edge.
  - **The hero's figures pack from the top** (`0a77f2c`, already in the live release): the 6 German portfolio
    templates at 390 that set figures under a label which wraps (`folio`, `grundriss`, `leuchttisch`, `logbuch`,
    `tiefdruck`, `werkbogen`). A label that wraps no longer lifts its value above the others: 1,083 to 1,144
    pixels in one figure's box of about 48 by 55 px, and 2,858 pixels across `logbuch`'s row (191 by 71 px). This is
    the intended change ("the values share one line") and was not recorded here before. The live release's captures
    of these six are byte-equal to the merge's.
- **After the fix (`7ba92d9`): 42 of 102 byte-equal, 60 differ**: the 54 named above and the 6 portfolio captures of
  `0a77f2c`. All 60 are byte-equal to the captures the same run made on the live release `6965554`, so the clips
  change no picture of this set. The 17 German poster captures at 1440 are byte-equal to `eada1ac` again.
- **Ports.** The set was written on port 3100, and both runs here (the merge and the live release) used 3108. In
  Laufbahn's own set the port shows, in the example pages' QR code from 1024 px (ADR 0069, update of 22 Dec 2026).
- The stored set is unchanged; the comparison ran on a copy.

## D2.3–D2.7 — Adoption

Every existing screen moved onto the tokens and the kit above (programme phase "D2 rest").

### One kit (D2.3)

1. **Fields, switches, cards and headings come from the kit.** `SelectField` and the dashboard's own `TextArea` are gone;
   the dashboard keeps `TextAreaInput`, a thin wrapper that adds its words and its counter. `SwitchRow` and
   `SwitchListRow` are one row (`features/app/switch-row.tsx`). 130 surfaces built from classes became `Card` or
   `EmptyState`. A hand-built card is a lint error (`linkyo/no-hand-built-card`); what is no card stands with its reason
   in `packages/config/eslint/kit-exceptions.js`, or in a comment on its line. The rule reads one element at a time: a look
   put together from a constant of another file, or from classes of two nested elements, gets past it.
2. **The booking screens went through the same codemods.** Only the visitor's manage page still draws the kit's look by
   hand: its island may weigh 12 KB, and `Card` would bring the kit into it.
3. **What switches the whole content below it is `Tabs`** (in the team console: one customer, orders, reports, referrals,
   a prepared page). What filters a list or sets something stays a `Segmented`. The console gets the one panel fade that
   `Tabs` has had since D2.2; the dashboard gets no motion it did not have. Tabs share the width out where that fits and
   scroll in their strip where it does not: none gets narrower than its words. `TabsRoot` around a screen is a real box,
   never `contents`, or Next.js opens the page at its end.
4. **`Card`, `muted`, has no frame at all.** It carried an invisible one, 1 px on every side; only `/design` used it.
   The dashboard's two dashed boxes (an empty page, an empty Work screen) took the kit's corners with `EmptyState`: 28 px, as
   every dashed box has had since D2.2, instead of 20.

### One icon per meaning (D2.4)

5. **Screens take a meaning from `@linkyo/ui`, never a glyph from `lucide-react`** (`linkyo/icons-from-kit`, an error).
   `icons` holds the shared vocabulary and is one object, which every page with an icon loads whole. A meaning of one or
   two screens is therefore a single export of `packages/ui/src/glyphs.ts` (`themeLightIcon`, `hostingIcon`, …). The one
   exception is a table of pictograms for content (a page kind, a block type), a file of its own named `*-icons.ts`. The
   rule covers every way in: an import, a re-export, `import()` and a glyph's own file.
6. **`DIRECTIONAL` lists the 15 glyphs the product draws** instead of 55. `packages/ui/test/directional.test.ts` holds the
   55 and compares glyphs, not names (lucide exports most of them under several). It fails when a screen draws one of them
   that the set does not know, and when a drawn glyph has a direction in its name (`Left`, `Forward`, `Indent` …) that
   nobody has placed in one of the test's two lists, mirrors or stays.

### Light, dark, Automatic (D2.5)

7. **Three choices everywhere.** The website's switch offered light and dark only, so whoever had touched it once could
   not hand the look back to the device there. It offers Automatic as Settings does, and shows it until somebody picks
   another. The switch reads what the page wears (`<html data-theme>`), not what is stored, so it is right as well where
   the browser stores nothing.
8. **The browser's bars follow the choice.** `theme-color` came in two metas chosen by the device's setting, so a dark page
   on a light phone had a white bar. `lib/theme-script.ts` flips the `media` of that pair ("all" and "not all"), never the
   `content`: React recognises the server's metas by it and would add a second pair.
9. **The same look in every tab and after Back.** The script follows the `storage` event (before, the switch in a second
   tab moved and the page did not) and `pageshow` of a page the browser kept in memory. Next.js answers a page that says
   "not found" while it renders with an empty document, and React does not run the script it creates there: the not-found and
   error pages run it once before the paint (`lib/use-head-script.ts`; they load when they are shown, so no other page
   carries it).
10. **A screen with another ground adds a meta, it does not rewrite one** (`useBrowserColor`). The owner's view of the page
    and of the media kit wrote into the light meta of the pair: in dark the bar stayed the dashboard's.
11. Creator pages are untouched: their `theme-color` has no such query, and the script leaves it alone.

### Page changes (D2.6)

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

### /design (D2.7)

16. The page says what is true: no "Phase 0" badge, all 17 type roles with their fluid range, `page` and `exit` among the
    durations, the contrast checks counted from `auditPalette` instead of a number typed in, and nothing about a shadow
    level that ADR 0037 removed.

### What this replaces in ADR 0076

- §3: IBM Plex Sans Arabic declared twice, and two weights per family for the product's own type. It is declared once
  (400 to 700, B1.6) and comes first on Arabic pages. The creator pages' vendored companions keep their two.
- §4: the alias ban as a warning. It is an error, with 17 more names, and a direct import is one too.
- §5: `MEDIA_TRANSPORT` (only tests read it). The rule stays: media glyphs are `solid` and never mirror.
- §6: the list of shared parts; the kit of D2.2 stands on it.

Still in force: the companion per pairing and its `unicode-range`, one glyph per meaning, strokes in real pixels,
self-mirroring glyphs, and the button shapes.

### Review of D2.3–D2.7 (fixes)

A review of `98cb9a67..807be317` (without the merge `130dc570`) found eight points. Each fix has a test that fails without
it, the guides apart:

- **A prepared page opened at its end.** The tabs around the team's page editor were `display: contents`. Next.js looks for
  the first box of a new page to open it at its top, found none, and scrolled to the end whenever the editor was reached by a
  link or by making a page (phone 176 of 176 px, a filled page 553 of 554). They are a plain block now, and the bar still
  sticks to the end of the page. `console-tabs-app`: from the dialog and from the list, de and ar.
- **Tabs over each other.** Tabs that share the width out could get narrower than their words: with letters at 200 % the
  labels of reports and referrals ran into each other at 320 and 390 px. A tab keeps room for its words, and a strip that is
  too wide scrolls inside itself; the focus ring therefore lies inside the tab in every strip. The strip also moves to the
  focused tab: Chromium leaves one alone that shows in part, which cut off the end of every long strip before. Unit and
  `console-tabs-app`.
- **The theme switch without storage** and **the look on pages the browser draws itself:** points 7 and 9 above.
  `theme-app`: storage that cannot be read and storage that takes nothing new; an unknown example, an example's missing
  project and media kit, a team address without payments, and the website after the way home. The second fault was older
  than D2.
- **The mirroring guard:** point 6 above.
- **The kit's two rules** could be got round. `no-hand-built-card` now follows joined strings, constants of the file,
  template expressions and class maps, knows `nav`, `main`, `fieldset`, `span`, `table` and `blockquote`, and takes a framed
  quiet box with padding for a card. It found one: the page draft on the sign-up page, now `Card`, `muted`, so its hairline
  is gone. `icons-from-kit` also sees a glyph passed on, fetched later or taken from its own file. A name imported from
  another file cannot be followed.
- **Guides** that named files, imports and limits from before D2.
- **Specs of the phase that failed:** since `807be317` `console-tabs-app` counted the empty, hidden panels of `Tabs` too;
  `ui-fixes-app` and, with real accounts, `supabase.spec.ts` still looked for the radios that became tabs.

**Verified (D2.3–D2.7).**

Measured on `work/d2` on 2026-12-23, after the review's fixes; demo build (no Supabase variables, bookings off):

- **Gates.** `pnpm lint` (token guard included), `pnpm typecheck` and `pnpm test` pass at `e654a56f`: config 150, ui 143,
  blocks 635, tokens 102 and web 6,573 passed (6 skipped), 0 failed. After it only the kit's `TabStrip` changed (the
  strip follows the focus): the kit's units, its lint and the types passed again.
- **Production build** (`f980ba98`): `next build` passes.
- **Route budgets,** first load against the build before the phase (`18095e32`): no route of 82 is heavier, the median is
  3.2 KB lighter. `/app` 338.6 → 334.9 KB of 335.5, editor 519.4 → 517.3 of 526.2, `/app/design` 490.7 → 467.2 of 476.5,
  settings 480.8 → 479.9 of 488.7, media kit 494.2 → 491.6 of 499.6, sign-up 342.6 → 339.3 of 345.7; the HTML of `/de`
  57.5 → 57.1 KB of 60. The most went from `/kuendigen` (368.0 → 295.9) and `/melden` (377.3 → 305.5). Page code of the
  creator pages is unchanged; `/[locale]/p/[slug]` stays over its ratchet as before (35.0 KB of 33.9, Chili Massage).
- **Playwright** on that build, desktop and mobile:
  - team area, theme and kit (`console-tabs-app`, `theme-app`, `not-found-app`, `kit-v3-app`, `reports-app`, `admin`,
    `admin-phone-app`, `admin-polish-app`): 212 passed, 31 skipped, 1 failed. The failure was the new tabs test, which
    measured the page instead of the strip; corrected, `console-tabs-app` passes (12 of 12);
  - dashboard, website and creator pages (`design-system-v2-app`, `dashboard-polish`, `dashboard-fixes-app`,
    `console-theme-app`, `icons-rtl-app`, `settings-fixes-app`, `app-mode-app`, `creator-polish-app`,
    `portfolio-landing-app`, `home`, `pwa-app`, `portfolio-project-app`, `media-kit-app`, `ui-fixes-app`,
    `admin-orders-phone-app`, `admin-system-app`, `team-fixes-app`): 398 passed, 79 skipped, 3 failed. Two were the
    old radios named above (corrected, passed); the third is the media kit's 1.5 s wait under load, as in D2.2 (18 of 18
    when repeated);
  - `a11y` (axe, WCAG 2.2 AA), `touch-targets`, `focus-not-obscured-app` and `security-headers-app`: 879 passed, 14
    skipped;
  - `try-phone` and `client-errors-app` passed at `e654a56f`.
- **Pictures.** The review's fixes were compared before and after at 320, 390 and 1440 in de and ar and looked at: the page
  draft on sign-up (light, dark), the tabs of reports, referrals and a prepared page at normal size and at 200 %, a prepared
  page as it opens, an unknown example in dark. Changed: the draft's hairline, the tabs at 200 %, where the page opens, and
  the look of the unknown page.
- **The release's gates** (2026-12-23), on `db4f1e54`: the phase with the team's bookings of plan B8 joined, before the last
  two changes of the tab strip.
  - The demo suite whole, desktop and mobile: 3,420 passed, 5 failed. Four are the test of the tabs at 200 % named above;
    the fifth, `nav-panel-app` in dark, measured the links' colours while they still changed (120 ms after the switch of the
    scheme). The spec waits now: 16 of 16.
  - `supabase.spec.ts` with real accounts: 14 passed. The stand-in database (`stub-app`, `admin-hosted-app`,
    `admin-orders-phone-app`): 64 passed, and 10 with bookings on.
  - Bookings on, on `b77706f1` before the review's fixes: 454 and 4 passed; the production shape 106 rows, 105 of them
    failing when forced. Both were repeated after the fixes with the website phase on top: 150 and 4 passed, 110 rows,
    109 forced.
- **Not done:** a comparison of the pictures of every screen of the adoption; a real phone, Safari, Firefox, a screen
  reader.
- **Left as it was:** with letters at 200 % on a phone the team's header and phone bar still run together, and
  the reports page gets wider than the phone (its header and the cards' chips).
