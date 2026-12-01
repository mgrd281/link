import type { Block, Page } from "@linkyo/blocks";
import { creatorTokens } from "@linkyo/tokens";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";

/**
 * Private preview prepared for Elijah Buchan (founder and creative director of the clothing brand
 * BUCHAN, Ghent) to look at before he decides on a Linkyo page. It takes the place of his Linktree
 * (linktr.ee/elijahbuchan: Shop Buchan, his YouTube, his Vinted, and Instagram, TikTok and YouTube).
 *
 * Every fact comes from his own public channels, read on 29 Nov 2026 unless said otherwise:
 * - TikTok @elijah_buchan: 83,117 followers, 2.5M likes; Instagram @elijah_buchan: 68K followers;
 *   together with YouTube 161.9K, as his Linktree counts them;
 * - the brand's Instagram @buchan: 678K followers and TikTok @buchan: 102.7K, together over 780K;
 * - the shop's Members Club: free, 10 % off the first order with WELCOME10;
 * - YouTube @elijahbuchan (channel UCnaoQIlhW3dd4JwL8ktNH_g): every video ID checked with oEmbed
 *   (author "Elijah Buchan"; the five shorts again on 30 Nov 2026), titles from oEmbed, durations from the
 *   channel's feed;
 * - buchan.store, read again on 30 Nov 2026 (`/products/<handle>.js` and the shop sorted by best-selling,
 *   in a browser; the black rain jacket's again on 1 Dec 2026): the products, their regular prices in EUR
 *   and their photos; its policies (free shipping from €150, worldwide); "Our Story" (his own words, and the
 *   poster of its founder video); the anti-counterfeit page (the cheetah print a registered EU design,
 *   September 2026); the business e-mail from his newest video descriptions;
 * - America Today: a capsule collection in 13 stores, October 2025 (RetailDetail); KBC: a post marked
 *   #publiciteit on his TikTok, November 2026;
 * - Vinted member 25416729 (elbuchan, Gent): second-hand clothing and BUCHAN samples, 4.8 of 5 stars
 *   from 1,107 reviews.
 *
 * Pictures are his own and his brand's, never copied: the channel avatar and video thumbnails
 * (yt3.googleusercontent.com, i.ytimg.com) and the shop's product and campaign photos (his shop's
 * folder on cdn.shopify.com), all re-served by our image optimizer (remote-images.ts), so a visitor's
 * browser only talks to Linkyo. Left out on purpose: temporary campaigns (the Black Friday sale and
 * the Porsche giveaway, both ending 30 Nov 2026), every price that is not the regular one (the shop's
 * "Pre-order and save 15%" prices, and the puffer's €159 under a €187 compare-at price), view counts,
 * unverified figures (revenue, customer counts, the "8-figure" in one video title), returns (a legal
 * right in the EU, not a selling point), "duties included" (until he confirms it covers every
 * destination), his podcast (quiet since March 2024) and news that may be out of date (the stores in
 * Ghent and Brussels). The verified look is an example, said so on the page. Not listed anywhere, not
 * indexed, removed on request.
 *
 * The page follows the audit of 30 Nov 2026 (ADR 0094): five sections (Shop, Lookbook, Videos, About,
 * Contact & more), the product said in his own first line, and what a first order costs said under the
 * products. Isolates (U+2066 … U+2069) keep a domain or a price left to right inside Arabic text until
 * the renderer isolates them itself; a line that opens with the domain starts with U+200F, because
 * `dir="auto"` takes the first strong letter even inside an isolate. U+00A0 keeps a number with its unit
 * and the code with its word.
 */

/**
 * Elijah Buchan's page wears his shop's two colours (buchan.store, measured 30 Nov 2026; ADR 0094):
 * - the brown of its header and bags (swatch `umber`) is the accent and the neutral, so Shop and every
 *   filled button are brown with a white label (10.9:1) on a near-white page with a warm cast. The tint
 *   was measured with the generator from 0.15 to 0.3: the page's lightness is fixed, so the tint only sets
 *   the warmth, and 0.28 to 0.3 give the page (#F9F5F3) that is both the closest to white and in the
 *   brown's own hue; lower tints read grey;
 * - the lime of its announcement bar (swatch `chartreuse`) is the spot: a fill under a brown label
 *   (8.87:1), on one element only (the Members Club code), never text.
 * Square filled buttons and titles in capitals stay as before.
 */
export const ELIJAH_THEME: CreatorThemeConfig = {
  template: "atelier",
  accent: creatorTokens.swatches.umber,
  neutral: creatorTokens.swatches.umber,
  tint: 0.3,
  spot: creatorTokens.swatches.chartreuse,
  pairing: "grotesk",
  buttonStyle: "filled",
  buttonShape: "square",
};

type Locale = "de" | "en" | "ar";

const SHOP = "https://buchan.store";
const CDN = "https://cdn.shopify.com/s/files/1/0625/3235/4307/files";
/** The shop's photos at the width a page needs (the originals are up to 5,000 px, PNG or HEIC). */
const shopPhoto = (file: string) => `${CDN}/${file}${file.includes("?") ? "&" : "?"}width=1200`;

