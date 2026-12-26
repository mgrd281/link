import type { Block, Page } from "@linkyo/blocks";
import { creatorTokens } from "@linkyo/tokens";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";

/**
 * Private preview prepared for Chili Massage, Vitalii's massage studio in Hamburg-Neustadt, to look at before he
 * decides on a Linkyo page. The founder asked for it on 18 Dec 2026 with his two Instagram accounts (@chilimassage,
 * @chilimassage.de), his booking profile on yipi and his Google Maps listing.
 *
 * Every fact comes from his own public listings, read on 18 Dec 2026, his booking profile read again on 21 and on
 * 25 Dec 2026 (hours and prices as of the last reading), and the map's from OpenStreetMap:
 * - yipi.life/p/vitaliiquandt (his booking profile, company "Chili Massage"): the eleven entries with their studio
 *   and home-visit prices in EUR (`CHILI_OFFER`; the 90-minute classic massage at home is €119), which are offered at
 *   home (home visits up to 20 km, `CHILI_VISIT_KM`), the opening hours (`CHILI_HOURS`: Monday to Saturday 9:00–13:00
 *   and 14:00–20:00, Sunday closed on 18 and 25 Dec and 9:00–19:00 on 21 Dec, re-check at the handover), the studio's
 *   address, his motto and his own words about his training (physiotherapy studied in Poland,
 *   a massage course in Thailand and short courses elsewhere), his six languages. A length is given only where his
 *   listing names one in the treatment's name: the €99 Hot Stone, the Brazilian lymphatic massage and the €99 lymphatic
 *   drainage name none, and their booking slot also holds the time between appointments, so they show their price
 *   alone. The 90-minute line is his entry "90 min Limpodrenage" (gentle, light pressure); his wellness note is on the
 *   Brazilian entry. Both price cards carry the wellness label in their titles. The page's words and the booking preview read
 *   hours and prices from the same exports, so the two can never disagree.
 * - Google Maps (maps.app.goo.gl/C9MPUHa6MuaKneYc9): "chilimassage", Masseur, Wexstraße 36, 20355 Hamburg, the phone
 *   number +49 176 41412161 and his Instagram as the listing's website.
 * - Instagram: the two handles only. Instagram shows neither profile without signing in, so no follower counts.
 * - Guest feedback in the prepared view only (chili-reviews.tsx). Google Maps supplies the rating and reviews.
 *   The hero alone shows the aggregate, using the supplied Google Maps screenshot without a live response.
 *   Below About, show up to five attributed text reviews in Google's order. Omit the section when none are available.
 *
 * - OpenStreetMap (© OpenStreetMap contributors, ODbL), read on 19 Dec 2026, for the map and the way there: the
 *   streets and buildings around Wexstraße 36; the walk to the S-Bahn station Stadthausbrücke's entrance on
 *   Michaelisstraße (323 m on the street network, about 4 minutes at 80 m a minute); Großneumarkt about 100 m away;
 *   the Michel (Hauptkirche St. Michaelis) about 340 m in a straight line. The map is a picture of ours, drawn from
 *   that data in his studio's colours, dark green and candlelight (src/assets/previews/chili-map.png, with its two
 *   labels in German and Arabic in chili-map-de.png and chili-map-ar.png), so no map service is loaded. The
 *   prepared walking map links “© OpenStreetMap” to the licence in its corner (ADR 0094). The standard renderer
 *   retains the printed address in the credit block because a text block cannot carry that link. The map and "Route planen"
 *   ask Google Maps for the way to the address his listings give, "In Apple Karten öffnen" Apple Maps.
 *
 * Design: Atelier, set like Elijah Buchan's page (CHILI_THEME below; the founder on 19 Dec 2026: "Elijah Buchan's
 * design is much better", with Vitalii's photo at the top of the page). His portrait opens the page edge to edge on a
 * phone and fades into it below his watch. Under the studio's name and its line in capitals, the prepared view shows
 * the Google Maps rating with a button for its source. His training comes next. The first link books on yipi, followed
 * by the phone and directions links, then three figures. Three numbered sections and the closing band follow.
 * - 01 Massagen & Preise opens with the six treatments. Studio prices are selected first. Visitors can switch to
 *   home visits and tap a price to book through yipi. The monthly studio offer has a separate phone enquiry.
 *   On phones, studio booking and the phone enquiry share a row. Home visits keep a full-width booking button.
 *   On computers the booking button sits beside the section title. The section
 *   ends with three clips sharing the canvas in thirds (`ShortsRail`'s `apart`) and their "Symbolvideos" line.
 * - 02 Über Vitalii: his motto, set as a quotation, then how a massage begins and his six languages, after his
 *   listing's words, for him to approve; beside them two facts (his studies, his massage courses). The home visits
 *   stand in the figures and the prices.
 * - 03 Anfahrt: the map, his Google Maps listing, the way in Apple Maps, the map's credit.
 * - The closing band (a contact block): "Termin bei Vitalii", his opening hours, the booking, then his number and his
 *   two Instagram accounts, each by its handle (the only place they are named: one Instagram icon alone under the
 *   actions did not say which account it was). Its action is the hero's first link, so the hero does not repeat it.
 * On a computer the words stand beside his photo (the canvas desktop layout, ADR 0093, asked for in the registry like
 * Elijah's). A business page, never an application: the page offers no generated Lebenslauf or Anschreiben (the
 * profile's `documents: false`, packages/blocks: it stays with the page when he claims it).
 * - The clips use licensed stock footage. On 22 Dec 2026 the founder asked for three videos to replace the one film
 *   that stood here. Each is a silent 9:16 loop at 360 × 640, 24 fps (public/media/motion/chili-clip-*.mp4).
 *   Its still is frame 0 (chili-clip-*.<hash>.jpg, 360 × 640, examples/clip-stills.ts). Each still is served by size
 *   alone to keep its blur preview out of the dashboard bundle. A content hash in the name allows a year of caching.
 *   Each video uses a single clip under the Pexels License (pages read on 22 Dec 2026, credits in
 *   assets/examples/CREDITS.md). The media-assets skill's scripts/clips_chili.py applies the old film's warm,
 *   dark grade to all three.
 *   - chili-clip-oil, Pexels 6629846 (kaboompics): warm oil poured from a massage candle into an open palm (tealights
 *     glow out of focus behind it later in the loop, not in its still); an 8 s loop, 173 KB;
 *   - chili-clip-stones, Pexels 6629947 (kaboompics): two hands press smooth black stones onto an oiled back; the
 *     crop keeps the client's hair, head and tattoo out of shot; an 8 s loop, 236 KB;
 *   - chili-clip-calm, Pexels 6187882 (Tima Miroshnichenko): a still life with no one in it, a red flower, a small
 *     bowl, a wooden stick and green leaves on a wooden plate (a dry stalk sways in from 2 s, not in its still); a
 *     6.7 s loop, 236 KB. Each at most 250 KB (docs/PROGRAMME.md H1 item 6).
 *   None is cut from the old film's Mixkit clips. Nobody in them could be taken for him or a client: no face, no logo,
 *   no lettering, nothing clinical; only anonymous hands.
 *   They stand as the page's own clips (a shorts block whose items carry a poster and a motion, ADR 0094; the renderer's
 *   ShortsRail): each loops silently only while it is in view, visitors who prefer less motion or save data keep its
 *   still, and a button pauses it. Each still carries the description of what its still shows (frame 0: all that a
 *   visitor with reduced motion or data saver sees), and one booking action serves the whole section. The
 *   default clip links remain available in the block data, but the prepared page omits all three duplicates. A
 *   clip stands for no treatment of his: strangers' footage under "Hot-Stone-Massage buchen" would say what that
 *   treatment involves and who gives it, and the oil clip shows a massage candle his listing never names, the calm one
 *   no treatment at all, the hands in the stones and oil clips read as a woman's, and he works alone (§ 5 Abs. 1 S. 2
 *   Nr. 1 and 3 UWG; handover question 6). Under the row, visible to everyone, a line in words begins "Symbolvideos"
 *   ("Stock footage", "فيديوهات تعبيرية") and names only what is shown (candlelight, oil, stones, hands): no role, no
 *   place, no "your massage", no health claim, so nobody takes the clips for his studio, his hands or his clients
 *   (§ 5 UWG): the hands are strangers'. The candlelit film that stood here
 *   before (cut from four Mixkit clips by scripts/film_chili.py, which stays in the skill as the worked recipe) left
 *   the page and the repository on 22 Dec 2026, and so did the drawn hot-stone card and clips before it.
 *
 * Photos: his own portrait from his yipi profile, the one photo of his in which nobody but him can be seen, copied
 * without its metadata so the page loads nothing from elsewhere, and prepared from that one file (1200 × 1200, as
 * committed in 6d6b3ce): the backdrop (the grey wall, grown in from the photo's edges) replaced by the page's own tile
 * colour (#EFE8E2, the theme's `surface2`), the old wall's tint taken out of the edge pixels so no grey fringe stays
 * round his hair and shoulders; he himself is untouched but for slightly calmer colour. Then cropped 4:5 at its own
 * size (src/assets/previews/chili-portrait.jpg, 960 × 1200, the photo that opens the page: on a phone it runs on into
 * the warm page, on a computer it stands as a tile of the page's own colour) and square (chili-avatar.jpg,
 * 512 × 512, his avatar in the compact bar). About shows no photo: the page opens with his face, and once is enough.
 * The calf massage photo of the first versions is no longer shown and no longer shipped. Four more of his photos show
 * a client whose back tattoo makes her recognisable; they wait for her consent (KUG § 22), and so does the
 * certificate photo with other people.
 *
 * Left out on purpose: his surname (yipi names him "Perfiliev", its address says "quandt": not settled), reviews in the reusable profile, any
 * health claim (the treatments are named as his listing names them, both lymphatic massages as "Wellness"),
 * any professional title for him: "Masseur" (his Google listing's category) and "Physiotherapeut" are protected in Germany (MPhG), and
 * "Therapeut" would promise a treatment; the page says he studied physiotherapy in Poland, as he does, and names
 * him by his first name. Also left out: the yipi entry named as a copy of another
 * (its price and length are the back massage's 60-minute line), and chili-massage.de, an unrelated business with the
 * same name elsewhere in Germany. His listing names no VAT, total or travel costs. The prices make no
 * claims about those pending the handover (question 2). Not listed anywhere, not indexed, removed on request.
 *
 * His appointments stay on yipi: every price opens its own entry there (`chiliServiceUrl`), and so does the booking
 * preview's last step. Free times are not read from yipi: it hands them only to its own app (Firebase App Check with
 * reCAPTCHA), offers no public interface, refuses to be framed and keeps crawlers out of `/p/…/booking`. Never work
 * round that. Should he take bookings on Linkyo as well, the way is his own calendar: in yipi (Pro, settings, calendar)
 * he connects his Google Calendar, which then receives every yipi booking and blocks yipi with what else it holds; its
 * secret iCal address goes into Linkyo's connected calendars (skill linkyo-bookings, "Connected calendars"). That keeps
 * yipi's bookings off Linkyo's times, not the reverse: Linkyo writes to no Google Calendar yet (plan B9), and its feed
 * is for viewing (ADR 0110). Until then he takes bookings in one place, not in both.
 *
 * Questions for the handover (his answers decide; until then the page claims nothing beyond his listing as read on
 * 25 Dec 2026):
 * 1. Hours: is Sunday his day off? yipi listed it closed on 18 and 25 Dec and with 9:00–19:00 on 21 Dec. Until he
 *    says, the band and the booking preview show his hours as yipi listed them on 25 Dec, without Sunday.
 * 2. Prices: do they include VAT, or is none charged (§ 19 UStG)? Which payment methods, which cancellation terms,
 *    and does he sell gift vouchers?
 * 3. Words: does he approve About and the price lines, written after his listing's words?
 * 4. Name: which surname, if any (yipi says Perfiliev, its address quandt), or his first name alone?
 * 5. Photos: may the four photos with his client and the certificate photo be shown (her consent and theirs,
 *    KUG § 22)? Until then only his portrait is.
 * 6. Clips: does he approve the three stock clips, two of which show hands that read as a woman's, and does he use a
 *    massage candle (the oil clip)? The clips have no association with any specific treatment.
 * 7. How long are the €99 Hot Stone, the Brazilian lymphatic massage and the €99 lymphatic drainage session?
 * 8. Is the home visit price for the back, neck and shoulder massage €99 for both 30 and 60 minutes?
 * 9. Does he have his own photos or clips of the room and hands with no identifiable clients?
 *
 * Isolates (U+2066 … U+2069) keep a price, an address or a number left to right inside Arabic text; a line that
 * opens with one starts with U+200F, because `dir="auto"` takes the first strong letter even inside an isolate.
 * U+00A0 keeps a number with its unit, a home-visit price in one piece, and a dash with the word before it, so no
 * line starts with "– Wellness". The figures under the actions: each is a number with its unit and, where it needs
 * one, its qualifier; in Arabic the price is isolated as it stands in the price rows ("من ⁦39 €⁩", the euro sign
 * kept with its number) and the radius takes its unit in Arabic letters ("20 كم").
 */

