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
 *   that data in the page's colours (src/assets/previews/chili-map.png), so no map service is loaded; the credit,
 *   the licence and its address stand in words under it. The directions links ask Google Maps and Apple Maps for
 *   the way to the address his listings give.
 *
 * Photos: his own, from his yipi profile, and only those in which nobody can be recognised but him (his portrait, and
 * a calf massage in his studio that shows a client's leg and nothing that identifies her), copied into
 * src/assets/previews/chili-*.jpg without their metadata, so the page loads nothing from elsewhere. Four more of his photos show a client whose back tattoo makes
 * her recognisable; they wait for her consent (KUG § 22), and so does the certificate photo with other people.
 *
 * Left out on purpose: his surname (yipi names him "Perfiliev", its address says "quandt": not settled), the
 * reviews' words and their writers' names (quotes need the writers' consent, which the page cannot have), any
 * health claim (the treatments are named as his listing names them, the lymphatic massages as "Wellness", with his
 * own note that they replace neither medical lymphatic drainage nor medical treatment), the title "Physiotherapeut"
 * (protected in Germany: the page says he studied physiotherapy in Poland, as he does), the yipi entry named as a
 * copy of another (its price and length are the back massage's 60-minute line), and chili-massage.de, an unrelated
 * business with the same name elsewhere in Germany. The price note says the prices are final; whether they include
 * VAT (or none is charged under § 19 UStG) is his to say at the handover. Not listed anywhere, not indexed, removed
 * on request.
 *
 * Isolates (U+2066 … U+2069) keep a price, an address or a number left to right inside Arabic text; a line that
 * opens with one starts with U+200F, because `dir="auto"` takes the first strong letter even inside an isolate.
 * U+00A0 keeps a number with its unit, and a home-visit price in one piece.
 */

/**
 * Chili Massage's page is his studio by candlelight. The founder asked for "a much higher level and better colours"
 * after the first version; ten looks were drawn and judged side by side (brand, booking, accessibility), and this
 * one led.
 * - Nocturne: the page is dark and opens on his candlelit calf massage, so the first view says "massage, calm"
 *   before a word is read. His portrait moves to About, where a visitor decides whom to trust.
 * - Neutral `cedar`, fully tinted: a green-teal near-black, the colour of his studio walls in the shade (#2B4038 on
 *   that photo), so the photo runs on into the page.
 * - Accent `caramel` (#D4A373): the candles' glow and the skin tones, for the booking button, the map's pin and route,
 *   the links' icons and the closing band's step numbers. Brass gold read as a bar's; red would make "chili" a restaurant.
 * - Instrument Serif and Inter (`editorial`): a quiet serif for his name; soft, rounded links leave the booking button
 *   the page's one strong shape.
 */
export const CHILI_THEME: CreatorThemeConfig = {
  template: "nocturne",
  mode: "dark",
  accent: creatorTokens.swatches.caramel,
  neutral: creatorTokens.swatches.cedar,
  tint: 1,
  pairing: "editorial",
  buttonStyle: "soft",
  buttonShape: "rounded",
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
/** Spaces written %20, so the closing band prints the number as the opening row shows it (as application-sample does). */
const PHONE = "tel:+49%20176%2041412161";
const PHONE_SHOWN = "+49 176 41412161";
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

/** The words that change with the language; everything else is shared. */
interface Copy {
  tagline: string;
  bio: string;
  location: string;
  stats: [[string, string], [string, string], [string, string]];
  portraitAlt: string;
  call: { title: string; subtitle: string };
  route: { title: string; subtitle: string };
  treatments: { title: string; action: string; items: [Treatment, Treatment, Treatment, Treatment, Treatment, Treatment]; note: string };
  /** His studio photo, the hero. */
  heroAlt: string;
  about: { title: string; text: string; facts: [string, string][] };
  /** The way there: the drawn map (to the route), then his Google Maps listing and the way in Apple Maps, each named. */
  directions: { title: string; place: string; description: string; mapAlt: string; google: { title: string; subtitle: string }; apple: { title: string; subtitle: string } };
  instagram: { title: string; subtitle: string };
  contact: { title: string; text: string; status: string; primary: string; steps: [string, string, string] };
}

const COPY: Record<Locale, Copy> = {
  de: {
    tagline: "Massage in Hamburg · mit Vitalii",
    // One line: the booking button stays whole in the first view down to 360 × 640.
    bio: "Im Studio oder bei Ihnen zu Hause.",
    location: "Hamburg-Neustadt",
    stats: [
      [`ab 39${NB}€`, "pro Massage"],
      [`bis 20${NB}km`, "Hausbesuche"],
      ["6", "Sprachen"],
    ],
    portraitAlt: "Vitalii im schwarzen T-Shirt, mit verschränkten Armen, lächelnd",
    call: { title: "Anrufen", subtitle: PHONE_SHOWN },
    route: { title: "Route planen", subtitle: "Wexstraße 36 · Großneumarkt" },
    treatments: {
      title: "Massagen & Preise",
      action: "Freie Termine ansehen",
      items: [
        { id: "classic", title: "Klassische Ganzkörpermassage", subtitle: `60${NB}Min. 69${NB}€ · 90${NB}Min. 89${NB}€ · ${keep("Hausbesuch ab 99 €")}` },
        { id: "back", title: "Rücken, Nacken & Schultern", subtitle: `30${NB}Min. 39${NB}€ · 60${NB}Min. 69${NB}€ · ${keep("Hausbesuch 99 €")}` },
        { id: "hot-stone", title: "Hot-Stone-Massage", subtitle: `99${NB}€ · ${keep("nur im Studio")}` },
        { id: "lomi-lomi", title: "Lomi-Lomi-Massage", subtitle: `60${NB}Min. 79${NB}€ · 90${NB}Min. 109${NB}€ · ${keep("nur im Studio")}` },
        { id: "brazilian-lymph", title: "Brasilianische Lymphmassage – Wellness", subtitle: `99${NB}€ · ${keep("Hausbesuch 120 €")}` },
        { id: "lymph", title: "Lymphdrainage-Massage – Wellness", subtitle: `99${NB}€ · 90${NB}Min. 109${NB}€ · ${keep("nur im Studio")}` },
      ],
      note: "Beide Lymphmassagen sind reine Wellnessbehandlungen und ersetzen keine medizinische Lymphdrainage oder ärztliche Behandlung. Alle Preise sind Endpreise.",
    },
    heroAlt: "Massage der Wade bei Kerzenlicht im Studio",
    about: {
      title: "Über Vitalii",
      text: "„Den Menschen zu dienen ist die höchste Belohnung.“ Ich habe in Polen Physiotherapie studiert, in Thailand einen Massagekurs gemacht und in anderen Ländern verschiedene kurze Kurse besucht. Vor der Massage besprechen wir, worauf Sie den Schwerpunkt legen möchten, und ich stimme Druck und Intensität auf Sie ab. Ich spreche Deutsch, Englisch, Ukrainisch, Russisch, Polnisch und Spanisch.",
      facts: [
        ["Studium", "Physiotherapie in Polen"],
        ["Massagekurse", "Thailand und weitere Länder"],
        ["Studio", "Wexstraße 36, Hamburg"],
        ["Hausbesuche", `Im Umkreis von 20${NB}km`],
      ],
    },
    directions: {
      title: "Anfahrt",
      place: "Wexstraße 36, 20355 Hamburg",
      description: `Nahe Großneumarkt und Michel. Von der S${NBH}Bahn Stadthausbrücke etwa 4${NB}Minuten zu Fuß. Karte: ©${NB}OpenStreetMap${NBH}Mitwirkende, ODbL (openstreetmap.org/copyright).`,
      // Short: the link's name starts with it, and the description says the rest.
      mapAlt: "Karte mit dem Fußweg zum Studio",
      google: { title: "In Google Maps öffnen", subtitle: "Eintrag des Studios" },
      apple: { title: "In Apple Karten öffnen", subtitle: "Route zum Studio" },
    },
    instagram: { title: "Folgen Sie Vitalii", subtitle: "Instagram" },
    contact: {
      title: "Termin bei Vitalii",
      text: `Wexstraße 36, 20355 Hamburg. Hausbesuche bis 20${NB}km.`,
      status: "Mo–Sa 9–13 und 14–20 Uhr",
      primary: "Termin online buchen",
      steps: ["Massage und Uhrzeit online wählen", "Vorab Schwerpunkt und Druck besprechen", "Entspannen, im Studio oder bei Ihnen zu Hause"],
    },
  },
  en: {
    tagline: "Massage in Hamburg · with Vitalii",
    bio: "In the studio or at your home.",
    location: "Hamburg-Neustadt, Germany",
    stats: [
      ["from €39", "per massage"],
      [`up to 20${NB}km`, "home visits"],
      ["6", "languages"],
    ],
    portraitAlt: "Vitalii in a black T-shirt, arms crossed, smiling",
    call: { title: "Call", subtitle: PHONE_SHOWN },
    route: { title: "Get directions", subtitle: "Wexstraße 36 · Großneumarkt" },
    treatments: {
      title: "Massages & prices",
      action: "See available times",
      items: [
        { id: "classic", title: "Classic full-body massage", subtitle: `60${NB}min €69 · 90${NB}min €89 · ${keep("home visit from €99")}` },
        { id: "back", title: "Back, neck & shoulders", subtitle: `30${NB}min €39 · 60${NB}min €69 · ${keep("home visit €99")}` },
        { id: "hot-stone", title: "Hot stone massage", subtitle: `€99 · ${keep("studio only")}` },
        { id: "lomi-lomi", title: "Lomi Lomi massage", subtitle: `60${NB}min €79 · 90${NB}min €109 · ${keep("studio only")}` },
        { id: "brazilian-lymph", title: "Brazilian lymphatic massage – wellness", subtitle: `€99 · ${keep("home visit €120")}` },
        { id: "lymph", title: "Lymphatic drainage massage – wellness", subtitle: `€99 · 90${NB}min €109 · ${keep("studio only")}` },
      ],
      note: "Both lymphatic massages are wellness treatments only and do not replace medical lymphatic drainage or medical treatment. All prices are final prices.",
    },
    heroAlt: "A calf massage by candlelight in the studio",
    about: {
      title: "About Vitalii",
      text: "“Serving people is the highest reward.” I studied physiotherapy in Poland, took a massage course in Thailand and various short courses in other countries. Before each massage we talk about which areas you’d like me to focus on, and I adjust the pressure and intensity to suit you. I speak German, English, Ukrainian, Russian, Polish and Spanish.",
      facts: [
        ["Education", "Physiotherapy in Poland"],
        ["Massage courses", "Thailand and other countries"],
        ["Studio", "Wexstraße 36, Hamburg"],
        ["Home visits", `Within 20${NB}km`],
      ],
    },
    directions: {
      title: "Finding the studio",
      place: "Wexstraße 36, 20355 Hamburg",
      description: `Near Großneumarkt and St Michael’s Church (the Michel). About 4${NB}minutes on foot from Stadthausbrücke S${NBH}Bahn station. Map: ©${NB}OpenStreetMap contributors, ODbL (openstreetmap.org/copyright).`,
      mapAlt: "Map of the walk to the studio",
      google: { title: "Open in Google Maps", subtitle: "The studio’s listing" },
      apple: { title: "Open in Apple Maps", subtitle: "Directions to the studio" },
    },
    instagram: { title: "Follow Vitalii", subtitle: "Instagram" },
    contact: {
      title: "Book with Vitalii",
      text: `Wexstraße 36, 20355 Hamburg. Home visits within 20${NB}km.`,
      status: "Mon–Sat 9am–1pm and 2–8pm",
      primary: "Book online",
      steps: ["Choose your massage and a time online", "Talk about focus and pressure first", "Relax, in the studio or at your home"],
    },
  },
  ar: {
    tagline: "مساج في هامبورغ · مع فيتالي",
    bio: "في الاستوديو أو في منزلك.",
    location: "هامبورغ، ألمانيا",
    stats: [
      [`من ${ltr(`39${NB}€`)}`, "للجلسة"],
      [`حتى 20${NB}كم`, "زيارات منزلية"],
      ["6", "لغات"],
    ],
    portraitAlt: "فيتالي بقميص أسود، عاقدًا ذراعيه ومبتسمًا",
    call: { title: "اتصال", subtitle: rtlLine(ltr(PHONE_SHOWN)) },
    route: { title: "الاتجاهات", subtitle: rtlLine(`${ltr("Wexstraße 36")} · ${ltr("Großneumarkt")}`) },
    treatments: {
      title: "أنواع المساج والأسعار",
      action: "عرض المواعيد المتاحة",
      items: [
        { id: "classic", title: "مساج كلاسيكي للجسم كله", subtitle: `60${NB}دقيقة ${ltr(`69${NB}€`)} · 90${NB}دقيقة ${ltr(`89${NB}€`)} · ${keep("زيارة منزلية من")}${NB}${ltr(`99${NB}€`)}` },
        { id: "back", title: "الظهر والرقبة والكتفان", subtitle: `30${NB}دقيقة ${ltr(`39${NB}€`)} · 60${NB}دقيقة ${ltr(`69${NB}€`)} · ${keep("زيارة منزلية")}${NB}${ltr(`99${NB}€`)}` },
        { id: "hot-stone", title: "مساج بالأحجار الساخنة", subtitle: rtlLine(`${ltr(`99${NB}€`)} · ${keep("في الاستوديو فقط")}`) },
        { id: "lomi-lomi", title: "مساج لومي لومي", subtitle: `60${NB}دقيقة ${ltr(`79${NB}€`)} · 90${NB}دقيقة ${ltr(`109${NB}€`)} · ${keep("في الاستوديو فقط")}` },
        { id: "brazilian-lymph", title: "مساج لمفاوي برازيلي – للعناية والاسترخاء", subtitle: rtlLine(`${ltr(`99${NB}€`)} · ${keep("زيارة منزلية")}${NB}${ltr(`120${NB}€`)}`) },
        { id: "lymph", title: "مساج التصريف اللمفاوي – للعناية والاسترخاء", subtitle: rtlLine(`${ltr(`99${NB}€`)} · 90${NB}دقيقة ${ltr(`109${NB}€`)} · ${keep("في الاستوديو فقط")}`) },
      ],
      note: "المساج اللمفاوي بنوعيه جلسة استرخاء وعناية بالجسم فقط، ولا يغني عن التصريف اللمفاوي الطبي أو أي علاج طبي. جميع الأسعار نهائية.",
    },
    heroAlt: "تدليك ربلة الساق على ضوء الشموع في الاستوديو",
    about: {
      title: "عن فيتالي",
      text: "«خدمة الناس هي أعظم مكافأة.» درستُ العلاج الطبيعي في بولندا، وتعلّمتُ المساج في دورة بتايلاند وفي دورات قصيرة متنوعة في بلدان أخرى. قبل الجلسة نتفق على مناطق الجسم التي تريد التركيز عليها، وأضبط الضغط والشدة بما يناسبك. أتحدث الألمانية والإنجليزية والأوكرانية والروسية والبولندية والإسبانية.",
      facts: [
        ["الدراسة", "العلاج الطبيعي في بولندا"],
        ["دورات المساج", "تايلاند وبلدان أخرى"],
        ["الاستوديو", rtlLine(`${ltr("Wexstraße 36")}، هامبورغ`)],
        ["الزيارات المنزلية", `في نطاق 20${NB}كم من الاستوديو`],
      ],
    },
    directions: {
      title: "الوصول إلى الاستوديو",
      place: "Wexstraße 36, 20355 Hamburg",
      // The church as Arabic names it, with the name the map prints.
      description: `قرب ساحة ${ltr("Großneumarkt")} وكنيسة القديس ميخائيل (${ltr("Michel")})، وعلى بُعد نحو 4${NB}دقائق سيرًا من محطة ${ltr(`S${NBH}Bahn Stadthausbrücke`)}. الخريطة: ©${NB}مساهمو${NB}${ltr("OpenStreetMap")}، بترخيص ${ltr("ODbL")} (${ltr("openstreetmap.org/copyright")}).`,
      mapAlt: "خريطة طريق المشي إلى الاستوديو",
      google: { title: "فتح في خرائط Google", subtitle: "صفحة الاستوديو" },
      apple: { title: "فتح في خرائط Apple", subtitle: "الطريق إلى الاستوديو" },
    },
    instagram: { title: "تابِع فيتالي", subtitle: "Instagram" },
    contact: {
      title: "احجز موعدك مع فيتالي",
      text: rtlLine(`${ltr("Wexstraße 36, 20355 Hamburg")}. زيارات منزلية في نطاق 20${NB}كم.`),
      // Words, not isolated ranges: an isolated "9–13" reads end first from the right.
      status: "الاثنين–السبت، من 9 إلى 13 ومن 14 إلى 20",
      primary: "احجز موعدًا عبر الإنترنت",
      steps: ["اختر نوع المساج والموعد عبر الإنترنت", "نتفق قبل الجلسة على مناطق التركيز وقوة الضغط", "استرخِ في الاستوديو أو في منزلك"],
    },
  },
};

/** His own photos from his booking profile (both 1,200 px square). */
const PHOTO = { w: 1200, h: 1200 } as const;
const PORTRAIT = { src: "sample:pv-chili-portrait", focal: [0.5, 0.3] } as const;
/** The hero: centred a little right of the middle, so a phone keeps both his hands and the candles on the shelf. */
// eslint-disable-next-line linkyo/no-raw-design-values -- data: the colour measured along the photo's top edge, not a style
const CALF = { src: "sample:pv-chili-calf", focal: [0.6, 0.5], top: "#6D6C5C" } as const;
/** The neighbourhood drawn from OpenStreetMap in the page's colours (src/assets/previews/chili-map.png). */
const MAP = { src: "sample:pv-chili-map", focal: [0.5, 0.5], w: 1600, h: 900 } as const;

/** A handle as the page shows it: in an Arabic page, isolated and opened right to left. */
const handle = (locale: Locale, text: string) => (locale === "ar" ? rtlLine(ltr(text)) : text);

function chiliPage(locale: Locale): Page {
  const copy = COPY[locale];
  const blocks: Block[] = [
    { id: "socials", type: "socials", visible: true, highlight: false, items: [{ platform: "instagram", url: INSTAGRAM }] },
    // The page's opening links (ADR 0094): under the booking button in the first view, the call and the way there.
    { id: "call", type: "link", visible: true, highlight: false, title: copy.call.title, subtitle: copy.call.subtitle, url: PHONE, icon: "phone" },
    { id: "route", type: "link", visible: true, highlight: false, title: copy.route.title, subtitle: copy.route.subtitle, url: DIRECTIONS, icon: "map" },
    // 01 Massages & prices: each treatment as his booking profile lists it, every row to the booking; the section's
    // action is the same booking ("free times"), drawn as a button where the list ends.
    { id: "treatments", type: "header", visible: true, highlight: false, title: copy.treatments.title, action: { label: copy.treatments.action, url: BOOKING } },
    ...copy.treatments.items.map(
      (item): Block => ({ id: `treatment-${item.id}`, type: "link", visible: true, highlight: false, title: item.title, subtitle: item.subtitle, url: BOOKING, icon: "calendar" }),
    ),
    { id: "treatments-note", type: "text", visible: true, highlight: false, text: copy.treatments.note },
    // 02 About: his motto and his own words about his training, with his portrait.
    {
      id: "about",
      type: "about",
      visible: true,
      highlight: false,
      title: copy.about.title,
      text: copy.about.text,
      portrait: { src: PORTRAIT.src, alt: copy.portraitAlt, tone: "light", focal: [...PORTRAIT.focal], ...PHOTO },
      facts: copy.about.facts.map(([label, value]) => ({ label, value })),
    },
    // 03 The way there: the neighbourhood drawn from OpenStreetMap in the page's colours (a picture of ours, so the
    // page still loads nothing from elsewhere) with the walk from the S-Bahn, opening the way there in Google Maps, as
    // "Route planen" does. Under it his Google Maps listing and the way in Apple Maps, each named.
    { id: "directions", type: "header", visible: true, highlight: false, title: copy.directions.title },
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
    // 04 Instagram: both of his accounts, each by its handle.
    { id: "instagram", type: "header", visible: true, highlight: false, title: copy.instagram.title },
    { id: "instagram-main", type: "link", visible: true, highlight: false, title: handle(locale, "@chilimassage"), subtitle: copy.instagram.subtitle, url: INSTAGRAM },
    { id: "instagram-de", type: "link", visible: true, highlight: false, title: handle(locale, "@chilimassage.de"), subtitle: copy.instagram.subtitle, url: INSTAGRAM_DE },
    // The closing band, and the page's one primary action: in the hero, in the compact bar and here. Calling stays
    // one tap away at the end of the page too.
    {
      id: "contact",
      type: "contact",
      visible: true,
      highlight: false,
      title: copy.contact.title,
      text: copy.contact.text,
      status: copy.contact.status,
      primary: { label: copy.contact.primary, url: BOOKING, icon: "calendar" },
      links: [{ kind: "phone", label: copy.call.title, url: PHONE }],
      steps: copy.contact.steps,
    },
  ];
  return {
    profile: {
      username: "chilimassage",
      displayName: "Chili Massage",
      tagline: copy.tagline,
      bio: copy.bio,
      location: copy.location,
      avatar: { src: PORTRAIT.src, alt: "Vitalii, Chili Massage", tone: "light", focal: [...PORTRAIT.focal], ...PHOTO },
      // `top`: the colour along the photo's top edge (measured on 18 Dec 2026), so a phone's top bar runs on from it.
      hero: { src: CALF.src, alt: copy.heroAlt, tone: "dark", focal: [...CALF.focal], top: CALF.top, ...PHOTO },
      // The lowest price links to the booking; the radius of his home visits and his languages stand alone.
      stats: [
        { value: copy.stats[0][0], label: copy.stats[0][1], url: BOOKING },
        { value: copy.stats[1][0], label: copy.stats[1][1] },
        { value: copy.stats[2][0], label: copy.stats[2][1] },
      ],
      verified: false,
      locale,
    },
    blocks,
  };
}

export const chiliDe: Page = chiliPage("de");
export const chiliEn: Page = chiliPage("en");
export const chiliAr: Page = chiliPage("ar");