const TIKTOK = "https://www.tiktok.com/@elijah_buchan";
const INSTAGRAM = "https://www.instagram.com/elijah_buchan/";
const YOUTUBE = "https://www.youtube.com/@elijahbuchan";
/** BUCHAN's own accounts, in Contact & more and in his media kit's reach. */
const BRAND_INSTAGRAM = "https://www.instagram.com/buchan/";
const BRAND_TIKTOK = "https://www.tiktok.com/@buchan";

/** His channel avatar: a golden-hour selfie in a wet navy rain jacket (the original is 3,062 px). */
const PORTRAIT = "https://yt3.googleusercontent.com/HJXVKtkJym-DWiy3sO4h1iZC1KxSVDTa7wt7FR5Cs60iSsJ8pc9Z8mrkkSdOfwM4OU2jwnpJi5I";

/** The words that change with the language; everything else is shared. */
interface Copy {
  bio: string;
  location: string;
  tagline: string;
  stats: [string, string, string];
  statLabels: [string, string, string];
  heroAlt: string;
  /** Shop's title, its second line, and its own words in the compact bar (`barLabel`, audit item 21). */
  shop: { title: string; subtitle: string; bar: string };
  club: { title: string; subtitle: string };
  /** The five sections' own titles (Lookbook and About bring theirs with their block). */
  sections: { shop: string; videos: string; more: string };
  /** The words of the sections' actions (audit item 25): Shop's to every product, Videos' to his channel. */
  actions: { shop: string };
  products: [string, string, string, string];
  productAlts: [string, string, string, string];
  /** What a first order costs and where it ships, under the products. */
  shipping: string;
  /** The rain card, and the name of the jacket it sells (its product block, shown in the card; audit item 8). */
  rain: { title: string; description: string; alt: string; product: string };
  /** BUCHAN's own shop clips under the rain card: what each link says, and what its first frame shows. */
  clips: { titles: [string, string, string]; alts: [string, string, string] };
  lookbook: string;
  lookbookAlts: [string, string, string, string, string];
  videos: [string, string, string, string];
  shortTitles: [string, string, string, string, string];
  about: { title: string; text: string; portraitAlt: string; facts: [string, string][] };
  collaborations: { title: string; roles: [string, string, string, string] };
  /** The media kit's own words (ADR 0095): what the America Today collaboration was, its year in a column of its own. */
  kit: { capsule: string };
  vinted: { title: string; subtitle: string; url: string };
  /** His own YouTube channel, in Contact & more (the Videos section ends without an action). */
  youtube: { title: string; subtitle: string };
  brandInstagram: { title: string; subtitle: string };
  brandTiktok: { title: string; subtitle: string };
  contact: string;
}