/**
 * Chili Massage's page wears Elijah Buchan's design in the colours of Vitalii's studio (three palettes were set side by
 * side on 19 Dec 2026 and judged with his photo; this one had every judge's vote):
 * - Atelier with Elijah's settings: the grotesk pairing, filled square buttons, titles in capitals, and tint 0.3, the
 *   tint that gives Elijah's page its warm near-white;
 * - the accent is `pine`, the studio's dark-green walls and the colour of the map: the booking button and every filled
 *   button are pine with a white label (6.39:1), and so are the page's link words (5.87:1 on the page, 5.27:1 on a
 *   tile);
 * - the neutral is `sand`, the warm wood and candlelight of the studio: the page is a warm near-white (#FBF4EF), its
 *   tiles a step darker (#EFE8E2), muted words 6.32:1, and nothing is a cold grey beside his skin tones. His photo's
 *   backdrop is that tile colour, so on a phone it runs on into the page and on a computer it stands as a tile.
 * Set aside: a pine neutral (a cool mint-white) read clinical, the wrong signal for a page that makes no health claim;
 * Elijah's own umber read as his page, not Vitalii's, and its brown fought the green of the map.
 * All pass the palette audit in German, English and Arabic (chili.test.ts).
 */
export const CHILI_THEME: CreatorThemeConfig = {
  template: "atelier",
  accent: creatorTokens.swatches.pine,
  neutral: creatorTokens.swatches.sand,
  tint: 0.3,
  pairing: "grotesk",
  buttonStyle: "filled",
  buttonShape: "square",
};

