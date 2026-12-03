import type { Block, MediaKit, Page } from "@linkyo/blocks";

import type { KitLocale } from "./format";

/**
 * A fictional creator's media kit at every limit (ADR 0095): 8 accounts in two groups (the creator's own and
 * her label's), the full audience, 12 collaborations, 8 pieces of work of every kind (a video, four shorts,
 * two cards, a project), 6 services with and without prices, testimonials, topics, languages, an agency, a
 * reply time and an availability. It stress-tests the kit's page in every template and on paper (at most
 * three A4 pages), and the figures cover each way a number is written: exact below 10,000 (8,311), thousands
 * (128.4K), the edge to millions (999,950) and millions (12.4M).
 *
 * Mila Aurel (German and English) and Nour Haddad (Arabic) are the fictional creators of the directions'
 * samples; every brand, person, address and figure here is invented. Pictures are the samples' own.
 */

interface Copy {
  name: string;
  username: string;
  bio: string;
  tagline: string;
  location: string;
  stats: [string, string][];
  intro: string;
  topics: string[];
  languages: string[];
  twitchNote: string;
  label: string;
  collabs: [brand: string, work: string][];
  offers: [title: string, detail: string][];
  quotes: [text: string, name: string, role: string][];
  video: string;
  shorts: string[];
  poster: string;
  vinyl: string;
  project: { title: string; summary: string; about: string };
  contact: { title: string; book: string };
  reply: string;
  status: string;
}

const LATIN_BRANDS = ["Kiezfunk 98.4", "Nordlicht Festival", "Werk 9", "Halle am Fluss", "Klangwerft Audio", "Rösterei Fernweh", "Polarnacht", "Atelier Nord", "Strom & Klang", "Orbitwerk Synths", "Dünenwerk"] as const;
const SOCIETY = "Gesellschaft für elektronische Musik und Klangkunst Berlin-Brandenburg";

const EN: Copy = {
  name: "Mila Aurel",
  username: "milaaurel",
  bio: "DJ and producer from Berlin. Late-night sets, warm synths and a new EP every autumn.",
  tagline: "DJ & producer · Berlin",
  location: "Berlin",
  stats: [
    ["1.6M", "Followers"],
    ["18M", "Streams in 2026"],
    ["120", "Shows a year"],
  ],
  intro:
    "Mila Aurel plays and produces late-night electronic music: warm synths, slow builds and sets that run until sunrise. She works with brands that care about sound, from headphones to festivals, and writes every campaign track herself.",
  topics: ["Electronic music", "DJ sets", "Music production", "Synthesizers", "Nightlife"],
  languages: ["de", "en", "fr", "es"],
  twitchNote: "Live every Friday",
  label: "Lichtfeld Records",
  collabs: [
    [LATIN_BRANDS[0], "Monthly radio residency"],
    [LATIN_BRANDS[1], "Closing set on the main stage"],
    [LATIN_BRANDS[2], "Studio sessions and live recordings"],
    [LATIN_BRANDS[3], "Release show for Nachtstrom"],
    [LATIN_BRANDS[4], "Headphone campaign, three videos"],
    [LATIN_BRANDS[5], "Sponsored video series"],
    [LATIN_BRANDS[6], "Soundtrack for the autumn lookbook"],
    [LATIN_BRANDS[7], "Merch capsule"],
    [LATIN_BRANDS[8], "Podcast guest"],
    [LATIN_BRANDS[9], "Factory sound pack"],
    [LATIN_BRANDS[10], "Remix"],
    [SOCIETY, "Panel talk on fair pay for club artists and the future of the city's nights"],
  ],
  offers: [
    ["Sponsored video", "One TikTok or Reel, 30 to 60 seconds, written and produced by Mila."],
    ["Video series", "Three connected videos over a month, with a story that carries."],
    ["DJ set at your event", "Two to four hours, with her own equipment on request."],
    ["Campaign track", "An original track for your campaign, with usage rights for one year."],
    ["Live stream takeover", "A set on your channel or hers, with your product in the scene."],
    ["Ambassador year", "Twelve months of content, events and first listens of new music."],
  ],
  quotes: [
    ["Mila wrote a track for our launch that people still ask us about. Clear briefing, on time, and the videos outperformed every paid ad we ran that quarter.", "Jana Petersen", "Head of Marketing, Klangwerft Audio"],
    ["The closing set was the moment of the festival. She read the crowd and the weather.", "Tom Ritter", "Booker, Nordlicht Festival"],
    ["Reliable, prepared and generous with her ideas.", "Lea Schmitt", "Producer, Kiezfunk 98.4"],
  ],
  video: "Live at Halle am Fluss",
  shorts: ["Building the Nachtstrom intro", "One synth, three moods", "Soundcheck at sunrise", "Crate digging in Neukölln"],
  poster: "Tour poster, signed",
  vinyl: "Nachtstrom on vinyl",
  project: {
    title: "Nachtstrom tour",
    summary: "Twelve cities, one light show and a set written for each room.",
    about: "A tour built around the EP: each set was rewritten for the room it was played in.",
  },
  contact: { title: "Let's make something that sounds like you", book: "Book a call" },
  reply: "Replies within 2 working days",
  status: "Booking for spring 2027",
};