const COPY: Record<Locale, Copy> = {
  en: {
    bio: "I design rain jackets whose cheetah print only appears in the rain.",
    location: "Ghent, Belgium",
    tagline: "Founder of BUCHAN · Ghent",
    stats: ["161.9K", "2.5M", "780K"],
    statLabels: ["Followers", "TikTok likes", "Brand followers"],
    heroAlt: "Elijah Buchan in a wet navy rain jacket on a beach at golden hour",
    shop: { title: "Shop BUCHAN", subtitle: "buchan.store · Ships worldwide", bar: "Shop" },
    club: { title: "10% off your first order", subtitle: "Join the free Members Club · code\u00A0WELCOME10" },
    sections: { shop: "Shop", videos: "Videos", more: "Contact & more" },
    actions: { shop: "All products" },
    products: ["Rain Jacket", "Bracelet", "Reversible Fleece", "Beanie"],
    productAlts: [
      "A woman in the burgundy cheetah rain jacket, hood up, the print showing where it is wet, in front of a stone building",
      "The stainless steel BUCHAN bracelet: round charms stamped with the brand’s “b”, small stars between them",
      "The Reversible Buchan Fleece in brown and beige",
      "The black Reversible Beanie with the “buchan” lettering",
    ],
    shipping: "Free shipping from €150 · ships worldwide",
    clips: {
      titles: ["Pink Rain Jacket in the rain", "Brown Puffer in the rain", "Reversible Fleece, both sides"],
      alts: [
        "Video: water poured over the pink BUCHAN rain jacket brings out its cheetah print",
        "Video: water poured over the brown BUCHAN puffer brings out its cheetah print",
        "Video: a woman turns the BUCHAN Reversible Fleece from its beige fleece side to its black waterproof side",
      ],
    },
    rain: {
      title: "It looks plain. Until it rains.",
      description: "Our best-known piece: the cheetah print only shows in the rain. Waterproof to 7,000\u00A0mm.",
      alt: "The black BUCHAN rain jacket on gravel, and a close-up of raindrops bringing out its cheetah print",
      product: "Black Rain Jacket",
    },
    lookbook: "Lookbook",
    lookbookAlts: [
      "A woman in the brown and a man in the pink cheetah rain jacket in front of a waterfall",
      "Two women in the pink and the burgundy rain jacket on a cliff above the sea",
      "Two people in BUCHAN rain jackets beside a black off-roader in front of a Scottish castle",
      "Two people from behind in the BUCHAN Studios fleeces, cheetah and fawn print, beside a helicopter",
      "Friends in BUCHAN hoodies and knits, two of them making a heart with their hands, by the water at sunset",
    ],
    videos: ["A week in the Scottish countryside", "pov: you're a 23-year-old brand owner doing business in China", "I flew my entire team out to New York", "Visiting my manufacturer in Istanbul"],
    shortTitles: ["Waterproof? We tested it", "Water-reactive print when wet", "I made your next rain jacket", "Custom shoes for ACID", "I made shoes for Joost Klein"],
    about: {
      title: "About",
      text: "I started Buchan in 2020, not in a design studio but in my bedroom. I taught myself everything, cut my first pieces by hand, and sold my first 10 hoodies without a playbook. What grew from that isn't just a brand. It's a community of people who create, who move, who wear what they live. The mission is still the same: ideas turned into physical form.",
      portraitAlt: "Elijah Buchan sketching at his desk, colour swatches and a sewing machine beside him",
      facts: [
        ["Designed in", "Ghent, Belgium"],
        ["Known for", "Water-reactive cheetah print"],
        ["Protected", "Registered EU design"],
      ],
    },
    collaborations: { title: "Collaborations", roles: ["Custom shoes", "Capsule collection · 13 stores · 2025", "Custom shoes", "Sponsored post"] },
    kit: { capsule: "Capsule collection · 13 stores" },
    vinted: { title: "My Vinted", subtitle: "Second-hand & samples · 4.8/5", url: "https://www.vinted.com/member/25416729" },
    youtube: { title: "My YouTube", subtitle: "Vlogs · @elijahbuchan" },
    brandInstagram: { title: "BUCHAN on Instagram", subtitle: "678K followers · @buchan" },
    brandTiktok: { title: "BUCHAN on TikTok", subtitle: "102.7K followers · @buchan" },
    contact: "Business contact",
  },
  de: {
    bio: "Ich entwerfe Regenjacken, deren Cheetah-Muster erst im Regen erscheint.",
    location: "Gent, Belgien",
    tagline: "Gründer von BUCHAN · Gent",
    stats: ["161,9 Tsd.", "2,5 Mio.", "780 Tsd."],
    statLabels: ["Follower", "TikTok-Likes", "Marken-Follower"],
    heroAlt: "Elijah Buchan in einer nassen dunkelblauen Regenjacke am Strand im Abendlicht",
    shop: { title: "Zum BUCHAN-Shop", subtitle: "buchan.store · Weltweiter Versand", bar: "Shop" },
    club: { title: "10\u00A0% auf deine erste Bestellung", subtitle: "Gratis im Members Club · Code\u00A0WELCOME10" },
    sections: { shop: "Shop", videos: "Videos", more: "Kontakt & mehr" },
    actions: { shop: "Alle Produkte" },
    products: ["Regenjacke", "Armband", "Wende-Fleece", "Wende-Beanie"],
    productAlts: [
      "Eine Frau in der weinroten Cheetah-Regenjacke mit aufgesetzter Kapuze, das Muster zeigt sich, wo sie nass ist, vor einem Steingebäude",
      "Das BUCHAN-Armband aus Edelstahl: runde Anhänger mit dem „b“ der Marke, dazwischen kleine Sterne",
      "Das wendbare BUCHAN-Fleece in Braun und Beige",
      "Die schwarze Wende-Beanie mit dem Schriftzug „buchan“",
    ],
    shipping: "Preise inkl. MwSt. · Versandkostenfrei ab 150\u00A0€ · Weltweiter Versand · Shop auf Englisch",
    clips: {
      titles: ["Rosa Regenjacke im Regen", "Braune Pufferjacke im Regen", "Wende-Fleece, beide Seiten"],
      alts: [
        "Video: Wasser auf der rosa BUCHAN-Regenjacke bringt ihr Cheetah-Muster hervor",
        "Video: Wasser auf der braunen BUCHAN-Pufferjacke bringt ihr Cheetah-Muster hervor",
        "Video: Eine Frau wendet das BUCHAN-Wende-Fleece von der beigen Fleeceseite auf die schwarze, wasserdichte Seite",
      ],
    },
    rain: {
      title: "Sieht schlicht aus. Bis es regnet.",
      description: "Unser bekanntestes Stück: Das Cheetah-Muster zeigt sich erst im Regen. Wasserdicht bis 7.000\u00A0mm.",
      alt: "Die schwarze BUCHAN-Regenjacke auf Kies und eine Nahaufnahme, in der Regentropfen das Cheetah-Muster sichtbar machen",
      product: "Schwarze Regenjacke",
    },
    lookbook: "Lookbook",
    lookbookAlts: [
      "Eine Frau in der braunen und ein Mann in der rosa Cheetah-Regenjacke vor einem Wasserfall",
      "Zwei Frauen in der rosa und der weinroten Regenjacke auf einer Klippe über dem Meer",
      "Zwei Menschen in BUCHAN-Regenjacken neben einem schwarzen Geländewagen vor einem schottischen Schloss",
      "Zwei Menschen von hinten in den BUCHAN-Studios-Fleeces mit Cheetah- und Rehkitz-Muster neben einem Hubschrauber",
      "Eine Gruppe in BUCHAN-Hoodies und -Strick, zwei formen mit den Händen ein Herz, bei Sonnenuntergang am Wasser",
    ],
    videos: ["Eine Woche auf dem Land in Schottland", "POV: Du bist 23, hast eine Marke und machst Geschäfte in China", "Ich habe mein ganzes Team nach New York fliegen lassen", "Besuch bei meinem Hersteller in Istanbul"],
    shortTitles: ["Wasserdicht? Getestet", "Wasserreaktives Muster bei Nässe", "Meine Regenjacke für dich", "Custom-Schuhe für ACID", "Meine Schuhe für Joost Klein"],
    about: {
      title: "Über mich",
      text: "Ich habe Buchan 2020 gegründet, nicht in einem Designstudio, sondern in meinem Schlafzimmer. Ich habe mir alles selbst beigebracht, die ersten Teile von Hand zugeschnitten und meine ersten zehn Hoodies ohne Blaupause verkauft. Daraus ist nicht nur eine Marke geworden, sondern eine Community von Menschen, die etwas erschaffen, die in Bewegung sind und tragen, was sie leben. Die Mission ist dieselbe geblieben: Ideen, die Form annehmen.",
      portraitAlt: "Elijah Buchan zeichnet an seinem Schreibtisch, neben ihm Farbmuster und eine Nähmaschine",
      facts: [
        ["Entworfen in", "Gent, Belgien"],
        ["Bekannt für", "Wasserreaktives Cheetah-Muster"],
        ["Geschützt", "Eingetragenes EU-Design"],
      ],
    },
    collaborations: { title: "Kooperationen", roles: ["Custom-Schuhe", "Capsule-Kollektion · 13 Läden · 2025", "Custom-Schuhe", "Gesponserter Beitrag"] },
    kit: { capsule: "Capsule-Kollektion · 13 Läden" },
    vinted: { title: "Mein Vinted", subtitle: "Secondhand & Samples · 4,8/5", url: "https://www.vinted.de/member/25416729-elbuchan" },
    youtube: { title: "Mein YouTube", subtitle: "Vlogs · @elijahbuchan" },
    brandInstagram: { title: "BUCHAN auf Instagram", subtitle: "678 Tsd. Follower · @buchan" },
    brandTiktok: { title: "BUCHAN auf TikTok", subtitle: "102,7 Tsd. Follower · @buchan" },
    contact: "Geschäftskontakt",
  },
  ar: {
    bio: "أصمّم سترات مطر لا يظهر نقش الفهد عليها إلا تحت المطر.",
    location: "غنت، بلجيكا",
    tagline: "مؤسس BUCHAN · غنت",
    stats: ["161.9 ألف", "2.5 مليون", "780 ألف"],
    statLabels: ["متابع", "إعجاب على TikTok", "متابع لـ BUCHAN"],
    heroAlt: "إيلايجا بوكان بسترة مطر كحلية مبللة على الشاطئ وقت الغروب",
    shop: { title: "تسوّق من BUCHAN", subtitle: "\u200F\u2066buchan.store\u2069 · شحن إلى جميع أنحاء العالم", bar: "تسوّق" },
    club: { title: "خصم 10% على طلبك الأول", subtitle: "انضم مجانًا إلى نادي الأعضاء · رمز الخصم\u00A0WELCOME10" },
    sections: { shop: "المتجر", videos: "فيديوهات", more: "تواصل والمزيد" },
    actions: { shop: "كل المنتجات" },
    products: ["سترة المطر", "سوار", "فليس بوجهين", "قبعة بوجهين"],
    productAlts: [
      "امرأة بسترة المطر العنابية بنقش الفهد، والقلنسوة على رأسها، ويظهر النقش حيث ابتلّت، أمام مبنى حجري",
      "سوار BUCHAN من الفولاذ المقاوم للصدأ: حلقات دائرية تحمل حرف «b» الخاص بالعلامة، وبينها نجوم صغيرة",
      "الفليس ذو الوجهين من BUCHAN بالبني والبيج",
      "القبعة السوداء ذات الوجهين وعليها كلمة «buchan»",
    ],
    shipping: "شحن مجاني للطلبات من \u2066150\u00A0€\u2069 · شحن لكل العالم · المتجر بالإنجليزية",
    clips: {
      titles: ["سترة المطر الوردية تحت المطر", "البافر البني تحت المطر", "فليس بوجهين: وجه مقاوم للماء"],
      alts: [
        "فيديو: الماء على سترة المطر الوردية من BUCHAN يُظهر نقش الفهد عليها",
        "فيديو: الماء على جاكيت البافر البني من BUCHAN يُظهر نقش الفهد عليه",
        "فيديو: امرأة تقلب فليس BUCHAN من وجهه البيج إلى وجهه الأسود المقاوم للماء",
      ],
    },
    rain: {
      title: "تبدو بسيطة. حتى تمطر.",
      description: "أشهر قطعة لدينا: نقش الفهد لا يظهر إلا تحت المطر. مقاومة للماء حتى 7000\u00A0مم.",
      alt: "سترة المطر السوداء من BUCHAN على الحصى، ولقطة قريبة لقطرات المطر وهي تُظهر نقش الفهد",
      product: "سترة المطر السوداء",
    },
    lookbook: "الإطلالات",
    lookbookAlts: [
      "امرأة بسترة المطر البنية ورجل بالوردية بنقش الفهد أمام شلال",
      "امرأتان بسترتي المطر الوردية والعنابية على جرف فوق البحر",
      "شخصان بستر مطر من BUCHAN بجانب سيارة دفع رباعي سوداء أمام قلعة اسكتلندية",
      "شخصان من الخلف بفليس BUCHAN Studios بنقش الفهد ونقش الغزال بجانب مروحية",
      "أصدقاء بهوديز وكنزات من BUCHAN، اثنان منهم يرسمان قلباً بأيديهما عند الماء وقت الغروب",
    ],
    videos: ["أسبوع في الريف الاسكتلندي", "تخيّل أن عمرك 23 عامًا وتملك علامة أزياء وتعقد صفقات في الصين", "أخذت فريقي كله إلى نيويورك", "زيارة مصنّعي في إسطنبول"],
    shortTitles: ["مقاومة للماء؟ اختبرناها", "نقش يظهر عند البلل", "صمّمتُ سترة مطرك القادمة", "أحذية مصمّمة خصيصًا لـ ACID", "صنعت أحذية لـ Joost Klein"],
    about: {
      title: "نبذة عني",
      text: "بدأت Buchan عام 2020، لا في استوديو تصميم بل في غرفة نومي. علّمت نفسي كل شيء، وقصصت قطعي الأولى بيدي، وبعت أول عشر هوديز دون أي خطة مسبقة. ما نشأ من ذلك ليس مجرد علامة تجارية، بل مجتمع من أناس يصنعون ويتحركون ويلبسون ما يشبههم. وما زالت المهمة كما هي: أفكار تتحول إلى شيء ملموس.",
      portraitAlt: "إيلايجا بوكان يرسم على مكتبه، وبجانبه عينات ألوان وماكينة خياطة",
      facts: [
        ["صُمّم في", "غنت، بلجيكا"],
        ["معروف بـ", "نقش الفهد المتفاعل مع الماء"],
        ["محمي", "تصميم مسجّل في الاتحاد الأوروبي"],
      ],
    },
    collaborations: { title: "تعاونات", roles: ["أحذية مخصّصة", "تشكيلة كبسولة · 13 متجرًا · 2025", "أحذية مخصّصة", "منشور مموَّل"] },
    kit: { capsule: "تشكيلة كبسولة · 13 متجرًا" },
    vinted: { title: "متجري على Vinted", subtitle: "مستعمل وعينات · 4.8/5", url: "https://www.vinted.com/member/25416729" },
    youtube: { title: "قناتي على YouTube", subtitle: "فلوغات · @elijahbuchan" },
    brandInstagram: { title: "حساب BUCHAN على Instagram", subtitle: "678 ألف متابع · @buchan" },
    brandTiktok: { title: "حساب BUCHAN على TikTok", subtitle: "102.7 ألف متابع · @buchan" },
    contact: "للتواصل التجاري",
  },
};