type Locale = "de" | "en" | "ar";

/** His booking profile on yipi: every treatment is booked there (studio or home visit, free times shown). */
export const CHILI_BOOKING_URL = "https://yipi.life/p/vitaliiquandt";
/** His Google Maps listing, as the founder sent it (without the share parameter): "In Google Maps öffnen" opens it. */
const MAPS = "https://maps.app.goo.gl/C9MPUHa6MuaKneYc9";
/** Google Maps' read-reviews link for the feature ID in the studio's shared listing above.
 * The directions card keeps the original listing link for visitors using the Maps app. */
export const CHILI_REVIEWS_URL =
  "https://www.google.com/maps/place//data=!4m4!3m3!1s0x47b18f4a4080cc39:0x57962bcd2d9e1bb8!9m1!1b1";
/** Google Maps with the way to the studio already asked for (Maps URLs, `api=1`): "Route planen" and the map open it. */
const DIRECTIONS = "https://www.google.com/maps/dir/?api=1&destination=Wexstra%C3%9Fe%2036%2C%2020355%20Hamburg";
/** The same way in Apple Maps, for iPhones. */
const APPLE_MAPS = "https://maps.apple.com/?daddr=Wexstra%C3%9Fe%2036%2C%2020355%20Hamburg";
/** His number as his Google listing gives it; the link dials it, the words show it in its groups. */
export const CHILI_PHONE = "tel:+49%20176%2041412161";
export const CHILI_PHONE_SHOWN = "+49\u00A0176\u00A041412161";
const INSTAGRAM = "https://www.instagram.com/chilimassage/";
const INSTAGRAM_DE = "https://www.instagram.com/chilimassage.de/";

/** An ISO weekday: 1 Monday … 7 Sunday. */
export type ChiliWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;
/** His bookable hours on each weekday: intervals [start, end] in minutes after midnight, none on a day he is closed. */
export type ChiliHours = Readonly<Record<ChiliWeekday, readonly (readonly [start: number, end: number])[]>>;
/**
 * His hours as yipi lists them (`availabilityDefaults`, read 25 Dec 2026): Monday to Saturday 9:00–13:00 and
 * 14:00–20:00, closed on Sunday (on 21 Dec it had 9:00–19:00: re-check at the handover). The page's words and the
 * booking preview read them from here, so the two never disagree.
 */
export const CHILI_HOURS: ChiliHours = {
  1: [[540, 780], [840, 1200]],
  2: [[540, 780], [840, 1200]],
  3: [[540, 780], [840, 1200]],
  4: [[540, 780], [840, 1200]],
  5: [[540, 780], [840, 1200]],
  6: [[540, 780], [840, 1200]],
  7: [],
};
/** How far he travels for a home visit (yipi `maxTravelDistanceKm`). */
export const CHILI_VISIT_KM = 20;

/** Where a treatment is given: in his studio, or at the client's home. */
export type ChiliPlace = "studio" | "visit";
export type ChiliTreatmentId = "classic" | "back" | "hot-stone" | "lomi-lomi" | "brazilian-lymph" | "lymph";
/** What his listing offers of a treatment, in EUR. */
export interface ChiliOffer {
  /** [minutes, where, euros] for each length his listing names in the treatment's name. */
  stated: readonly (readonly [minutes: number, place: ChiliPlace, euros: number])[];
  /** Prices whose length his listing does not name (their booking slot also holds the time between appointments). */
  unstated?: Readonly<Partial<Record<ChiliPlace, number>>>;
  /**
   * yipi's own name of the entry each stated length is booked under there, as his listing writes it (one entry
   * holds the studio and the home visit): the booking preview's last step names it, so a visitor recognises it on
   * yipi.
   */
  entries?: Readonly<Record<number, string>>;
}
/**
 * His six treatments' prices as yipi lists them (`providedServices`, read 25 Dec 2026). The lymph line's 90 minutes
 * are his entry "90 min Limpodrenage"; the back massage's 60 minutes his entry named as a copy of the 30-minute one;
 * Hot Stone's 90 minutes an entry of its own beside the €99 one, which names no length.
 * The price rows read them from here, and so does the booking preview.
 */
export const CHILI_OFFER: Readonly<Record<ChiliTreatmentId, ChiliOffer>> = {
  classic: {
    stated: [[60, "studio", 69], [90, "studio", 89], [60, "visit", 99], [90, "visit", 119]],
    entries: { 60: "60 min Klassische Ganzkörpermassage", 90: "90 min Klassische Ganzkörpermassage" },
  },
  back: {
    stated: [[30, "studio", 39], [60, "studio", 69], [30, "visit", 99], [60, "visit", 99]],
    entries: { 30: "30 min Rücken-, Nacken- & Schultermassage", 60: "60 min Kopie - Rücken-, Nacken- & Schultermassage" },
  },
  "hot-stone": { stated: [[90, "studio", 129]], unstated: { studio: 99 }, entries: { 90: "90 min Hot Stone Massage" } },
  "lomi-lomi": { stated: [[60, "studio", 79], [90, "studio", 109]], entries: { 60: "Lomi Lomi Massage – 60 Min.", 90: "Lomi Lomi Massage – 90 Min." } },
  "brazilian-lymph": { stated: [], unstated: { studio: 99, visit: 120 } },
  lymph: { stated: [[90, "studio", 109]], unstated: { studio: 99 }, entries: { 90: "90 min Limpodrenage" } },
};