const DE: Copy = {
  ...EN,
  bio: "DJ und Produzentin aus Berlin. Späte Sets, warme Synths und jeden Herbst eine neue EP.",
  tagline: "DJ & Produzentin · Berlin",
  stats: [
    ["1,6 Mio.", "Follower"],
    ["18 Mio.", "Streams 2026"],
    ["120", "Shows pro Jahr"],
  ],
  intro:
    "Mila Aurel spielt und produziert elektronische Musik für späte Stunden: warme Synths, langsame Spannungsbögen und Sets bis zum Sonnenaufgang. Sie arbeitet mit Marken, denen Klang wichtig ist, vom Kopfhörer bis zum Festival, und schreibt jeden Kampagnen-Track selbst.",
  topics: ["Elektronische Musik", "DJ-Sets", "Musikproduktion", "Synthesizer", "Nachtleben"],
  twitchNote: "Jeden Freitag live",
  collabs: [
    [LATIN_BRANDS[0], "Monatliche Radio-Residency"],
    [LATIN_BRANDS[1], "Abschluss-Set auf der Hauptbühne"],
    [LATIN_BRANDS[2], "Studio-Sessions und Live-Aufnahmen"],
    [LATIN_BRANDS[3], "Release-Show für Nachtstrom"],
    [LATIN_BRANDS[4], "Kopfhörer-Kampagne, drei Videos"],
    [LATIN_BRANDS[5], "Gesponserte Videoreihe"],
    [LATIN_BRANDS[6], "Soundtrack für das Herbst-Lookbook"],
    [LATIN_BRANDS[7], "Merch-Kollektion"],
    [LATIN_BRANDS[8], "Gast im Podcast"],
    [LATIN_BRANDS[9], "Werks-Soundpaket"],
    [LATIN_BRANDS[10], "Remix"],
    [SOCIETY, "Podium über faire Gagen für Club-Künstler:innen und Berlins Nächte"],
  ],
  offers: [
    ["Gesponsertes Video", "Ein TikTok oder Reel, 30 bis 60 Sekunden, von Mila geschrieben und produziert."],
    ["Videoreihe", "Drei zusammenhängende Videos über einen Monat, mit einer Geschichte, die trägt."],
    ["DJ-Set auf deinem Event", "Zwei bis vier Stunden, auf Wunsch mit eigener Technik."],
    ["Kampagnen-Track", "Ein eigener Track für deine Kampagne, mit Nutzungsrechten für ein Jahr."],
    ["Livestream-Übernahme", "Ein Set auf deinem oder ihrem Kanal, mit deinem Produkt im Bild."],
    ["Markenbotschafterin für ein Jahr", "Zwölf Monate Inhalte, Events und neue Musik zuerst."],
  ],
  quotes: [
    ["Mila hat für unseren Launch einen Track geschrieben, nach dem wir heute noch gefragt werden. Klares Briefing, pünktlich, und die Videos liefen besser als jede bezahlte Anzeige im Quartal.", "Jana Petersen", "Leiterin Marketing, Klangwerft Audio"],
    ["Das Abschluss-Set war der Moment des Festivals. Sie hat das Publikum und das Wetter gelesen.", "Tom Ritter", "Booker, Nordlicht Festival"],
    ["Verlässlich, vorbereitet und großzügig mit ihren Ideen.", "Lea Schmitt", "Produzentin, Kiezfunk 98.4"],
  ],
  video: "Live in der Halle am Fluss",
  shorts: ["So entsteht das Nachtstrom-Intro", "Ein Synth, drei Stimmungen", "Soundcheck bei Sonnenaufgang", "Plattensuche in Neukölln"],
  poster: "Tourplakat, signiert",
  vinyl: "Nachtstrom auf Vinyl",
  project: {
    title: "Nachtstrom-Tour",
    summary: "Zwölf Städte, eine Lichtshow und für jeden Raum ein eigenes Set.",
    about: "Eine Tour rund um die EP: Jedes Set wurde für den Raum neu geschrieben, in dem es lief.",
  },
  contact: { title: "Lass uns etwas machen, das nach dir klingt", book: "Termin buchen" },
  reply: "Antwort innerhalb von 2 Arbeitstagen",
  status: "Buchbar ab Frühjahr 2027",
};

