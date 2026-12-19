import type { Block, Page } from "@linkyo/blocks";
import { creatorTokens } from "@linkyo/tokens";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";

/**
 * Private preview prepared for Chili Massage, Vitalii's massage studio in Hamburg-Neustadt, to look at before he
 * decides on a Linkyo page. The founder asked for it on 18 Dec 2026 with his two Instagram accounts (@chilimassage,
 * @chilimassage.de), his booking profile on yipi and his Google Maps listing.
 *
 * Every fact comes from his own public listings, read on 18 Dec 2026, and the map's from OpenStreetMap:
 * - yipi.life/p/vitaliiquandt (his booking profile, company "Chili Massage"): the ten treatments with their studio
 *   and home-visit prices in EUR, which are offered at home (home visits up to 20 km), the opening hours (Monday to
 *   Saturday 9:00–13:00 and 14:00–20:00, Sunday closed), the studio's address, his motto and his own words about his
 *   training (physiotherapy studied in Poland, a massage course in Thailand and short courses elsewhere), his six
 *   languages. A length is given only where his listing names one in the treatment's name: Hot Stone and both
 *   lymphatic massages name none, and their booking slot also holds the time between appointments, so they show
 *   their price alone.
 * - Google Maps (maps.app.goo.gl/C9MPUHa6MuaKneYc9): "chilimassage", Masseur, Wexstraße 36, 20355 Hamburg, the phone
 *   number +49 176 41412161 and his Instagram as the listing's website. Its rating (4.9) is not shown: without
 *   signing in Google names neither the number of reviews nor their period, and an average without them leaves out
 *   what a reader needs (§ 5a UWG). His rating on yipi (4.7 of 5 from 15 reviews) stays there too.
 * - Instagram: the two handles only. Instagram shows neither profile without signing in, so no follower counts.
 *
 * - OpenStreetMap (© OpenStreetMap contributors, ODbL), read on 19 Dec 2026, for the map and the way there: the
 *   streets and buildings around Wexstraße 36; the walk to the S-Bahn station Stadthausbrücke's entrance on
 *   Michaelisstraße (323 m on the street network, about 4 minutes at 80 m a minute); Großneumarkt about 100 m away;
 *   the Michel (Hauptkirche St. Michaelis) about 340 m in a straight line. The map is a picture of ours, drawn from
 *   that data in his studio's colours, dark green and candlelight (src/assets/previews/chili-map.png), so no map
 *   service is loaded; the credit, the licence and its address stand in words in a note of their own under the map's
 *   links (not in the map's card, whose link would read them out as part of its name). The map and "Route planen" ask
 *   Google Maps for the way to the address his listings give, "In Apple Karten öffnen" Apple Maps.
 *
 * Design: Atelier, set like Elijah Buchan's page (CHILI_THEME below; the founder on 19 Dec 2026: "Elijah Buchan's
 * design is much better", with Vitalii's photo at the top of the page). His portrait opens the page edge to edge on a
 * phone and fades into it; under it his studio's name, its line in capitals, one sentence, then the page's three
 * actions: the booking on yipi first (filled, and the compact bar's action once the photo has gone), calling him, the
 * way there; then three figures. Four numbered sections follow, as on Elijah's page:
 * - 01 Massagen & Preise opens, like Elijah's Shop, with a feature card: the drawn hot-stone scene, "Warme Steine.
 *   Ruhige Hände." and that massage's price, to the booking. Under it three drawn clips, the six treatments (on a
 *   computer in two columns across the canvas) and the note.
 * - 02 Über Vitalii: his motto, then how a massage begins and his six languages, in his words; beside them three
 *   facts (his studies, his massage courses, home visits). The opening hours stand once, with his number in Kontakt &
 *   mehr.
 * - 03 Anfahrt: the map, his Google Maps listing, the way in Apple Maps, the map's credit.
 * - 04 Kontakt & mehr: his number with the opening hours, then his two Instagram accounts, each by its handle (the
 *   only place they are named: one Instagram icon alone under the actions did not say which account it was).
 * On a computer the words stand beside his photo (the canvas desktop layout, ADR 0093, asked for in the registry like
 * Elijah's). A business page, never an application: the page offers no generated Lebenslauf or Anschreiben (the
 * profile's `documents: false`, packages/blocks: it stays with the page when he claims it).
 * - Every picture but his photo is a Linkyo original drawing (no stock, no real footage, no face), all from one scene
 *   of a hot-stone massage by candlelight, one of his treatments, in his studio's dark green with a chili plant on the
 *   shelf: .claude/skills/linkyo-media-assets/scripts/massage-scene.html. The feature card shows a 16:9 band of its
 *   frame 0 (src/assets/examples/ex-chili-scene.jpg, 1920 × 1080). The clips are 9:16 crops of it, each a 12 s loop
 *   (public/media/motion/chili-*.mp4, 540 × 960) with its first frame as its still (src/assets/examples/
 *   ex-clip-chili-*.jpg), crops in the scene's 1080 × 1350 frame: chili-stones (x 287 y 286, 451 × 801.778, from
 *   2.05 s, the camera held still) the stones on a back, one gliding; chili-candles (x 50 y 316, 410 × 728.889, from
 *   0 s) the candles and the chili plant over the head in the face cradle; chili-bowl (x 743 y 298, 268 × 476.444,
 *   from 5.5 s) a hand dipping the stones into the copper bowl. The scene draws each itself (massage-scene.html#stones,
 *   #candles, #bowl; the media-assets skill says how they are rendered and encoded). All are credited in that
 *   folder's CREDITS.md and lead to the booking. Their words name what is drawn ("Illustration: …") and no role.
 *   Visitors who prefer less motion keep the stills. Candlelight in his studio is in his own photos (the calf massage
 *   by candlelight that opened the first versions), so the title "Kerzenlicht im Studio" claims nothing they do not
 *   show.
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
 * Left out on purpose: his surname (yipi names him "Perfiliev", its address says "quandt": not settled), the
 * reviews' words and their writers' names (quotes need the writers' consent, which the page cannot have), any
 * health claim (the treatments are named as his listing names them, the lymphatic massages as "Wellness", with his
 * own note that they replace neither medical lymphatic drainage nor medical treatment), any professional title for
 * him: "Masseur" (his Google listing's category) and "Physiotherapeut" are protected in Germany (MPhG), and
 * "Therapeut" would promise a treatment; the page says he studied physiotherapy in Poland, as he does, and names
 * him by his first name. Also left out: the yipi entry named as a copy of another
 * (its price and length are the back massage's 60-minute line), and chili-massage.de, an unrelated business with the
 * same name elsewhere in Germany. The price note says the prices are final; whether they include VAT (or none is
 * charged under § 19 UStG) is his to say at the handover. Not listed anywhere, not indexed, removed on request.
 *
 * Isolates (U+2066 … U+2069) keep a price, an address or a number left to right inside Arabic text; a line that
 * opens with one starts with U+200F, because `dir="auto"` takes the first strong letter even inside an isolate.
 * U+00A0 keeps a number with its unit, a home-visit price in one piece, and a dash with the word before it, so no
 * line starts with "– Wellness". The figures under the actions need no isolate: each is a number with its unit and,
 * where it needs one, its qualifier, in Arabic with the unit in words ("من 39 يورو"), so the three read the same way
 * in every language.
 */

