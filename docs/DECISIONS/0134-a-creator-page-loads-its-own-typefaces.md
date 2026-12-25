# 0134 — Creator pages load only their own typefaces

**Status.** Accepted (2026-12-23), for D4.4 and D4.7 of [the programme](../PROGRAMME.md). Changes the note on the gallery in
[0029](0029-gallery-redesign.md) and [0058](0058-templates-page-expert-pass.md) ("the pages' own typefaces load after the first screen").

**Context.** `next/font` puts a font that is declared with `preload` into a list that every page of the app shares, because
`global-error` named all of them (it names none since 2026-12-24, [0137](0137-what-a-page-loads-first.md)). So every creator page was told to load Geist, 69 KB of a face it does not draw with, and
Geist Mono, 71 KB, came for a clip's "1:23" and a link's code. Lou's look took 228 KB of fonts, of which 85 KB were hers. The
gallery loaded the faces of all its cards on arrival: 518 KB for `/de/templates`.

**Decision.**

1. **No font is preloaded where it is declared** (`src/fonts.ts`). The pages that are set in a face hint it themselves, by the
   very address of the `@font-face` rule:
   - Linkyo's own pages hint Geist, and Plex on Arabic ones (`src/arabic-font-preload.ts`): the website and the dashboard, the
     booking flow's layout and the page for an unknown address;
   - a creator's page, a project page and the media kit hint **the display face of their look and nothing else**
     (`preloadCreatorFaces(theme, { only: "display" })`): the first view is the name and a picture, and the text below may
     swap. The booking flow hints both faces, because its first view is text (0110 §19).
   - an Arabic page hints the Arabic face its name is drawn in, in that one weight, and its text face as well: Arabic faces have
     no fallback of the same width (`src/fonts.ts` says why), so a late one re-wraps the lines and moves what is below. Before,
     nothing hinted Amiri, Readex Pro, Rakkas, Lalezar or Changa: CLS 0.126 on `/ar/p/elena-novak` and 0.120 on `/ar/p/freya-nilsen`.
     The Arabic example pages hint the name's face too, before Plex, which they have from the `[locale]` layout: there the hint
     follows the reading of the messages, so the page's own comes first. `font-display: optional` would keep a late face from
     moving anything and take it away from most first visits. The way was a smaller file: Amiri has 57 KB per weight since
     2026-12-24 instead of 108 and 100 ([0137](0137-what-a-page-loads-first.md)).
   - "not found" below a creator's address is Linkyo's own page. Next.js draws it in the browser, so the three pages under
     `/u/[username]` hint Geist where they call `notFound()`: the hint travels in that answer alone. On a slow phone the face is
     asked for after 1.2 to 1.5 s (2.0 to 2.3 s without the hint). In a `not-found.tsx` it would reach every creator page.
2. **`font-mono` is for code.** On creator pages only the code box of a project names it
   (`features/directions/poster/code-box.tsx`), and a look whose pairing names Geist Mono gets it from the pairing. Durations,
   codes and command lines stand in the page's own body face with figures of one width (`tabular-nums`).
   `src/app/mono-latin-only.test.ts` holds it.
3. **The gallery's cards wait for the visitor.** The faces of the cards load after the first scroll, tap or key, and then only
   for cards near the screen; until then a card's name stands in Linkyo's face. Cards further down are drawn when they come near.

**Consequences.**

- Fonts, measured: `/de/templates` 158 KB (518 KB before); Lou's example 154,512 B (225,724 B before), Linkyo's label in Geist
  included; her page at its own address 85,024 B.
- `/ar/templates` stays above 200 KB: an Arabic page needs its four Arabic weights.
- **Plex is hinted with a low priority** (`preloadArabicFace`, 2026-12-25); the weight a page's name is drawn in keeps its own
  hint. React writes a typeface's hint before the style sheets, and 178 KB of Plex went ahead of the 50 KB the first paint waits
  for. The largest element, before and after, on a phone's screen with a processor four times slower (medians of five runs, in
  turns; "slow" is 1.64 Mbit/s with 150 ms of delay, "middling" 9 Mbit/s with 170 ms):

  | | slow | middling |
  |---|---|---|
  | `/ar` | 2,536 → 1,956 ms | 1,244 → 1,632 ms |
  | `/ar/p/elena-novak` | 2,828 → 2,096 ms | 1,468 → 1,500 ms |
  | `/ar/p/freya-nilsen` | 2,664 → 1,828 ms | 1,340 → 1,372 ms |
  | `/ar/p/karim-almansour` | 2,856 → 2,096 ms | 1,308 → 1,460 ms |
  | `/ar/p/elijahbuchan` | 2,636 → 2,096 ms | 1,260 → 1,532 ms |

  The middling line is slower because the sheets now come before Plex: the first layout looks for another Arabic face, which
  took 348 ms on the Linux machine that measured, against 67 ms with Plex there. Phones were not measured.

  A fast line (30 Mbit/s with 50 ms of delay, the same phone, on a server that honours the priorities) gains nothing either,
  and one page loses there: `/ar/p/elijahbuchan` 680 → 898 ms (medians of 14 runs each). The other three stay within what their
  runs differ by (five each): `/ar` 900 → 936, `/ar/p/elena-novak` 784 → 832, `/ar/hilfe` 844 → 784 ms. In the median all
  of them stay under a second.
- A new face in `src/fonts.ts` gets no hint by itself. A layout or page of Linkyo's that stands outside `[locale]` calls
  `preloadLinkyoFace()`; a new pairing goes into `FACE_FILES` (`src/creator-font-preload.ts`; its test compares the two).
- A hint under another address than the `@font-face` rule's would load the face twice; `e2e/arabic-font-preload-app.spec.ts`
  counts the requests.
- Next.js puts `<link rel="preconnect" href="/">` into a page that has no hint by itself. It costs nothing: the connection
  is the page's own.

**Verified.** `creator-font-preload.test.ts`, `arabic-font-preload.test.ts`, `mono-latin-only.test.ts`; `e2e/creator-fonts.spec.ts`,
`e2e/arabic-font-preload-app.spec.ts`, `e2e/templates.spec.ts` (at most 200,000 B on arrival, a face only after the first move)
and `e2e/creator-live-real.spec.ts` (Lou's look at an address of its own: no Geist, at most 120,000 B).