// The public "Buchen" destinations on Vitalii’s yipi profile. Key by the displayed duration,
// never by row order or price. A standard entry has no advertised duration on the menu.
const YIPI_SERVICES: Record<ChiliTreatmentId, Partial<Record<number | "standard", string>>> = {
  classic: { 60: "f5bdf699ac3b4399b63f8a6ed590731b", 90: "77486b5261cc4514af9032829c997d71" },
  back: { 30: "069f65e3a58c4ecd867b9c432716a0e9", 60: "3976ba4801cb46f7ae10c043d57e08e1" },
  "hot-stone": { standard: "b18b985efbc243508433461cff87a10a", 90: "fe8abaad2e934d19823013e221626079" },
  "lomi-lomi": { 60: "06f7d6d4e8b1412f81183307166610bd", 90: "72c4fb429ed34a069786af35a8c9203d" },
  "brazilian-lymph": { standard: "9f718d98e03c42d89b8af25fc68c0055" },
  lymph: { standard: "88180dad66b54b5aa49fc363040ed60d", 90: "ee39d1c4f58e438ea397ddd54c18df4c" },
};

export function chiliServiceUrl(id: ChiliTreatmentId, place: ChiliPlace, minutes?: number): string {
  const service = YIPI_SERVICES[id][minutes ?? "standard"];
  const booking = `${CHILI_BOOKING_URL}/booking`;
  if (!service) return `${booking}/services`;
  // Home visits require a venue selection and address on yipi before it can offer dates.
  return place === "studio"
    ? `${booking}/date?serviceId=${service}&serviceLocationType=STUDIO`
    : `${booking}/location?serviceId=${service}`;
}

/** Left-to-right isolate, for a Latin run (a price, an address) inside Arabic text. */
const ltr = (text: string) => `\u2066${text}\u2069`;
/** An Arabic line that opens with a Latin run: U+200F first, so `dir="auto"` reads it right to left. */
const rtlLine = (text: string) => `\u200F${text}`;
const NB = "\u00A0";
/** A phrase that stays on one line ("Hausbesuch ab 99 €", "nur im Studio"). */
const keep = (text: string) => text.replaceAll(" ", NB);
/** The dash of a range that never ends a line ("9–13", "Mo–Sa"): a word joiner after it, so no line opens with "13". */
const TO = "–\u2060";
/** A hyphen a line may not break after (U+2060 word joiner): Inter has no glyph for the non-breaking hyphen U+2011. */
const NBH = "-\u2060";
/** A soft hyphen: where a long German compound may break on a narrow phone, and nowhere else. */
const SHY = "\u00AD";

/** Every price of his offer, where it is given: the lowest is the figure under the actions ("ab 39 €"). */
const prices = () => Object.values(CHILI_OFFER).flatMap((offer) => [...offer.stated.map(([, , euros]) => euros), ...Object.values(offer.unstated ?? {})]);
const FROM = Math.min(...prices());

/** The weekdays' short names, Monday first. */
const DAYS: Record<Locale, readonly string[]> = {
  de: ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"],
  en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  ar: ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"],
};
const pad = (minutes: number) => String(minutes).padStart(2, "0");
/** A time on the 24-hour clock without needless minutes: 9, 13, 9:30. */
const clock = (minutes: number) => (minutes % 60 === 0 ? String(minutes / 60) : `${String(Math.floor(minutes / 60))}:${pad(minutes % 60)}`);
/** A time on the 12-hour clock, and its half of the day: [9, "am"], [1, "pm"], [9:30, "am"]. */
const twelve = (minutes: number): [string, "am" | "pm"] => {
  const hour = Math.floor(minutes / 60) % 24;
  const shown = String(hour % 12 || 12);
  return [minutes % 60 === 0 ? shown : `${shown}:${pad(minutes % 60)}`, hour < 12 ? "am" : "pm"];
};

/**
 * His opening hours in words, from `hours` (default CHILI_HOURS): consecutive days with the same hours as one range,
 * closed days left out. A week open on Sunday: German "Mo–Sa 9–13 und 14–20 Uhr, So 9–19 Uhr", English "Mon–Sat
 * 9am–1pm and 2–8pm, Sun 9am–7pm", Arabic in words, each range kept on one line (an isolated "9–13" would read end
 * first from the right). A range's dash never ends a line (`TO`), and "Uhr" keeps to its hours.
 */
export function chiliHours(locale: Locale, hours: ChiliHours = CHILI_HOURS): string {
  const groups: { from: number; to: number; intervals: ChiliHours[ChiliWeekday] }[] = [];
  for (const day of [1, 2, 3, 4, 5, 6, 7] as const) {
    const intervals = hours[day];
    const last = groups.at(-1);
    if (intervals.length === 0) continue;
    if (last?.to === day - 1 && JSON.stringify(last.intervals) === JSON.stringify(intervals)) last.to = day;
    else groups.push({ from: day, to: day, intervals });
  }
  const days = (from: number, to: number) => {
    const names = DAYS[locale];
    return from === to ? (names[from - 1] ?? "") : `${names[from - 1] ?? ""}${TO}${names[to - 1] ?? ""}`;
  };
  return groups
    .map(({ from, to, intervals }, index) => {
      if (locale === "de") return `${days(from, to)} ${intervals.map(([start, end]) => `${clock(start)}${TO}${clock(end)}`).join(" und ")}${NB}Uhr`;
      if (locale === "en") {
        const ranges = intervals.map(([start, end]) => {
          const [a, half] = twelve(start);
          const [b, close] = twelve(end);
          return half === close ? `${a}${TO}${b}${close}` : `${a}${half}${TO}${b}${close}`;
        });
        return `${days(from, to)} ${ranges.join(" and ")}`;
      }
      const ranges = intervals.map(([start, end], at) => keep(`${at === 0 ? "" : "و"}من ${clock(start)} إلى ${clock(end)}`));
      return `${index === 0 ? "" : "و"}${days(from, to)} ${ranges.join(" ")}`;
    })
    .join(locale === "ar" ? "، " : ", ");
}

