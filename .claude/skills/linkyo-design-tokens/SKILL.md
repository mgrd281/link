---
name: linkyo-design-tokens
description: Linkyo's design-token rules. Use before writing or changing any UI in apps/web or packages/ui (colors, spacing, sizes, fonts, z-index, radii, borders and depth (Linkyo uses no shadows), motion), when adding a creator accent color or theme, or when ESLint reports linkyo/no-raw-design-values or an unknown Tailwind class.
---

# Linkyo design tokens

Every visual value comes from `packages/tokens/tokens.json`. App code never contains a raw value.
The build fails otherwise: ESLint runs the rule `linkyo/no-raw-design-values` and better-tailwindcss
reports unknown classes.

## Rules

- **No shadows. Ever.** Linkyo is flat (ADR 0037). No `shadow-*`, `drop-shadow-*`, `inset-shadow-*` or
  `text-shadow-*` classes, no `boxShadow`/`textShadow` styles, no `drop-shadow()` filters, no canvas
  `shadowBlur`, on any screen, creator page, share picture or iOS view. The tokens have no shadow scale,
  so these classes do not even exist; the lint rule and Stylelint reject them too (`shadow-none` and
  `box-shadow: none` stay allowed). A surface stands apart in one of three ways:
  - a hairline border: `border border-line` (cards, chips, menus, popovers, dialogs, sheets);
  - a stronger border: `border-line-strong` / `border-line-input` (fields, secondary buttons). A field's frame at
    rest is `border-line-input` (3:1, WCAG 1.4.11, ADR 0007; `line-strong` measures about 1.5:1), filled fields too
    (TextField `variant="filled"`, the claim form); `e2e/field-contrast-app.spec.ts` measures it in light and dark;
  - a step in the fill: a `bg-surface` tile on a `bg-canvas-muted` panel. A chosen tab or segment in a
    muted track is `bg-surface-elevated` + `border-line`; give every item `border border-transparent`
    so nothing jumps.
  - Drag and drop: the lifted item scales (`scale-lift`) and gets `border-primary`.
  - Creator pages: `border-creator-line(-strong)`. The button style saved as `shadow` is the "Card"
    style: `bg-creator-surface` + `border-creator-line`.
- **No underlines. Ever.** No `underline`, `hover:underline`, `underline-offset-*` or `decoration-*`
  anywhere (ADR 0041); the lint rule rejects them and Stylelint allows only `text-decoration: none`
  or `line-through` (old prices). Links: `text-link font-semibold` with `hover:text-fg` and a
  `transition-colors`; in the dashboard `hover:text-link-hover` (see "Dashboard palette"); on creator
  pages `hover:text-creator-fg`; keyboard focus shows `focus-ring`.