/**
 * Four products in the shop's best-selling order (buchan.store sorted by best-selling on 30 Nov 2026:
 * #1, #4, #9 and #19), the best seller of each line that sells at its regular price: the burgundy rain
 * jacket (the black one is the rain card's: its product stands under the card, which shows its price, and
 * it is not a tile as well; `RAIN_JACKET`), the bracelet, the fleece and the beanie. Prices in EUR as the
 * shop charges them for a piece in stock, never a pre-order or sale price. The puffers are left out: both
 * sell under a compare-at price (the croco, #2, €124 for €146; the cheetah, #17, €159 for €187). Photos: a
 * still from the product's own pictures, never the animated GIF the shop shows first; the burgundy jacket
 * has no studio still, so it is the campaign photo with the jacket in front (portrait, cropped around it).
 */
const PRODUCTS = [
  { id: "rain-jacket", price: 139, handle: "water-reactive-cheetah-rain-jacket-burgundy", photo: "RubyRainJacket_IMG_1855.heic?v=1795552795", h: 1500, focal: [0.5, 0.55] },
  { id: "bracelet", price: 34, handle: "buchan-bracelet", photo: "BBACKraceletFINALALLLcopy.jpg?v=1732877608", h: 1200 },
  { id: "fleece", price: 129, handle: "buchan-bram-fleece", photo: "BUCHANFLEECE_BROWN.png?v=1782300881", h: 1200 },
  { id: "beanie", price: 34, handle: "reversible-beanie-black-1", photo: "black1.png?v=1793533883", h: 1200 },
] as const satisfies readonly { id: string; price: number; handle: string; photo: string; h: number; focal?: readonly [number, number] }[];

