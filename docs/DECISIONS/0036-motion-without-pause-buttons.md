# 0036 — Motion without pause buttons; a hero that fits the screen

**Context.** The founder asked for the home page to be a 10/10 on design, user experience, phones, buttons and icons.
Three things to fix:
1. **Cards cut off.** On a laptop screen (about 760 px of browser height) the hero's front card was cut off at the top
   (under the sticky header) and the tabs at the bottom.
2. **Pause icons.** The pause icons on the hero deck and the example strip were unclear: "remove the pause icon".
3. **Overlays.** The deck's "view page" button and number chip covered the example page itself (her face, its own
   button).

Pause buttons existed for WCAG 2.2.2 (Pause, Stop, Hide). Removing them is only acceptable if the motion itself meets
the criterion.

**Decision.**

- **Hero deck.**
  - The front phone is shown whole: a sizing box of the phone's shape, all three phones absolutely inside it.
  - On wide screens the phone is never taller than the screen allows (`mk-deck-fit`: 100svh minus header, address,
    tabs and air), and the hero fills the first screen (`mk-hero-fit`).
  - Nothing lies on the page any more. The address above the phone is the link ("linkyo.app/name ↗"), and the
    number chip is gone.
  - No pause button. The deck changes by itself for two rounds only, then rests on the first page.
  - It holds while the mouse is over it or keyboard focus is inside, and stops for good as soon as someone chooses a
    page (tab, side phone, arrow keys).
  - It never moves on its own with reduced motion.
  - Screen readers hear "changes every 6 seconds, twice round, until you choose a page".
- **Example strip.** No motion of its own, so 2.2.2 does not apply:
  - wide screens: the row slides along as the page scrolls (`mk-drift`, a CSS view timeline);
  - phones: a row to swipe, card by card (scroll snap);
  - reduced motion: still.
- **The walls beside sign-up and atop the gallery.**
  - Decorative, no pause button. They make one slow pass (about a minute) and rest.
  - They hold under the mouse and whenever the keyboard moves through the page (`:focus-visible` anywhere).
  - Reduced motion keeps them still.
  - The gallery's phone strip becomes a row to swipe.
  - The video pause on creator pages with a moving picture stays: that one is content, not decoration.
- **First screen on phones.**
  - Header: the logo, a short "Registrieren" button and the menu.
  - Under the address field: the three promises with icons (gift, shield, pin), instead of three pills above the lead.
  - The address rules appear only while the field is in use (screen readers always hear them).
  - The first phone comes into view right under the field.
  - The three promise cards are compact rows on phones.
  - The features fan uses larger phones.
  - The paste demo's button becomes a round "enter" arrow on phones.
- **Buttons.**
  - The gallery's actions match the home page: teal glow, slight lift and a moving arrow on the primary, and an arrow
    that nods down on "browse".
  - The deck's tabs show their icons on phones too.

**Status.** Applied. Tests:
- home: the strip is scroll-driven, no pause buttons, and the deck stops when a page is chosen;
- gallery: the wall makes one pass, holds on hover and is still for reduced motion;
- Arabic: the deck follows the reading direction;
- axe on every locale.

## Update, 19 Dec 2026: readable at rest (programme phase D1)

Audits found text that stayed faded or blurred wherever a reader stopped scrolling, and creator templates that moved
for good. The rules of this ADR now hold for the whole site and every creator page:

- **What the scroll drives only moves.** `mk-reveal` (the website's sections) and `poster-reveal` (the templates'
  sections) rise 24 px and never fade or blur; `mk-reveal` is done once its first 160 px are in view (was 75 % of the
  block), and `mk-pop` keeps its rise and growth without the fade. `mk-rise`, a load entrance, keeps its fade and loses
  its blur. Only a hero leaving the screen (`poster-hero-leave`, an `exit` range) still fades, now without its blur,
  which had held back the hero photo's paint.
- **The hero's entrance is over within 400 ms.** `poster-rise` takes `duration-slow` with at most three 40 ms steps.
  What can be tapped (the actions, the opening links, Share, the profiles) never rises: it is there from the first
  paint, on every template and on Laufbahn.
- **Decorative motion on creator pages is over within five seconds.** Creator pages have no pause control and, unlike
  the walls, nothing there holds on hover or focus, so what moves by itself stops before WCAG 2.2.2 would ask for one:
  Studio's still settles, Aura's aurora drifts and its halo turns once, Signal's grid pans one cell (each 4.2 s, six
  `duration-reveal`), the caret blinks four times (4.2 s) and a live dot pulses three times (4.2 s), then they rest
  (first draft of this update: 60 s, two 15 s turns and 60 s, which a review found still failed 2.2.2). The site's
  unused endless loops (`mk-float`, `mk-glow`, `mk-cycle`) are gone, so no rule in `globals.css` says `infinite`.
- **The hero's words never fade.** Only the hero's picture fades as it leaves (`poster-hero-fade`): on Studio the still
  and its shade, behind the logo treatment's h1 the blurred photo; the name, lines, bio, actions and profiles keep
  full contrast (`features/directions/poster/hero-fade.test.ts` renders every template and treatment).
- **The example strip lets keyboard focus in.** From `md`, keyboard focus inside the row (`:has(:focus-visible)`, so a
  mouse press, which focuses a link on mousedown, never stops the slide under the pointer) stops its slide, unmasks it
  and lets it scroll, so the focused card is always in view (WCAG 2.4.7, 2.4.11). Once focus has left, the row scrolls
  back to its start (`features/marketing/drift-scroller.tsx`), so the slide never adds to an offset the walk left.
- **Unchanged:** the hero deck keeps this ADR's two rounds without a pause toggle (programme D1.9 waits for the
  founder, with ADR 0046).

**Verified** (19 Dec 2026, demo build, Chromium): `src/app/motion-at-rest.test.ts` (11 tests: no `infinite`, the loop
counts, no fading reveal, no blurred keyframes, the 400 ms entrance); `e2e/a11y.spec.ts` 812 of 812 on desktop and
mobile with the motion pass's KNOWN list empty, and the ten pages it had named (home, Funktionen, Über uns, Aura,
Signal, Bloom, Folio, Studio, Tiefdruck and its portfolio) three more times each in de, en and ar on both projects, 180
of 180; `e2e/focus-in-view.spec.ts` walks 70 focus stops on `/de` and `/ar` at 1024 and 1440 px, all in view (the old
build left ten strip cards out of view on each); with reduced motion no animation runs on its own on the home page,
Funktionen, Über uns, the six reveal templates or Laufbahn (only the hero photo's scroll-tied fade remains). The
creator pages' captures (`portfolio-baseline.review.spec.ts`, set s3, 102 captures) are byte-equal before and after.