/** How a treatment's lengths and prices are written in each language (the price rows' lines). */
const MENU: Record<Locale, { minutes: (n: number) => string; euros: (n: number) => string; visit: (price: string, start: boolean) => string; studioOnly: (start: boolean) => string; line: (text: string) => string }> = {
  de: {
    minutes: (n) => `${String(n)}${NB}Min.`,
    euros: (n) => `${String(n)}${NB}€`,
    visit: (price) => `Hausbesuch${NB}${price}`,
    studioOnly: (start) => keep(start ? "Nur im Studio" : "nur im Studio"),
    line: (text) => text,
  },
  en: {
    minutes: (n) => `${String(n)}${NB}min`,
    euros: (n) => `€${String(n)}`,
    visit: (price, start) => `${start ? "Home" : "home"}${NB}visit${NB}${price}`,
    studioOnly: (start) => keep(start ? "Studio only" : "studio only"),
    line: (text) => text,
  },
  ar: {
    minutes: (n) => `${String(n)}${NB}دقيقة`,
    euros: (n) => ltr(`${String(n)}${NB}€`),
    visit: (price) => `${keep("زيارة منزلية")}${NB}${price}`,
    studioOnly: () => keep("في الاستوديو فقط"),
    // A line that opens with an isolated price starts right to left (`dir="auto"` reads the isolate's letters).
    line: (text) => (text.startsWith("\u2066") ? rtlLine(text) : text),
  },
};

/** One 60-minute studio massage a month. Use the single-session price for comparison
 * and keep the discount calculation in cents. This is an enquiry, not a yipi service. */
export function chiliMonthlyPlan(locale: Locale) {
  const session = CHILI_OFFER.classic.stated.find(([minutes, place]) => minutes === 60 && place === "studio");
  if (!session) return null;
  const [minutes, , euros] = session;
  const discount = 10;
  const cents = Math.round(euros * 100);
  const saving = Math.round((cents * discount) / 100);
  const money = (amount: number) => {
    const value = (amount / 100).toFixed(amount % 100 ? 2 : 0);
    if (locale === "en") return `€${value}`;
    return `${locale === "de" ? value.replace(".", ",") : value}${NB}€`;
  };
  return {
    duration: MENU[locale].minutes(minutes),
    percent: `${String(discount)}${locale === "de" ? NB : ""}%`,
    single: money(cents),
    monthly: money(cents - saving),
    saving: money(saving),
  };
}

/** Both the plain link and the illustrated menu use these rows. An unnamed length stays unnamed. */
export function chiliRates(locale: Locale, id: ChiliTreatmentId) {
  const words = MENU[locale];
  const offer = CHILI_OFFER[id];
  const amounts = (euros?: number) => (euros === undefined ? undefined : words.euros(euros));
  const durations = [...new Set(offer.stated.map(([length]) => length))].sort((a, b) => a - b);
  const rows = durations.map((minutes) => {
    const price = (place: ChiliPlace) =>
      offer.stated.find(([length, where]) => length === minutes && where === place)?.[2];
    return {
      minutes,
      duration: words.minutes(minutes),
      studio: amounts(price("studio")),
      visit: amounts(price("visit")),
    };
  });
  const visits = offer.unstated?.visit !== undefined || rows.some((row) => row.visit !== undefined);
  return { rows, visits, studio: amounts(offer.unstated?.studio), visit: amounts(offer.unstated?.visit) };
}

/** Plain text for places that render the treatment as a standard creator link. */
function menu(locale: Locale, id: ChiliTreatmentId, descriptor?: string): string {
  const words = MENU[locale];
  const rates = chiliRates(locale, id);
  const lines: string[] = [];
  if (rates.studio) lines.push(rates.studio);
  for (const { duration, studio, visit } of rates.rows) {
    lines.push([duration, studio, visit && words.visit(visit, false)].filter(Boolean).join(" · "));
  }
  if (rates.visit) lines.push(words.visit(rates.visit, true));
  // "Nur im Studio" has one place in every row: the line that opens it, beside the descriptor or alone, never among
  // the prices (on the canvas that line stands under the treatment's name, the prices at the end).
  const studio = rates.visits
    ? undefined
    : descriptor === undefined
      ? words.studioOnly(true)
      : `${descriptor} · ${words.studioOnly(false)}`;
  const head = studio ?? descriptor;
  return [...(head === undefined ? [] : [head]), ...lines].map(words.line).join("\n");
}

/** A treatment as his booking profile lists it: what it is called, and its lengths and prices. */
interface Treatment {
  id: ChiliTreatmentId;
  title: string;
  subtitle: string;
}

/** A link's words: its title and its second line. */
interface Words {
  title: string;
  subtitle: string;
}

/** The words that change with the language; everything else is shared. */
interface Copy {
  tagline: string;
  bio: string;
  location: string;
  /** The three figures under the actions: each value a number with its unit (and a qualifier where it needs one). */
  stats: [[string, string], [string, string], [string, string]];
  /** His portrait at the top of the page, and his avatar in the compact bar. */
  portraitAlt: string;
  avatarAlt: string;
  /** The hero's title contains the short label shared by the bar, prices and contact button (WCAG 2.5.3). */
  booking: Words & { short: string };
  call: Words;
  route: Words;
  /** The three sections' own titles (About brings its own with its block). */
  sections: { treatments: string; directions: string };
  /**
   * The three clips that close Massagen & Preise, in CHILI_CLIPS' order: what each one's still shows (its description:
   * frame 0, all that a visitor with reduced motion or data saver sees), and the line under the row that says they are
   * stock footage ("Symbolvideos") and names only what is shown. Their links take the booking's own words
   * (`booking.short`): stock footage stands for no treatment of his.
   */
  clips: { alts: [string, string, string]; caption: string };
  treatments: [Treatment, Treatment, Treatment, Treatment, Treatment, Treatment];
  about: {
    title: string;
    reviews: string;
    motto: string;
    approach: string;
    languages: { label: string; lead: string; value: string };
    facts: [string, string][];
  };
  /**
   * The way there: the drawn map (to the route), then his Google Maps listing and the way in Apple Maps, each named,
   * then the map's credit in words.
   */
  directions: { place: string; description: string; credit: string; mapAlt: string; google: Words; apple: Words };
  /**
   * The closing band: its line, his opening hours in words (derived from CHILI_HOURS), and what calling him is called
   * (the booking's words are the band's action).
   */
  contact: { title: string; text: string; call: string };
}