const AR: Copy = {
  name: "نور حداد",
  username: "nourhaddad",
  bio: "منسّقة موسيقى ومنتجة من بيروت. عروض ليلية وأصوات إلكترونية دافئة وإصدار جديد كل خريف.",
  tagline: "منسّقة موسيقى ومنتجة · بيروت",
  location: "بيروت",
  stats: [
    ["1.6 مليون", "متابع"],
    ["18 مليون", "استماع في 2026"],
    ["120", "عرضًا في السنة"],
  ],
  intro:
    "تعزف نور حداد وتنتج موسيقى إلكترونية ليلية: أصوات دافئة وتصاعد هادئ وعروض تمتد حتى الفجر. تتعاون مع علامات تهتم بالصوت، من السماعات إلى المهرجانات، وتكتب موسيقى كل حملة بنفسها.",
  topics: ["الموسيقى الإلكترونية", "عروض DJ", "إنتاج موسيقي", "المُركِّبات الصوتية", "الحياة الليلية"],
  languages: ["ar", "en", "fr", "de"],
  twitchNote: "بث مباشر كل جمعة",
  label: "تسجيلات ليالي",
  collabs: [
    [LATIN_BRANDS[0], "إقامة إذاعية شهرية"],
    ["مهرجان الشمال", "عرض الختام على المسرح الرئيسي"],
    [LATIN_BRANDS[2], "جلسات استوديو وتسجيلات حية"],
    ["قاعة النهر", "حفل إطلاق ألبوم «تيار الليل»"],
    [LATIN_BRANDS[4], "حملة سماعات من ثلاثة فيديوهات"],
    ["محمصة السفر", "سلسلة فيديوهات مموَّلة"],
    [LATIN_BRANDS[6], "موسيقى كتالوج الخريف"],
    [LATIN_BRANDS[7], "تشكيلة منتجات"],
    [LATIN_BRANDS[8], "ضيفة في بودكاست"],
    [LATIN_BRANDS[9], "حزمة أصوات أصلية"],
    [LATIN_BRANDS[10], "ريمكس"],
    ["الجمعية العربية للموسيقى الإلكترونية وفنون الصوت في بيروت", "ندوة عن الأجور العادلة لفناني النوادي ومستقبل ليالي المدينة"],
  ],
  offers: [
    ["فيديو مموَّل", "فيديو واحد على TikTok أو Reels، من 30 إلى 60 ثانية، من كتابة نور وإنتاجها."],
    ["سلسلة فيديوهات", "ثلاثة فيديوهات مترابطة على مدى شهر، تحمل قصة واحدة."],
    ["عرض DJ في فعاليتك", "من ساعتين إلى أربع، مع معداتها الخاصة عند الطلب."],
    ["موسيقى للحملة", "مقطوعة أصلية لحملتك، مع حقوق استخدام لمدة عام."],
    ["استضافة بث مباشر", "عرض على قناتك أو قناتها، ومنتجك حاضر في المشهد."],
    ["سفيرة للعلامة لمدة عام", "اثنا عشر شهرًا من المحتوى والفعاليات والاستماع الأول للموسيقى الجديدة."],
  ],
  quotes: [
    ["كتبت نور مقطوعة لإطلاق منتجنا ما زال الناس يسألون عنها. تعليمات واضحة والتزام بالمواعيد، وتفوّقت الفيديوهات على كل إعلان مدفوع في ذلك الربع.", "ريم خوري", "مديرة التسويق، Klangwerft Audio"],
    ["كان عرض الختام لحظة المهرجان. قرأت الجمهور والطقس معًا.", "كريم سعد", "منسّق الحجوزات، مهرجان الشمال"],
    ["ملتزمة ومستعدة وكريمة بأفكارها.", "سارة نعمة", "منتجة، Kiezfunk 98.4"],
  ],
  video: "عرض حي في قاعة النهر",
  shorts: ["كيف وُلدت مقدّمة «تيار الليل»", "مُركِّب واحد وثلاث حالات", "تجربة الصوت عند الفجر", "بحثًا عن الأسطوانات في بيروت"],
  poster: "ملصق الجولة موقَّعًا",
  vinyl: "«تيار الليل» على أسطوانة",
  project: {
    title: "جولة «تيار الليل»",
    summary: "اثنتا عشرة مدينة وعرض إضاءة واحد، ولكل قاعة عرضها الخاص.",
    about: "جولة حول الألبوم: أُعيدت كتابة كل عرض للقاعة التي قُدِّم فيها.",
  },
  contact: { title: "لنصنع معًا شيئًا يشبه صوتك", book: "احجز موعدًا" },
  reply: "الرد خلال يومَي عمل",
  status: "متاحة للحجز من ربيع 2027",
};