/**
 * The rain card's jacket, the black one (`/products/cheetah-rain-jacket-water-reactive.js`, read on 1 Dec 2026): €139
 * for every size in stock, the price a visitor pays today (the "Pre-order and save 15%" variants, €119, are not
 * shown). Its product block gives the card its price (ADR 0094, audit item 8: never typed in the card's words), and
 * the renderer draws it in the card, not as a tile.
 */
const RAIN_JACKET = { price: 139, url: `${SHOP}/products/cheetah-rain-jacket-water-reactive` } as const;

/**
 * BUCHAN's own clips from buchan.store (the shop's product videos, read on 1 Dec 2026), served by Linkyo from
 * /media/motion so the page loads nothing from elsewhere: re-encoded without sound, the fleece cut before the shop's
 * English lettering ("Reversible & Waterproof", "Online Now"). Each first frame is its sample picture, and each leads
 * to the product it shows (all three in stock on 1 Dec 2026).
 */
const CLIPS = [
  { key: "buchan-rain", handle: "water-reactive-cheetah-rain-jacket-pink", w: 270, h: 480 },
  { key: "buchan-puffer", handle: "water-reactive-cheetah-puffer-brown", w: 360, h: 640 },
  { key: "buchan-fleece", handle: "reversible-buchan-fleece-brown-black", w: 270, h: 480 },
] as const;