const COPY: Record<Locale, Copy> = {
  de: {
    tagline: "Massage in Hamburg · mit Vitalii",
    bio: "Ich habe in Polen Physiotherapie studiert und in Thailand einen Massagekurs besucht.",
    location: "Hamburg-Neustadt",
    stats: [
      [`ab ${String(FROM)}${NB}€`, "pro Massage"],
      // The radius as a figure, like the English one: "bis 20 km" ran into "ab 39 €" on a phone. One word with its
      // linking s; a narrow phone breaks it at the soft hyphen ("Hausbesuchs-/radius"), never mid-syllable.
      [`${String(CHILI_VISIT_KM)}${NB}km`, `Hausbesuchs${SHY}radius`],
      ["6", "Sprachen"],
    ],
    portraitAlt: "Vitalii im schwarzen T-Shirt, mit verschränkten Armen, lächelnd",
    avatarAlt: "Vitalii, Chili Massage",
    // Where the booking is made, so the tap leads where it says.
    booking: { title: "Termin online buchen", subtitle: "Auf yipi · Studio oder Hausbesuch", short: "Online buchen" },
    call: { title: "Anrufen", subtitle: CHILI_PHONE_SHOWN },
    route: { title: "Route planen", subtitle: `Wexstraße 36 · nahe Großneumarkt` },
    sections: { treatments: "Massagen & Preise", directions: "Anfahrt" },
    // What each still shows: its clip's frame 0 (the tealights and the stalk come later in the loop).
    clips: {
      alts: [
        "Video: Aus einer Massagekerze fließt warmes Öl in eine offene Hand.",
        "Video: Zwei Hände drücken glatte schwarze Steine auf einen geölten Rücken.",
        "Video: Eine rote Blüte, eine kleine Schale, ein Holzstab und grüne Blätter auf einem Holzteller.",
      ],
      caption: "Symbolvideos: Kerzenlicht, Öl, Steine und Hände.",
    },
    treatments: [
      { id: "classic", title: "Klassische Ganzkörpermassage", subtitle: menu("de", "classic") },
      { id: "back", title: "Rücken, Nacken & Schultern", subtitle: menu("de", "back") },
      { id: "hot-stone", title: "Hot-Stone-Massage", subtitle: menu("de", "hot-stone", "Mit warmen Basaltsteinen") },
      { id: "lomi-lomi", title: "Lomi-Lomi-Massage", subtitle: menu("de", "lomi-lomi", "Hawaiianisch") },
      { id: "brazilian-lymph", title: `Brasilianische Lymphmassage${NB}– Wellness`, subtitle: menu("de", "brazilian-lymph") },
      { id: "lymph", title: `Lymphdrainage-Massage${NB}– Wellness`, subtitle: menu("de", "lymph") },
    ],
    about: {
      title: "Über Vitalii",
      reviews: "Google-Bewertungen lesen",
      motto: "„Den Menschen zu dienen ist die höchste Belohnung.“",
      approach: "Vor der Massage besprechen wir, worauf Sie den Schwerpunkt legen möchten, und ich stimme Druck und Intensität auf Sie ab.",
      languages: { label: "Sprachen", lead: "Ich spreche", value: "Deutsch, Englisch, Ukrainisch, Russisch, Polnisch und Spanisch" },
      facts: [
        ["Studium", "Physiotherapie in Polen"],
        ["Massagekurse", "Thailand und weitere Länder"],
      ],
    },
    directions: {
      place: "Wexstraße 36, 20355 Hamburg",
      description: `Nahe Großneumarkt und Michel. Von der S${NBH}Bahn Stadthausbrücke etwa 4${NB}Minuten zu Fuß.`,
      credit: `©${NB}OpenStreetMap · openstreetmap.org/copyright`,
      // Short: the link's name starts with it, and the description says the rest.
      mapAlt: "Karte mit dem Fußweg zum Studio",
      google: { title: "In Google Maps öffnen", subtitle: "Eintrag des Studios" },
      apple: { title: "In Apple Karten öffnen", subtitle: "Route zum Studio" },
    },
    // "Öffnungszeiten:", as the booking preview calls them, so the band does not say "Termin" three times in a row.
    contact: { title: "Termin bei Vitalii", text: `Öffnungszeiten: ${chiliHours("de")}.`, call: "Anrufen" },
  },
  en: {
    tagline: "Massage in Hamburg · with Vitalii",
    bio: "I studied physiotherapy in Poland and took a massage course in Thailand.",
    location: "Hamburg-Neustadt, Germany",
    stats: [
      [`from €${String(FROM)}`, "per massage"],
      // "up to 20 km" would run into "from €39" on a phone: the radius says it in fewer letters.
      [`${String(CHILI_VISIT_KM)}${NB}km`, "home-visit radius"],
      ["6", "languages"],
    ],
    portraitAlt: "Vitalii in a black T-shirt, arms crossed, smiling",
    avatarAlt: "Vitalii, Chili Massage",
    booking: { title: "Book online", subtitle: "On yipi · studio or home visit", short: "Book online" },
    call: { title: "Call", subtitle: CHILI_PHONE_SHOWN },
    route: { title: "Get directions", subtitle: "Wexstraße 36 · near Großneumarkt" },
    sections: { treatments: "Massages & prices", directions: "Finding the studio" },
    clips: {
      alts: [
        "Video: warm oil pours from a massage candle into an open palm.",
        "Video: two hands press smooth black stones onto an oiled back.",
        "Video: a red flower, a small bowl, a wooden stick and green leaves on a wooden plate.",
      ],
      caption: "Stock footage: candlelight, oil, stones and hands.",
    },
    treatments: [
      { id: "classic", title: "Classic full-body massage", subtitle: menu("en", "classic") },
      { id: "back", title: "Back, neck & shoulders", subtitle: menu("en", "back") },
      { id: "hot-stone", title: "Hot stone massage", subtitle: menu("en", "hot-stone", "With warm basalt stones") },
      { id: "lomi-lomi", title: "Lomi Lomi massage", subtitle: menu("en", "lomi-lomi", "Hawaiian") },
      { id: "brazilian-lymph", title: `Brazilian lymphatic massage${NB}– wellness`, subtitle: menu("en", "brazilian-lymph") },
      { id: "lymph", title: `Lymphatic drainage massage${NB}– wellness`, subtitle: menu("en", "lymph") },
    ],
    about: {
      title: "About Vitalii",
      reviews: "Read Google reviews",
      motto: "“Serving people is the highest reward.”",
      approach: "Before each massage we talk about which areas you’d like me to focus on, and I adjust the pressure and intensity to suit you.",
      languages: { label: "Languages", lead: "I speak", value: "German, English, Ukrainian, Russian, Polish and Spanish" },
      facts: [
        ["Education", "Physiotherapy in Poland"],
        ["Massage courses", "Thailand and other countries"],
      ],
    },
    directions: {
      place: "Wexstraße 36, 20355 Hamburg",
      description: `Near Großneumarkt and St Michael’s Church (the Michel). About 4${NB}minutes on foot from Stadthausbrücke S${NBH}Bahn station.`,
      credit: `©${NB}OpenStreetMap · openstreetmap.org/copyright`,
      mapAlt: "Map of the walk to the studio",
      google: { title: "Open in Google Maps", subtitle: "The studio’s listing" },
      apple: { title: "Open in Apple Maps", subtitle: "Directions to the studio" },
    },
    contact: { title: "Book with Vitalii", text: `Opening hours: ${chiliHours("en")}.`, call: "Call" },
  },
  ar: {
    tagline: "مساج في هامبورغ · مع فيتالي",
    bio: "درستُ العلاج الطبيعي في بولندا وتدرّبتُ على المساج في تايلاند.",
    location: "هامبورغ-نويشتات، ألمانيا",
    // The price as it stands in the prices (an isolated "39 €"), the radius in Arabic letters.
    stats: [
      [`من ${ltr(`${String(FROM)}${NB}€`)}`, "للجلسة"],
      [`${String(CHILI_VISIT_KM)}${NB}كم`, "نطاق الزيارات المنزلية"],
      ["6", "لغات"],
    ],
    portraitAlt: "فيتالي بقميص أسود، عاقدًا ذراعيه ومبتسمًا",
    avatarAlt: `فيتالي، ${ltr("Chili Massage")}`,
    booking: { title: "احجز موعدًا عبر الإنترنت", subtitle: `عبر ${ltr("yipi")} · في الاستوديو أو ${keep("في منزلك")}`, short: "احجز موعدًا" },
    call: { title: "اتصل", subtitle: rtlLine(ltr(CHILI_PHONE_SHOWN)) },
    // The square's name keeps to "قرب ساحة", so a narrow line never opens with it.
    route: { title: "الاتجاهات", subtitle: rtlLine(`${ltr("Wexstraße 36")} · ${keep("قرب ساحة")}${NB}${ltr("Großneumarkt")}`) },
    sections: { treatments: "أنواع المساج والأسعار", directions: "الوصول إلى الاستوديو" },
    clips: {
      alts: [
        "فيديو: زيت دافئ ينساب من شمعة مساج إلى كفّ مفتوحة.",
        "فيديو: يدان تضغطان أحجارًا سوداء ملساء على ظهر مدهون بالزيت.",
        "فيديو: زهرة حمراء ووعاء صغير وعصا خشبية وأوراق خضراء على طبق خشبي.",
      ],
      caption: "فيديوهات تعبيرية: ضوء الشموع والزيت والأحجار والأيدي.",
    },
    treatments: [
      { id: "classic", title: "مساج كلاسيكي للجسم كله", subtitle: menu("ar", "classic") },
      { id: "back", title: "الظهر والرقبة والكتفان", subtitle: menu("ar", "back") },
      { id: "hot-stone", title: "مساج بالأحجار الساخنة", subtitle: menu("ar", "hot-stone", "بأحجار البازلت الدافئة") },
      { id: "lomi-lomi", title: "مساج لومي لومي", subtitle: menu("ar", "lomi-lomi", "من هاواي") },
      { id: "brazilian-lymph", title: `مساج لمفاوي برازيلي${NB}– للعناية والاسترخاء`, subtitle: menu("ar", "brazilian-lymph") },
      { id: "lymph", title: `مساج التصريف اللمفاوي${NB}– للعناية والاسترخاء`, subtitle: menu("ar", "lymph") },
    ],
    about: {
      title: "عن فيتالي",
      reviews: "اقرأ التقييمات على Google",
      motto: "«خدمة الناس هي أعظم مكافأة.»",
      approach: "قبل الجلسة نتفق على المناطق التي تريد أن أركّز عليها، وأضبط الضغط والشدة بما يناسبك.",
      languages: { label: "اللغات", lead: "أتحدث", value: "الألمانية والإنجليزية والأوكرانية والروسية والبولندية والإسبانية" },
      facts: [
        ["الدراسة", "العلاج الطبيعي في بولندا"],
        ["دورات المساج", "تايلاند وبلدان أخرى"],
      ],
    },
    directions: {
      place: "Wexstraße 36, 20355 Hamburg",
      // The church as Arabic names it, with the name the map prints.
      description: `قرب ساحة${NB}${ltr("Großneumarkt")} وكنيسة القديس ميخائيل (${ltr("Michel")})، وعلى بُعد نحو 4${NB}دقائق سيرًا من محطة ${ltr(`S${NBH}Bahn Stadthausbrücke`)}.`,
      credit: rtlLine(`${ltr(`©${NB}OpenStreetMap`)} · ${ltr("openstreetmap.org/copyright")}`),
      mapAlt: "خريطة طريق المشي إلى الاستوديو",
      google: { title: "افتح في خرائط Google", subtitle: "ملف الاستوديو" },
      apple: { title: "افتح في خرائط Apple", subtitle: "الطريق إلى الاستوديو" },
    },
    // Words, not isolated ranges: an isolated "9–13" reads end first from the right.
    contact: { title: "احجز موعدك مع فيتالي", text: `ساعات العمل: ${chiliHours("ar")}.`, call: "اتصل" },
  },
};

