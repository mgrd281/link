# 0135 — One notice at a time, tablets and one order of settings

**Status.** Accepted (2026-12-23), for phase D5 of [the programme](../PROGRAMME.md). Amends
[0061](0061-dashboard-restructure.md) (tablets), [0079](0079-dashboard-on-laptops.md) (decisions 2, 3 and 4),
[0082](0082-dashboard-polish.md) (points 1, 2 and 5), [0098](0098-manual-publishing.md) (where the switch and Home's offer
stand) and [0110](0110-appointments.md) §14 (what Home reads).

**Context.** Home showed every card that applied, one under the other: a proposal, a prepared page, changes to publish, an
offer, the bookings and the hint to install the app. With all of them the one next step stood below a phone's first screen.
Design was several screens long on a laptop, a tablet got a stretched phone, the media kit was one long form on a phone, and
Settings listed its panes in more than one order, on a laptop twice.

**Decision.**

1. **Home says one thing at a time.** One slot above the next step, one fixed order (`features/app/home/notice-order.ts`): a
   proposal, a booking request that lapses within two hours, a page prepared by the team, changes that are not public yet. The
   next one follows when the first is settled. The place's sentence under the title stands only while there is no notice.
2. **The two offers** (manual publishing, Linkyo as an app) stand **under** the next step, one at a time, and wait while there
   is a notice. An offer has a button of its own; above the step it would push the step's button out of the first screen, and
   it comes late, which under the step moves nothing. The install hint shows once in a browser, so it also waits until the
   proposal and the bookings have answered.
3. **The next step's button starts above y = 400 at 390 × 844**, with any notice. Two edges are allowed 440: a greeting on two
   lines, and the bookings' health step, whose text has three. `e2e/home-notices-app.spec.ts` measures them.
4. **"Nächste Buchungen" stands under an open step** and directly under the slot on a page that is ready. The programme wanted
   it above the step in every case; with a notice over it the button stood at about 509.
5. **Home's second read.** Besides `my_bookings_state()` Home reads `my_bookings('requests')`, only while the state counts an
   open request and once per state. A timer runs to the next moment that changes the answer; nothing polls. The list has 50
   rows, soonest start first: with more open requests than that a later one can be missed.
6. **Home's columns.** Two from a container of 640 px (`prose`), so also on tablets and on laptops from 1200 px.
7. **Tablets have a design of their own.** On Page, Arbeiten and Design the live page stands beside the screen from `md`
   (`SIDE_PREVIEW_QUERY`), never on a window of 480 px or less in height: a phone held sideways stays a phone. There is no
   small copy under the bar and no preview button where the page stands beside. Inside these screens the columns follow the
   room (`@container`), not the window; Arbeiten's covers stand two across below 1200 px.
8. **Design fits 1.5 screens of a laptop** (1,350 px at 1440 × 900): two rows of looks, six across from a room of 640 px and
   four in a narrower one, the chosen one first, and a button that shows them all. The whole 9:16 picture, smaller: cropped to
   4:5, two photo looks could not be told apart. The pictures of the looks exist in German, English and Arabic.
9. **The media kit on a phone starts with an overview** of its eight parts, done or open; finished parts are folded and open
   by a tap or by an address that names them. Laptops keep the panel and every part open.
10. **Settings have one order, in one list** (`SETTINGS_PANES`, `features/app/routes.ts`): plan, address, legal notice,
    visibility, publishing, account; the section panel, the palette and the screen read it. **Publishing is a pane of its
    own** (`/app/settings/publishing`), after visibility, and answers 404 while manual publishing is off. On a laptop the list
    leaves out what the panel and the rail show already; a value that needs attention stays.
11. **Save state in words** on phones from 360 px: "Speichert …", "Ungespeichert"; below that the glyph.
12. **Bookings beside the clicks in Stats** (with the bookings flag): clicks on "Termin buchen", booked, confirmed, cancelled.
    Counts and no percentage, because a click and its booking can fall on two days. The word is "Klicks", as everywhere in
    Stats, not the programme's "Taps".
