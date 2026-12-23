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
4. **The lime appears on one element only.** It is the spot of Elijah's page (brown label, 8.87:1) and fills the
   Members Club's code chip (WELCOME10), as the shop marks its one highlighted tag. It never fills text, a heading,
   an icon, a large background or the page's buttons (they stay in the accent). The chip's own copy button is part
   of that one chip and takes the spot with it (see "A link's code"). A spot is not the only cue of a control: where
   a chip with a spot is interactive, its edge is `border-creator-line-strong` (3:1), because lime against a
   near-white page is about 1.2:1.

   *Note, 2026-12-01:* this item first said the lime never fills "a button" and that nothing rendered it yet; the
   code chip's package then put it on the chip and its copy button. The rule now names the page's buttons, as the
   design-token skill does, so the ADR no longer contradicts "A link's code".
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

## His page's content (audit items 4, 6, 7, 8, 9, 10, 22, 45; the data parts)

**Context.** The page ran to eight sections of equal weight (4,747 px at 390 wide): the story twice (in "My
story" and in "Milestones", which also showed the podcast and two stores the data's own header had left out),
"Behind the scenes" and "Shorts" apart, and a bare "More". The role took two lines and the sentence under it said
where, not what. The Members Club's title asked to join, its offer was a black −10% badge, and its code was cut
at 360 px. Shipping and returns sat in the story, 67% down. The four products were a snapshot taken during a sale
(a puffer at €159 under a €187 compare-at price), and the rain card, the strongest hook, came after the grid and
led to the same product as its first tile. The shorts opened with shoes and showed view counts of 3.6K and 4.4K
beside 161.9K followers. "Worked with" lost every role (the renderer shows names only).

**Decision.** In `features/previews/elijah.ts`, Elijah's data alone, unless said otherwise:

1. **First view (item 4, item 22's words).** Role: "Founder of BUCHAN · Ghent" / "Gründer von BUCHAN · Gent" /
   "مؤسس BUCHAN · غنت". The bio is the product in his first person ("I design rain jackets whose cheetah print
   only appears in the rain."). Shop's second line: "buchan.store · Ships worldwide" (no "14-day returns", a legal
   right in the EU and no selling point, UCPD Annex I No. 10; no "€150", above the €139 best seller). The Club:
   "10% off your first order" over "Join the free Members Club · code WELCOME10" (U+00A0 before the code), no
   badge. German "10 %" with U+00A0.
2. **Five sections** (item 6): 01 Shop, 02 Lookbook, 03 Videos, 04 About, 05 Contact & more ("Kontakt & mehr",
   "تواصل والمزيد"). The renderer counts titled sections, so the numbers stay consecutive on the canvas. Milestones
   is gone: the registered EU design is a fact of the story ("Protected · Registered EU design"), the capsule's
   "13 stores · 2025" is America Today's role, and the stores and the podcast stay out until he confirms them.
   - Videos: one header over the shorts and then the long videos. The shorts block has no title of its own, so it
     opens no section; an untitled shorts rail is now named "Shorts" ("مقاطع قصيرة"), not "Videos"
     (`creator.shorts`, `ShortsRail`), so the two rails are not both "Videos, scrollable row". This is the one
     renderer line in this package; every other page's shorts carry a title, so only his markup changes.
   - About: the story as one paragraph, so it is set in one size (`AboutSection` sets the first paragraph larger).
     A brands block with a title of its own opens a section, so the collaborations stay in About untitled, with
     their title as a muted line of text above the names ("Collaborations" / "Kooperationen" / "تعاونات"). When
     the renderer can show a brands block's title inside a section, that line becomes the block's title.
   - Contact & more: BUCHAN's Instagram and TikTok first, then the business e-mail, then his Vinted.
3. **Shop (items 7, 8, 45).** The rain card leads the section, then four products, then one muted line of text:
   "Free shipping from €150 · ships worldwide" / "Preise inkl. MwSt. · Versandkostenfrei ab 150 € · Weltweiter
   Versand · Shop auf Englisch" / "شحن مجاني للطلبات من 150 € · شحن لكل العالم · المتجر بالإنجليزية". "Duties
   included" waits for his word that it covers every destination. The products, read in a browser from
   `/products/<handle>.js` and the shop sorted by best-selling on 30 Nov 2026: the burgundy rain jacket (#1, €139),
   the bracelet (#4, €34), the reversible fleece (#9, €129) and the black beanie (#19, €34), in that order (the
   handed-over list named the fleece before the bracelet; the shop's own order decides). Each is the best seller
   of its line at its regular price, the in-stock price; the shop's "Pre-order and save 15%" prices (€119, €109)
   are not shown. Both puffers sell under a compare-at price (#2 €124 for €146, #17 €159 for €187) and are left
   out. The black rain jacket is the rain card's, so no tile leads there too. Photos are stills from each
   product's own pictures, never the animated GIF the shop shows first; the burgundy jacket has no studio still,
   so its tile is the shop's campaign photo with the jacket in front, cropped around it. The rain card's
   description ends on "Waterproof to 7,000 mm" (U+00A0; "7.000 mm", "7000 مم"), never "fully waterproof".
4. **Shorts (item 9).** The proof first: "Are Buchan Jackets Waterproof?", the print when wet, "I made your next
   rain jacket", then the shoes for ACID and Joost Klein; the short on how to say the name is gone, and so are
   view counts. Each title was set into the live page's own short card at 320, 360 and 390 px in de, en and ar.
   A title whose keyword its two-line clamp cut leads with the keyword (item 33's rule): "Waterproof? We tested
   it", "Wasserdicht? Getestet", "مقاومة للماء؟ اختبرناها"; German "Meine Regenjacke für dich" and "Meine Schuhe
   für Joost Klein" instead of item 65's longer wording, which lost "Regenjacke" and "gemacht" at every width.
5. **Collaborations (item 10, data).** Joost Klein (custom shoes, linked to his short), America Today
   ("Capsule collection · 13 stores · 2025"), ACID (linked to its short), KBC ("Sponsored post", as he marked it).
6. **Words (items 64, 65, where they sit in his data).** Arabic: "تخيّل أن عمرك 23 عامًا وتملك علامة أزياء وتعقد
   صفقات في الصين", "صمّمتُ سترة مطرك القادمة", "أحذية مصمّمة خصيصًا لـ ACID", "دون أي خطة مسبقة", "ويلبسون ما
   يشبههم", "متابع لـ BUCHAN". German: "ohne Blaupause", "Kooperationen", U+00A0 between numbers and units. Inside
   Arabic text a domain or a price is wrapped in U+2066 … U+2069, so it reads left to right as one unit. Shop's
   Arabic line opens with the domain, and `dir="auto"` takes the first strong letter even inside an isolate
   (measured in Chromium: the line turned left to right), so it starts with U+200F. These marks leave the data
   once the renderer isolates domains and prices itself (item 63). For the same reason the Arabic titles of
   BUCHAN's accounts open with a word, "حساب BUCHAN على Instagram": starting with "BUCHAN", the line ran left to
   right and read "Instagram على BUCHAN".

**Consequences.**

- Shorter and in one order: name, role, product, Shop, Club; then Shop with the hook first and what an order
  costs at the moment of choice; the proof videos where a thumb lands first.
- Tests: `elijah.test.ts` holds the words, the five sections, Shop's order and prices, the shorts and the
  collaborations; `desk.test.ts` and `canvas.test.ts` the new sections; `e2e/elijah-content-app.spec.ts` checks
  them on phone and desktop in de, en and ar (with the Arabic domain line right to left and the first short's
  title whole at 360 and 390 px); `e2e/canvas-desktop.spec.ts` counts five shorts and numbers 01 to 05.
- `markup-golden.json`: his three preview pages changed; every other fingerprint stayed.
- Left for other packages, on purpose: the hero's order and the photo's height (item 1), two lines instead of an
  ellipsis for a link's subtitle (item 22: until then the Club's longer line is cut before its code on phones, as
  "Free · code WELCOME10" was at 360 px), the code chip and copy button (item 22), the rain card's square crop
  and action line (item 8), the brands' roles on the page (item 10) and the aria-hidden view count for every
  page (item 9).
- Still to do outside the code: his confirmation of "duties included", of the stores and of the podcast; the
  prices again after the shop's campaign ends (the in-stock prices shown are its regular ones); his three
  hero-deck pictures, retaken with the brown (ADR 0045).

## Privacy notice and players (audit items 49, 47, 37 and 23 "now")

**Context.** On every page with a YouTube card the privacy notice was a fixed bar that the browser mounted after
hydration (2.8–3.6 s, after a first paint at 1.2–1.7 s) and slid up over 320 ms: a privacy question on the first
screen about videos nobody had seen yet, at 390 × 844 over the footer's links and half the Members Club, with
"Allow external content" filled like Shop. Before any choice a tap on the card loaded the player anyway, so
"Allow" changed little. Its words contradicted each other ("This page stores nothing about you" beside "Only
remembers your choice on this device"; "Cookie settings" on a page that sets none; "after you tap" to a mouse
user; a "From YouTube" chip over faces on every small card). A choice left focus on the page itself (BODY), and so
did a started player. Several players played at once, and after "Essential only" a card asked in five lines over
a half-covered poster (a burnt-in caption under it failed 1.4.3), with a 40 px pill that wrapped to two lines and
no "Watch on YouTube" on phones.

**Decision.** For every creator page (`features/directions/shared/privacy.tsx`, `players.tsx`, `islands.tsx`;
the small cards' chip in `poster/cards.tsx`):

1. **The notice waits for the videos (item 49, the deferral variant).** It is never shown at load. A click-to-load
   card (a YouTube card not set to open the platform) tells the notice it is there while no choice is stored; the
   notice comes once the visitor has scrolled and one of these cards is within about one screen of view
   (`IntersectionObserver`, a screen's height above and below the view, `noticeGate`). "Comes within" is read as
   after a scroll, so a page whose first video already stands in the first screen asks on the first scroll, never
   at load; a page that loads already scrolled (a reload half way down) counts as scrolled. A page without such a
   card never shows it; a stored choice (`linkyo.privacy.v1`) still keeps it away; the footer's "Privacy settings"
   still opens it. It fades in where it stays (`animate-fade-in`, no movement); with reduced motion it is simply
   there. The two choices look alike, an outline in `border-creator-line-strong` (3:1 against the bar's surface,
   held by `auditPalette` and a unit test) and no fill: "Always ask" / "Immer fragen" / "اسألني دائمًا" (stored as
   `essential`: each video asks before it loads) and "Allow YouTube" / "YouTube erlauben" / "اسمح بـ YouTube"
   (`media`; the companies come from the page's players, joined by `Intl.ListFormat`). "Settings" stays beside them.
   Because the notice never shows at load, it needs no server render or head script.
   - Not decided here: removing the notice altogether, with the tap on a card that names YouTube as the moment of
     consent (ADR 0077 item 1 changed for pages whose players are all click-to-load). That waits for the lawyer's
     (F2) sign-off. The privacy policy's sentence ("laden erst, wenn Sie es auf der Seite erlauben") is unchanged:
     the tap on a card that names YouTube is still the allowing.
   - The cards counted are those `externalProviders` counts, so an example page's YouTube card whose made-up
     address names no video also brings the notice, as it did at load before.
2. **One set of words (item 47)**, in de, en and ar. The sentence behind "Settings", read with "Allow YouTube":
   "No tracking, no cookies. Videos from {providers} load only when you tap one, and this page remembers that
   choice on this device only." The bar's title: "No tracking, no cookies" / "Kein Tracking, keine Cookies" / "لا
   تتبّع ولا ملفات تعريف ارتباط". The footer and the settings' title: "Privacy settings" /
   "Datenschutz-Einstellungen" / "إعدادات الخصوصية". Arabic "Save": "حفظ الإعدادات". The large card's line: "Loads
   from YouTube only when you play it." / "Lädt erst beim Abspielen von YouTube." / "لا يُحمَّل من YouTube إلا عند
   تشغيله.". A small card no longer carries "From YouTube" in its top corner over the picture: the company joins the
   one chip at its foot, "YouTube · 8:05" (left to right in Arabic too, like a code; on a canvas lead from
   layout.work the sentence names the company and the chip keeps the duration). A card that draws such a chip
   passes `marked`; a small card without one (the design-direction prototypes) gets a chip with the company's name
   at its foot. `fromProvider`, `askTitle` and `askLoad` are gone.
3. **Focus is never left on the page (item 37).** After a choice in the bar or the settings, focus goes back to the
   element that had it before it first entered the notice (the related target of that first `focusin`), else to the
   footer's "Privacy settings" (`data-privacy-settings`), checked to have really taken it (`returnFocus`). A keyboard
   choice scrolls that element into view; after a pointer the page stays put (`preventScroll`). A polite status line,
   present from hydration, says what was saved: "Saved: always ask" / "Gespeichert: immer fragen" / "تم الحفظ:
   اسألني دائمًا", or "Saved: YouTube allowed" / "Gespeichert: YouTube erlaubt" / "تم الحفظ: السماح بـ YouTube". The
   audit's wording "Saved: essential only" follows the bar's new labels, so the words heard are the ones pressed. A
   player takes focus when it mounts; when a preview ends while its player had focus, "Keep watching on YouTube"
   takes it; a card whose address names no video focuses its note.
4. **One player at a time; a plain question (item 23, "now").** A module-level store in `players.tsx`
   (`startPlaying`, `onPlayingChange`): starting a player returns every other one on the page to its poster. After
   "Always ask" a card turns into a plain panel: the creator's surface with a hairline (`border-creator-line`, no
   picture under its words, so they pass 1.4.3 at any width), one button, "Play from YouTube" / "Von YouTube
   abspielen" / "تشغيل من YouTube", in the template's button shape (`rounded-creator-button`, the accent fill,
   `min-h-control-md h-auto`, touch grown to 44 px), whose words wrap as one run and break inside a word only as a
   last resort (`wrap-anywhere`), and under it "Watch on YouTube ↗" at every width, in the link colour, turning to the
   body colour under the pointer, as every link on a creator page (ADR 0041). A large card keeps the sentence
   "Loading it connects your browser to YouTube." above the button; the panel is a group named by the video's
   title. The full-screen player of item 23 ("then", M) is P2 and not part of this.

**Consequences.**

- The first screen of every page with videos asks nothing; the question comes beside the videos it is about, and
  neither of its answers looks like the page's own action.
- `markup-golden.json`: 154 of 310 fingerprints changed, every page with a click-to-load YouTube card or the
  footer's privacy link: music 51 (every template's sample has a video), example 34, preview 69; portfolio 0. The
  causes are the small cards' chip, the large card's line, the footer's label and its `data-privacy-settings`. The
  notice and the question render nothing on the server, so they do not reach the fingerprints.
- Tests: `privacy.test.ts` (the gate, `returnFocus`, both choices at 3:1 on every palette), `players.test.ts` (the
  store), `canvas.test.ts` (the chip); e2e: the new `privacy-players-app.spec.ts` (no notice at load, no slide, two
  equal choices, focus back and announced in de, en and ar, "Privacy settings" as the fallback, the settings' Save,
  the player's focus and one player at a time, the chip, the panel whole and readable at 320, 360 and 390 px) and
  updated `creator-consent-app`, `creator-polish-app`, `app`, `touch-targets`, `canvas-desktop`, `portfolio-perf-app`
  and `stars`. `capture-example-shots.mjs` stores a choice before it captures instead of pressing "Essential only".
- The picture baselines of `portfolio-baseline.review.spec.ts` that captured the bar at load differ on purpose.
- Item 35's scroll padding (the bar over focused links at 390 px) still matters while the notice is up; it is its
  own package.

## Trust and the footer (audit items 44, 43 and 42 in code, 46 and 63)

**Context.** The footer of every page under `/p` offered "Imprint", "Privacy" and "Report" as `#imprint`,
`#privacy` and `#report` with nothing behind them: a tap only changed the address and added a step to the history
(the way back to TikTok took extra taps), on a shop's page with no reachable privacy notice or report form (DSA).
"Made with Linkyo", the only way from his page to Linkyo (`noClaim`), led to `creatorOrigin()`, the creator
domain `https://linkyo.app`, which does not resolve yet, with no language and no source. The page called him a
"Verified creator" although he has verified nothing, Arabic called every creator a verified woman ("مبدعة موثّقة"),
the card's text alternative was "Linkyo", and on the Arabic page "@buchan" read "buchan@".

**Decision.**

1. **Real footer links on every creator page (item 44).** `creatorFooterLinks` (`directions/shared/footer-links.ts`):
   the privacy notice for creator pages (`/{locale}/datenschutz#creator-pages`), the report form with the page's
   own address (`/{locale}/melden?url=…`), the creator's imprint only from their own complete notice (on `/u`
   `#imprint`, the notice under the page), and the credit (2). `/u` and its project pages use it as before; `/p`
   and its project pages now pass the same (`previewFooterLinks`, `features/previews/credit.ts`) on Linkyo's own
   origin, with their `/p` address for the report form. A prepared preview has no imprint until its creator gives
   their legal details at the handover; for Elijah these are BUCHAN's, and he has not given them yet. The `#key`
   fallback is gone: a footer drawn without links (the dashboard's previews, the samples under `/directions`, the
   prototypes) leads to the same pages on the origin it is served from, in its language, without an imprint.
2. **"Made with Linkyo" starts a page on Linkyo's site (item 43, the code part).** `creditHref`:
   `{site}/{locale}/signup?kind=…&from=…&look=…`. `site` is Linkyo's own origin (`siteUrl()`: `NEXT_PUBLIC_SITE_URL`,
   else Vercel's production domain), read on the server; never `creatorOrigin()`. `locale` is the page's language.
   `kind` only when it is a welcome-flow kind; `look` only when the gallery knows it (`findLook`: the examples'
   looks and `PEOPLE_LOOKS`), so a template id such as "atelier" never becomes one; `from` is the page's slug or
   username, in the address only (no cookie, nothing stored; the sign-up does not read it yet). Elijah's:
   `kind=store&from=elijahbuchan&look=elijahbuchan` (his look is in `PEOPLE_LOOKS`: the brown look without the canvas
   pilot). A page at `/u` gives `from` only: `public_page()` does not return the site's kind, and adding it needs a
   migration. The referral code still does not ride on the credit ([0064](0064-invite-program.md) §9). Not code:
   the DNS of linkyo.app (or `NEXT_PUBLIC_CREATOR_DOMAIN` set to a host that answers). Page addresses, QR codes,
   canonical links and the address printed on the card still use the creator domain. The release check in
   `linkyo-qa-release` (a HEAD request to the badge's link and to the card's printed address, 2xx or 3xx) fails
   until then, on purpose.
3. **The verified mark says what it is (item 46).** Arabic `creator.verified` is "حساب موثّق" for every creator. On a
   preview the team has not verified (`preview.verified` not true), the renderer names the mark
   `creator.verifiedExample` ("Verified mark (example)" / "Verifizierungszeichen (Beispiel)" / "علامة التوثيق
   (مثال)"), through `PosterRenderer`'s `verifiedExample` to every hero. The preview's note names the person:
   "The check mark appears once {name} confirms this page is his." / "Das Häkchen erscheint, sobald {name}
   bestätigt, dass dies seine Seite ist." / "تظهر علامة التوثيق بعد أن يؤكد {name} أن هذه الصفحة صفحته." His
   preview keeps the mark as an example; the handover carries no mark (`forClaim`), and showing one on `/u` stays
   the team's verification. The mark's own look (a filled seal, a 44 px target, a "Verified by Linkyo" dialog) is
   not part of this.
4. **The card has a text alternative, and the handover keeps his look (item 42, the code part).** `og:image:alt` and
   `twitter:image:alt` on `/p` and `/u` are "{name}, {line}" (`ogImageAlt`, `features/share/og-meta.ts`): the line is
   the tagline, else the bio, as on the card (on `/u` the owner's search texts in their place, as on the card), at
   most 140 characters, joined with the Arabic comma on Arabic pages. Next's `alt` export is one text per file, so
   the page's metadata names the card itself (`creatorCardImage`: address, 1200 × 630, JPEG, alt); the card's
   address loses Next's content hash (`?42c6…`) and no longer changes with the card's source file. `OG_SIZE` moved
   to `og-meta.ts`. Project pages keep their cards as they were. The handover path was checked and keeps the look:
   `findPrepared` returns the registry's theme (`ELIJAH_THEME` with `desktop: "canvas"` and the spot),
   `preparedSite` keeps it, the `sites` row stores it as JSON and `parseTheme` reads `desktop` and `spot` back; a
   unit test holds the whole chain. Nothing needed fixing. The launch itself (his sign-up with the business
   address, `profile.locale = en`, the 308 from `/p`, the pictures in Storage, his legal details) is the handover,
   not code; nothing was published.
5. **Handles and addresses keep their order (item 63).** `ltrIslands` (`directions/shared/ltr-islands.tsx`) wraps
   every @handle and e-mail address in a creator's own words in `<bdi dir="ltr">`: taglines, bios, link and media
   subtitles, descriptions, captions, short titles, roles, the About text and facts, timeline notes, stat labels and
   text blocks, on every page and in every language. A handle starts the text or follows a space or a sign (never a
   letter or a digit, so the "@" inside an address is none) and ends on a letter, digit or underscore. Text without
   either comes back as the same string, so its markup does not change. Markup, not invisible characters: the data
   stays plain text (the isolates around a price and the shop's domain in his Arabic copy are not handles and stay).

**Consequences.**

- `markup-golden.json`: all 310 fingerprints changed (music 51, portfolio 51, example 80, preview 128), because every
  page has a footer: no in-page anchors, no imprint without a creator's notice, the credit to `/{locale}/signup`. In
  18 Arabic pages with a verified creator (the 16 music samples, Nizar's and Elijah's) the mark's name changed too,
  and Elijah's three pages isolate "@buchan" and his business address. A probe that maps these three changes back
  reproduced every earlier fingerprint.
- Tests: `footer-links.test.ts` (the links, the credit, no `#` without links), `ltr-islands.test.ts`,
  `og-meta.test.ts`, `verified-mark.test.ts` (the names in de, en and ar, the Arabic page's islands, no invisible
  marks in his data), `elijah.test.ts` (the handover keeps the canvas and the colours); e2e: the new
  `creator-trust-app.spec.ts` (every footer link of his preview, an example and a project page answers 200, the
  credit's address, a real tap, the mark's name, the card's alt and address, the "@" in front in Arabic; `@real`: a
  creator's own Arabic page at `/<username>` with its imprint).
- Outside the code: the DNS of linkyo.app, BUCHAN's legal details for an imprint, and the handover.

## A link's code (audit item 22, and where the spot appears)

**Context.** The Members Club's code was the whole conversion payload of the page's second link, and it was cut:
at 360 px the second line read "Free · code WELCOME…" (160 px of text in 154), in German "Gratis · Code WELCO…"
at 360 and 375, because a link's second line was one line with an ellipsis (`truncate`) beside a −10% badge. At
320 px the title itself was clamped. The whole card was one `<a>`, so the code could not be copied on its own, and
the visitor needed it several screens later, at the checkout of another site. A copy button existed only for apps'
promo codes and code samples (`apps.tsx`, `code-box.tsx`).

**Decision.**

1. **Two lines for the creator's own second line, for every creator** (`TextLink`, `poster/cards.tsx`). A link's
   subtitle written by the creator is `line-clamp-2`; the address Linkyo writes when there is none stays on one line
   (`truncate`, a domain cut at its end still says where it goes). The title keeps its two lines and is set with
   `text-balance`. Losing content (WCAG 1.4.10, 1.4.12) weighs more than buttons of unequal height, so the shorter
   words of "His page's content" stay too. Measured with the fonts' own advances (Geist SemiBold 18 px and Medium
   14 px, IBM Plex Sans Arabic 700 and 400 with Arabic shaping, Latin in Geist as the page's `unicode-range` sends
   it; text column = width − 148 px: 172, 212, 227 and 242 px at 320, 360, 375 and 390), the Club's title takes at
   most two lines and its second line two (en 188 of 212 px on the first line at 360, de 163 of 172 at 320, ar 168
   of 172 at 320), so nothing is clamped at any of the four widths in de, en or ar; the e2e spec measures it in the
   browser (`scrollHeight` against `clientHeight`).
2. **A link can carry a code** (`code` on the link block, `packages/blocks`): optional, stored trimmed, 1–32 Latin
   letters, digits, "-" and "_" (`LINK_CODE`, `isLinkCode` in `rules.ts`). Shops take codes like these; a space or a
   sign inside is a typing slip and refused, as are other scripts. It is checked on every page write with the rest
   of the block; old pages have none.
3. **The code stands under the button, outside the link** (`LinkCode`, `poster/link-code.tsx`): a sibling of the
   `<a>` in one wrapper, never inside it (a button inside a link is no button). One row, at least 44 px high: the
   word "Code" ("الرمز", without capitals or letter-spacing on Arabic) and the code in `<bdi dir="ltr">` (monospace,
   as the apps' code chip, so O and 0 differ; a tap selects it whole, `select-all`; a long code wraps rather than
   being cut), then a 44 × 44 copy button. It reuses the `CopyButton` island, which now takes the words to announce:
   "Code copied" / "Code kopiert" / "تم نسخ الرمز" through its polite live region; the button is named "Copy code
   WELCOME10" / "Code WELCOME10 kopieren" / "انسخ الرمز WELCOME10". Without JavaScript the button could not copy, so
   `@media (scripting: none)` hides it and the code's own box closes its edge: the code stays as text to select.
   The apps' code chip is unchanged.
4. **The spot's one place.** The chip and its button are `bg-creator-spot` with `text-creator-spot-fg` and
   `border-creator-line-strong` (the rule of "Brand colors": a bright spot on a light page is about 1.2:1, so a
   control also needs an edge at 3:1). On Elijah's page that is BUCHAN's lime under the brown label (8.87:1), the
   only lime on the page (a unit test counts two `bg-creator-spot` in his markup: the chip and its button). A page
   without a spot gets surface-2 with the body colour from the same classes, without a branch.
5. **A link with a picture and a code stays a button.** A link with a thumbnail is otherwise a media row, which in a
   rail of four or more has no room under it; its code would have nowhere to go. So `isRowBlock` leaves such a link
   a button (the picture is not shown then; the editor keeps it).
6. **The creator types it in the link editor** under "More options", after the second line: "Code to copy
   (optional)" / "Code zum Kopieren (optional)" / "رمز للنسخ (اختياري)", left to right, at most 32, trimmed as typed,
   kept in the case typed (some shops tell cases apart; the apps' promo code is upper-cased, a link's is not). A
   space or a sign is named in words, not "check this field": "Only A–Z, 0–9, dashes and underscores, without
   spaces." / "Nur A–Z, 0–9, Binde- und Unterstriche, ohne Leerzeichen." / "الأحرف A–Z والأرقام 0–9 والشرطات (- و_)
   فقط، دون مسافات." (`codeChars`). The dashboard's demo starts from a blank page and the sample page keeps its
   links: Elijah's preview is where a code shows, so the picker's captures and the picture baselines stay as they
   were.
7. **The AI page plan does not write codes.** PagePlan's link mirrors title, subtitle, icon, highlight and the ad
   label, not the badge or the picture. A code is a fact of a shop that the AI could only copy from a source or
   invent, and an invented code that fails at checkout costs trust; the owner adds it. A code found in a source may
   still land in a subtitle as words. No plan or prompt version changes.
8. **Elijah's Club** gets `code: "WELCOME10"` in de, en and ar. The −10% badge was already gone ("His page's
   content"). His second line keeps "· code WELCOME10" as the audit's final picture shows it: the line says what the
   chip is for, and the chip copies it. Whether WELCOME10 works without joining, and so whether Shopify's
   `/discount/WELCOME10` could apply it, is his to answer; by default nothing is applied, because that would take
   away the reason to join.

**Consequences.**

- `markup-golden.json`: 238 of 310 fingerprints changed: every page with a link button (music 51, example 72,
  preview 115) for the title's `text-balance`; 72 of them (example 33, preview 39) also because the creator's own
  second line now takes two lines; Elijah's three pages also for the chip. The portfolio samples (51), 8 examples
  and 13 previews without a link button stayed. A probe that maps these three changes back reproduced all 310
  earlier fingerprints.
- Tests: `schema-link-code.test.ts` (`packages/blocks`: optional, trimmed, 32, the signs, other scripts, the page
  write), `validate.test.ts` (the words for a bad code), `link-code.test.ts` (outside the link, the names in three
  languages, 44 px, the spot classes and the fallback, no JavaScript, no change without a code, a picture and a code,
  the clamp and the balance, his chip the only lime), `elijah.test.ts`; e2e: the new `link-code-app.spec.ts` (the
  chip under the Club in the lime with a brown label and an edge, a tap copies and announces, axe, no words lost at
  320 to 390 px in de, en and ar, without JavaScript, the dashboard's editor) and `canvas-desktop.spec.ts` (the code
  beside the photo, under the Club, and its button next in the Tab order).
- Not done here: the badge field stays for other uses; example pages that put a code in a title (LOU15, MAYA15 and
  others) keep their words until each is given the field.

## The first view (audit items 1, 36 and 31)

**Context.** On every phone Shop started at 718 px (719 in Arabic), whatever the screen's height: the hero's photo
was a fixed 4:5 (488 px at 390 wide), then came the name, a role on two lines, the numbers, the sentence and the
social icons with 40 px of air, and only then the page's opening links. An in-app browser leaves about 610 to 670 px,
so the first view held a face, three numbers and three ways back to the app the visitor came from. At 768 × 1024 Shop
started at 995. Share lived only in the compact bar, `visibility: hidden` until the hero had gone: Tab skipped it,
Shift+Tab hid the bar again, and the accessibility tree at load had no Share at all (WCAG 2.1.1). On tablets a 64 px
blur of the portrait at 0.64 drew a grey halo around his page, which reads as a shadow on a page that has none, and
it asked for the 3840 px picture (about 150 KB) to draw a haze; the photo's corners were a fixed 28 px against the
6 px of everything else.

**Decision.**

1. **A hero that opens with actions, for every creator** (`opensWithActions`, `poster/desk.ts`; the renderer and
   `PosterHero` with `opening`). The portrait, mono and duotone heroes (Nocturne, Daylight, Pulse, Atelier, Mono and
   the default look), with a photo and without signposts, when the page opens with one to three plain links
   (`profileLinks`) or has a contact action (`HeroActions`), in every language:
   - **The photo** stays 4:5 but is never taller than `100svh − 2 × spacing-32`
     (`max-h-[calc(100svh-2*var(--spacing-32))]`, so `min(1.25 × column width, 100svh − 256 px)`). `svh`, not `dvh`:
     the height does not jump while an in-app browser folds its bars. It crops around its focal point. The rule holds
     below layout.work and, on column pages, at every width (the column goes on there); a canvas page has its own
     from layout.work. (Since 2026-12-23 the picture of a column page is lower on a wide, low screen: "A lower picture on
     laptops" at the end.)
   - **The order:** the name, the role, the sentence (the line about the work), the contact action and the opening
     links, then the profiles and under them the numbers. The words set their own spacing (`gap-0`): spacing 2
     before the role, 3 before the sentence, 6 before the actions (instead of the body's `pt-10`), 3 between them, 6
     before the profiles, 3 (and the numbers' own 1) before the numbers. Two group gaps instead of five uneven ones.
     The words drop their gutter from layout.prose (`@prose:px-0`), as the sections below do, so the opening links
     are as wide as the column and as every link under them (560 px), not 40 px narrower. (The measurements below
     were taken with the gutter; on tablets the words now wrap in 560 px instead of 520, never into more lines.)
   - **The hero stands inside `<main>`**, as a canvas page's does, so a landmark jump never skips Shop; the links are
     not drawn again in the body. The compact bar and Linkyo's dock follow the hero's end, now after the links.
   - **Everything else keeps its hero:** a page without opening links or a contact action (the music sample), and
     every other hero (cinema, halo, inset, frame, arch, logo, the portfolio heroes), even with opening links.
   - The role line takes no letter-spacing and no capitals on Arabic pages (`rtl:tracking-normal rtl:normal-case`),
     in both orders.
   - **Measured** on Elijah's page (Chromium, fonts loaded, the preview's label over the photo, no privacy bar at
     load), the bottom of Shop: 360 × 640 en 552, de 601, ar 574; 375 × 667 582, 609, 603; 390 × 664 581, 581, 582;
     390 × 844 660, 660, 662; 768 × 1024 938, 938, 913; 1024 × 768 750, 750, 725. Every one inside its screen.
2. **Share, always there, on every Poster page that offers it** (`ShareButton` with `heroShareButton`: 44 px, the
   page's own solid fill `bg-creator-bg`, a hairline `border-creator-line`, the template's `rounded-creator-button`).
   - **Photo heroes** (portrait, mono, duotone, logo, cinema, the monogram, halo, inset, frame, arch): in the hero's
     top end corner, a gutter from both edges (`end-creator-gutter`, mirrored on Arabic pages), as the `<header>`'s
     last child, so after the `<h1>` in the page's order. Tab reaches it at load after the hero's own links (label,
     Shop, the Club, its code, the profiles, Share). Under a label laid over the hero (a preview's or an example's
     pill, 12 to 54 px) it stands lower (`top-16`, 64 to 108 px), so nothing overlaps. Folio's wide picture keeps it
     at its corner from layout.work (`@work:end-0`).
   - **Where words open the page** (plate, statement, strip, title block, README) their top corner holds the role
     line's portrait, the title block's frame or the name bar, so a 44 px button there would cover something.
     `HeroShare` sets it in the flow instead: a hairline, then the button at the line's end, right after the action
     (inside the title block's last cell on Grundriss). **The canvas** does the same from layout.work, after Shop,
     the Club and its code: the corner's Share is `display: none` there and the row's below it, so the
     accessibility tree holds one Share at a time. Only a canvas hero that opens with actions has that row; a canvas
     page without opening links or a contact block keeps the corner's Share at every width (`desk && opening` gates
     `@work:hidden`), so no hero is ever without Share.
   - The profiles' row stays a row of profiles to follow. Laufbahn keeps its own Share (its hero, its bar).
   - **The compact bar is a named landmark:** `<section aria-label>` "Quick access" / "Schnellzugriff" / "وصول سريع"
     (`creator.quickAccess`). While hidden it is out of the accessibility tree with everything in it, so no empty
     region is announced at load.
3. **Tablets** (audit item 31).
   - **No ambient glow on a canvas page at any width** (it was hidden from layout.work only). The cap of point 1
     gives the tablet its first view.
   - **Other pages' glow asks for the smallest picture:** `mediaSizes.ambient` = 96 px (spacing 24); under
     `blur-ambient` no detail is left to lose, so a 96 to 256 px file replaces the 3840 px one.
   - **The hero picture's top corners** on the column take the template's card radius (`@prose:rounded-t-creator-card`
     instead of `@prose:rounded-t-xl`) on the portrait, mono, duotone, cinema and logo heroes.
4. **The canvas desktop keeps the same order** (ADR 0093): the hero's grid has three rows (room, words, room); the
   words column holds the name, the role, the sentence, Shop, the Club and its code, Share after its hairline, the
   profiles and the numbers, beside the photo, level with its middle.

**Consequences.**

- `markup-golden.json`: 300 of 310 fingerprints changed (music 48, portfolio 48, example 80, preview 124): every
  page that is not Laufbahn's for Share, the bar's landmark and the header's `relative`; 102 of them (portfolio 15:
  the portfolio sample in the five templates above, through its contact action; example 33; preview 54, his three
  pages and the concept pages among them) also for the hero that opens with actions. The ten Laufbahn pages stayed.
  A probe dumped the whole markup of every page before and after: on the 208 pages (of the probe's 313, his canvas
  render included) whose hero does not open with actions, undoing the bar's tag, Share, the header's `relative`, the
  radius, the glow's `sizes`, the Arabic role line and the title block's action cell gives back the earlier markup
  byte for byte, so nothing else moved there.
- Tests: `hero-first-view.test.ts` (the order and the spacing in de, en and ar, a contact action, pages and heroes
  that keep theirs, Share per template, its corner and its place under a label, the bar's names, the glow's size,
  the radius), `desk.test.ts` (`opensWithActions`), `canvas.test.ts`, `link-icons.test.ts`; e2e: the new
  `hero-first-view-app.spec.ts` (Shop inside the first view at the five sizes in three languages, the photo's cap and
  the order, Share in the corner at load, named, by Tab, mirrored, under the label, the bar as a region, axe, an
  example's first link, the sample's full photo, the glow's size) and `canvas-desktop.spec.ts` (Share after the code
  and before the profiles, the Tab order, no glow and the capped photo at 1119 × 900).
- Not done here: a landscape phone (844 × 390) gets a band of photo 134 px high, with Shop inside the view (item 34,
  P3, would add a token for a minimum). A name the estimate fits too large still breaks onto two lines (Lukas Weber
  at 360 px in the `tech` face), which pushes that example's first link to 673 px at 360 × 640; it fits at 390 × 664.
  The hero deck's pictures of the concept pages and the template picker's captures (ADR 0045, `template-previews`)
  show the earlier hero until they are retaken against a production build.

## The compact bar (audit items 21 and 35)

**Context.** The compact bar was 56 px of avatar, name and Share. Its action came only from a contact block
(`primaryAction`; a highlighted link is never promoted, [0022](0022-link-buttons.md) and `hero-actions.test.ts`), so
on his page, which has no contact block, the shop was out of reach for 62 % of the page once the hero had gone. The bar
was glass (the page's colour at 0.62 with a 20 px blur), so "BESTSELLERS" and "Beanie €34" showed through it, against
the rule of solid sticky bars. Its entrance was tied to the scroll (80 to 100 % of the hero's exit): at 600 px it stood
at 0.43 opacity and −57 %, and a visitor could leave it there, half drawn, anywhere in a band of about 140 px; a browser
without `animation-timeline` never showed it. On a computer it floated 1,120 px wide with about 900 px of nothing in
it. Separately (WCAG 2.4.11, item 35), the room a page keeps for the privacy bar applied only from `lg` on canvas
pages: at 390 × 844 the footer's links were 100 % under the privacy bar in all three languages, the Club 53 % (70 % in
Arabic), at 768 × 1024 Shop 70 %; going up with Shift+Tab, video cards stopped 29 px under the compact bar and the
rain card 56 px.

**Decision.** For every Poster page (`poster/hero.tsx` `PosterBar`, `poster/bar-island.tsx`, `renderer.tsx`,
`globals.css`), and in his data:

1. **`profile.barAction`** (`packages/blocks`, `profileSchema`): the id of a link block the bar offers once the hero
   has gone (trimmed, 1 to 100 characters; a value that does not parse is dropped on its own). `barLink(blocks,
   barAction, now)` (`project.ts`) returns that link while it is visible and in its schedule, never a link marked as
   advertising (the bar has no room for its label), else null; the bar then falls back to the contact block's action
   as before. Chosen, never guessed: `primaryAction` is unchanged, and without `barAction` a highlighted link is still
   not promoted (the hero-actions tests stand as they were).
2. **The link's own short words, `barLabel`** (link block, trimmed, 1 to 16 characters, dropped on its own when it
   does not parse). The audit's "the block's own short label if one exists" did not exist; it is now a field of the
   link, so the words go with the link if the bar is pointed elsewhere and each language's page carries its own.
   Without it the bar shows the title (cut with an ellipsis).
3. **The bar's link:** a text button, `h-control-sm` in the accent (`bg-creator-accent`, `text-creator-accent-fg`,
   the template's radius), 32 px to the eye and 48 px to a finger (`before:-inset-y-2` inside the 56 px bar), marked
   `data-block` with the link's id so a tap counts for the link. Named by the link's title when the title holds the
   words it shows (case and accents aside), else "{words} · {title}", so the name starts with what is seen (WCAG
   2.5.3). Narrower than 360 px its icon takes the words' place (`BarActionGlyph from="phone"`), named the same; 360 px
   is a new layout token, `phone` (`@phone`, Swift `Layout.phone`). The contact action keeps its own button (C-08 in
   [0077](0077-creator-page-polish.md): the icon below 640 px, the label above).
4. **Never two of the same button on screen:** the bar comes only once the hero's end has passed under it, so Shop
   in the hero is gone by then; and while the named link is on screen anywhere else (a creator whose bar link stands
   in the body), the bar's copy steps aside (`data-twin`).
5. **Solid:** `bg-creator-bg` with `border-b border-creator-line`; no glass, no blur, no shadow, in every Poster
   template. Laufbahn keeps its own bar on ink ([0069](0069-laufbahn-template.md)).
6. **It comes by an IntersectionObserver, not the scroll** (`BarRevealIsland`, as Laufbahn's `lb-bar`). It watches the
   hero's end (`[data-poster-sentinel]`) and the hero itself (so a jump from the top to the end is reported too) and
   sets `data-bar-shown` from where the end stands against the bar's place (the window's top, or the dashboard
   preview's frame). The observers measure against the box the bar sticks in (their `root`: the nearest ancestor that
   is a scroll container, else the window), so in the preview the band under the bar is the frame's top band and the
   bar goes again back at the top. An edit in the preview can draw the hero, its end or the bar's link anew (a first
   link moves the hero into `<main>`): a `MutationObserver` on the page compares them and watches the new ones. The
   bar then fades in and settles 8 px over `duration-standard`, so it is never caught half
   there; with reduced motion it simply appears, without moving. Every browser behaves the same. It stays while focus
   is inside it. Without the script it stays away (Share and the links are in the hero). The scroll-driven keyframes
   (`poster-bar-enter`) are gone; the hero's own fade keeps its view timeline.
7. **Back to top:** the avatar and the name are one button (`BarTopIsland`), named "{name}, back to top" /
   "{name}, nach oben" / "{name}، إلى الأعلى" (`creator.backToTop`: it starts with the name it shows). It scrolls the
   window (or the preview's frame) to the top, gliding unless the visitor prefers less motion, and moves focus to the
   page's name (`<h1>`, `tabindex="-1"`, without scrolling), so focus never stays in a bar that then hides. Without a
   photo its initials are drawn as generated content (`data-initials`, as the media kit's bar), so the button's
   visible words are the name alone and its name still starts with them (WCAG 2.5.3; ADR 0095, final gate).
8. **Across the window:** the bar left the column. It is a child of the page's root (in one slot with the glow, so
   React's ids after it stay as they were), its hairline runs from edge to edge at every width, and its row keeps to
   the page's column (`max-w-creator`); on the wide and full canvas and the canvas desktop it is the canvas's 1,120 px
   from layout.work (`@work:box-content @work:max-w-work @work:px-creator-gutter`), so the avatar starts where the
   page's words do and Share ends where the canvas ends. Mirrored in Arabic.
9. **Focus is never hidden under a bar (item 35):** `html:has([data-poster-bar])` keeps `scroll-padding-block-start`
   of `control-xl + spacing-2` (64 px) on a page in the window (a dashboard preview carries no `data-poster-bar`: it
   scrolls in its own frame), and `html:has([data-privacy-notice="bar"])` keeps `scroll-padding-block-end` of
   `control-lg + spacing-4` and the safe area at every width on every creator page (the `lg` and canvas conditions are
   gone). While Linkyo's dock shows at the foot of an example or concept page (`data-dock`), the foot keeps its band
   too (the pill, its padding and hairline, and the privacy bar's row when that stands on it). The bar's own controls
   carry a negative scroll margin as deep as the top band, as Laufbahn's do, so Tab into the bar never moves the page.
   When the privacy bar comes while the focused element stands at the foot, that element is scrolled clear of it
   (`privacy.tsx`): without this a player focused at the foot stayed 47 px under it.
10. **His page:** `barAction: "shop"`; Shop's short words "Shop" / "Shop" / "تسوّق", its button named "Shop BUCHAN" /
    "Zum BUCHAN-Shop" / "تسوّق من BUCHAN" (each holds its word).

**Consequences.**

- Measured on his page with a dev server and headless Chromium: the bar is away at load and there, opaque, at the
  window's top after the hero, in de, en and ar, at 320 to 1440 px; after a jump to the end it shows and after a jump
  back to the top it goes; at 13 stops around the moment it comes it is always at opacity 0 or 1 after 400 ms, and
  never with the hero's Shop on screen; at 340 px its Shop is the 44 px icon; at 1440 × 900 the bar spans the window,
  its avatar at 160 px and Share's end at 1,280 px (mirrored in Arabic); axe finds nothing in it. Tab through the
  whole page and back at 390 × 844 (122 steps in each of en, de and ar, the privacy bar coming near the videos):
  nothing focused is covered by either bar; the same at 768 × 1024, 1440 × 900 and 360 × 640. Without the scroll
  padding the same walk left 17 steps covered (products 23 % under the compact bar, "My Vinted" 70 % and the hero's
  profiles 88 % under the privacy bar). With Linkyo's dock (Lea Hartmann's example, Messi's concept page with its
  videos, Ronja Feldkamp's portfolio, at 390 × 844) the walk also leaves nothing covered.
- `markup-golden.json`: 300 of 310 fingerprints changed (music 48, portfolio 48, example 80, preview 124), every page
  but Laufbahn's for the bar: out of the column into the page's root, solid, its row, the back-to-top button,
  `data-poster-bar` and the island's marker; his three pages also for Shop in the bar. The ten Laufbahn pages (music
  and portfolio samples, Jonas Brandt, Karim Nasser, Sevag) stayed byte for byte. A probe dumped the whole markup of
  every page (and his canvas render) before and after: removing the bar from both gives the same markup on all 301.
- Tests: `packages/blocks/test/schema-bar-action.test.ts` (the two fields, `barLink`), `poster/bar.test.ts` (his
  bar in three languages, solid in every template, what the bar offers and its fallbacks, the preview without the
  scroll padding's mark), `elijah.test.ts` (his fields, and the handover keeps them to the public page),
  `hero-first-view.test.ts`, `canvas.test.ts` and `projects.test.ts` (the bar before the column). E2E: the new
  `compact-bar-app.spec.ts` (item 21) and `focus-not-obscured-app.spec.ts` (item 35: Tab forward and back at 390 px in
  three languages with 0 % covered, the privacy bar moving the focused element clear, the scroll padding at 390, 768 and
  1440 px); `canvas-desktop.spec.ts` (the bar across the window with Shop); Shop's selector in `brand-colors-app`,
  `canvas-desktop`, `elijah-content-app` and `hero-first-view-app` is now the page's own (`main`), not the bar's copy.
- **Follow-up: the dashboard.** There is no control yet. Design edits the look (the theme), not the page, so it is no
  natural place; the natural one is the link's own editor (a switch "In the bar" and its short words), which writes a
  profile field from a block's sheet and needs both in one undo step, and the messages in de, en and ar. Until then
  the team sets both fields on prepared pages, and every edit keeps them (the profile form and the link form keep the
  fields they do not show). The AI plan does not write them.
- The project page keeps its own bar and its own padding (`project-page.tsx`), as before.

## The rain card and the rows to swipe (audit items 8, 9 and 12)

**Context.** The rain card, the page's strongest hook, read as an appendix: a 16:9 strip of a 4:5 picture (45 % of
it), no price, no word of what to do, and it led to the same jacket as a tile of the grid ("His page's content" moved
it to the head of Shop and dropped that tile, but its words still ended without a way on). A short's view count was
heard twice by a screen reader ("80K 80K views"): the figure, then the hidden words. On a phone the rows to swipe
followed three rules: the lookbook's pictures were three fifths of the row (210 × 263 px at 390, the next 72 %
visible), the videos four fifths, and the shorts a third of the row from 390 px (`@preview:w-1/3`), so the fourth
short started at 394 px, just past the screen's edge at 390, 393, 402, 414 and 430 px: a row that looked whole and
hid half of what it held. Cards stood 8 px apart in some rows and 12 px in others.

**Decision.** For every Poster page (`poster/sections.ts`, `poster/cards.tsx`, `renderer.tsx`, `poster/projects.tsx`,
`shared/platforms.tsx`), and in his data:

1. **A card sells the product at its address** (`cardSales` in `sections.ts`). A highlighted card (the big card;
   a card in a row of cards is unchanged) whose address is a product's on the page sells that product: the first such
   product, one card per product. Addresses match as destinations: host without "www.", path without a closing
   slash, and the query (it can name a variant); not the scheme or the fragment. A card that sells nothing is drawn
   exactly as before.
2. **What such a card shows** (`FeaturedCard`):
   - its picture square (`aspect-square`), like the products under it, on phones and in the column; from layout.work
     the picture takes six of the canvas's twelve columns and their gaps (`@work:gap-x-6`, `deskSizes.productCard`),
     so its edge falls on the line between the second and third product, its words in the other six; mirrored in
     Arabic;
   - its words end in the way to the product, composed from the product's own title and price, never typed in the
     card: "Shop the {title}" / "{title} shoppen" / "تسوّق {title}" (`creator.shopProduct`; the title isolated in a
     `<bdi>`), then " · " and the price (`<bdi dir="ltr">`, the format of the product tiles), the arrow glued to the
     price so it never stands on a line alone. It is set as a link is on a creator page (the link colour
     `text-creator-accent-text`, bold, the arrow, which mirrors in Arabic), but it is part of the card's one link:
     the card stays one tap target, and its accessible name ends with these words. Under the pointer the line takes
     the body colour (`group-hover:text-creator-fg`, over `duration-micro`, without a transition under reduced
     motion), as every link on a creator page does (ADR 0041);
   - a product marked as advertising labels the card too ("Anzeige" / "Ad"), as its price now stands in it.
   - The card's title, in every highlighted card, is set in lines of even length (`text-balance`), as link titles are.
3. **The product is not drawn again** (`unsold`): one way to it, not two. Its block is still on the page: the
   card's line carries its mark (`data-block`, so the block marks test still finds every block, and a tap counts for
   the card, whose link it is), and in the dashboard's preview the card names it in `data-block-ids`, so editing the
   product scrolls to the card. Nothing else reads the pairing: the editor, the AI plan, the documents and the
   project runs see the blocks as they are. A dashboard hint in the product's sheet ("shown in the card above") is a
   follow-up.
4. **A short's view count is heard once** (`ShortsRail`): the figure is `aria-hidden`, the words "80K views" /
   "80.000 Aufrufe" / "80 ألف مشاهدة" stay for screen readers; a short without a count shows no chip, and a rail
   whose shorts have none shows none at all.
5. **One rule for rows to swipe on a phone** (every Poster template; the components are shared): 12 px between the
   cards of every row (`gap-3`: the shorts, the gallery, the canvas gallery's rail, the two-row rail of media rows,
   Leuchttisch's strip of covers; the videos and the projects' rail had it); a short is two fifths of the row at every
   phone width (`@preview:w-1/3` is gone), a gallery's picture four fifths (three fifths of the column from `@prose`,
   as before, `mediaSizes.gallery`), so the next card always shows. Measured with a dev server and headless Chromium
   at 360, 390 and 430 px: shorts 128, 140 and 156 px wide with 47 % of the next one showing; the lookbook's pictures
   256 × 320, 280 × 350 and 312 × 390 px (a third more picture) and the videos 256 to 312 px wide, each with 28 % of
   the next; the two-row rail 19 %. The shorts' pictures ask for `mediaSizes.short` (40 vw, 224 px in the column).
6. **The canvas** keeps its grids (the bento's 8 px, the video grid's and the products' 24 px; item 13 is a later
   package). Its rows to swipe take the same 12 px: a row of six shorts is `(100% − 5 × spacing-3) / 6` wide each
   (176.7 px instead of 180 px at 1,120), a longer one six and a half; a gallery that fits no grid four and a quarter.
7. **His page:** the black rain jacket's product block (`product-rain-jacket-black`, €139 for every size in stock,
   read from the shop on 1 Dec 2026; the "Pre-order and save 15%" price, €119, is not shown) stands under the rain
   card at the card's address, named "Black Rain Jacket" / "Schwarze Regenjacke" / "سترة المطر السوداء" because the
   grid's first tile is the burgundy one. The card ends in "Shop the Black Rain Jacket · €139" / "Schwarze Regenjacke
   shoppen · 139 €" / "تسوّق سترة المطر السوداء · 139 €"; the four tiles under it are those of "His page's content".
   The square shows the top four fifths of his two-photo picture (focal 0.35): the jacket's logo, its print dry and
   the print in the rain.

**Consequences.**

- Measured on his page with a dev server and headless Chromium (en, de, ar): the card is square at every width, its
  line in the body colour on one line at every width in Arabic, from 360 px in English and from 390 px in German (on
  two at 320 px in English and at 320 and 360 px in German, the price and the arrow together); at 1440 × 900 the
  picture is 548 × 548 px, from 160 to 708 px, the first two products' span (in Arabic from 732 to 1,280 px).
- `markup-golden.json`: 79 of 310 fingerprints changed (music 51, portfolio 3, example 7, preview 18). Every music
  sample (51) for the shorts (two fifths, 12 px, `sizes`), their view count's `aria-hidden` and the two-row rail's
  12 px; the shorts also on 5 previews (his three, Nizar's two, whose two also carry counts); the gallery's four fifths
  and 12 px on 12 (3 examples and 9 previews: his, Messi's, Golden Day's, Nina Falk's, Studio Mira's); the card title's
  balance on 15 (3 examples, 12 previews); Leuchttisch's strip on 5 (its 3 portfolio samples, Merle Kastorf's example
  and preview); his three pages for the card that sells the jacket. A probe that dumped every page's markup before and
  after and mapped these changes back reproduced the earlier markup of the 76 other pages (a bundled picture's
  `srcset` follows its `sizes`); his three differ besides only in the card (its classes and its line). The other 231
  stayed byte for byte: no other page has a card that sells a product.
- Tests: `poster/card-sales.test.ts` (the match and its limits, `unsold`, the line in three languages and from the
  product's own price and currency, the square, no tile, the advertising label, the dashboard's ids, the canvas's six
  columns, an unchanged card that sells nothing, his card in the column and on the canvas), `poster/rails.test.ts` (in
  every template: 12 px in every row, shorts two fifths without `@preview`, pictures four fifths; the count heard
  once in de, en and ar), `elijah.test.ts` (his card sells the black jacket at €139; the four tiles), `canvas.test.ts`
  and `projects.test.ts`. E2E: the new `cards-rails-app.spec.ts` (the card at 390 and 1440 px in three languages, the
  rows at 360, 390 and 430 px, a short's name on Nizar's page).
- Every other Poster template's rows were measured at 360, 390 and 430 px on the music sample (all seventeen in
  German), the portfolio sample (the six portfolio templates) and the example pages with a gallery: the same numbers
  in every template, as the components are shared. Intended differences, named: Leuchttisch's strip of covers keeps
  its own width (the widest cover takes the row less 32 px) and now 12 px between covers, so 13 % of the next shows at
  390; galleries laid out as a grid or in rows of equal height (Werkbogen, Tiefdruck, Leuchttisch, Grundriss,
  Logbuch) are no rows to swipe and are unchanged; a gallery of one picture (Golden Day) is four fifths wide and does
  not scroll.
- Still to do outside the code: his own short loop of the jacket in the rain for the card (section 6's first
  addition) needs his footage.

## The collaborations and a section's action (audit items 10 and 25)

**Context.** The roles of his collaborations were written in three languages, but the list of names
(`BrandNames`, a brands block without any logo) drew the name alone: "Capsule collection" appeared zero times in the
page, so "ACID" and "KBC" meant nothing outside Belgium and the page's strongest outside proof (a capsule in 13 stores)
was lost. The names flowed like a line of text with a hairline between them, so on a phone the hairlines stood at
different places on each line, and on the canvas the names filled 160 to 663 px of a 1,120 px row. The page had eight
links to the shop and only one to its whole range (Shop itself); no section ended in a way to see more, and the video
section had no way to his channel.

**Decision.**

1. **Names with their roles, for every page** (`BrandNames` in `poster/portfolio-sections.tsx`). Each name stands in a
   cell under a hairline (`border-t border-creator-line`), its role under it in the muted colour (`text-small
   text-creator-fg-muted`, through `ltrIslands`); a name without a role stands alone. Two cells across (`gap-x-3`), and
   on the wide canvas (`portfolio.wide`: the wide templates and a canvas page) four across from layout.work with the
   products' 24 px (`@work:grid-cols-4 @work:gap-x-6`), so the cells stand on the products' own lines (three of twelve
   columns each). The names are 18/600 in the body face (`text-title font-semibold leading-snug`), the size the audit
   gives partner names (item 16's direction, applied inside this block only); the display face and its case are gone
   from the block, so Arabic never gets capitals or letter-spacing there. A name with an address makes the whole cell
   its link (44 px at least; the name in the link colour `text-creator-accent-text`, turning to the body colour under
   the pointer, with an arrow that stands outside the name's own direction and so turns around in Arabic). Each name
   and role finds its own direction (`dir="auto"`, `pageSide`); the cells keep the page's sides. Blocks with logos keep
   their tiles (`BrandGrid`).
2. **A section's one action** (`header.action` in `packages/blocks`): the words on its button (trimmed, 1–40
   characters, `SECTION_ACTION_LABEL_MAX`) and an address (the schema's `url`: https, mailto or tel). It lives on the
   header block, so a section holds one at most; sections a titled block opens (a titled gallery, shorts or events)
   have none. A draft holding only one of the two is not drawn (`drawnAction`); a saved one needs both (the editor puts
   the error under the missing field). The AI plan does not write it (its header stays `title` only, no plan or prompt
   version change): an invented address would lead nowhere.
3. **Where it stands** (`SectionAction`, `poster/section-action.tsx`; `PosterSection` in `renderer.tsx`):
   - under the section's content, as its last element: a full-width secondary button (`border-creator-line-strong`,
     no fill, the body colour, semibold, an arrow, at least 44 px, the template's button radius, `pressable`), on
     phones and in the column at every width;
   - on the wide canvas, for a section whose content runs across the canvas under its title, at the end of the
     title's row from layout.work (`TitleRow`: the title takes the room and shares a baseline with the action), in the
     link style of a creator page (the link colour `text-creator-accent-text`, bold, an arrow, the body colour under the
     pointer, ADR 0041), its target grown to 48 px by an
     invisible extension so the row keeps the title's height; the foot is then hidden from layout.work
     (`@work:hidden`), the head below it (`hidden @work:inline-flex`). Two elements, one shown per width, as the hero's
     Share does, so the reading and Tab order always match what is seen;
   - a section whose title stands beside its content (the first four columns) and Werkbogen's marker titles (their row
     ends in the project count) keep the foot at every width, in the content's column; Laufbahn draws the foot under its
     section's content (`SignpostSection`).
   - The words go through `ltrIslands` and find their own direction; the arrow (`ArrowUpRight`) stands outside them, so
     it mirrors in Arabic. The action carries its header's id (`data-block`), so a tap counts for that block.
   - A page without an action renders exactly as before: the title is not wrapped and the content's children are not
     given a sibling (a sibling would shift the React ids inside the section).
4. **Dashboard** (`block-form.tsx`): the section title's editor has "Button at the end (optional)" / "Button am Ende
   (optional)" / "زر في نهاية القسم (اختياري)" with its hint, the button's words ("Button text" / "Text auf dem Button"
   / "نص الزر") and its link; both empty is none (`app.fields.sectionAction`, `sectionActionHint`,
   `sectionActionLabel` in de, en and ar). The schema's own messages are enough ("Please fill this in.", "Enter a full
   web address").
5. **His page:** 01 Shop ends in "All products" / "Alle Produkte" / "كل المنتجات" to
   `https://buchan.store/collections/all`, 03 Videos in "YouTube channel" / "YouTube-Kanal" / "قناة YouTube" to his
   channel (both answered 200 on 1 Dec 2026). One per section: the audit's third, "TikTok profile" for the shorts, is
   not offered, as his shorts on the page are YouTube's and share the Videos section. His collaborations now say what
   each was: Joost Klein and ACID "Custom shoes" (linked to their shorts), America Today "Capsule collection · 13
   stores · 2025", KBC "Sponsored post", in three languages.

**Consequences.**

- Measured on his page with a dev server and headless Chromium in en, de and ar: at 360, 390 and 768 px the two
  actions are 44 px tall and as wide as the column (320, 350 and 560 px), with a 1 px strong edge and no fill; at
  1440 × 900 each stands at the end of its title's row (ending at 1,280 px, in Arabic starting at 160 px), 25 px to the
  eye and 49 px to a finger, the foot hidden. The arrow is mirrored in Arabic only. The collaborations' cells start and
  end exactly where the product tiles do: 20–189 and 201–370 px at 390, 104–378 and 390–664 px at 768, and 160–422,
  446–708, 732–994, 1,018–1,280 px at 1440 (mirrored in Arabic); no horizontal scroll. axe (WCAG 2.2 AA) finds nothing
  on the actions and the collaborations at 390 and 1440 px in three languages. Tab from his socials reaches "All
  products" in 01's title row first.
- `markup-golden.json`: 58 of 310 fingerprints changed (portfolio 51, example 2, preview 5). Every page with a brands
  block without logos changed for the cells, the roles and the body face: the portfolio sample in all seventeen
  templates and three languages, Ronja Feldkamp's and Merle Kastorf's examples and previews, and his three previews,
  which also carry the two actions. A probe that put back the earlier `BrandNames` and took the actions out of his
  data reproduced all 310 earlier fingerprints. Music 51 and every other example and preview stayed byte for byte: no
  other page has a list of names or an action.
- Tests: `packages/blocks/test/schema-section-action.test.ts` (optional, trimmed words of 1 to 40 characters, both
  parts, the schema's addresses only, one action, kept as saved), `poster/section-action.test.ts` (drawn only whole;
  the column's foot after the content; the canvas's head in the title's row and the foot hidden from layout.work;
  beside a title, after a marker's count and on Laufbahn the foot only; unchanged markup without one; a handle isolated
  and the arrow outside the words; his two actions and the collaborations' roles in three languages),
  `portfolio-sections.test.ts` (cells, roles, the whole cell as the link, two and four across, Arabic directions, no
  physical sides), `sections.test.ts` and `validate.test.ts` (the error under the missing field). E2E: the new
  `brands-actions-app.spec.ts` (one action per section at 390, 768 and 1440 px, the foot's look, the head in the title's
  row, the arrow in Arabic; the roles, two and four across on the products' lines; axe; the dashboard's section editor),
  and `elijah-content-app.spec.ts`, `cards-rails-app.spec.ts` and `canvas-desktop.spec.ts` (Shop's links now end in, or
  on the canvas start with, "All products"; the roles; the first Tab into the sections).
- Not done here: a dashboard hint that a section's action shows at the title's row on wide pages; whether a titled
  block (a gallery with its own title) should take an action too (it would need the action on that block); the AI
  builder writing actions from a shop's own collection page (only with an address it read, a later plan version).

## The release check (QA of everything since 1e88d38)

**Context.** The QA step built the work of this ADR once (`next build`, demo mode) and ran every Playwright spec on
phone and desktop with axe. First run: 2,197 passed, 49 failed, 495 skipped (the `@real` and environment-gated ones).
Three of the failures were there before this work (below); the others were caused by it.

**Decision.**

1. **The compact bar decides again at the next frame** (`BarRevealIsland`). The observer measures a moment before its
   call runs; a jump to the end and back to the top inside one frame could leave its next measure unchanged, so no call
   followed and the bar stayed at the top of the page (one run in nine, alone). After every call the bar decides once
   more in `requestAnimationFrame`, just before the observer measures again. 48 runs of the test in a row pass.
2. **Laufbahn's bar keeps its own band.** The poster bar's negative scroll margin for its controls (`spacing-2`, this
   ADR) came later in the style sheet than Laufbahn's (`spacing-4`) and won on Laufbahn's bar, so focusing the bar's
   title scrolled the page by the difference; `lb-bar` now sets it with `:is(.poster-bar)`, which outranks the general
   rule.
3. **Share closes the action's last line in the statement hero** (Tiefdruck): after the CV link when there is one,
   with the hairline between them (`HeroActions`' `extra`); without an action it keeps its own line. On its own line it
   cost Tiefdruck's first screen the top of the first project (845.8 > 844 at 390 × 844 in German); now the project's
   picture shows there again. The other words-first heroes are unchanged. `markup-golden.json`: 7 of 310 fingerprints
   changed (portfolio 3: Tiefdruck in de, en and ar; example 2 and preview 2: Tobin Achterberg en, Jorinde Ahlfeld de);
   music 0.
4. **The page-code budget holds** (ADR 0008, 35 KB). This work had taken `/[locale]/p/[slug]` from 33,092 to 35,521
   bytes (gzip). The class lists of three islands are now joined where the page is rendered and handed in, as their
   icons already were: the privacy notice's (`privacy-classes.ts`, `noticeClasses`), the newsletter form's, and the
   "Play from YouTube" button and "Watch on YouTube" link of the question before a video loads. The markup is the same
   class for class (no fingerprint changed by it). Now 34,865 bytes: within budget, with 135 bytes to spare, so the
   next island that grows must pay for itself.
5. **The hero's leave timeline ignores the bars' band** (`view-timeline-inset: 0` on `poster-hero-timeline`). A view
   timeline's inset defaults to the scroll padding, so the 64 px the page now keeps at the top for the compact bar
   (item 35) made every hero shorter than the window count as leaving at load: Nocturne's photo stood at 12 % of its
   fade (blur 2.4 px, opacity 0.88) before any scroll, where 1e88d38 shows it sharp. Found in the screenshots, not by a
   spec; `hero-first-view-app.spec.ts` now holds it (en, ar).

**Consequences.**

- Specs corrected where they measured the wrong thing, never where a page was wrong: the Club's title in Arabic is
  "cut" only by its face's ascent and descent (25 px of scroll height on a 23.4 px line, no ink lost: the clamp is now
  checked by the box's height without it); the dashboard's code field is left to right through its box (`dir` on the
  field's frame, the input inherits it); "Play from YouTube" holds its words (its touch extension reaches 2 px past it on
  a phone); the rain card's line ends in the price and a space before the arrow; the bars are measured at rest, after
  their fade; the try-it field is found by its exact label (the preview's bar now holds "Your name, back to top"); the
  preview's label says "Das Häkchen erscheint, sobald Nizar bestätigt …" (item 46); the picture viewer's test brings
  the picture clear of the dock's room before it presses it.
- Failing before this work, at 1e88d38 too (run against that build): three Laufbahn specs (the section index's
  `aria-current` at 820 × 1180, the About portrait's "Illustration:" alt and its moving still). Not part of this ADR;
  left for Laufbahn's owner.

## The founder's look at the preview (2026-12-01)

Three changes after the founder saw the preview of Elijah's page:

- **No hairline before Share on the canvas.** From `layout.work` the canvas closes its actions with the Share button
  alone at the column's end (`HeroShare` with `line={false}`). The code chip above already closes the actions, and the
  line under it read as a stray divider. The words-first heroes (plate, statement, strip, title block, README) keep
  their hairline, where it is the only thing between the actions and the profiles.
- **A link's code stands in the middle under its link** (`LinkCode`: `justify-self-center`), in every language. On a
  phone the hero is centred, and a chip at the start edge sat off its own axis.
- **The preview's label is smaller and higher.** Its pill is 30 px tall instead of 42 (Linkyo's mark and the round
  buttons are `size-icon-lg`, 24 px), and it sits 8 px from the top on a phone (`top-2`) and 16 px from `@prose`
  (`@prose:top-4`), where it was 12 and 48. The round buttons keep a 44 px target on a touch screen (an invisible
  10 px around them, 12 px apart so the extensions meet without overlapping) and 32 px with a mouse. It is Linkyo's
  own chrome on every prepared, concept and example page, so the change reaches all of them; the Share corner
  (`top-16` under a label) is unchanged.

A second look the same day changed four more things:

- **The photo is taller again.** A hero that opens with actions caps its photo at `100svh − 2 × spacing-24`
  (`max-h-[calc(100svh-2*var(--spacing-24))]`, 192 px) instead of `2 × spacing-32` (256 px). On most phones that is
  the whole 4:5 photo, as before item 1: on a 390 × 664 in-app browser 472 px instead of 408 (4:5 is 488). The price
  is a smaller margin for the first action on the smallest screens; what the e2e now measures is in
  `hero-first-view-app.spec.ts`.
- **No Share in a hero that opens with actions.** It no longer puts Share in the photo's corner, and (after a third
  look) not under the code either: the hero holds the name, the words, the actions and the profiles, nothing else.
  Share stays in the compact bar, which shows once the hero has gone by. This sets aside audit item 36 for these
  heroes (Share reachable at load); heroes without opening actions keep the corner, and the words-first heroes their
  row after a hairline.
- **The Videos section ends without an action.** His channel moved to Contact & more as a link of its own ("My
  YouTube" · "Vlogs · @elijahbuchan", after BUCHAN's accounts). Shop keeps "All products".

A fourth change the same day: **BUCHAN's own clips in Shop.** The founder sent three of the shop's product videos
(buchan.store): water bringing out the print on the pink rain jacket and on the brown puffer, and the reversible fleece
turned to its waterproof side. They stand in a row under the rain card. To carry them, a short in a `shorts` block may
now hold `motion: { src }`, the creator's own clip: it plays in its place as the hero's moving picture does
(`HeroMotion`: muted, looped, only while in view, still for reduced motion and data saver, a button that pauses it),
over its first frame, and its words become a link to `url` (the product it shows), in the link colour. It never loads a
platform's player, so the privacy notice does not count it. A row whose shorts are all own clips is named "Clips"
(`creator.clips`). The files are re-encoded without sound (0.4 to 0.7 MB), the fleece cut before the shop's English
lettering, and served from `/media/motion/buchan-*.mp4` like every sample clip; their first frames are sample pictures
(`sample:ex-clip-buchan-*`), credited in `src/assets/examples/CREDITS.md`. Follow-up: the dashboard's shorts editor
has no field for an own clip yet (a creator's upload would go to Storage, as the hero's clip will).

**A row of own clips without products (2026-12-22).** Chili Massage replaced one film with three licensed stock clips.
The prepared page puts prices and booking before the clips so visitors can choose a session without scrolling past
the gallery. A shared “Symbolvideos” caption stays directly beneath the row. The underlying blocks retain the general
“Online buchen” destination for each clip. Linking stock footage to “Hot-Stone-Massage buchen” would imply that
the video shows how that treatment is performed and who gives it (§ 5 Abs. 1 S. 2 Nr. 1 and 3
UWG), and a "Symbolvideo" label does not undo that. Only a creator's own footage of their own product leads to that
product (Elijah's). On the canvas, own clips stand on the products' four columns so that they line up with a shop's products
(Elijah's Shop); a section with no products has nothing to line up with, and three clips there left the row's last
column empty. So a row of three own clips whose section shows no products shares the canvas in thirds (`ShortsRail`'s
`apart`, worked out per section by the poster renderer); beside products, and for any other count, the four columns
stay, and every other page's markup is unchanged. A third is never wider than the window's height allows (less the
bar and the link: `(100svh − spacing-32) × 9 / 16`), so on a short laptop screen a clip and its link stand in one view
and Tab does not send the page up and down between them.

An own clip's pause button (`ClipMotion`) stands in the clip's bottom end corner, next to its link, so the keyboard's
stops go down the clip and on, and its ring is two-tone: a white outline right on an ink border, each the focus width
(`focus-ring-duo`, globals.css; WCAG technique C40). One tone stands 3 : 1 against anything the clip shows beside the
button; a ring of one colour cannot (the white ring the dark stills had fell under 3 : 1 on the oil clip's candle
flame, the page's accent ring to 1.2 : 1 on the stones). The button takes a finger 46 px across on a touch screen
(WCAG 2.5.8), is named for its place in the row ("Video 2 anhalten", `creator.clipPlay`/`clipPause`) and described by
its still's alt (WCAG 2.4.6). The clip's words are shown whole, never clamped, so no link loses its end at 320 px or
with WCAG 1.4.12's text spacing; from layout.prose the row's track keeps 4 px for its cards' focus rings, so none is
cut by the scrolling row: above them, before the first card (the list reaches 4 px out on its start side) and after
the last (the last card's margin, which the scroll reaches). The list's end stays on the column's edge, so the card the
row cuts ends where the column's words end: with 4 px at both ends it ran 4 px past the column on every page with a
row of shorts (the 34 poster captures at 1440 of the picture baseline, the music sample's shorts), and the release
check of 2026-12-22 caught it. On the canvas from layout.work, where the cards stand whole, the 4 px stand at both ends
of the list (a margin after the last card would make a full row scroll by 4 px). `e2e/cards-rails-app.spec.ts`
measures both in de and ar: the column with the poster sample's shorts at 768 and 1440 px, and Chili's clips on the
canvas below layout.work at 768 and 1024 px, where the row scrolls, and from it at 1280 and 1440 px, where the list
reaches 4 px past the column at both ends, its last card ends on the column's edge and the row does not scroll (a
build without the list's `@work:-me-1 @work:pe-1`, or without the last card's `@work:last:me-0`, fails these four cases
and no other). On a phone the row's own focus ring is drawn inside it (`railFrame`), which runs to the screen's edges.
The buttons' names are drawn on the server and reach the island as props, so the creator and site words leave out
`creator.clipPlay`, `clipPause`, `motionPlay` and `motionPause` (43 to 52 B gzip less in the words of every creator page
and website page). Their stills are served beside their clips (`/media/motion/<key>.<hash>.jpg`,
`features/examples/clip-stills.ts`), known by their size alone, so no blurred preview of them travels in the dashboard's
first load; `MediaImage` draws a sample picture without a blur placeholder when it has none. Each name carries the first
8 hex digits of the file's SHA-256, so a new still is a new address: `next.config.ts` serves such a name as immutable
for a year, and the image optimizer keeps its sizes of it as long (a public file without the rule gets its 4 h). Next
matches the rule's source without regard to case, so `clip-stills.test.ts` checks every file in `public/media/motion`
the rule takes, in any case (`.41350CCA.JPG`, a date such as `.20261222.jpg`): each must be a registered still whose
name carries its own hash. Each clip is at most 250 KB (PROGRAMME.md H1 item 6).

**Chili's map credit, shortened (2026-12-22).** The owner found the line under Chili Massage's map too long and wanted
it gone; it stays while the map picture (drawn from OpenStreetMap data) does, so on 22 Dec 2026 the owner chose to
shorten it to a short form the OSMF Attribution Guidelines (osmfoundation.org/wiki/Licence/Attribution_Guidelines,
adopted 2021-06-25) accept: "© OpenStreetMap · openstreetmap.org/copyright", the same in every language (Arabic with
each Latin run isolated), with no "Karte:", no "Mitwirkende" and no "ODbL". The guidelines say "Attribution must be
to “OpenStreetMap”" and accept "the historical forms of attribution “© OpenStreetMap contributors” or
“© OpenStreetMap”", so the © is not required ("OpenStreetMap · openstreetmap.org/copyright" would pass as well;
the line keeps it, in the form they name). They ask that the licence be made clear, by making "OpenStreetMap" a link
to openstreetmap.org/copyright or, where no link is possible, as in print, because "the URL to
openstreetmap.org/copyright must be printed out". A text block holds no link and the map's own link goes to Google Maps,
so the address is printed; the picture keeps its corner credit too, too small to read on a phone.

**Chili’s illustrated walking map.** The prepared page can place an independent “© OpenStreetMap” link in the
corner of the map. This replaces the printed URL in that view. In line with the
[OSMF guidelines for interactive maps](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines#Interactive_maps),
the name folds into an information icon after five seconds in view. Focus or hover shows the name again.
The link always opens the copyright page. Without JavaScript the name stays visible. The standard block renderer
retains the printed URL for layouts that cannot show a separate link inside the map.

## The browser's top over a portrait photo (`hero.top`, 2026-12-19)

A hero picture may carry the colour along its top edge (`hero.top`, #RRGGBB, `packages/blocks` schema). Below
layout.prose a portrait hero's photo opens the page edge to edge, so the browser's own top area (the status bar, Safari's
floating address bar) should take that colour and the photo run on into it, as on a dark page. Not for the toned heroes
(mono, duotone), and from layout.prose the photo stands in the column on the page's ground, so the top keeps the page
colour (`features/directions/poster/browser-top.ts`: `phoneTop`, `browserThemeColor`, `rootBackground`).

- **Chrome and older Safari** read the page's `theme-color` (`#…` under `(max-width: 639.98px)`, the page colour from
  640 px) and the document's background (html, body under the same query). Both stay.
- **Safari 26 ignores `theme-color`.** Its sampling behaviour is undocumented. On the owner's iPhone Chili Massage's
  strip originally showed the page's cream (measured 249, 244, 239)
  over a photo whose backdrop is #EFE8E2 (238, 233, 228), a visible seam, although html and body were #EFE8E2 under the
  phone query; Elijah's near-white strip sat over his dark photo top (#21231F) the same way. So Safari 26 did not take
  the document's background alone. Two readings fit, and Chromium (`document.elementsFromPoint`) cannot tell which:
  1. it takes the box painted at the page's top edge, the topmost one with a background of its own: the page's root
     (`.poster-scope`, `bg-creator-bg`, cream), which covers the body, as no box above it paints one;
  2. it takes a fixed or sticky box at the top edge, even one that is away: the compact bar (`PosterBar`, `sticky top-0`,
     hidden until the hero has gone by, `poster-bar`) painted `bg-creator-bg` there while hidden, the same cream.

  Laufbahn was right on the iPhone under both readings: its head, at the top edge, and its own sticky bar are ink
  (ADR 0069), so it cannot tell them apart either.
- **So both boxes paint `hero.top` below layout.prose**, the colour reaching each as a custom property (`--hero-top`,
  page data, as the theme's colours reach the page) under `max-sm`, the same breakpoint as the `theme-color` query:
  - **the portrait photo's frame** (`PosterHero`, `max-sm:bg-(color:--hero-top)`, and over it, as a background image,
    the page's own colour from a tenth of the way down: `max-sm:bg-linear-to-b max-sm:from-transparent
    max-sm:to-creator-bg max-sm:to-10%`). Its background colour is the photo's, and so is its top edge. Bottom to top at the edge the chain is
    the root, two wrappers and `<main>`, the hero's `<header>`, the frame and the photo; none of the wrappers paints a
    background, so the frame is the topmost painted box: measured in Chromium at 390 × 844 with
    `document.elementsFromPoint` at y = 1 (x = 5, 195, 385), the frame is rgb(239, 232, 226) on Chili's page and
    rgb(33, 35, 31) on Elijah's, in German and Arabic, with reduced motion too; at 640 px and wider it stays
    transparent. The photo is opaque and covers the frame, and the frame's mask (`mask-b-from-45% mask-b-to-90%`) fades
    the colour with the photo. A moving picture (`profile.motion`) plays over the photo and changes nothing; the
    preview's label sits 8 px below the edge (`top-2`) and paints nothing at it.
  - **the compact bar while it is away** (`PosterBar`, `max-sm:not-data-bar-shown:not-focus-within:bg-(--hero-top)`).
    Away it is hidden and transparent, so its fill is never seen; shown, or holding focus, it is the page's colour
    again at once, which is then the colour under the browser's top. Going away it keeps the page's colour until it
    has faded out (`poster-bar` changes the fill with `visibility`); with reduced motion it simply goes.
- **Once the photo is there, nothing a visitor sees changes**: screenshots of the first view (phone de and ar, desktop
  de) are identical to the pixel before and after. Before it is there, on a phone: Chili's photo is a sample picture
  (a static import), whose blurred placeholder covers the frame. Elijah's is a remote picture through the optimizer,
  with no placeholder; with the colour alone his frame showed a #21231F block fading into the near-white page while the
  photo loaded (and for good if it could not load), so the page's colour lies over it from a tenth of the way down:
  what shows then is a short fade from the photo's top colour at the top edge into the page, where the page used to
  show its near-white. That is accepted: it is the colour the photo then brings to the top edge, and the colour the
  browser's top already takes (theme-color) in Chrome.
- **iOS 26 Safari on the owner's iPhone.** On loading `/de/p/chilimassage`, the browser strip now matches the photo.
  After scrolling past the portrait and back to the top, the strip stays cream. This leaves a hard edge above the
  portrait. Checking the initial paint alone misses the problem.
- **Chili Massage compact bar.** The background must be opaque from the first visible frame so the text does not
  overlap the figures below. Only the controls fade in. When hidden, the bar should immediately resume `hero.top`
  so the photo and bar agree at the top edge. This uses the existing visibility state and CSS.
- **Open device check.** Repeat the full scroll and return in iOS 26 Safari. Check that the strip matches the
  portrait both times (#EFE8E2 for Chili and #21231F for `/de/p/elijahbuchan`). Browser automation can verify the
  page's computed colours, but only Safari with its browser controls can confirm the strip colour.
- Tests: `strip-top.test.ts` (the frame and the away bar carry the colour only for the portrait hero with `hero.top`,
  de, en and ar, with a moving picture; never for mono and duotone, and the bar keeps the page's colour without
  `hero.top`), `e2e/browser-top-app.spec.ts` (in the build: the first painted box at y = 1, the away bar's fill, the
  bar's fill while it can be seen coming and going, from 1024 px the page's colour, and while the photo loads Chili's
  blurred placeholder over the frame and only the short fade on Elijah's), and the markup golden changed for exactly `preview/chilimassage` and
  `preview/elijahbuchan` in the three languages.

## A lower picture on laptops (programme D4.1, 2026-12-23)

On a laptop a column page opened on its photo alone: the first button of a page in Nocturne began about 868 px down a window of
900. So on a wide, low screen (`@prose:lg:landscape:`, landscape from 1024 px) the picture of a column page whose hero has
something to tap (opening links or a contact action) gives way, and that first button begins at 700 px or higher at 1366 × 768 and
1440 × 900:

- **A photo** (Nocturne, Daylight, Pulse, Atelier, Mono, the default look and Marquee without a logo) is at most 448 px high, in
  `min()` with the cap it has on every screen, so no photo is taller than before. The other heroes give way in their own shape:
  Marquee's logo and Bloom's arch take a third of the width, Signal's frame two fifths, and Studio's full photo is 672 px high, or as
  high as its words. Aura's round portrait was small enough.
- **What stays in view.** A picture without a focal point is cut at 35 % from the top there, its clip with it: faces sit in the upper
  third. A focal point always wins. All 39 example and concept pages with a lower picture were looked at; twelve carry a focal point of
  their own now (`persona.focal`, `Star.focal`).
- **A face that fills its photo keeps its chin.** On four of those pages (Lina, Salma, Trump, Merz) the usual long fade
  (45 to 90 %) began on the mouth, and no crop helped. They fade in the photo's last band only (`fade: "short"`, as Chili's photo
  does), and there the name comes up 40 px over the end of that fade, so the button does not go down with it.
- **What it does not touch.** Phones, tablets in portrait, a phone on its side and pages whose hero has nothing to tap look as they
  did; the canvas pages (Elijah Buchan's and Chili's) keep their markup byte for byte.
- **Known limit.** A creator cannot aim their own photo yet, so a close-up they upload is cut at 35 % and may lose the chin to the
  fade on a laptop. A focal point in the dashboard is a later wish.
- Tests: `poster/hero-first-view.test.ts` and `e2e/first-view-desktop.spec.ts` (the ten column designs in German and Arabic, nine
  example and concept pages, the seven wide designs written down only, Marquee's logo whole, Studio's long words clear of Share).