- **Buttons and focus that feel like an app (ADR 0059):**
  - The quiet partner of a primary action is `variant="tinted"` (`bg-tinted text-tinted-fg`, a soft
    teal fill), on `Button` and `IconButton`; not a white outlined button.
  - A lone primary action on the website (sign up, keep this page, see all) is `size="cta"` (56 px
    pill, semibold); on phones, pairs are equal and full width, stacked.
  - Text fields show focus with `focus-field` (the 2 px teal inside the field's edge) together with
    `border-focus`, never `focus-ring` around a framed field. Buttons and links keep `focus-ring`.
  - Grow a small control's tap area on touch with `before:absolute before:inset-0
    pointer-coarse:before:-inset-0.5` (and `relative`), as `IconButton` does.
  - On a phone every control has a hit area of 44 × 44 px: its own box plus that invisible extension.
    `e2e/touch-targets.spec.ts` measures it on the home page, the template gallery and a creator page (the
    box united with its `::before`, and the extension must not be clipped or covered). A control with a
    border needs a bigger inset (the extension starts inside the border); a `Segmented`, whose track
    scrolls sideways and so clips an extension, takes `touchSegmented` (`lib/touch.ts`) instead.
- **Sticky bars sit flush under the header** (`sticky top-16`: the header is `h-16`) on a solid
  `bg-canvas` band, so no content shows between them.
- **No raw colors, lengths or fonts** in `apps/web` or `packages/ui`. That rules out `#hex`, `rgb()`,
  `12px`, arbitrary Tailwind values like `p-[13px]` and `z-10`, and inline `style` lengths.
- **Use token utilities.**
  - Surfaces and text: `bg-surface`, `bg-canvas`, `text-fg`, `text-fg-secondary`, `border-line`.
  - Brand: `bg-primary` / `text-primary-fg`.
  - Creator pages: `bg-creator-bg`, `bg-creator-surface(-2)`, `text-creator-fg(-muted)`,
    `bg-creator-accent` / `text-creator-accent-fg`, `text-creator-accent-text`, `border-creator-line(-strong)`;
    `bg-creator-spot` / `text-creator-spot-fg` only as a pair, on one small element (ADR 0094).
- **Stacking:** `layer-*` utilities (`layer-raised`, `layer-sticky`, `layer-overlay`, `layer-modal`),
  never `z-*`.
- **Pattern:** `hatch` (`@utility` from `packages/tokens/scripts/build.mjs`): thin diagonal lines in the field border's
  colour (`line-input`) over the element's own fill. It marks closed time in Buchungen's week (`time-grid.tsx`, ADR
  0110 §14) beside a fill step and a word, never alone and never as decoration; it works in both palettes.
- **Sizes:**
  - spacing: the token scale only (`p-1`, `gap-3`; no half steps that the scale lacks);
  - controls: `h-control-sm|md|lg|xl`, `size-control-*`;
  - icons: `size-icon-*` via the `Icon` component's `size`.
- **Motion:** `duration-micro|standard|slow` (and `duration-page`, `duration-exit`, below) and `ease-standard`. Always add a `motion-reduce:` variant
  for anything that moves.
- **Springs and sheets (ADR 0056):** `ease-spring` + `duration-spring` are the iOS spring of
  `motion.spring` (response 0.35 s, damping 0.85) sampled into CSS `linear()`, so web and the Swift
  design system move alike. Use them for things that settle (a sheet, a pressed tab pill). Things
  leaving the screen use `ease-exit`. Ready-made: `animate-sheet-in`, `animate-sheet-out` (starts from
  `--sheet-drag`), `animate-fade-out`. Haptics: `haptic()` from `@/lib/haptics`, only on a user's tap.
- **Opacity:** `opacity-hover`, `opacity-pressed`, `opacity-secondary` (overlays use `bg-current`
  with these).
- **Radii:** `rounded-creator-button`, `rounded-creator-card`, `rounded-xl`. Depth: borders and fills only (see the first rule).
  The v3 roles name the use (ADR 0127): `rounded-control` (md: fields, buttons), `rounded-card` (lg),
  `rounded-panel` and `rounded-sheet` (xl), `rounded-chip` (full). New code takes the role, not the step.
- **Type roles (v3, ADR 0127):** `text-small` 14/1.45/400 (it was 500: a label that needs the weight says
  `font-medium` or uses `text-label`), `text-label` 14/1.3/500, `text-eyebrow` 12/1.3/600 with +0.04em, in capitals
  only in German and English, `text-body` 16/1.5, `text-prose` 16/1.65 (long reading), `text-title-lg` 24/700.
  `text-h2` (24–28 px), `text-h1` (28–36 px), `text-display` (40–56 px; `display-sm` 40 and `display-xl` 72 stay fixed) and `text-display-hero` (44–104 px) are fluid
  (`clamp()`), so check line breaks at 390 and 1440 when you use them on the website. Headings wrap `balance` and
  paragraphs `pretty` through the base layer (`--wrap-heading`, `--wrap-paragraph`).
- **Arabic type (B1.6):** `html:lang(ar)` sets `--font-sans` and `--font-display` to the Arabic stacks
  (`font.family.sans-arabic`, `display-arabic`: IBM Plex Sans Arabic 400/500/600/700 first, declared once in
  `apps/web/src/fonts.ts`). Letter-spacing runs through `--tracking-*`, which `:lang(ar)` sets to 0em, and a role's
  capitals come from `uppercase-latin` (capitals under `:lang(de)` and `:lang(en)` only). So **never** write
  `rtl:tracking-*` or `rtl:normal-case`: the lint rule rejects them. Arabic words on a German or English page (a
  language name, a greeting) take `font-arabic-island`, the system's Arabic face, so the page downloads no Plex file.
- **Where a rule of CSS goes (ADR 0137).** Classes first; what no class can say stands in `apps/web/src/app/styles/`: `base.css`
  (every page), `dashboard.css` (the dashboard and the team area), `marketing.css` (the website, `mk-*`), `poster.css` (what
  creator pages draw with, `poster-*` and `lb-*`). `globals.css` is all four, for everything under a language; creator pages have
  `creator.css` and the booking flow `b/[key]/booking.css`, which take the first and the last. Those two find no class by
  themselves (`source(none)`): code drawn there from a new folder needs an `@source` line, and `creator-sources.test.ts` names
  the file that has none.
- **Motion durations (v3):** `duration-page` (200 ms) for a page or panel change, `duration-exit` (160 ms) for
  something leaving; only where ADR 0061 and the motion rules allow motion at all.
- **Page changes (ADR 0127, D2.6):** only creator documents fade into each other (`app/creator-motion.css`, imported by
  their routes). The website does not (`@view-transition` there cost 60 to 200 ms of LCP on a slow phone, took the taps
  while it ran and doubled the heroes' own entrance), and the dashboard uses no `ViewTransition`: its overlay took 3 of 6 quick
  taps on "move down" when it was tried. Lists glide with `useFlip`, pushes use `motion-safe:animate-page-in`. Do not add either
  without new measurements and, in the dashboard, the owner's answer to ADR 0061.
- **Light, dark, Automatic (ADR 0127, D2.5):** `ThemeSwitch` always offers the three (`words` shows them beside the
  icons). No choice means Automatic; the switch reads what the page wears (`data-theme`), so it is right where the
  browser stores nothing. `lib/theme-script.ts` keeps `<html data-theme>` and the browser's bars in
  step: it flips the `media` of the `theme-color` pair, never the `content`. A page that sets its own colour gives a
  `theme-color` without a `prefers-color-scheme` query (creator pages) and is left alone; a client screen that shows
  another ground uses `useBrowserColor` (`features/app/use-browser-color.ts`), never a write into the first meta.
- **Print (the media kit, ADR 0095):** layout on paper only through `print:` variants, never container queries. The
  `@page` sheet, its margins (`tokens.print.margin`) and the running footer in the bottom margin boxes (address and
  page count at `tokens.print.type.footer`) are written in TypeScript from the tokens (`features/media-kit/paper.ts`),
  so no raw millimetre or point value enters CSS. `print-exact` (`@utility` in `styles/poster.css`, `print-color-adjust:
  exact`) keeps a fill on paper whatever the dialog says; use it only where the fill is the content (the kit's audience
  bars and availability chip). Dark and vivid templates print in the light palette of their own hue.
- **Button shapes (one rule, D-14):** every button is `rounded-md` (the default): in cards, lists,
  sheets, dialogs, toolbars and empty states. A pill (`rounded-full`) only for the footer of a
  step-by-step flow (welcome, checkout: Weiter / Zurück) and for the lone call to action of a
  website section (`size="cta"`). Round icon-only buttons (`IconButton` + `rounded-full`: a sheet's
  close, a rail's previous and next) carry no text and are not pills. Never mix both shapes in a row.

## Icons (design system v2)

- **One glyph per meaning.** Import the meaning from the registry, not a lucide name:
  `import { icons } from "@linkyo/ui"` → `<Icon icon={icons.analytics} />`. The registry
  (`packages/ui/src/icons.ts`) maps about 80 meanings (actions, ways through the product, states,
  areas, content, playback); /design#icons shows them all. It is one object, loaded whole by every page
  that draws an icon, so it holds the shared vocabulary only. A meaning of one or two screens is a single
  name in `packages/ui/src/glyphs.ts` (`import { upIcon, printIcon } from "@linkyo/ui"`). Need a new
  meaning? Look in both files first, then add it to the one it belongs to (`icons` also needs
  `ICON_GROUPS`), never a second glyph for an existing one. Lucide stays the only icon library; brand
  logos come from Simple Icons through `PlatformIcon`.
- **No direct `lucide-react` import** outside `packages/ui` (`linkyo/icons-from-kit`). The one exception is a
  table of pictograms for content (a page kind, a block type, a link's icon): a file of its own whose name
  ends in `-icons.ts`. The type `LucideIcon` is free everywhere. A new glyph that points along the line of
  text goes into `DIRECTIONAL`, or `packages/ui/test/directional.test.ts` fails; so does one with a direction in its name
  that the test's two lists (mirrors, stays) do not place yet.
- **Deprecated aliases are banned** (`no-restricted-imports` in `packages/config/eslint`):
  `AlertTriangle` → `icons.warning`, `MoreHorizontal` → `icons.more`, `BarChart3`/`ChartColumn` →
  `icons.analytics` (`ChartNoAxesColumn`), `Music2` → `icons.music`, `Briefcase` → `workIcon`.
  The rule is an error. Laufbahn's files are exempt (its rendering
  does not change).
- **Sizes and strokes.** `size="xs" | "sm" | "md" | "lg"` (12, 16, 20, 24 px; never a `size-3`
  override). `Icon` sets the stroke so it is `icon.stroke-sm` (1.5 px) at xs and sm, `icon.stroke-md`
  (1.6 px) at md and `icon.stroke-lg` (1.75 px) at lg on screen (`iconStroke(size)`), so small icons
  are as strong as the text beside them. Do not pass `strokeWidth` yourself.
- **Selected state:** `strong` (the token `icon.stroke-strong`, 2.25 px) together with a semibold
  label, in both tab bars; never colour alone.
- **Media transport** (play, pause, stop, skip) is always `solid` (`<Icon solid />`,
  `<IconButton solid />`), so a toggle never mixes a filled and an outlined glyph. It never mirrors.
- **Right to left.** Every glyph in `DIRECTIONAL` (arrows, chevrons, undo and redo, send, sign in and
  out, lists, panels, trends) mirrors itself inside `dir="rtl"` (`MIRROR_IN_RTL`; a `dir="ltr"` island in
  an Arabic page keeps its arrows; not `:dir(rtl)`, which the CSS minifier rewrites into `:lang()`
  selectors). So: **never** add `rtl:-scale-x-100`, never
  `[&_svg]:rtl:-scale-x-100` on a button, and never flip a button or a wrapper around an icon (a second
  flip undoes the first). For a glyph that must keep its screen direction pass `mirror={false}`.
  Draw a directional glyph through `Icon` (or `Button`/`IconButton`), never as lucide JSX: `Icon` marks
  it `data-icon-dir`, and `e2e/icons-rtl-app.spec.ts` checks on the main Arabic screens that each one
  is flipped exactly once (add a screen there when you build a new one with arrows).
- **Arabic companions of the creator faces (C-03).** Each pairing in `tokens.json` has
  `creator.pairing.<id>.$extensions["app.linkyo"].arabic` (`display` and `body`: family, face,
  weight); a template can override it with its own `arabic` (Nocturne: Rakkas). `{ "pairing":
  "arabic" }` would keep the Arabic pairing as it is, but that stack has no Latin face, so Latin
  letters, digits and signs fall to a system face; no template uses it (Laufbahn dropped it in ADR
  0069 round 6, review 3). On Arabic pages `resolveCreatorTheme`
  puts the companion first and the template's Latin stack after it; `theme.pairing` stays the
  Arabic pairing (name fitting, link cards and share pictures read it). The faces are vendored OFL
  files in `apps/web/src/assets/fonts/<family>/` (Arabic subset, at most two weights, `OFL.txt`
  beside them), declared in `apps/web/src/fonts.ts` with a `unicode-range` of Arabic letters plus
  the word spaces (U+0020, U+00A0, U+200C–2010; never a Latin letter or digit), `preload: false` and
  `adjustFontFallback: false`: German pages never download them, Latin letters skip them to reach the
  template's own face, and the gaps between Arabic words stay in the Arabic face. A companion whose
  subset lacks common letters lists a fuller Arabic face after it (`faces`: Readex Pro, then Plex).
  Add one: copy the woff2 and licence from `npm pack @fontsource/<family>` (never install it), add a
  `localFont` like the others, the `arabic` token, and extend
  `packages/tokens/test/arabic-companions.test.ts`; `apps/web/src/fonts.test.ts` reads the file's
  cmap and fails when the stack misses common Arabic, Persian or Gulf letters.

- **No face is preloaded where it is declared (ADR 0134).** `src/fonts.ts` says `preload: false` for every face, because next/font
  would put the hint into every page. Linkyo's own layouts call `preloadLinkyoFace()` (and `preloadArabicFace()`), a creator's
  pages `preloadCreatorFaces(theme, { only: "display" })`, the booking flow both of its faces.
- **`font-mono` on creator pages is for code** (`features/directions/poster/code-box.tsx`) or a pairing that names it. A
  duration, a price or a code takes `tabular-nums` in the page's own face.

## When a general design or motion skill says otherwise

The vendored skills (`ui-ux-pro-max`, `web-design-guidelines`, `motion`, `motion-design`,
`gsap-*`, `accessibility`, `performance`, …) give general advice. In this repository these rules win:

- **Flat, not shadowed.** Advice to add a shadow, an elevation scale, "shadow lift" on hover or a soft
  glow under buttons does not apply here: use a border, a fill step or a color change instead.
- **Values come from tokens.** Palettes, font pairings and spacing scales that a search suggests are
  ideas to discuss, not values to paste. Add new values to `tokens.json` first, then use the
  generated utility.
- **Motion is CSS first.** Use `transition`/`@keyframes`, scroll-driven animations and the
  `mk-*` utilities in `app/styles/marketing.css`, all timed with `--duration-*` and `--ease-*`. Add the `motion`
  or `gsap` package only when CSS cannot do the job (e.g. physics or a gesture). Even then, take
  durations from the tokens and honour `prefers-reduced-motion`, and record the new dependency
  in an ADR.
- **No third-party requests from pages.** No Google Fonts or CDN links, and no analytics or embed
  scripts by default. Fonts are self-hosted, as they are today.
- **Three languages, both directions.** German, English and Arabic: check every layout in RTL.

## Dashboard palette (ADR 0062)

The creator dashboard (`/app/*`) is black and grey; the website, sign-up, creator pages, the team area,
share pictures and iOS stay teal. Nothing changes in class names: inside the dashboard the same
semantic classes (`bg-primary`, `text-link`, `bg-selected`, `bg-tinted`, `bg-canvas-muted`, …) resolve
to the console palette. Its greys come from the cool `graphite` scale, never the website's warm `gray`.

- **Two markers.**
  - `data-console="frame"` on a screen's root element (the shell, `AppSplash`, the welcome flow)
    gives the palette to the whole window through `:root:has(…)`, so sheets, dialogs, menus, tooltips
    and toasts, which render in `<body>`, follow it. Use it only on a root that fills the window.
  - `data-console="local"` gives it to one subtree only (the owner's bar over "View my page", where
    the creator's page under it keeps its colours). Portalled surfaces opened from there (`Sheet`,
    `ConfirmDialog`, the toasts) get it only through `consoleSurface()` in `packages/ui`, when their
    caller passes `console` (ADR 0098): the one exception to "the kit never sets the marker".
- **Console values come in pairs.** A role gets the console palette through `console` *and*
  `consoleDark` in its `$extensions["app.linkyo"]`. The token build throws when one is missing (the
  console's light rule outranks the plain dark rule, so dark mode would turn light) and when a role
  has console and high-contrast values together. Read them in code as
  `tokens.semantic.<role>.console.light | .dark` (every role has them; unchanged roles repeat their
  own values).
- **No palette or tint classes under `features/app`** (`teal-*`, `gray-*`, `graphite-*`, `night-*`,
  `ink`, `white`, `tint-*` …): they would not follow the palette. Only the preview's phone bezel
  (`bg-ink`) and the QR code on paper (`bg-white`, `text-ink`, `fill-white`, `fill-ink`) are allowed.
  No `data-theme` there either: a light subtree would bring the teal roles back.
- **Links in the dashboard** are body coloured (`link` = `fg` there): a link is a standalone control,
  `text-link font-semibold` with an icon (chevron, arrow, eye or status glyph), and hovers with
  `hover:text-link-hover` (a lighter grey; outside the dashboard `link-hover` equals `fg`, so it
  behaves like `hover:text-fg`). No links inside running text, so no `t.rich()` that maps to `<Link>`
  or `<a>`. Never `text-link` with `hover:text-fg`.
- **Switch thumb:** on, the knob is `bg-primary-fg` (white on the black track; ink on the white
  track of the dark dashboard). Anything drawn on a `bg-primary` fill takes `text-primary-fg` too.
- **Logo:** `tone="mono"` inside the dashboard.
- **The creator preview** reads only `--creator-*`; never use the roles above in
  `features/directions/poster` or `features/directions/shared` (except the dashboard chrome in
  `template-picker.tsx`, `dashboard.tsx` and Linkyo's bar in `dock.tsx`).
- **Tests:** `apps/web/src/features/app/console-guard.test.ts` (the five rules above, as static
  checks), the "dashboard palette" tests in `packages/tokens/test/tokens.test.ts` (AA in both modes,
  graphite stays cool, the generated CSS blocks, iOS stays teal) and
  `apps/web/e2e/console-theme-app.spec.ts` (computed colours in the dashboard, in a portalled sheet,
  in dark mode, in the preview and outside the dashboard).

## Creator colors

- Creator pages are themed by `resolveCreatorTheme(config)` from `@linkyo/tokens/creator`. The config
  holds a template, accent, neutral, tint, mode, pairing, button style and button shape.
- The engine guarantees WCAG AA. It adjusts lightness, never hue, so any accent is safe.
- `mode: "auto"` (ADR 0133) is drawn as light; the pages add the dark palette of the same look as a CSS rule for visitors
  in dark mode (`features/creator/auto-mode.ts`). It works because every colour of a creator page is a `--creator-*` variable.
- **The spot** (`spot`, ADR 0094) is an optional second colour: a fill under its label, never text, a
  heading, an icon or a large background. The engine never moves it; its label is the accent, a
  near-black in the neutral hue or white (4.5:1), else the spot is dropped and `bg-creator-spot` /
  `text-creator-spot-fg` fall back to surface-2 and fg. A chip with a spot that is a control also needs
  `border-creator-line-strong` (a bright spot on a light page is about 1.2:1).
- Named accents live in `creator.swatch` in `tokens.json` and are read as `creatorTokens.swatches`.
  To add one:
  1. add `"name": { "$value": "#RRGGBB" }` under `creator.swatch`;
  2. run `pnpm --filter @linkyo/tokens build`;
  3. use `SW.name` (with `const SW = creatorTokens.swatches`). Hex values belong only in `tokens.json`.
- **What a page carries (ADR 0137).** The generated values stand in two files: `src/generated/tokens.ts` (`tokens`) and
  `src/generated/creator-tokens.ts` (`creatorTokens` and its types). `@linkyo/tokens` exports both, and a build keeps only
  what is used, so website and dashboard code never takes a creator design for a value that `tokens` has too. Code that only
  needs to know which templates there are (`TEMPLATE_IDS`, `isTemplate`) imports `@linkyo/tokens/creator/templates`: the
  colour engine does not come with it. A new generated value for creator pages goes into the format
  `linkyo/typescript-creator` in `scripts/build.mjs`.
- To try a theme quickly, run a tsx script in `packages/tokens` that calls `resolveCreatorTheme` and
  prints `palette.bg`, `accent` and `accentFg`.

### The creator tone (D2.1.6, ADR 0127)

A piece of UI that appears on a creator page (and, from D2.2, a kit piece with `tone="creator"`) uses the creator
roles the theme engine emits, never the product ones:

| Kit role | Creator role |
| --- | --- |
| text | `text-creator-fg` |
| quiet text, unavailable items (with a word: "ausgebucht") | `text-creator-fg-muted` (never `fg-disabled`) |
| boundaries, fields, secondary buttons | `border-creator-line-strong` (hairlines `border-creator-line`) |
| tiles | `bg-creator-surface` on `bg-creator-bg` (`bg-creator-surface-2` one step more) |
| selection (chosen day, time, card) | `bg-creator-accent` + `text-creator-accent-fg`, and `border-emphasis border-creator-accent-edge` (2 px) |
| accent text and links | `text-creator-accent-text`, hover `hover:text-creator-fg` |
| radii | `rounded-creator-card`, `rounded-creator-button` |

The palette guarantee (`auditPalette`) checks AA text on the accent, 3:1 for the accent against `bg`, for
`line-strong` against `bg` and `surface`, and since v3 for the accent against `surface`. Where a theme misses that
last one, `--creator-accent-edge` is `creator-fg` instead of the accent, so a chosen item's 2 px border still stands
apart (today only Laufbahn dark, 2.79:1); elsewhere it equals the accent. `test/creator-tone.test.ts` runs every
template in light, dark and vivid. The creator roles are registered in `packages/ui/src/lib/cn.ts`
(`CREATOR_COLORS`), so `cn("text-creator-fg", "text-creator-accent")` keeps the last one.

Creator pages keep their own type scale: the engine pins `--text-h1` 36 px, `--text-h2` 28 px, `--text-display`
56 px, body line height 1.55 and `text-small` 500 on every creator root (`creator.text` in `tokens.json`), and plain
wrapping, so the fluid website roles never move a creator's name.

## UI kit (packages/ui)

Reach for these before writing a one-off: `Select` (the system's own select, framed like a text
field; never an unstyled `<select>`), `Segmented` (one line, scrolls sideways, optional counts),
`FilterSheet` + `FilterGroup` + `FilterChip` + `ActiveFilters` (a long list's filters behind one
button), `DataList` (card rows on phones, whose titles wrap; aligned columns from md), `KpiTile` (inside a `<dl>`;
change as arrow + signed text + words, optional sparkline), `ChartTable` (the numbers behind a
chart; replaces `<details>`; `cue` where they may be wider than a phone), `CommandPalette` (⌘K; `useCommandPaletteShortcut`). Kit v3 (ADR 0127
D2.2): `FieldShell` (label, hint, error with a glyph, one polite live region; `TextField`, `Select` and
`TextArea` stand on it), `TextArea` (grows to `maxRows`, a count near the limit), `Sheet` +
`useDragToDismiss` (the app passes `onDragClose={haptic}`), `Tabs` (Segmented's track, one panel fade),
`Card` (`size` none/sm/md/lg, `tone` surface/elevated/muted/empty/creator, `as`, `asChild`, `interactive`; a
surface built from `rounded-lg border bg-surface` by hand is a lint error, `linkyo/no-hand-built-card`, and what is
no card is listed with its reason in `packages/config/eslint/kit-exceptions.js`), `RadioCard` (the whole card is the
target; unavailable said in words), `Banner` (info/success/warning/danger, `announce`), `EmptyState`.
A field that is in the server's HTML and controlled by React takes `ref={early(setValue)}` from `useEarlyInput()`
(`apps/web/src/lib/early-input.ts`): without it, what was typed before the scripts arrived is wiped. Its form has
`method="dialog"` (sent early it does nothing) unless its words may stand in an address bar (ADR 0130, item 10). A list that can
differ from one load to the next also needs `autoComplete="off"` on its form: a browser puts a tick back by its place.
The pickers (D2.2, second half): `TimeSlotGroup` (radio group per period, 44 px, tabular figures; the
caller formats the times with `lib/time/zoned.ts`), `Calendar` (a `<table>` of links from `hrefFor(day)`
on the server and without JavaScript; the APG grid with a roving tab stop after hydration; arrows
mirrored in Arabic, PageUp/PageDown months, Home/End the week; week start from `weekStart(locale)`;
unavailable days struck through with a dash and a word), `Stepper` (an `<ol>` of labels,
`aria-current="step"`) with `SelectionSummary` beside it (the choice and "Ändern", never inside the
`<ol>`), `Combobox` (APG combobox + listbox, filtered by `filterCommands`, whose `normalizeQuery` folds
Arabic letters and digits), `AddToCalendar` (a `Menu` of text names and neutral glyphs; no third-party
logos), and `Menu` items with `href`. Day arithmetic is in `lib/days.ts` (`calendarMove`, `monthWeeks`,
`shiftMonth`; UTC, `YYYY-MM-DD`). Booking pickers stay off screens until `bookingsEnabled`.
`tone="creator"` on `Button`, the fields, `RadioCard`, `Banner`, `EmptyState`, `Skeleton`,
`TimeSlotGroup`, `Calendar`, `Stepper`, `SelectionSummary`, `AddToCalendar` and `Menu` maps to the
creator roles only (a chosen item is `border-emphasis border-creator-accent-edge bg-creator-accent
text-creator-accent-fg` with a check glyph; quiet items `creator-fg-muted` plus a word). Floating surfaces
(menu, tooltip, popover, dialog, command palette) are framed with `border-line-strong`. They take all
their words as props; the shared wording is in the `ui.*` messages. None of them may carry
`data-console` (the team area stays teal: `features/design-system/team-area-guard.test.ts`). The one
opt-in is `consoleSurface()` (ADR 0098): `ConfirmDialog`, the `Toaster` and the dashboard's `Sheet` take
a `console` prop for surfaces outside the shell's frame, and the team area never passes it.

## Checks

```bash
cd apps/web && npx eslint src e2e && npx tsc --noEmit -p .
pnpm --filter @linkyo/tokens test   # palette guard, AA checks, Arabic companions
pnpm --filter @linkyo/ui test       # icons (mirroring, strokes, registry), kit components
pnpm --filter @linkyo/config test   # lint rules, the lucide alias ban
```