/**
 * His own photo from his booking profile, prepared from one file (backdrop set to the page's tile colour, cropped):
 * the portrait 4:5 at its own size (960 × 1200, his eyes at about y 340, so the focal point sits on his face when a
 * short screen crops it), and the avatar square (512 × 512). `top` is the backdrop along the portrait's top edge,
 * measured on the file on 19 Dec 2026 (239, 232, 226): the theme's tile colour (`surface2`), so a phone's top bar
 * runs on from the photo and the photo runs on into the page.
 */
// eslint-disable-next-line linkyo/no-raw-design-values -- data: the colour measured in this photo, not a style
const PORTRAIT = { src: "sample:pv-chili-portrait", focal: [0.45, 0.3], w: 960, h: 1200, top: "#EFE8E2" } as const;
const AVATAR = { src: "sample:pv-chili-avatar", w: 512, h: 512 } as const;
/**
 * The three clips that close Massagen & Preise (stock footage, see the header), in the row's order: each 9:16 at
 * 360 × 640, its frame 0 the still (`sample:ex-clip-<key>`, examples/clip-stills.ts), the loop `sample:motion-<key>`,
 * dark like the studio. None stands for a treatment of his (header, handover question 6).
 */
export const CHILI_CLIPS = [{ key: "chili-clip-oil" }, { key: "chili-clip-stones" }, { key: "chili-clip-calm" }] as const satisfies readonly { key: string }[];
const CLIP_SIZE = { w: 360, h: 640 } as const;
/**
 * The neighbourhood drawn from OpenStreetMap in his studio's colours, dark green and candlelight, in the page's
 * language: the English picture (src/assets/previews/chili-map.png) says "4 min" and "© OpenStreetMap contributors";
 * the German and the Arabic ones (chili-map-de.png, chili-map-ar.png) are the same picture with those two labels set
 * again in their words, the same size and colour ("4 Min.", "© OpenStreetMap-Mitwirkende"; "4 دقائق", "© مساهمو
 * OpenStreetMap"). The walking map also has its own legible credit (see above).
 */