/**
 * Chili Massage's page wears Elijah Buchan's design in the colours of Vitalii's studio (three palettes were set side by
 * side on 19 Dec 2026 and judged with his photo; this one had every judge's vote):
 * - Atelier with Elijah's settings: the grotesk pairing, filled square buttons, titles in capitals, and tint 0.3, the
 *   tint that gives Elijah's page its warm near-white;
 * - the accent is `pine`, the studio's dark-green walls, the colour of the map and the drawings: the booking button and
 *   every filled button are pine with a white label (6.39:1), and so are the page's link words (5.87:1 on the page,
 *   5.27:1 on a tile);
 * - the neutral is `sand`, the warm wood and candlelight of the studio: the page is a warm near-white (#FBF4EF), its
 *   tiles a step darker (#EFE8E2), muted words 6.32:1, and nothing is a cold grey beside his skin tones. His photo's
 *   backdrop is that tile colour, so on a phone it runs on into the page and on a computer it stands as a tile.
 * Set aside: a pine neutral (a cool mint-white) read clinical, the wrong signal for a page that makes no health claim;
 * Elijah's own umber read as his page, not Vitalii's, and its brown fought the green drawings and the map.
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

/** His booking profile: every treatment is booked there (studio or home visit, free times shown). */
const BOOKING = "https://yipi.life/p/vitaliiquandt";
/** His Google Maps listing, as the founder sent it (without the share parameter): "In Google Maps öffnen" opens it. */
const MAPS = "https://maps.app.goo.gl/C9MPUHa6MuaKneYc9";
/** Google Maps with the way to the studio already asked for (Maps URLs, `api=1`): "Route planen" and the map open it. */
const DIRECTIONS = "https://www.google.com/maps/dir/?api=1&destination=Wexstra%C3%9Fe%2036%2C%2020355%20Hamburg";
/** The same way in Apple Maps, for iPhones. */
const APPLE_MAPS = "https://maps.apple.com/?daddr=Wexstra%C3%9Fe%2036%2C%2020355%20Hamburg";
/** His number as his Google listing gives it; the link dials it, the words show it in its groups. */
const PHONE = "tel:+49%20176%2041412161";
const PHONE_SHOWN = "+49\u00A0176\u00A041412161";
const INSTAGRAM = "https://www.instagram.com/chilimassage/";
const INSTAGRAM_DE = "https://www.instagram.com/chilimassage.de/";

