# 0045 — Nine pages in the hero deck, chosen by face

**Context.** The founder looked at the deck of 0044 (three pages) and asked: "Make about nine templates! Very
distinctive and very modern, 10 of 10, the best possible level, user experience 10."

**Decision.**

- **Nine pages, three in view.**
  - The deck holds nine pages. The one in front and its two neighbours are in view, as before.
  - The other six wait out of sight behind the neighbours (`data-slot="after"` and `"before"`: further out, smaller,
    fully transparent, not clickable). A page glides in from there and out to there, so the deck never jumps.
- **Nine different looks.** The order keeps neighbours different (dark beside light, one color beside another):

  | # | Page | Look |
  |---|---|---|
  | 1 | Taylor Swift | Atelier, dark, mauve |
  | 2 | Cristiano Ronaldo | Nocturne, vivid ruby |
  | 3 | Nadine Njeim | Daylight, rose, elegant |
  | 4 | MrBeast | Nocturne, vivid cyan, pill buttons (new: `mode: "vivid"`) |
  | 5 | Al Shami | Nocturne, saffron, glass buttons |
  | 6 | Jeff Bezos | Daylight, tangerine |
  | 7 | Mohamed Salah | Pulse, wine |
  | 8 | Elon Musk | Mono, black and white (new: was Nocturne aqua) |
  | 9 | Lionel Messi | Daylight, sky blue tint |

  All nine are unofficial concept pages of well-known people, labelled as in 0043. The advice recorded there
  (personality rights, KUG § 22) applies to all nine.
- **A row of faces instead of name tabs.**
  - Nine names do not fit a phone. Under the pages sits a row of nine round faces, one per page, like stories.
  - Each face is a tab (touch-target size, the person's name as its accessible name). The chosen one carries a ring in
    the link color (9.9 : 1 on the row in light mode, 7.8 : 1 in dark; `primary` only reached 2.3 : 1 in dark); the
    others get a quiet ring on hover. All faces stay in full color.
  - From tablets up the row is as wide as the deck and the faces spread evenly. On phones it scrolls sideways and
    keeps the chosen face in the middle. Only the row moves, never the page.
  - The name of the page in front is on the chip above it ("Concept · name").
- **One round.**
  - The deck goes through all nine pages once on its own (9 s each, the page scroll of 0044 is still the clock), then
    rests on the first. With nine pages, two rounds would keep the hero moving for almost three minutes.
  - The other rules of 0036 hold: it holds under the mouse or keyboard focus, stops for good when someone chooses a
    page, and never moves for reduced motion.
- **Pictures.**
  - 27 tall captures (nine pages in German, English and Arabic) and nine face crops (192 × 192) from the pages' own
    photos.
  - With the hero, five of nine pictures load: the page in front (preloaded), its two neighbours and the two about to
    come into view.
  - As soon as the first picture is there, the other four are fetched at low priority. A tap on any face then shows
    its page at once, never a blurred placeholder. *Amended (2026-12-24, [0137](0137-what-a-page-loads-first.md)):*
    the four wait until a pointer, a finger or the keyboard reaches the deck, and the chosen page's comes first. When
    the browser asks to save data (`saveData`), a picture only loads when its page comes near.
  - Pages out of sight are `visibility: hidden` once they have faded, so the browser neither paints nor decodes them.

**To undo.** `CONCEPT_SHOTS` in `apps/web/src/features/marketing/examples.ts` is the list and the order: remove a line
(and its pictures) and the deck shrinks. Nothing else depends on the number nine except the screen-reader sentence
`marketing.hero.deck.auto`.

**Status.** Applied. Tests:
- nine face tabs, three pages in view, six waiting and hidden, five of nine pictures fetched and the others once
  somebody reaches the deck;
- the front picture scrolls and then the next page comes forward;
- a face brings its page forward and stops the deck;
- arrow keys, Home and End walk the faces and wrap;
- Arabic mirrors;
- axe.

## Update, 30 Nov 2026: a tenth page, a prepared preview

The founder asked to show Elijah Buchan's page (founder of the clothing brand BUCHAN, who works with Linkyo)
in the gallery and in the hero deck.

- The deck holds ten pages. His is second, right after Taylor Swift: light cream (Atelier) between two dark pages.
- It is not a concept page but a prepared preview (`features/previews/elijah.ts`): its chip says "Preview"
  (`deck.previewTag`) instead of "Concept" (`PREVIEW_SHOTS` in `features/marketing/examples.ts`). The note under the
  deck now says that Linkyo is not affiliated with the people on the concept pages.
- Its page exists in German, English and Arabic, like the concept pages, so the deck shows the visitor's language.
- One round now takes ten pages (about 90 seconds); the other rules above hold.


**Note (2026-11-30).** His page now wears BUCHAN's brown on a near-white page instead of ink on cream
([0094](0094-creator-page-conversion.md), "Brand colors"): still a light page between two dark ones. Its three deck
pictures have to be retaken against a production build (`capture-example-shots.mjs concept:elijahbuchan`). The same
retake also catches his new first view (role, product line, Shop's and the Club's words; 0094, "His page's content").

**Note (2026-12-01).** Every deck page now shows Share in its hero's corner, and the pages whose hero opens with
links (his, Cristiano's, MrBeast's, Jeff Bezos's, Messi's among them) set Shop or their first link under the
sentence, before the profiles and the numbers ([0094](0094-creator-page-conversion.md), "The first view"). Their
pictures need retaking against a production build, with the retake the earlier notes ask for.