const MAP = { src: { de: "sample:pv-chili-map-de", en: "sample:pv-chili-map", ar: "sample:pv-chili-map-ar" }, focal: [0.5, 0.5], w: 1600, h: 900 } as const;

/** The illustrated bio and the standard about block share the same words, including all six languages. */
export function chiliAbout(locale: Locale) {
  return COPY[locale].about;
}

export function chiliRouteTitle(locale: Locale) {
  return COPY[locale].route.title;
}

function chiliPage(locale: Locale): Page {
  const copy = COPY[locale];
  const { motto, approach, languages } = copy.about;
  const blocks: Block[] = [
    // No icon row: one Instagram icon alone under the actions said neither which account it was nor why it stood
    // there; both accounts, each by its handle, close the page, so the figures follow the actions directly.
    // The page's actions, under his sentence (ADR 0094, audit item 1; beside his photo on a computer): the booking
    // first, filled, and the compact bar's action once the photo has gone (`barAction`); then calling him and the way
    // there, the two things a visitor of a studio asks next.
    { id: "booking", type: "link", visible: true, highlight: true, title: copy.booking.title, subtitle: copy.booking.subtitle, url: CHILI_BOOKING_URL, icon: "calendar", barLabel: copy.booking.short },
    { id: "call", type: "link", visible: true, highlight: false, title: copy.call.title, subtitle: copy.call.subtitle, url: CHILI_PHONE, icon: "phone" },
    { id: "route", type: "link", visible: true, highlight: false, title: copy.route.title, subtitle: copy.route.subtitle, url: DIRECTIONS, icon: "map" },
    // Prices lead to their own services on yipi. The three stock clips and their shared caption follow
    // the whole menu, so no clip stands for a particular treatment.
    { id: "treatments", type: "header", visible: true, highlight: false, title: copy.sections.treatments, action: { label: copy.booking.short, url: CHILI_BOOKING_URL } },
    ...copy.treatments.map(
      (item): Block => ({ id: `treatment-${item.id}`, type: "link", visible: true, highlight: false, title: item.title, subtitle: item.subtitle, url: CHILI_BOOKING_URL, icon: "calendar" }),
    ),
    {
      id: "clips",
      type: "shorts",
      visible: true,
      highlight: false,
      items: CHILI_CLIPS.map((clip, index) => ({
        title: copy.booking.short,
        url: CHILI_BOOKING_URL,
        poster: { src: `sample:ex-clip-${clip.key}`, alt: copy.clips.alts[index] ?? "", tone: "dark" as const, w: CLIP_SIZE.w, h: CLIP_SIZE.h },
        motion: { src: `sample:motion-${clip.key}` },
      })),
    },
    { id: "clips-caption", type: "text", visible: true, highlight: false, text: copy.clips.caption, size: "small" },
    // 02 Über Vitalii. A standard fact holds at most 40 letters, so the language list stays in the text here.
    // The prepared page draws it as a third fact next to his studies and courses. The hero already shows his portrait.
    {
      id: "about",
      type: "about",
      visible: true,
      highlight: false,
      title: copy.about.title,
      text: `${motto}\n\n${approach} ${languages.lead} ${languages.value}.`,
      facts: copy.about.facts.map(([label, value]) => ({ label, value })),
    },
    // 03 Anfahrt: the neighbourhood drawn from OpenStreetMap (a picture of ours, so the page still loads nothing from
    // elsewhere) with the walk from the S-Bahn, opening the way there in Google Maps. Under it his Google Maps listing
    // and the way in Apple Maps, each named, then the map's credit in words ("© OpenStreetMap" and the address of its
    // licence page, printed out: a text block holds no link), outside the map's link so its name stays the address.
    // "Route planen" is already among the page's actions.
    { id: "directions", type: "header", visible: true, highlight: false, title: copy.sections.directions },
    {
      id: "map",
      type: "card",
      visible: true,
      highlight: true,
      title: copy.directions.place,
      description: copy.directions.description,
      url: DIRECTIONS,
      image: { src: MAP.src[locale], alt: copy.directions.mapAlt, focal: [...MAP.focal], w: MAP.w, h: MAP.h },
    },
    { id: "google-maps", type: "link", visible: true, highlight: false, title: copy.directions.google.title, subtitle: copy.directions.google.subtitle, url: MAPS, icon: "map" },
    { id: "apple-maps", type: "link", visible: true, highlight: false, title: copy.directions.apple.title, subtitle: copy.directions.apple.subtitle, url: APPLE_MAPS, icon: "map" },
    { id: "map-credit", type: "text", visible: true, highlight: false, text: copy.directions.credit, size: "small" },
    // The closing band: his opening hours, the booking once more (its action, the same address as the hero's first
    // link, so the hero does not offer it twice), then his number and both of his Instagram accounts, each by its
    // handle (the contact links show where they lead: "instagram.com", the number itself).
    {
      id: "contact",
      type: "contact",
      visible: true,
      highlight: false,
      title: copy.contact.title,
      text: copy.contact.text,
      primary: { label: copy.booking.short, url: CHILI_BOOKING_URL, icon: "calendar" },
      links: [
        { kind: "phone", label: copy.contact.call, url: CHILI_PHONE },
        { kind: "link", label: "@chilimassage", url: INSTAGRAM },
        { kind: "link", label: "@chilimassage.de", url: INSTAGRAM_DE },
      ],
    },
  ];
  return {
    profile: {
      username: "chilimassage",
      displayName: "Chili Massage",
      tagline: copy.tagline,
      bio: copy.bio,
      location: copy.location,
      // A studio, not an application: no generated Lebenslauf or Anschreiben, though a page with an about block could
      // offer one in German and English (documents/offer.ts). Carried with the page through the claim.
      documents: false,
      avatar: { src: AVATAR.src, alt: copy.avatarAlt, tone: "light", w: AVATAR.w, h: AVATAR.h },
      // His portrait opens the page: edge to edge on a phone, fading into it only in its last band (his crossed arms are
      // part of the picture); beside his words on a computer.
      hero: { src: PORTRAIT.src, alt: copy.portraitAlt, tone: "light", focal: [...PORTRAIT.focal], w: PORTRAIT.w, h: PORTRAIT.h, top: PORTRAIT.top, fade: "short" },
      // The figures are not links: none carries an address (the booking is the page's first action).
      stats: copy.stats.map(([value, label]) => ({ value, label })),
      verified: false,
      locale,
      // The compact bar offers the booking from the first scroll past the photo to the page's end.
      barAction: "booking",
    },
    blocks,
  };
}

export const chiliDe: Page = chiliPage("de");
export const chiliEn: Page = chiliPage("en");
export const chiliAr: Page = chiliPage("ar");