/** Campaign photos from the shop's home and product pages, with their sizes (all portrait). */
const LOOKBOOK = [
  { photo: "IMG_9592.jpg?v=1788934784", w: 3024, h: 4032, tone: "dark" },
  { photo: "Day2_IMG_4491.heic?v=1795536105", w: 3024, h: 3780, tone: "light" },
  { photo: "IceBlueRainJacket_IMG_2129.heic?v=1795553008", w: 2200, h: 2750, tone: "light" },
  { photo: "grer.png?v=1795546547", w: 3024, h: 3780, tone: "light" },
  { photo: "IMG_0595.heic?v=1795560012", w: 2300, h: 2875, tone: "light" },
] as const;

/** His four newest long videos on YouTube, newest first (seconds from the channel). */
const VIDEOS = [
  { id: "Yc-m9HyoNEg", duration: 485, tone: "light" },
  { id: "yYxc-bSt6TA", duration: 626, tone: "dark" },
  { id: "HTmWAZ4sTM4", duration: 694, tone: "dark" },
  { id: "eG30fNHkxYo", duration: 482, tone: "light" },
] as const;

/**
 * YouTube Shorts, the proof of the product first: "Are Buchan Jackets Waterproof?", the print when wet,
 * "I made your next rain jacket", then the custom shoes for ACID and Joost Klein. No view counts (small
 * numbers beside 161.9K followers work against the page), and not the short on how to say the name.
 */
const SHORTS = {
  waterproof: "oJ4p-VoGE_4",
  print: "Zlpa3laGVt0",
  nextJacket: "XHtPviOVGgk",
  acid: "GCsu4zFa_9E",
  joost: "1FZKItC8NYw",
} as const;
const SHORTS_ORDER = [SHORTS.waterproof, SHORTS.print, SHORTS.nextJacket, SHORTS.acid, SHORTS.joost] as const;
const shortUrl = (id: string) => `https://www.youtube.com/shorts/${id}`;

/**
 * Who he worked with, names only (no logos of others), with what it was: Joost Klein and ACID (custom
 * shoes, each linked to his short about it), America Today (a capsule collection in 13 stores, Oct 2025),
 * KBC (a sponsored post, marked #publiciteit on his TikTok, Nov 2026).
 */
const COLLABORATIONS = [
  { name: "Joost Klein", url: shortUrl(SHORTS.joost) },
  { name: "America Today" },
  { name: "ACID", url: shortUrl(SHORTS.acid) },
  { name: "KBC" },
] as const satisfies readonly { name: string; url?: string }[];