/** Left-to-right isolate, for a Latin run (a price, an address) inside Arabic text. */
const ltr = (text: string) => `\u2066${text}\u2069`;
/** An Arabic line that opens with a Latin run: U+200F first, so `dir="auto"` reads it right to left. */
const rtlLine = (text: string) => `\u200F${text}`;
const NB = "\u00A0";
/** A phrase that stays on one line ("Hausbesuch ab 99 €", "nur im Studio"). */
const keep = (text: string) => text.replaceAll(" ", NB);
/** A hyphen a line may not break after (U+2060 word joiner): Inter has no glyph for the non-breaking hyphen U+2011. */
const NBH = "-\u2060";

/** A treatment as his booking profile lists it: what it is called, and its lengths and prices. */
interface Treatment {
  id: string;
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
  /** The page's actions under his sentence: the booking (and its words in the compact bar), calling him, the way there. */
  booking: Words & { bar: string };
  call: Words;
  route: Words;
  /** The four sections' own titles (About brings its own with its block). */
  sections: { treatments: string; directions: string; more: string };
  /** The feature card that opens Massagen & Preise: the drawn scene, the hot-stone massage named with its price. */
  feature: { title: string; description: string; alt: string };
  treatments: { action: string; items: [Treatment, Treatment, Treatment, Treatment, Treatment, Treatment]; note: string };
  /** The three drawn clips over the prices: what each link says, and what its first frame shows. */
  clips: { titles: [string, string, string]; alts: [string, string, string] };
  about: { title: string; text: string; facts: [string, string][] };
  /**
   * The way there: the drawn map (to the route), then his Google Maps listing and the way in Apple Maps, each named,
   * then the map's credit in words.
   */
  directions: { place: string; description: string; credit: string; mapAlt: string; google: Words; apple: Words };
  /** Kontakt & mehr: his number (its words: what the row does, and his opening hours), and his two Instagram accounts. */
  more: { call: Words; instagram: string };
}

