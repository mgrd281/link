## D2.3–D2.7 — Adoption

Every existing screen moved onto the tokens and the kit above (programme phase "D2 rest").

### One kit (D2.3)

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

### One icon per meaning (D2.4)

5. **Screens take a meaning from `@linkyo/ui`, never a glyph from `lucide-react`** (`linkyo/icons-from-kit`, an error).
   `icons` holds the shared vocabulary and is one object, which every page with an icon loads whole. A meaning of one or
   two screens is therefore a single export of `packages/ui/src/glyphs.ts` (`themeLightIcon`, `hostingIcon`, …). The one
   exception is a table of pictograms for content (a page kind, a block type), a file of its own named `*-icons.ts`.
6. **`DIRECTIONAL` lists the 15 glyphs the product draws** instead of 55. `packages/ui/test/directional.test.ts` knows all
   of lucide's directional glyphs and fails when a screen draws one the set does not know, so no arrow stays unmirrored in
   Arabic.

### Light, dark, Automatic (D2.5)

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

**Verified (D2.3–D2.7).** «date, commit, unit and e2e counts, route budgets before and after, the pages whose pictures
changed»