function elijahPage(locale: Locale): Page {
  const copy = COPY[locale];
  const blocks: Block[] = [
    {
      id: "socials",
      type: "socials",
      visible: true,
      highlight: false,
      items: [
        { platform: "instagram", url: INSTAGRAM },
        { platform: "tiktok", url: TIKTOK },
        { platform: "youtube", url: YOUTUBE },
      ],
    },
    // Shop is also the compact bar's action once the hero has gone (profile.barAction, ADR 0094 audit item 21), in its
    // own short words there; the bar's button is named by the title.
    { id: "shop", type: "link", visible: true, highlight: true, title: copy.shop.title, subtitle: copy.shop.subtitle, url: `${SHOP}/`, icon: "shop", barLabel: copy.shop.bar },
    // The shop's loyalty programme: free, and its first tier gives 10 % off the first order (WELCOME10).
    // The code is also a chip under the button, to copy in one tap: the page's one lime element (ADR 0094).
    { id: "club", type: "link", visible: true, highlight: false, title: copy.club.title, subtitle: copy.club.subtitle, url: `${SHOP}/pages/loyalty-program`, icon: "gift", code: "WELCOME10" },
    // 01 Shop: the rain card leads, then BUCHAN's clips, then the four products, then what a first order costs, then the
    // way to every product (the section's action, audit item 25: the only link to the shop's whole range besides Shop).
    { id: "store", type: "header", visible: true, highlight: false, title: copy.sections.shop, action: { label: copy.actions.shop, url: `${SHOP}/collections/all` } },
    {
      id: "rain-test",
      type: "card",
      visible: true,
      // Highlighted: the big card with the picture above the words, not a row. The title is the shop's own line.
      highlight: true,
      title: copy.rain.title,
      description: copy.rain.description,
      url: RAIN_JACKET.url,
      // Two pictures side by side (the jacket dry and wet); the card's square shows the top four fifths of both.
      image: { src: shopPhoto("jacket_close.jpg?v=1795525136"), alt: copy.rain.alt, tone: "dark", focal: [0.5, 0.35], w: 1200, h: 1500 },
    },
    // What the card sells: same address, so the card ends in "Shop the Black Rain Jacket · €139" and no tile repeats it.
    {
      id: "product-rain-jacket-black",
      type: "product",
      visible: true,
      highlight: false,
      title: copy.rain.product,
      price: RAIN_JACKET.price,
      currency: "EUR",
      url: RAIN_JACKET.url,
      image: { src: shopPhoto("jacket_close.jpg?v=1795525136"), alt: copy.rain.alt, tone: "dark", focal: [0.5, 0.35], w: 1200, h: 1500 },
    },
    // BUCHAN's own clips under the card (the founder's choice, 1 Dec 2026): the print appearing in water on the pink
    // rain jacket and the brown puffer, and the fleece turned to its waterproof side. They loop silently in place.
    {
      id: "shop-clips",
      type: "shorts",
      visible: true,
      highlight: false,
      items: CLIPS.map((clip, index) => ({
        title: copy.clips.titles[index] ?? clip.key,
        url: `${SHOP}/products/${clip.handle}`,
        poster: { src: `sample:ex-clip-${clip.key}`, alt: copy.clips.alts[index] ?? "", tone: "light" as const, w: clip.w, h: clip.h },
        motion: { src: `sample:motion-${clip.key}` },
      })),
    },
    ...PRODUCTS.map(
      (product, index): Block => ({
        id: `product-${product.id}`,
        type: "product",
        visible: true,
        highlight: false,
        title: copy.products[index] ?? product.id,
        price: product.price,
        currency: "EUR",
        url: `${SHOP}/products/${product.handle}`,
        image: { src: shopPhoto(product.photo), alt: copy.productAlts[index] ?? product.id, tone: "light", ...("focal" in product ? { focal: [...product.focal] } : {}), w: 1200, h: product.h },
      }),
    ),
    { id: "shipping", type: "text", visible: true, highlight: false, text: copy.shipping },
    // 02 Lookbook.
    {
      id: "lookbook",
      type: "gallery",
      visible: true,
      highlight: false,
      title: copy.lookbook,
      images: LOOKBOOK.map((picture, index) => ({
        src: shopPhoto(picture.photo),
        alt: copy.lookbookAlts[index] ?? copy.lookbook,
        tone: picture.tone,
        w: 1200,
        h: Math.round((1200 * picture.h) / picture.w),
      })),
    },
    // 03 Videos: one title over the shorts (untitled, so they stay in this section) and the long videos. No action at
    // the section's end (the founder's choice, 1 Dec 2026): his channel is a link in Contact & more.
    { id: "videos", type: "header", visible: true, highlight: false, title: copy.sections.videos },
    {
      id: "shorts",
      type: "shorts",
      visible: true,
      highlight: false,
      items: SHORTS_ORDER.map((id, index) => ({
        title: copy.shortTitles[index] ?? copy.sections.videos,
        url: shortUrl(id),
        poster: { src: `https://i.ytimg.com/vi/${id}/oar2.jpg`, alt: copy.shortTitles[index] ?? copy.sections.videos, w: 1080, h: 1920 },
      })),
    },
    ...VIDEOS.map(
      (video, index): Block => ({
        id: `video-${video.id}`,
        type: "video",
        visible: true,
        highlight: index === 0,
        title: copy.videos[index] ?? copy.sections.videos,
        provider: "youtube",
        url: `https://www.youtube.com/watch?v=${video.id}`,
        poster: { src: `https://i.ytimg.com/vi/${video.id}/maxresdefault.jpg`, alt: copy.videos[index] ?? copy.sections.videos, tone: video.tone, w: 1280, h: 720 },
        duration: video.duration,
      }),
    ),
    // 04 About: the story in one paragraph (one size), the photo and the facts, then the collaborations.
    {
      id: "story",
      type: "about",
      visible: true,
      highlight: false,
      title: copy.about.title,
      text: copy.about.text,
      // The poster of the founder video on the shop's "Our Story" page.
      portrait: { src: `${CDN}/preview_images/314b29b546544484b444c8f2d3e2ca16.thumbnail.0000000000.jpg`, alt: copy.about.portraitAlt, tone: "dark", focal: [0.57, 0.45], w: 960, h: 720 },
      facts: copy.about.facts.map(([label, value]) => ({ label, value })),
    },
    // A brands block with a title of its own would open a sixth section, so the collaborations keep the
    // About section and their title stands as a line of text over the names (ADR 0094).
    { id: "collaborations-title", type: "text", visible: true, highlight: false, text: copy.collaborations.title },
    {
      id: "collaborations",
      type: "brands",
      visible: true,
      highlight: false,
      columns: 2,
      items: COLLABORATIONS.map((brand, index) => ({ ...brand, role: copy.collaborations.roles[index] ?? copy.collaborations.title })),
    },
    // 05 Contact & more: BUCHAN's own accounts first, then his YouTube channel, the business contact and his Vinted.
    { id: "more", type: "header", visible: true, highlight: false, title: copy.sections.more },
    { id: "brand-instagram", type: "link", visible: true, highlight: false, title: copy.brandInstagram.title, subtitle: copy.brandInstagram.subtitle, url: BRAND_INSTAGRAM },
    { id: "brand-tiktok", type: "link", visible: true, highlight: false, title: copy.brandTiktok.title, subtitle: copy.brandTiktok.subtitle, url: BRAND_TIKTOK },
    { id: "youtube", type: "link", visible: true, highlight: false, title: copy.youtube.title, subtitle: copy.youtube.subtitle, url: YOUTUBE },
    { id: "contact", type: "link", visible: true, highlight: false, title: copy.contact, subtitle: "info@buchan-official.com", url: "mailto:info@buchan-official.com", icon: "mail" },
    { id: "vinted", type: "link", visible: true, highlight: false, title: copy.vinted.title, subtitle: copy.vinted.subtitle, url: copy.vinted.url },
  ];
  return {
    profile: {
      username: "elijahbuchan",
      displayName: "Elijah Buchan",
      bio: copy.bio,
      location: copy.location,
      avatar: { src: `${PORTRAIT}=s900-c-k-c0x00ffffff-no-rj`, alt: "Elijah Buchan", tone: "dark", focal: [0.42, 0.4], w: 900, h: 900 },
      // `top`: the rock along the photo's top edge (measured on 1 Dec 2026), so a phone's top bar runs on from the photo.
      // eslint-disable-next-line linkyo/no-raw-design-values -- data: the colour measured in this photo, not a style
      hero: { src: `${PORTRAIT}=s2048-c-k-c0x00ffffff-no-rj`, alt: copy.heroAlt, tone: "dark", focal: [0.45, 0.4], w: 2048, h: 2048, top: "#21231F" },
      tagline: copy.tagline,
      // Each number's source: the likes on his TikTok, the brand's followers on its Instagram (data only: neither the
      // page nor the media kit draws these links, since a total has no single place to check it).
      stats: [
        { value: copy.stats[0], label: copy.statLabels[0], url: TIKTOK },
        { value: copy.stats[1], label: copy.statLabels[1], url: TIKTOK },
        { value: copy.stats[2], label: copy.statLabels[2], url: BRAND_INSTAGRAM },
      ],
      verified: true,
      locale,
      // The bar offers Shop from the first scroll past the hero to the page's end (audit item 21).
      barAction: "shop",
      // His media kit for brands (ADR 0095), from the facts above only. On for the preview; the handover drops `on`
      // (forClaim), so it is public on his own page only once he has checked it and switches it on.
      mediaKit: {
        on: true,
        reachAsOf: "2026-11-29",
        reach: [
          { id: "tiktok", platform: "tiktok", handle: "@elijah_buchan", url: TIKTOK, metric: "followers", value: 83_117, extra: { metric: "likes", value: 2_500_000 } },
          { id: "instagram", platform: "instagram", handle: "@elijah_buchan", url: INSTAGRAM, metric: "followers", value: 68_000 },
          // His channel exists (@elijahbuchan); its subscriber count was not recorded: his to fill, never derived by subtraction.
          { id: "youtube", platform: "youtube", handle: "@elijahbuchan", url: YOUTUBE, metric: "subscribers" },
          { id: "brand-instagram", platform: "instagram", handle: "@buchan", url: BRAND_INSTAGRAM, group: "BUCHAN", metric: "followers", value: 678_000 },
          { id: "brand-tiktok", platform: "tiktok", handle: "@buchan", url: BRAND_TIKTOK, group: "BUCHAN", metric: "followers", value: 102_700 },
        ],
        collabs: [
          { id: "america-today", brand: "America Today", work: copy.kit.capsule, year: 2025 },
          { id: "kbc", brand: "KBC", work: copy.collaborations.roles[3], year: 2026 },
          // The years of the shoes are not on record: left empty.
          { id: "joost-klein", brand: "Joost Klein", work: copy.collaborations.roles[0], url: shortUrl(SHORTS.joost) },
          { id: "acid", brand: "ACID", work: copy.collaborations.roles[2], url: shortUrl(SHORTS.acid) },
        ],
        // His work, not the two collaboration shorts (they are the proof links of their rows already).
        work: [{ block: "shorts", item: shortUrl(SHORTS.waterproof) }, { block: "shorts", item: shortUrl(SHORTS.print) }, { block: "shorts", item: shortUrl(SHORTS.nextJacket) }, { block: "rain-test" }],
        // Left empty on purpose (his to fill): intro (the bio is shown), topics, languages, audience, services and
        // rates, the e-mail (his link block "contact" gives info@buchan-official.com), representedBy, reply time,
        // availability, testimonials. `headline` stays absent: the cover repeats his page's own three numbers.
      },
    },
    blocks,
  };
}

export const elijahEn: Page = elijahPage("en");
export const elijahDe: Page = elijahPage("de");
export const elijahAr: Page = elijahPage("ar");