13. **"Nicht erschienen" is left out there.** `my_booking_stats` counts it over all bookings, the creator's own entries
    included; the other numbers count visitors' bookings only. It comes with the next migration of the bookings.

**What four reviews with fresh eyes changed at the end of the phase** (a phone, a laptop, the failing states, the code).

- Home takes what the bookings know from the same store: a request answered in Buchungen is gone from Home at once, and coming
  back to Home nothing moves under the finger.
- A sheet with typed values asks before it throws them away, also in Buchungen; the weekly hours and the texts are kept while
  another pane is open.
- A control that stops working keeps the focus (`aria-disabled`, not `disabled`), a row that removes itself hands it on
  (`features/app/row-focus.ts`), and a form that cannot be saved leads to its first mistake.
- The panes' arrow keys replace the address; a press on a tab is a step for "Zurück".
- Beside the open section panel a laptop's screen has no "‹ Einstellungen" before its title: the rail is the way back. With
  the panel folded the link is there.
- Design's small copy on a phone goes to the page's name for the fonts and a new look, not to its top (0082, point 2): under a
  photo as wide as the page the copy showed the photo alone, and no typeface.
- The legal notice applies at once, published or not: nobody is told to publish for it.
- A part of the dashboard that cannot load says so where it stands and can be asked for again (`features/errors/again.ts`).

**What stays with the owner** (nothing of it is built):

1. words under the icons of the left bar ([0063](0063-two-level-sidebar.md)); recommended for touch screens and from 1200 px;
2. "Hinzufügen" as the main button on top of Page on laptops (0061); recommended, the plus then leaves the bar there;
3. on phones Design as a second view of Page and its tab for Buchungen (0061); recommended once bookings are live;
4. a row "Buchungen" in Settings (0061); not recommended;
5. whether "Pro kommt später" is right inside the dashboard too. Built so, as on the website.

**Found in those reviews and left for a decision.**

1. With bookings on, Home moves on its first load: the bookings' step and the notice about a request come after the first drawing
   (a layout shift of 0.26 at 390 px, 0.29 at 320; coming back to Home nothing moves). Proposal: for an account with bookings the
   slot and the step's row are held from the first drawing until the answer is there.
2. "Design wählen" stays open for somebody who chose Nocturne, the look every page starts with: only another look counts as a
   choice. Proposal: the welcome flow's step and a tap on any look are stored as the choice.
3. On phones and tablets "Veröffentlichen" is a glyph without a word, and it looks like the one of "Teilen" (0098). Proposal: the
   glyph the settings' row has (`icons.live`), and the word beside it from `md`.

**Consequences.**

- Home's first load stays within the number it had (335,500 B, ADR 0110 "Merge notes"); no budget was raised. What only the
  editor needs left it: `UndoRedo` and the editor's hooks are modules of their own (`features/app/undo-redo.tsx`,
  `features/directions/editor/block-title.ts`).
- "Manuell veröffentlichen" moved out of Sichtbarkeit. It was never on the live site, so there is no hint about the move; the
  palette's words, the help article and the pane's name lead there.
- No migration, nothing new stored in the browser, nothing new in the page's document.
- A new notice needs its place in `homeNotice` and a card in `home/home-notices.tsx`; a new pane its place in
  `SETTINGS_PANES`.

**Verified.** `notice-order.test.ts`, `lapsing.test.ts`, `parts-done.test.ts`, `routes.test.ts`;
`e2e/home-notices-app.spec.ts`, `tablet-app`, `settings-panes-app`, `media-kit-overview-app`, `stats-bookings-app`,
`save-pill-app`, `dashboard-strangers-app` and `dashboard-matrix-app` (every width of the matrix, three languages, light and
dark, forced colours).
