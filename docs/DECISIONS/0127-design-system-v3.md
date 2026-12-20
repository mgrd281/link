# 0127 — Design system v3: tokens and kit

**Status.** Accepted (2026-12-20) for D2.1 (tokens v3) and B1.6 (Arabic product type) of
[the programme](../PROGRAMME.md); the D2.2 section (kit components) is filled by the kit build. D2.1.7 (the dark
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

## D2.2 — Kit components (to be filled by the kit build)

_Reserved for D2.2 of the programme: `FieldShell`, `TextArea`, `Sheet`, `Tabs`, `Card` v3, `RadioCard`,
`TimeSlotGroup`, `Calendar`, `Stepper`, `Combobox`, `Banner`, `EmptyState`, `AddToCalendar` and `tone="creator"`. The
kit build records its decisions, tests and screenshots here._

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
