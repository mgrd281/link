# 0094 — Creator page conversion (the audit of Elijah Buchan's page)

**Status.** Accepted (2026-11-30). The founder approved the P0 and P1 items of the audit of Elijah Buchan's
page (`/p/elijahbuchan`, 67 items) as written, with the scope each item names: some are platform changes for
every creator page, some are Elijah's content alone. Each package of that work adds its own section below.
Builds on [0005](0005-creator-theme-engine.md) (the theme engine), [0045](0045-deck-nine-pages.md) (his page in
the hero deck) and [0093](0093-desktop-canvas.md) (the canvas desktop pilot on his page).

**Context.** The audit scored the page 52.5 of 100. It is a clothing founder's page and, in the hero deck and
the gallery, Linkyo's showcase of "a page that looks like you", but it led visitors through numbers and social
icons before anything to buy, and it did not look like his brand.

## Brand colors (audit item 67)

**Context.** BUCHAN's shop (buchan.store, measured in Chromium at 1440 × 900 on 30 Nov 2026) uses two fixed
colours on white pages: a dark brown, #473A33, for the header under the white wordmark (also its bags and
product photos), and a lime, #D9F523, for the announcement bar and the one highlighted tag in its menu. The lime
is always a fill under dark text, never text on white. His Linkyo page used ink (#111111) and sand (#B08968),
so neither colour appeared anywhere. Measured: brown on white 10.93:1, lime on white 1.23:1 (fails every
level), brown on lime 8.87:1, near-black on lime 17.04:1. The theme engine has one accent slot. With the lime
as the accent on a light page the guard darkens it to an olive (#859700) and links to #627000: the brand is
lost. A dark page keeps the lime but turns the whole page dark, unlike the shop.

**Decision.**

1. **Two swatches, neutral names.** `creator.swatch.umber` (#473A33) and `creator.swatch.chartreuse` (#D9F523)
   in `tokens.json`, named for the colour, not the brand: every swatch is offered to every creator through the
   AI builder's catalogue (`SWATCH_NAMES`), while Design's picker keeps its twelve (ADR 0060). Hence
   **plan-v6** and **core-v7**: the schema's accent list and the catalogue's swatch line gain the two, nothing
   else. No real recording exists yet, so nothing has to be re-recorded.
2. **The brown is the accent and the neutral** of Elijah's page (`ELIJAH_THEME`, `features/previews/elijah.ts`):
   Shop and every filled button are brown with a white label (10.93:1; 10.09:1 against the page). Measured with
   the generator from tint 0.15 to 0.3: the page's lightness is a constant of the engine (OKLab L 0.972, about
   1.08:1 against white at every tint), so the tint only sets the warmth, and the 8-bit result takes four values
   in that range:

   | tint | bg | surface | fg (on bg) | fgMuted (lowest, on surface-2) | accent / accentFg |
   |---|---|---|---|---|---|
   | 0.15–0.17 | #F7F5F4 (chroma 0.0025, reads grey) | #FDFCFB | #171615 (16.63) | #5C5A59 (5.67) | #473A33 / #FFFFFF (10.93) |
   | 0.18–0.21 | #F8F5F4 (hue 39°, pinker than the brown) | #FDFCFB | #171615 (16.66) | #5D5A59 (5.64) | #473A33 / #FFFFFF (10.93) |
   | 0.22–0.27 | #F8F5F3 (hue 56°, yellower) | #FEFCFB | #171615 (16.65) | #5D5A59 (5.66) | #473A33 / #FFFFFF (10.93) |
   | **0.28–0.30** | **#F9F5F3** (hue 49°, the brown's own 49.9°) | #FEFCFB | #181514 (16.76) | #5E5A58 (5.61) | #473A33 / #FFFFFF (10.93) |

   The last row is the closest to white of the four (OKLab distance 0.0278) and the only warm one in the brown's
   own hue, so the tint stays 0.3. The page was #FBF4EF (cream, chroma 0.0101); it now carries half that warmth.
   Every palette passes `auditPalette`. The template (Atelier), the grotesk pairing and square filled buttons stay.
3. **A spot: an optional second colour for every creator** (`CreatorThemeConfig.spot`, a hex colour):
   - The engine never moves it (`guardSpot`, `packages/tokens/src/creator/palette.ts`). It is only ever a fill
     under text, never text itself, so the palette has no "spot text" role.
   - Its label (`spotFg`) is the page's accent when that reaches 4.5:1 on the spot, otherwise a near-black in the
     neutral hue (OKLab L 0.17, the one the accent's label uses), otherwise white. When none reaches 4.5:1 (a
     narrow band of middle tones, such as #777777) or the value is not a colour, the spot is dropped.
   - A kept spot reaches the page as `--creator-spot` and `--creator-spot-fg`, and `auditPalette` checks
     `spotFg/spot` at 4.5:1. Without one the page has no such variables, so every other page's markup is
     unchanged.
   - Tailwind: `bg-creator-spot` and `text-creator-spot-fg`, defined as
     `var(--creator-spot, var(--creator-surface-2))` and `var(--creator-spot-fg, var(--creator-fg))`. A
     consumer needs no branch: without a spot it gets surface-2 with fg on it, which the engine already
     guarantees.
   - `parseTheme` (a handed-over page) and the import keep a hex spot. Design has no control for it yet. Like
     an accent, it goes when a look is picked or everything is reset. "Use this look" from the gallery copies it
     with the rest of the look.
4. **The lime appears on one element only.** It is the spot of Elijah's page (brown label, 8.87:1) and will fill
   the Members Club's code chip (WELCOME10), as the shop marks its one highlighted tag. It never fills a large
   background, a heading, an icon or a button. In this change nothing renders it yet; the code chip's package
   puts it there. A spot is not the only cue of a control: where a chip with a spot is interactive, its edge is
   `border-creator-line-strong` (3:1), because lime against a near-white page is about 1.2:1.
5. **No dark mode by default.** The shop is white and its product photos are brown; brown on a near-white
   page is enough.

**Consequences.**

- The page reads as BUCHAN before a word is read: Shop and everything else that takes the accent (the
  verification mark, accent text, the sticky Shop once it comes) is brown, on a near-white page with a warm cast.
- Every creator can have a second brand colour that is safe by construction; the engine's tests cover the
  guard (lime on a light page keeps its brown or near-black label, a seed no label passes is dropped, dark and
  vivid pages keep the lime, 3,000 random seeds are either kept exactly with a label at 4.5:1 or dropped).
- `markup-golden.json`: Elijah's three preview pages (de, en, ar) changed, by their theme variables only;
  every other fingerprint stayed.
- Still to do outside the code: retake his three hero-deck pictures (`capture-example-shots.mjs
  concept:elijahbuchan`) against a production build, screenshots in de, en and ar at 390 and 1440, and a
  re-measure of item 18 (studio photo backgrounds against the label fill on a whiter page).
