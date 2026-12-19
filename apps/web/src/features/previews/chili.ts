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
 *   service is loaded; the credit, the licence and its address stand in words under it. The map and "Route planen"
 *   ask Google Maps for the way to the address his listings give, "In Apple Karten öffnen" Apple Maps.
 *
 * Design: Laufbahn, like Sevag's page (CHILI_THEME below): his name, his line and his figures on the ink head, the
 * booking as its first button, then the signposted sections and the closing band with the booking, the steps and his
 * phone. A business page, never an application: the page offers no generated Lebenslauf or Anschreiben (the
 * profile's `documents: false`, packages/blocks: it stays with the page when he claims it).
 * - The head's plate plays a Linkyo original drawing (no stock, no real footage, no face): a hot-stone massage by
 *   candlelight, one of his treatments (warm stones laid along a client's back, one of them glided over the shoulder,
 *   two re-warmed in the copper bowl), in his studio's dark green with a chili plant on the shelf, a 12 s loop
 *   (public/media/motion/chili-massage.mp4, drawn in
 *   .claude/skills/linkyo-media-assets/scripts/massage-scene.html; its first frame src/assets/examples/
 *   ex-clip-chili-massage.jpg, credited in that folder's CREDITS.md). Its alt text names it a drawing and names no
 *   role. Visitors who prefer less motion keep the still.
 *
 * Photos: his own portrait from his yipi profile, the one photo of his in which nobody but him can be seen, copied
 * without its metadata so the page loads nothing from elsewhere, and prepared twice: the backdrop evened (the wall's
 * shadow and compression blocks replaced by an even light grey; he himself is untouched but for slightly calmer
 * colour), then cropped 4:5 at its own size (src/assets/previews/chili-portrait.jpg, 960 × 1200, beside his facts in
 * About) and square (chili-avatar.jpg, 512 × 512, his avatar). The calf massage photo of the first versions is no
 * longer shown (on Laufbahn's wide canvas it stood as a soft picture a screen high) and no longer shipped. Four more
 * of his photos show a client whose back tattoo makes her recognisable; they wait for her consent (KUG § 22), and so
 * does the certificate photo with other people.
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
 * U+00A0 keeps a number with its unit, and a home-visit price in one piece. The head's figures need no isolate: each
 * is a qualifier, a number and a unit (documents/offer.ts `splitFigure`), in Arabic with the unit in words ("من 39
 * يورو"), so the three stand level in every language.
 */

/**
 * Chili Massage's page is set like Sevag's (Laufbahn): type first on an ink head, the facts in figures, and a drawn
 * clip in the head's plate, then calm signposted sections on a light grey ground. The founder asked for the design of
 * Sevag's page with a drawn video for Chili's.
 * - Laufbahn, light, tint 0: Sevag's untinted greys, near-black text and black buttons with white text, so the
 *   booking button is the page's one strong shape. The accent is `pine`, his studio's dark-green walls (the colour of
 *   the map and the drawing), and shows only in the soft icon squares beside the prices, the map and Instagram: it
 *   tells his page from Sevag's without changing the design. Pine, not the lighter cedar, for its margin (icon on its
 *   soft square about 4.4:1, cedar about 3.7:1) and its distance from Linkyo Teal. Sand and caramel fail on the light
 *   ground and stay in the drawing and the map. Laufbahn draws its own wide canvas, so the registry entry no longer
 *   asks for the canvas desktop layout.
 * - The head's plate plays a Linkyo original drawing of a hot-stone massage by candlelight (public/media/motion/chili-massage.mp4,
 *   its first frame the still), page-only like Elijah's clips, not in the motion library.
 * - His own photo stands beside his facts in About, and is his avatar.
 */
export const CHILI_THEME: CreatorThemeConfig = { template: "laufbahn", mode: "light", accent: creatorTokens.swatches.pine, tint: 0 };

type Locale = "de" | "en" | "ar";

/** His booking profile: every treatment is booked there (studio or home visit, free times shown). */
const BOOKING = "https://yipi.life/p/vitaliiquandt";
/** His Google Maps listing, as the founder sent it (without the share parameter): "In Google Maps öffnen" opens it. */
const MAPS = "https://maps.app.goo.gl/C9MPUHa6MuaKneYc9";
/** Google Maps with the way to the studio already asked for (Maps URLs, `api=1`): "Route planen" and the map open it. */
const DIRECTIONS = "https://www.google.com/maps/dir/?api=1&destination=Wexstra%C3%9Fe%2036%2C%2020355%20Hamburg";
/** The same way in Apple Maps, for iPhones. */
const APPLE_MAPS = "https://maps.apple.com/?daddr=Wexstra%C3%9Fe%2036%2C%2020355%20Hamburg";
/** Spaces written %20, so the closing band prints the number in its groups, "+49 176 41412161" (as application-sample does). */
const PHONE = "tel:+49%20176%2041412161";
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
  /** Laufbahn's figures: each value a qualifier, a number and a unit (documents/offer.ts `splitFigure`), so the row is even. */
  stats: [[string, string], [string, string], [string, string]];
  portraitAlt: string;
  /**
   * The phone link's own name. Laufbahn's closing band labels its phone row itself ("Telefon"), so this page never
   * shows it; it names the link wherever the page is set in another template (the dashboard's switch).
   */
  call: string;
  /** The Anfahrt section's action: the way there in Google Maps. */
  route: string;
  treatments: { title: string; action: string; items: [Treatment, Treatment, Treatment, Treatment, Treatment, Treatment]; note: string };
  /** The drawn clip's still in the head's plate, named as a drawing. */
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
    call: "Anrufen",
    route: "Route planen",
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
    heroAlt: "Illustration: Bei Kerzenlicht legen Hände warme Steine auf einen Rücken – Hot-Stone-Massage im Studio",
    about: {
      title: "Über Vitalii",
      text: "„Den Menschen zu dienen ist die höchste Belohnung.“\n\nIch habe in Polen Physiotherapie studiert, in Thailand einen Massagekurs gemacht und in anderen Ländern verschiedene kurze Kurse besucht. Vor der Massage besprechen wir, worauf Sie den Schwerpunkt legen möchten, und ich stimme Druck und Intensität auf Sie ab. Ich spreche Deutsch, Englisch, Ukrainisch, Russisch, Polnisch und Spanisch.",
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
    call: "Call",
    route: "Get directions",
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
    heroAlt: "Illustration: by candlelight, hands lay warm stones along a client’s back – a hot stone massage in the studio",
    about: {
      title: "About Vitalii",
      text: "“Serving people is the highest reward.”\n\nI studied physiotherapy in Poland, took a massage course in Thailand and various short courses in other countries. Before each massage we talk about which areas you’d like me to focus on, and I adjust the pressure and intensity to suit you. I speak German, English, Ukrainian, Russian, Polish and Spanish.",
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
    // Words for the units ("يورو", "كم"), so each figure splits into qualifier, number and unit like the German ones.
    stats: [
      [`من 39${NB}يورو`, "للجلسة"],
      [`حتى 20${NB}كم`, "زيارات منزلية"],
      ["6", "لغات"],
    ],
    portraitAlt: "فيتالي بقميص أسود، عاقدًا ذراعيه ومبتسمًا",
    call: "اتصال",
    route: "الاتجاهات",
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
    heroAlt: "رسم توضيحي: على ضوء الشموع تضع يدان أحجارًا دافئة على ظهر أحد العملاء – مساج بالأحجار الساخنة في الاستوديو",
    about: {
      title: "عن فيتالي",
      text: "«خدمة الناس هي أعظم مكافأة.»\n\nدرستُ العلاج الطبيعي في بولندا، وتعلّمتُ المساج في دورة بتايلاند وفي دورات قصيرة متنوعة في بلدان أخرى. قبل الجلسة نتفق على مناطق الجسم التي تريد التركيز عليها، وأضبط الضغط والشدة بما يناسبك. أتحدث الألمانية والإنجليزية والأوكرانية والروسية والبولندية والإسبانية.",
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

/**
 * His own photo from his booking profile, prepared twice (backdrop evened, cropped): the portrait 4:5 at its own size
 * (960 × 1200, his eyes at about y 340, so the focal point sits on his face), and the avatar square (512 × 512).
 */
const PORTRAIT = { src: "sample:pv-chili-portrait", focal: [0.45, 0.28], w: 960, h: 1200 } as const;
const AVATAR = { src: "sample:pv-chili-avatar", w: 512, h: 512 } as const;
/**
 * The head's plate: the first frame of the drawn clip (1080 × 1350, 4:5), and the clip. No focal point: the clip is
 * centred, so the still is too and nothing jumps when the clip starts.
 */
const CLIP = { still: "sample:ex-clip-chili-massage", motion: "sample:motion-chili-massage", w: 1080, h: 1350 } as const;
/** The neighbourhood drawn from OpenStreetMap in his studio's colours, dark green and candlelight (src/assets/previews/chili-map.png). */
const MAP = { src: "sample:pv-chili-map", focal: [0.5, 0.5], w: 1600, h: 900 } as const;

/** A handle as the page shows it: in an Arabic page, isolated and opened right to left. */
const handle = (locale: Locale, text: string) => (locale === "ar" ? rtlLine(ltr(text)) : text);

function chiliPage(locale: Locale): Page {
  const copy = COPY[locale];
  const blocks: Block[] = [
    { id: "socials", type: "socials", visible: true, highlight: false, items: [{ platform: "instagram", url: INSTAGRAM }] },
    // No opening links before the first section: Laufbahn's head already holds the booking (and Share), an untitled
    // group under it would stand without a signpost on the wide canvas, and both had a home further down: the call is
    // the closing band's phone row, the way there the Anfahrt section's action.
    // Massages & prices: each treatment as his booking profile lists it, every row to the booking; the section's
    // action is the same booking ("free times"), drawn as a button where the list ends. The short note under the
    // prices is Laufbahn's callout, its icon the caring hands the section's title calls for (laufbahn-content.ts).
    { id: "treatments", type: "header", visible: true, highlight: false, title: copy.treatments.title, action: { label: copy.treatments.action, url: BOOKING } },
    ...copy.treatments.items.map(
      (item): Block => ({ id: `treatment-${item.id}`, type: "link", visible: true, highlight: false, title: item.title, subtitle: item.subtitle, url: BOOKING, icon: "calendar" }),
    ),
    { id: "treatments-note", type: "text", visible: true, highlight: false, text: copy.treatments.note },
    // About: his motto leads on its own (its own paragraph), then his portrait beside the facts and his own words
    // about his training.
    {
      id: "about",
      type: "about",
      visible: true,
      highlight: false,
      title: copy.about.title,
      text: copy.about.text,
      portrait: { src: PORTRAIT.src, alt: copy.portraitAlt, tone: "light", focal: [...PORTRAIT.focal], w: PORTRAIT.w, h: PORTRAIT.h },
      facts: copy.about.facts.map(([label, value]) => ({ label, value })),
    },
    // The way there: the neighbourhood drawn from OpenStreetMap (a picture of ours, so the page still loads nothing
    // from elsewhere) with the walk from the S-Bahn, opening the way there in Google Maps. Under it his Google Maps
    // listing and the way in Apple Maps, each named; "Route planen" is the section's action where it ends.
    { id: "directions", type: "header", visible: true, highlight: false, title: copy.directions.title, action: { label: copy.route, url: DIRECTIONS } },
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
    // Instagram: both of his accounts, each by its handle.
    { id: "instagram", type: "header", visible: true, highlight: false, title: copy.instagram.title },
    { id: "instagram-main", type: "link", visible: true, highlight: false, title: handle(locale, "@chilimassage"), subtitle: copy.instagram.subtitle, url: INSTAGRAM },
    { id: "instagram-de", type: "link", visible: true, highlight: false, title: handle(locale, "@chilimassage.de"), subtitle: copy.instagram.subtitle, url: INSTAGRAM_DE },
    // The closing band, and the page's one primary action: in the head, in the compact bar and here. Calling is the
    // band's phone row.
    {
      id: "contact",
      type: "contact",
      visible: true,
      highlight: false,
      title: copy.contact.title,
      text: copy.contact.text,
      status: copy.contact.status,
      primary: { label: copy.contact.primary, url: BOOKING, icon: "calendar" },
      links: [{ kind: "phone", label: copy.call, url: PHONE }],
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
      // A studio, not an application: no generated Lebenslauf or Anschreiben, though Laufbahn with an about block
      // would offer one in German and English (documents/offer.ts). Carried with the page through the claim.
      documents: false,
      avatar: { src: AVATAR.src, alt: "Vitalii, Chili Massage", tone: "light", w: AVATAR.w, h: AVATAR.h },
      // The drawn massage by candlelight in the head's plate, its first frame the still (no focal: see CLIP).
      hero: { src: CLIP.still, alt: copy.heroAlt, w: CLIP.w, h: CLIP.h },
      motion: { src: CLIP.motion },
      // Laufbahn's figures are not links, so none carries one: the booking is the head's first button.
      stats: copy.stats.map(([value, label]) => ({ value, label })),
      verified: false,
      locale,
    },
    blocks,
  };
}

export const chiliDe: Page = chiliPage("de");
export const chiliEn: Page = chiliPage("en");
export const chiliAr: Page = chiliPage("ar");