const COPY: Record<Locale, Copy> = {
  de: {
    tagline: "Massage in Hamburg · mit Vitalii",
    // The name and the line say "Massage" already.
    bio: "Mit dem Druck, der zu Ihnen passt – im Studio oder bei Ihnen zu Hause.",
    location: "Hamburg-Neustadt",
    stats: [
      [`ab 39${NB}€`, "pro Massage"],
      [`bis 20${NB}km`, "Hausbesuche"],
      ["6", "Sprachen"],
    ],
    portraitAlt: "Vitalii im schwarzen T-Shirt, mit verschränkten Armen, lächelnd",
    avatarAlt: "Vitalii, Chili Massage",
    booking: { title: "Termin online buchen", subtitle: "Studio oder Hausbesuch", bar: "Termin buchen" },
    call: { title: "Anrufen", subtitle: PHONE_SHOWN },
    route: { title: "Route planen", subtitle: `Wexstraße 36 · nahe Großneumarkt` },
    sections: { treatments: "Massagen & Preise", directions: "Anfahrt", more: "Kontakt & mehr" },
    feature: {
      title: "Warme Steine. Ruhige Hände.",
      description: `Die Hot-Stone-Massage: glatte, warme Steine ruhen auf dem Rücken und gleiten mit der Massage. 99${NB}€ · ${keep("nur im Studio")}`,
      alt: "Illustration: Bei Kerzenlicht liegen glatte, warme Steine auf einem Rücken; eine Person in Schürze lässt einen davon gleiten. Auf dem Regal stehen Kerzen und eine Chilipflanze.",
    },
    treatments: {
      action: "Freie Termine ansehen",
      items: [
        { id: "classic", title: "Klassische Ganzkörpermassage", subtitle: `60${NB}Min. 69${NB}€ · 90${NB}Min. 89${NB}€ · ${keep("Hausbesuch ab 99 €")}` },
        { id: "back", title: "Rücken, Nacken & Schultern", subtitle: `30${NB}Min. 39${NB}€ · 60${NB}Min. 69${NB}€ · ${keep("Hausbesuch 99 €")}` },
        { id: "hot-stone", title: "Hot-Stone-Massage", subtitle: `99${NB}€ · ${keep("nur im Studio")}` },
        { id: "lomi-lomi", title: "Lomi-Lomi-Massage", subtitle: `60${NB}Min. 79${NB}€ · 90${NB}Min. 109${NB}€ · ${keep("nur im Studio")}` },
        { id: "brazilian-lymph", title: `Brasilianische Lymphmassage${NB}– Wellness`, subtitle: `99${NB}€ · ${keep("Hausbesuch 120 €")}` },
        { id: "lymph", title: `Lymphdrainage-Massage${NB}– Wellness`, subtitle: `99${NB}€ · 90${NB}Min. 109${NB}€ · ${keep("nur im Studio")}` },
      ],
      note: "Beide Lymphmassagen sind reine Wellnessbehandlungen und ersetzen keine medizinische Lymphdrainage oder ärztliche Behandlung. Alle Preise sind Endpreise.",
    },
    clips: {
      titles: ["Warme Steine auf dem Rücken", "Kerzenlicht im Studio", "Steine in der Kupferschale"],
      alts: [
        "Illustration: Eine Person in Schürze legt glatte, warme Steine auf einen Rücken und lässt einen davon in ruhigen Bögen gleiten.",
        "Illustration: Drei brennende Kerzen und eine Chilipflanze auf einem Holzregal; darunter ruht ein Kopf in der Gesichtsauflage einer Liege, eine Hand mit warmem Stein auf der Schulter, daneben leuchtet eine Laterne.",
        "Illustration: Eine Hand taucht glatte Steine in eine dampfende Kupferschale, dahinter gerollte Handtücher auf einem Regal.",
      ],
    },
    about: {
      title: "Über Vitalii",
      text: "„Den Menschen zu dienen ist die höchste Belohnung.“\nVor der Massage besprechen wir, worauf Sie den Schwerpunkt legen möchten, und ich stimme Druck und Intensität auf Sie ab. Ich spreche Deutsch, Englisch, Ukrainisch, Russisch, Polnisch und Spanisch.",
      // A fact's value holds at most 40 letters (packages/blocks): the six languages stand in his words above.
      facts: [
        ["Studium", "Physiotherapie in Polen"],
        ["Massagekurse", "Thailand und weitere Länder"],
        ["Hausbesuche", `Bis 20${NB}km, ab 99${NB}€`],
      ],
    },
    directions: {
      place: "Wexstraße 36, 20355 Hamburg",
      description: `Nahe Großneumarkt und Michel. Von der S${NBH}Bahn Stadthausbrücke etwa 4${NB}Minuten zu Fuß.`,
      credit: `Karte: ©${NB}OpenStreetMap${NBH}Mitwirkende, ODbL (openstreetmap.org/copyright).`,
      // Short: the link's name starts with it, and the description says the rest.
      mapAlt: "Karte mit dem Fußweg zum Studio",
      google: { title: "In Google Maps öffnen", subtitle: "Eintrag des Studios" },
      apple: { title: "In Apple Karten öffnen", subtitle: "Route zum Studio" },
    },
    // His number as the row's title, like the handles under it: on a computer, where nobody taps to call, it can be read.
    more: { call: { title: PHONE_SHOWN, subtitle: "Anrufen · Mo–Sa 9–13 und 14–20 Uhr" }, instagram: "Instagram" },
  },
  en: {
    tagline: "Massage in Hamburg · with Vitalii",
    bio: "With the pressure that suits you – in the studio or at your home.",
    location: "Hamburg-Neustadt, Germany",
    stats: [
      ["from €39", "per massage"],
      // "up to 20 km" would run into "from €39" on a phone: the radius says it in fewer letters.
      [`20${NB}km`, "home-visit radius"],
      ["6", "languages"],
    ],
    portraitAlt: "Vitalii in a black T-shirt, arms crossed, smiling",
    avatarAlt: "Vitalii, Chili Massage",
    booking: { title: "Book online", subtitle: "Studio or home visit", bar: "Book" },
    call: { title: "Call", subtitle: PHONE_SHOWN },
    route: { title: "Get directions", subtitle: "Wexstraße 36 · near Großneumarkt" },
    sections: { treatments: "Massages & prices", directions: "Finding the studio", more: "Contact & more" },
    feature: {
      title: "Warm stones. Unhurried hands.",
      description: `The hot stone massage: smooth, warm stones rest along the back and glide with the massage. €99 · ${keep("studio only")}`,
      alt: "Illustration: by candlelight, smooth warm stones lie along a back while a person in an apron glides one of them; candles and a chili plant stand on the shelf.",
    },
    treatments: {
      action: "See available times",
      items: [
        { id: "classic", title: "Classic full-body massage", subtitle: `60${NB}min €69 · 90${NB}min €89 · ${keep("home visit from €99")}` },
        { id: "back", title: "Back, neck & shoulders", subtitle: `30${NB}min €39 · 60${NB}min €69 · ${keep("home visit €99")}` },
        { id: "hot-stone", title: "Hot stone massage", subtitle: `€99 · ${keep("studio only")}` },
        { id: "lomi-lomi", title: "Lomi Lomi massage", subtitle: `60${NB}min €79 · 90${NB}min €109 · ${keep("studio only")}` },
        { id: "brazilian-lymph", title: `Brazilian lymphatic massage${NB}– wellness`, subtitle: `€99 · ${keep("home visit €120")}` },
        { id: "lymph", title: `Lymphatic drainage massage${NB}– wellness`, subtitle: `€99 · 90${NB}min €109 · ${keep("studio only")}` },
      ],
      note: "Both lymphatic massages are wellness treatments only and do not replace medical lymphatic drainage or medical treatment. All prices are final.",
    },
    clips: {
      titles: ["Warm stones along a back", "Candlelight in the studio", "Stones in the copper bowl"],
      alts: [
        "Illustration: a person in an apron lays smooth warm stones along a back and glides one of them in slow ovals.",
        "Illustration: three candles and a chili plant on a wooden shelf; below, a head rests in the face cradle of a table, a hand holds a warm stone on the shoulder, and a lantern glows beside it.",
        "Illustration: a hand dips smooth stones into a steaming copper bowl, with rolled towels on a shelf behind it.",
      ],
    },
    about: {
      title: "About Vitalii",
      text: "“Serving people is the highest reward.”\nBefore each massage we talk about which areas you’d like me to focus on, and I adjust the pressure and intensity to suit you. I speak German, English, Ukrainian, Russian, Polish and Spanish.",
      facts: [
        ["Education", "Physiotherapy in Poland"],
        ["Massage courses", "Thailand and other countries"],
        ["Home visits", `Within 20${NB}km, from €99`],
      ],
    },
    directions: {
      place: "Wexstraße 36, 20355 Hamburg",
      description: `Near Großneumarkt and St Michael’s Church (the Michel). About 4${NB}minutes on foot from Stadthausbrücke S${NBH}Bahn station.`,
      credit: `Map: ©${NB}OpenStreetMap contributors, ODbL (openstreetmap.org/copyright).`,
      mapAlt: "Map of the walk to the studio",
      google: { title: "Open in Google Maps", subtitle: "The studio’s listing" },
      apple: { title: "Open in Apple Maps", subtitle: "Directions to the studio" },
    },
    more: { call: { title: PHONE_SHOWN, subtitle: "Call · Mon–Sat 9am–1pm and 2–8pm" }, instagram: "Instagram" },
  },
  ar: {
    tagline: "مساج في هامبورغ · مع فيتالي",
    bio: "بالضغط الذي يناسبك، في الاستوديو أو في منزلك.",
    location: "هامبورغ-نويشتات، ألمانيا",
    // Words for the units ("يورو", "كم"), so each figure splits into qualifier, number and unit like the German ones.
    stats: [
      [`من 39${NB}يورو`, "للجلسة"],
      [`حتى 20${NB}كم`, "زيارات منزلية"],
      ["6", "لغات"],
    ],
    portraitAlt: "فيتالي بقميص أسود، عاقدًا ذراعيه ومبتسمًا",
    avatarAlt: `فيتالي، ${ltr("Chili Massage")}`,
    booking: { title: "احجز موعدًا عبر الإنترنت", subtitle: "في الاستوديو أو في منزلك", bar: "احجز موعدًا" },
    call: { title: "اتصال", subtitle: rtlLine(ltr(PHONE_SHOWN)) },
    route: { title: "الاتجاهات", subtitle: rtlLine(`${ltr("Wexstraße 36")} · قرب ساحة ${ltr("Großneumarkt")}`) },
    sections: { treatments: "أنواع المساج والأسعار", directions: "الوصول إلى الاستوديو", more: "تواصل والمزيد" },
    feature: {
      title: "أحجار دافئة. أيادٍ هادئة.",
      description: `مساج الأحجار الساخنة: أحجار ملساء دافئة تستقر على الظهر وتنساب مع حركة المساج. ${ltr(`99${NB}€`)} · ${keep("في الاستوديو فقط")}`,
      alt: "رسم توضيحي: على ضوء الشموع تستقر أحجار ملساء دافئة على ظهر، وشخص يرتدي مريلة يمرّر إحداها، وعلى الرف شموع ونبتة فلفل حار.",
    },
    treatments: {
      action: "عرض المواعيد المتاحة",
      items: [
        { id: "classic", title: "مساج كلاسيكي للجسم كله", subtitle: `60${NB}دقيقة ${ltr(`69${NB}€`)} · 90${NB}دقيقة ${ltr(`89${NB}€`)} · ${keep("زيارة منزلية من")}${NB}${ltr(`99${NB}€`)}` },
        { id: "back", title: "الظهر والرقبة والكتفان", subtitle: `30${NB}دقيقة ${ltr(`39${NB}€`)} · 60${NB}دقيقة ${ltr(`69${NB}€`)} · ${keep("زيارة منزلية")}${NB}${ltr(`99${NB}€`)}` },
        { id: "hot-stone", title: "مساج بالأحجار الساخنة", subtitle: rtlLine(`${ltr(`99${NB}€`)} · ${keep("في الاستوديو فقط")}`) },
        { id: "lomi-lomi", title: "مساج لومي لومي", subtitle: `60${NB}دقيقة ${ltr(`79${NB}€`)} · 90${NB}دقيقة ${ltr(`109${NB}€`)} · ${keep("في الاستوديو فقط")}` },
        { id: "brazilian-lymph", title: `مساج لمفاوي برازيلي${NB}– للعناية والاسترخاء`, subtitle: rtlLine(`${ltr(`99${NB}€`)} · ${keep("زيارة منزلية")}${NB}${ltr(`120${NB}€`)}`) },
        { id: "lymph", title: `مساج التصريف اللمفاوي${NB}– للعناية والاسترخاء`, subtitle: rtlLine(`${ltr(`99${NB}€`)} · 90${NB}دقيقة ${ltr(`109${NB}€`)} · ${keep("في الاستوديو فقط")}`) },
      ],
      note: "المساج اللمفاوي بنوعيه جلسة استرخاء وعناية بالجسم فقط، ولا يغني عن التصريف اللمفاوي الطبي أو أي علاج طبي. جميع الأسعار نهائية.",
    },
    clips: {
      titles: ["أحجار دافئة على الظهر", "ضوء الشموع في الاستوديو", "أحجار في الوعاء النحاسي"],
      alts: [
        "رسم توضيحي: شخص يرتدي مريلة يضع أحجارًا ملساء دافئة على ظهر ويمرّر إحداها في دوائر هادئة.",
        "رسم توضيحي: ثلاث شموع مشتعلة ونبتة فلفل حار على رف خشبي، وتحتها رأس مستريح في مسند الوجه على طاولة، ويد تضع حجرًا دافئًا على الكتف، وبجانبها فانوس مضاء.",
        "رسم توضيحي: يد تغمس أحجارًا ملساء في وعاء نحاسي يتصاعد منه البخار، وخلفه مناشف ملفوفة على رف.",
      ],
    },
    about: {
      title: "عن فيتالي",
      text: "«خدمة الناس هي أعظم مكافأة.»\nقبل الجلسة نتفق على مناطق الجسم التي تريد التركيز عليها، وأضبط الضغط والشدة بما يناسبك. أتحدث الألمانية والإنجليزية والأوكرانية والروسية والبولندية والإسبانية.",
      facts: [
        ["الدراسة", "العلاج الطبيعي في بولندا"],
        ["دورات المساج", "تايلاند وبلدان أخرى"],
        ["الزيارات المنزلية", `في نطاق 20${NB}كم، ابتداءً من ${ltr(`99${NB}€`)}`],
      ],
    },
    directions: {
      place: "Wexstraße 36, 20355 Hamburg",
      // The church as Arabic names it, with the name the map prints.
      description: `قرب ساحة ${ltr("Großneumarkt")} وكنيسة القديس ميخائيل (${ltr("Michel")})، وعلى بُعد نحو 4${NB}دقائق سيرًا من محطة ${ltr(`S${NBH}Bahn Stadthausbrücke`)}.`,
      credit: `الخريطة: ©${NB}مساهمو${NB}${ltr("OpenStreetMap")}، بترخيص ${ltr("ODbL")} (${ltr("openstreetmap.org/copyright")}).`,
      mapAlt: "خريطة طريق المشي إلى الاستوديو",
      google: { title: "فتح في خرائط Google", subtitle: "صفحة الاستوديو" },
      apple: { title: "فتح في خرائط Apple", subtitle: "الطريق إلى الاستوديو" },
    },
    // Words, not isolated ranges: an isolated "9–13" reads end first from the right.
    more: { call: { title: rtlLine(ltr(PHONE_SHOWN)), subtitle: "اتصال · الاثنين–السبت، من 9 إلى 13 ومن 14 إلى 20" }, instagram: "Instagram" },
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
 * The three drawn clips over the prices, each 9:16 at 540 × 960 (its first frame the still, `sample:ex-clip-<key>`,
 * the loop `sample:motion-<key>`), dark like the studio.
 */
const CLIPS = ["chili-stones", "chili-candles", "chili-bowl"] as const;
const CLIP_SIZE = { w: 540, h: 960 } as const;
/**
 * The drawn scene the clips are cut from, at its frame 0: a 16:9 band of it (a card without a product shows its
 * picture 16:9 on every screen), rendered at twice its size so a computer's card stays sharp.
 */
const SCENE = { src: "sample:ex-chili-scene", focal: [0.5, 0.5], w: 1920, h: 1080 } as const;
/** The neighbourhood drawn from OpenStreetMap in his studio's colours, dark green and candlelight (src/assets/previews/chili-map.png). */
const MAP = { src: "sample:pv-chili-map", focal: [0.5, 0.5], w: 1600, h: 900 } as const;

/** A handle as the page shows it: in an Arabic page, isolated and opened right to left. */
const handle = (locale: Locale, text: string) => (locale === "ar" ? rtlLine(ltr(text)) : text);

function chiliPage(locale: Locale): Page {
  const copy = COPY[locale];
  const blocks: Block[] = [
    // No icon row: one Instagram icon alone under the actions said neither which account it was nor why it stood
    // there; both accounts, each by its handle, close the page, so the figures follow the actions directly.
    // The page's actions, under his sentence (ADR 0094, audit item 1; beside his photo on a computer): the booking
    // first, filled, and the compact bar's action once the photo has gone (`barAction`); then calling him and the way
    // there, the two things a visitor of a studio asks next.
    { id: "booking", type: "link", visible: true, highlight: true, title: copy.booking.title, subtitle: copy.booking.subtitle, url: BOOKING, icon: "calendar", barLabel: copy.booking.bar },
    { id: "call", type: "link", visible: true, highlight: false, title: copy.call.title, subtitle: copy.call.subtitle, url: PHONE, icon: "phone" },
    { id: "route", type: "link", visible: true, highlight: false, title: copy.route.title, subtitle: copy.route.subtitle, url: DIRECTIONS, icon: "map" },
    // 01 Massagen & Preise, like Elijah's Shop: the feature card (the drawn scene, the hot-stone massage with its
    // price), the three drawn clips (each to the booking), then each treatment as his booking profile lists it, every
    // row to the booking (Hot Stone too, so the list stays whole), then the note; the section's action is the same
    // booking ("free times").
    { id: "treatments", type: "header", visible: true, highlight: false, title: copy.sections.treatments, action: { label: copy.treatments.action, url: BOOKING } },
    {
      id: "hot-stone-feature",
      type: "card",
      visible: true,
      // Highlighted: the big card with the picture and the words beside it on a computer, not a row.
      highlight: true,
      title: copy.feature.title,
      description: copy.feature.description,
      url: BOOKING,
      image: { src: SCENE.src, alt: copy.feature.alt, tone: "dark", focal: [...SCENE.focal], w: SCENE.w, h: SCENE.h },
    },
    {
      id: "clips",
      type: "shorts",
      visible: true,
      highlight: false,
      items: CLIPS.map((key, index) => ({
        title: copy.clips.titles[index] ?? key,
        url: BOOKING,
        poster: { src: `sample:ex-clip-${key}`, alt: copy.clips.alts[index] ?? "", tone: "dark" as const, w: CLIP_SIZE.w, h: CLIP_SIZE.h },
        motion: { src: `sample:motion-${key}` },
      })),
    },
    ...copy.treatments.items.map(
      (item): Block => ({ id: `treatment-${item.id}`, type: "link", visible: true, highlight: false, title: item.title, subtitle: item.subtitle, url: BOOKING, icon: "calendar" }),
    ),
    { id: "treatments-note", type: "text", visible: true, highlight: false, text: copy.treatments.note },
    // 02 Über Vitalii: his motto leads on its own line, then how a massage begins and his languages, in his words: one
    // paragraph, so on a computer the facts stand beside it without a gap under the motto (AboutSection spans the
    // facts over a lead and the paragraphs after it). The facts: his studies, his massage courses, home visits. No
    // photo: the page opens with his.
    {
      id: "about",
      type: "about",
      visible: true,
      highlight: false,
      title: copy.about.title,
      text: copy.about.text,
      facts: copy.about.facts.map(([label, value]) => ({ label, value })),
    },
    // 03 Anfahrt: the neighbourhood drawn from OpenStreetMap (a picture of ours, so the page still loads nothing from
    // elsewhere) with the walk from the S-Bahn, opening the way there in Google Maps. Under it his Google Maps listing
    // and the way in Apple Maps, each named, then the map's credit in words (ODbL), outside the map's link so its
    // name stays the address. "Route planen" is already among the page's actions.
    { id: "directions", type: "header", visible: true, highlight: false, title: copy.sections.directions },
    {
      id: "map",
      type: "card",
      visible: true,
      highlight: true,
      title: copy.directions.place,
      description: copy.directions.description,
      url: DIRECTIONS,
      image: { src: MAP.src, alt: copy.directions.mapAlt, focal: [...MAP.focal], w: MAP.w, h: MAP.h },
    },
    { id: "google-maps", type: "link", visible: true, highlight: false, title: copy.directions.google.title, subtitle: copy.directions.google.subtitle, url: MAPS, icon: "map" },
    { id: "apple-maps", type: "link", visible: true, highlight: false, title: copy.directions.apple.title, subtitle: copy.directions.apple.subtitle, url: APPLE_MAPS, icon: "map" },
    { id: "map-credit", type: "text", visible: true, highlight: false, text: copy.directions.credit },
    // 04 Kontakt & mehr: his number, with his opening hours, then both of his Instagram accounts, each by its handle.
    { id: "more", type: "header", visible: true, highlight: false, title: copy.sections.more },
    { id: "call-hours", type: "link", visible: true, highlight: false, title: copy.more.call.title, subtitle: copy.more.call.subtitle, url: PHONE, icon: "phone" },
    { id: "instagram-main", type: "link", visible: true, highlight: false, title: handle(locale, "@chilimassage"), subtitle: copy.more.instagram, url: INSTAGRAM },
    { id: "instagram-de", type: "link", visible: true, highlight: false, title: handle(locale, "@chilimassage.de"), subtitle: copy.more.instagram, url: INSTAGRAM_DE },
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
      // His portrait opens the page: edge to edge on a phone, fading into it; beside his words on a computer.
      hero: { src: PORTRAIT.src, alt: copy.portraitAlt, tone: "light", focal: [...PORTRAIT.focal], w: PORTRAIT.w, h: PORTRAIT.h, top: PORTRAIT.top },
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