const COPY: Record<KitLocale, Copy> = { en: EN, de: DE, ar: AR };

/** The prices of the first four services (whole units); the last two are on request. */
const PRICES = [2400, 6000, 3500, 4800];
const SHORTS = ["sample:short-1", "sample:short-2", "sample:short-3", "sample:short-4"] as const;

/** The sample creator's media kit page, in one language (`/<locale>/p/<username>/media-kit` in tests). */
export function sampleKitPage(locale: KitLocale): Page {
  const copy = COPY[locale];
  const ar = locale === "ar";
  const user = copy.username;
  const site = `https://${user}.com`;
  const shortUrl = (index: number) => `https://www.tiktok.com/@${user}/video/74000000000000000${String(index + 1).padStart(2, "0")}`;
  const base = { visible: true, highlight: false } as const;

  const blocks: Block[] = [
    {
      ...base,
      id: "socials",
      type: "socials",
      items: [
        { platform: "instagram", url: `https://www.instagram.com/${user}/` },
        { platform: "tiktok", url: `https://www.tiktok.com/@${user}` },
        { platform: "youtube", url: `https://www.youtube.com/@${user}` },
        { platform: "spotify", url: `https://open.spotify.com/artist/${user}` },
        { platform: "soundcloud", url: `https://soundcloud.com/${user}` },
        { platform: "twitch", url: `https://www.twitch.tv/${user}` },
      ],
    },
    {
      ...base,
      id: "live-set",
      type: "video",
      title: copy.video,
      provider: "youtube",
      url: "https://www.youtube.com/watch?v=SampleLive1",
      poster: { src: "sample:video-live", alt: copy.video },
    },
    {
      ...base,
      id: "clips",
      type: "shorts",
      items: copy.shorts.map((title, index) => ({ title, url: shortUrl(index), poster: { src: SHORTS[index] ?? "sample:short-1", alt: title } })),
    },
    { ...base, id: "poster-card", type: "card", title: copy.poster, url: `${site}/shop/poster`, image: { src: "sample:merch-poster", alt: copy.poster } },
    { ...base, id: "vinyl-card", type: "card", title: copy.vinyl, url: `${site}/shop/vinyl`, image: { src: "sample:merch-vinyl", alt: copy.vinyl } },
    {
      ...base,
      id: "nachtstrom-tour",
      type: "project",
      slug: "nachtstrom-tour",
      title: copy.project.title,
      summary: copy.project.summary,
      client: copy.collabs[3]?.[0] ?? LATIN_BRANDS[3],
      year: { from: 2026 },
      cover: { src: "sample:cover-nachtstrom", alt: copy.project.title },
      story: { about: copy.project.about },
    },
    {
      ...base,
      id: "quotes",
      type: "quotes",
      items: copy.quotes.map(([text, name, role]) => ({ text, name, role, consent: true as const })),
    },
    {
      ...base,
      id: "contact",
      type: "contact",
      title: copy.contact.title,
      primary: { label: copy.contact.book, url: `${site}/booking`, icon: "calendar" },
      links: [{ kind: "email", url: `mailto:booking@${user}.com` }],
    },
  ];

  const mediaKit: MediaKit = {
    on: true,
    intro: copy.intro,
    topics: copy.topics,
    languages: copy.languages,
    reachAsOf: "2026-11-20",
    reach: [
      { id: "instagram", platform: "instagram", handle: `@${user}`, url: `https://www.instagram.com/${user}/`, metric: "followers", value: 128_400 },
      { id: "tiktok", platform: "tiktok", handle: `@${user}`, url: `https://www.tiktok.com/@${user}`, metric: "followers", value: 999_950, extra: { metric: "likes", value: 12_400_000 } },
      { id: "youtube", platform: "youtube", handle: `@${user}`, url: `https://www.youtube.com/@${user}`, metric: "subscribers", value: 41_200, extra: { metric: "views", value: 6_800_000 } },
      { id: "spotify", platform: "spotify", handle: copy.name, url: `https://open.spotify.com/artist/${user}`, metric: "listeners", value: 182_000 },
      { id: "soundcloud", platform: "soundcloud", handle: user, url: `https://soundcloud.com/${user}`, metric: "followers", value: 8_311 },
      { id: "twitch", platform: "twitch", handle: user, url: `https://www.twitch.tv/${user}`, metric: "followers", value: 23_500, note: copy.twitchNote },
      { id: "label-instagram", platform: "instagram", handle: "@lichtfeldrecords", url: "https://www.instagram.com/lichtfeldrecords/", group: copy.label, metric: "followers", value: 54_300 },
      { id: "label-youtube", platform: "youtube", handle: "@lichtfeldrecords", url: "https://www.youtube.com/@lichtfeldrecords", group: copy.label, metric: "subscribers", value: 12_900 },
    ],
    // Stored in no particular order: the kit sorts countries by share and ages by age.
    audience: {
      platform: "instagram",
      asOf: "2026-11-18",
      countries: ar
        ? [
            { code: "AE", share: 12.5 },
            { code: "LB", share: 41 },
            { code: "FR", share: 7.2 },
            { code: "SA", share: 9.8 },
            { code: "DE", share: 4.4 },
          ]
        : [
            { code: "AT", share: 9.2 },
            { code: "DE", share: 38.5 },
            { code: "NL", share: 5.1 },
            { code: "CH", share: 7.4 },
            { code: "US", share: 4.8 },
          ],
      ages: [
        { band: "25-34", share: 38.2 },
        { band: "18-24", share: 31.6 },
        { band: "35-44", share: 16.4 },
        { band: "13-17", share: 4.1 },
        { band: "45-54", share: 6.3 },
        { band: "55+", share: 3.4 },
      ],
      women: 54.2,
      men: 43.1,
      engagement: 4.8,
    },
    collabs: copy.collabs.map(([brand, work], index) => ({
      id: `collab-${String(index + 1)}`,
      brand,
      work,
      year: 2026 - Math.floor(index / 3),
      // Every third one with its proof.
      ...(index % 3 === 0 ? { url: `${site}/work/${String(index + 1)}` } : {}),
    })),
    work: [
      { block: "live-set" },
      ...copy.shorts.map((_title, index) => ({ block: "clips", item: shortUrl(index) })),
      { block: "poster-card" },
      { block: "vinyl-card" },
      { block: "nachtstrom-tour" },
    ],
    offers: copy.offers.map(([title, detail], index) => {
      const from = PRICES[index];
      return { id: `offer-${String(index + 1)}`, title, detail, ...(from === undefined ? {} : { from }) };
    }),
    // The Arabic sample charges in dollars; the others keep the default (EUR, plus VAT).
    ...(ar ? { currency: "USD" as const } : {}),
    quotes: "quotes",
    representedBy: "Kollektiv Booking",
    reply: copy.reply,
    status: copy.status,
    statusUntil: "2027-03-31",
  };

  return {
    profile: {
      username: user,
      displayName: copy.name,
      bio: copy.bio,
      location: copy.location,
      avatar: { src: ar ? "sample:nour-avatar" : "sample:mila-avatar", alt: copy.name },
      hero: { src: ar ? "sample:nour-hero" : "sample:mila-hero", alt: "", tone: ar ? "light" : "dark" },
      tagline: copy.tagline,
      stats: copy.stats.map(([value, label]) => ({ value, label })),
      verified: true,
      locale,
      mediaKit,
    },
    blocks,
  };
}
