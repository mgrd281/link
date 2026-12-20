# 0127 — Design system v3: tokens and kit

**Status.** Accepted (2026-12-20) for D2.1 (tokens v3) and B1.6 (Arabic product type) of
[the programme](../PROGRAMME.md); the D2.2 section records the kit's first half; its second half (the booking pickers) follows. D2.1.7 (the dark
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
   unavailable choice is disabled and says why in words. In the creator tone the radio is visually hidden and the chosen
   card is `border-emphasis border-creator-accent-edge bg-creator-accent text-creator-accent-fg` with a check glyph
   that holds its place.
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

**Pending (second half of D2.2).** `TimeSlotGroup`, `Calendar`, `Stepper`, `Combobox`, `AddToCalendar` and their
creator tone; the "Creator tone" section across all 17 templates (and the axe run across them); SA-2 at every matrix
width. The native radio of the default `RadioCard` keeps the browser's accent colour, as the console's `Choice` did;
a token accent for it is left to D2.3, because it would change the console's report sheet.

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
