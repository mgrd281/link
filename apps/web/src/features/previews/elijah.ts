import type { Block, Page } from "@linkyo/blocks";

/**
 * Private preview prepared for Elijah Buchan (founder and creative director of the clothing brand
 * BUCHAN, Ghent) to look at before he decides on a Linkyo page. It takes the place of his Linktree
 * (linktr.ee/elijahbuchan: Shop Buchan, his YouTube, his Vinted, and Instagram, TikTok and YouTube).
 *
 * Every fact comes from his own public channels, read on 29 Nov 2026:
 * - TikTok @elijah_buchan: 83,117 followers, 2.5M likes;
 * - Instagram @elijah_buchan: 68K followers; the brand's @buchan: 678K followers; the brand's TikTok
 *   @buchan: 102.7K followers;
 * - YouTube @elijahbuchan (channel UCnaoQIlhW3dd4JwL8ktNH_g): every video ID checked with oEmbed
 *   (author "Elijah Buchan"), titles from oEmbed, views from the channel's feed or, rounded as YouTube
 *   shows them, from its tabs;
 * - buchan.store: the shop's best-selling order, prices in EUR, its policies (free shipping from €150,
 *   14-day returns), "Our Story" (his own words, and the poster of its founder video), the business
 *   e-mail from his newest video descriptions;
 * - Vinted member 25416729 (elbuchan, Gent): second-hand clothing and BUCHAN samples, 4.8 of 5 stars
 *   from 1,107 reviews.
 *
 * Pictures are his own and his brand's, never copied: the channel avatar and video thumbnails
 * (yt3.googleusercontent.com, i.ytimg.com) and the shop's product and campaign photos (his shop's
 * folder on cdn.shopify.com), all re-served by our image optimizer (remote-images.ts), so a visitor's
 * browser only talks to Linkyo. Left out on purpose: temporary campaigns (the Black Friday sale and
 * the Porsche giveaway, both ending 30 Nov 2026), unverified figures (revenue, customer counts, the
 * "8-figure" in one video title), his podcast (quiet since March 2024) and news that may be out of date
 * (the stores in Ghent and Brussels). The verified look is an example, said so on the page. Not listed
 * anywhere, not indexed, removed on request.
 */

type Locale = "de" | "en";

const SHOP = "https://buchan.store";
const CDN = "https://cdn.shopify.com/s/files/1/0625/3235/4307/files";
/** The shop's photos at the width a page needs (the originals are up to 5,000 px, PNG or HEIC). */
const shopPhoto = (file: string) => `${CDN}/${file}${file.includes("?") ? "&" : "?"}width=1200`;

const TIKTOK = "https://www.tiktok.com/@elijah_buchan";
const INSTAGRAM = "https://www.instagram.com/elijah_buchan/";
const YOUTUBE = "https://www.youtube.com/@elijahbuchan";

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
  shop: { title: string; subtitle: string };
  bestsellers: string;
  products: [string, string, string, string];
  productAlts: [string, string, string, string];
  rain: { title: string; description: string; alt: string };
  lookbook: string;
  lookbookAlts: [string, string, string, string, string];
  behind: string;
  videos: [string, string, string, string];
  shorts: string;
  shortTitles: [string, string, string, string, string, string];
  story: { title: string; text: string; portraitAlt: string; facts: [string, string][] };
  more: string;
  vinted: { title: string; subtitle: string; url: string };
  brandInstagram: { title: string; subtitle: string };
  brandTiktok: { title: string; subtitle: string };
  contact: string;
}

const COPY: Record<Locale, Copy> = {
  en: {
    bio: "Building BUCHAN in Ghent since 2020.",
    location: "Ghent, Belgium",
    tagline: "Founder & creative director of BUCHAN",
    stats: ["83.1K", "68K", "2.5M"],
    statLabels: ["TikTok", "Instagram", "TikTok likes"],
    heroAlt: "Elijah Buchan in a wet navy rain jacket on a beach at golden hour",
    shop: { title: "Shop BUCHAN", subtitle: "Water-reactive rain jackets & more" },
    bestsellers: "Bestsellers",
    products: ["Rain Jacket", "Reversible Fleece", "Cheetah Puffer", "Beanie"],
    productAlts: [
      "The black Water Reactive Cheetah Rain Jacket, its print showing",
      "The Reversible Buchan Fleece in brown and beige",
      "The Water Reactive Cheetah Puffer in brown",
      "The black Reversible Beanie with the “buchan” lettering",
    ],
    rain: {
      title: "It looks plain. Until it rains.",
      description: "Our best-known piece: waterproof to 7,000 mm, and the cheetah print only shows in the rain.",
      alt: "The black BUCHAN rain jacket on gravel, and a close-up of raindrops bringing out its cheetah print",
    },
    lookbook: "Lookbook",
    lookbookAlts: [
      "A woman in the brown and a man in the pink cheetah rain jacket in front of a waterfall",
      "Two women in the pink and the burgundy rain jacket on a cliff above the sea",
      "Two people in BUCHAN rain jackets beside a black off-roader in front of a Scottish castle",
      "Two people from behind in the BUCHAN Studios fleeces, cheetah and fawn print, beside a helicopter",
      "Friends in BUCHAN hoodies and knits, two of them making a heart with their hands, by the water at sunset",
    ],
    behind: "Behind the scenes",
    videos: ["A week in the Scottish countryside", "pov: you're a 23-year-old brand owner doing business in China", "I flew my entire team out to New York", "Visiting my manufacturer in Istanbul"],
    shorts: "Shorts",
    shortTitles: ["Custom shoes for ACID", "I made shoes for Joost Klein", "I made your next rain jacket", "Are Buchan jackets waterproof?", "Water-reactive print when wet", "How do people pronounce our brand name?"],
    story: {
      title: "My story",
      text: "I started Buchan in 2020, not in a design studio but in my bedroom. I taught myself everything, cut my first pieces by hand, and sold my first 10 hoodies without a playbook.\n\nWhat grew from that isn't just a brand. It's a community of people who create, who move, who wear what they live. The mission is still the same: ideas turned into physical form.",
      portraitAlt: "Elijah Buchan sketching at his desk, colour swatches and a sewing machine beside him",
      facts: [
        ["Designed in", "Ghent, Belgium"],
        ["Known for", "Water-reactive cheetah print"],
        ["Ships", "Worldwide · 14-day returns"],
        ["Free shipping", "From €150"],
      ],
    },
    more: "More",
    vinted: { title: "My Vinted", subtitle: "Second-hand & samples · 4.8/5", url: "https://www.vinted.com/member/25416729" },
    brandInstagram: { title: "BUCHAN on Instagram", subtitle: "678K followers · @buchan" },
    brandTiktok: { title: "BUCHAN on TikTok", subtitle: "102.7K followers · @buchan" },
    contact: "Business contact",
  },
  de: {
    bio: "Ich baue BUCHAN seit 2020 in Gent auf.",
    location: "Gent, Belgien",
    tagline: "Gründer & Creative Director von BUCHAN",
    stats: ["83,1 Tsd.", "68 Tsd.", "2,5 Mio."],
    statLabels: ["TikTok", "Instagram", "TikTok-Likes"],
    heroAlt: "Elijah Buchan in einer nassen dunkelblauen Regenjacke am Strand im Abendlicht",
    shop: { title: "Zum BUCHAN-Shop", subtitle: "Wasserreaktive Regenjacken & mehr" },
    bestsellers: "Bestseller",
    products: ["Regenjacke", "Wende-Fleece", "Cheetah-Puffer", "Wende-Beanie"],
    productAlts: [
      "Die schwarze wasserreaktive Cheetah-Regenjacke mit sichtbarem Muster",
      "Das wendbare BUCHAN-Fleece in Braun und Beige",
      "Die wasserreaktive Cheetah-Pufferjacke in Braun",
      "Die schwarze Wende-Beanie mit dem Schriftzug „buchan“",
    ],
    rain: {
      title: "Sieht schlicht aus. Bis es regnet.",
      description: "Unser bekanntestes Stück: wasserdicht bis 7.000 mm, und das Cheetah-Muster zeigt sich erst im Regen.",
      alt: "Die schwarze BUCHAN-Regenjacke auf Kies und eine Nahaufnahme, in der Regentropfen das Cheetah-Muster sichtbar machen",
    },
    lookbook: "Lookbook",
    lookbookAlts: [
      "Eine Frau in der braunen und ein Mann in der rosa Cheetah-Regenjacke vor einem Wasserfall",
      "Zwei Frauen in der rosa und der weinroten Regenjacke auf einer Klippe über dem Meer",
      "Zwei Menschen in BUCHAN-Regenjacken neben einem schwarzen Geländewagen vor einem schottischen Schloss",
      "Zwei Menschen von hinten in den BUCHAN-Studios-Fleeces mit Cheetah- und Rehkitz-Muster neben einem Hubschrauber",
      "Eine Gruppe in BUCHAN-Hoodies und -Strick, zwei formen mit den Händen ein Herz, bei Sonnenuntergang am Wasser",
    ],
    behind: "Hinter den Kulissen",
    videos: ["Eine Woche auf dem Land in Schottland", "POV: Du bist 23, hast eine Marke und machst Geschäfte in China", "Ich habe mein ganzes Team nach New York fliegen lassen", "Besuch bei meinem Hersteller in Istanbul"],
    shorts: "Shorts",
    shortTitles: ["Custom-Schuhe für ACID", "Schuhe für Joost Klein gemacht", "Deine nächste Regenjacke", "Sind Buchan-Jacken wasserdicht?", "Wasserreaktives Muster bei Nässe", "Wie spricht man Buchan aus?"],
    story: {
      title: "Meine Geschichte",
      text: "Ich habe Buchan 2020 gegründet, nicht in einem Designstudio, sondern in meinem Schlafzimmer. Ich habe mir alles selbst beigebracht, die ersten Teile von Hand zugeschnitten und meine ersten zehn Hoodies ohne Anleitung verkauft.\n\nDaraus ist nicht nur eine Marke geworden, sondern eine Community von Menschen, die etwas erschaffen, die in Bewegung sind und tragen, was sie leben. Die Mission ist dieselbe geblieben: Ideen, die Form annehmen.",
      portraitAlt: "Elijah Buchan zeichnet an seinem Schreibtisch, neben ihm Farbmuster und eine Nähmaschine",
      facts: [
        ["Entworfen in", "Gent, Belgien"],
        ["Bekannt für", "Wasserreaktives Cheetah-Muster"],
        ["Versand", "Weltweit · 14 Tage Rückgabe"],
        ["Gratis-Versand", "Ab 150 €"],
      ],
    },
    more: "Mehr",
    vinted: { title: "Mein Vinted", subtitle: "Secondhand & Samples · 4,8/5", url: "https://www.vinted.de/member/25416729-elbuchan" },
    brandInstagram: { title: "BUCHAN auf Instagram", subtitle: "678 Tsd. Follower · @buchan" },
    brandTiktok: { title: "BUCHAN auf TikTok", subtitle: "102,7 Tsd. Follower · @buchan" },
    contact: "Geschäftskontakt",
  },
};

/**
 * The best seller of each of the shop's top four product lines (buchan.store sorted by best-selling:
 * #1, #5, #13 and #14; the others in between are colours of the rain jacket): price in EUR, page,
 * clean studio shot (never the animated GIF the shop shows first).
 */
const PRODUCTS = [
  { id: "rain-jacket", price: 139, handle: "cheetah-rain-jacket-water-reactive", photo: "withcheetahcopy.jpg?v=1781611701" },
  { id: "fleece", price: 129, handle: "buchan-bram-fleece", photo: "BUCHANFLEECE_BROWN.png?v=1782300881" },
  { id: "puffer", price: 159, handle: "water-reactive-cheetah-puffer-brown", photo: "97E9FC04-F098-4650-9479-10E3B1328DC2.png?v=1792053712" },
  { id: "beanie", price: 34, handle: "reversible-beanie-black-1", photo: "black1.png?v=1793533883" },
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

/** YouTube Shorts: views as the channel shows them on 29 Nov 2026 (exact from its feed where it has them). */
const SHORTS = [
  { id: "GCsu4zFa_9E", views: 80000 },
  { id: "1FZKItC8NYw", views: 52000 },
  { id: "XHtPviOVGgk", views: 3626 },
  { id: "oJ4p-VoGE_4", views: 15000 },
  { id: "Zlpa3laGVt0", views: 8200 },
  { id: "9Wc_sAeXkAE", views: 4400 },
] as const;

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
    { id: "shop", type: "link", visible: true, highlight: true, title: copy.shop.title, subtitle: copy.shop.subtitle, url: `${SHOP}/`, icon: "shop" },
    { id: "bestsellers", type: "header", visible: true, highlight: false, title: copy.bestsellers },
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
        image: { src: shopPhoto(product.photo), alt: copy.productAlts[index] ?? product.id, tone: "light", w: 1200, h: 1200 },
      }),
    ),
    {
      id: "rain-test",
      type: "card",
      visible: true,
      // Highlighted: the big card with the picture above the words, not a row. The title is the shop's own line.
      highlight: true,
      title: copy.rain.title,
      description: copy.rain.description,
      url: `${SHOP}/products/cheetah-rain-jacket-water-reactive`,
      // Two pictures side by side (the jacket dry and wet); the strip at a third of the height shows both.
      image: { src: shopPhoto("jacket_close.jpg?v=1795525136"), alt: copy.rain.alt, tone: "dark", focal: [0.5, 0.35], w: 1200, h: 1500 },
    },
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
    { id: "behind", type: "header", visible: true, highlight: false, title: copy.behind },
    ...VIDEOS.map(
      (video, index): Block => ({
        id: `video-${video.id}`,
        type: "video",
        visible: true,
        highlight: index === 0,
        title: copy.videos[index] ?? copy.behind,
        provider: "youtube",
        url: `https://www.youtube.com/watch?v=${video.id}`,
        poster: { src: `https://i.ytimg.com/vi/${video.id}/maxresdefault.jpg`, alt: copy.videos[index] ?? copy.behind, tone: video.tone, w: 1280, h: 720 },
        duration: video.duration,
      }),
    ),
    {
      id: "shorts",
      type: "shorts",
      visible: true,
      highlight: false,
      title: copy.shorts,
      items: SHORTS.map((short, index) => ({
        title: copy.shortTitles[index] ?? copy.shorts,
        url: `https://www.youtube.com/shorts/${short.id}`,
        poster: { src: `https://i.ytimg.com/vi/${short.id}/oar2.jpg`, alt: copy.shortTitles[index] ?? copy.shorts, w: 1080, h: 1920 },
        views: short.views,
      })),
    },
    {
      id: "story",
      type: "about",
      visible: true,
      highlight: false,
      title: copy.story.title,
      text: copy.story.text,
      // The poster of the founder video on the shop's "Our Story" page.
      portrait: { src: `${CDN}/preview_images/314b29b546544484b444c8f2d3e2ca16.thumbnail.0000000000.jpg`, alt: copy.story.portraitAlt, tone: "dark", focal: [0.57, 0.45], w: 960, h: 720 },
      facts: copy.story.facts.map(([label, value]) => ({ label, value })),
    },
    { id: "more", type: "header", visible: true, highlight: false, title: copy.more },
    { id: "vinted", type: "link", visible: true, highlight: false, title: copy.vinted.title, subtitle: copy.vinted.subtitle, url: copy.vinted.url, icon: "tag" },
    { id: "brand-instagram", type: "link", visible: true, highlight: false, title: copy.brandInstagram.title, subtitle: copy.brandInstagram.subtitle, url: "https://www.instagram.com/buchan/" },
    { id: "brand-tiktok", type: "link", visible: true, highlight: false, title: copy.brandTiktok.title, subtitle: copy.brandTiktok.subtitle, url: "https://www.tiktok.com/@buchan" },
    { id: "contact", type: "link", visible: true, highlight: false, title: copy.contact, subtitle: "info@buchan-official.com", url: "mailto:info@buchan-official.com", icon: "mail" },
  ];
  return {
    profile: {
      username: "elijahbuchan",
      displayName: "Elijah Buchan",
      bio: copy.bio,
      location: copy.location,
      avatar: { src: `${PORTRAIT}=s900-c-k-c0x00ffffff-no-rj`, alt: "Elijah Buchan", tone: "dark", focal: [0.42, 0.4], w: 900, h: 900 },
      hero: { src: `${PORTRAIT}=s2048-c-k-c0x00ffffff-no-rj`, alt: copy.heroAlt, tone: "dark", focal: [0.45, 0.4], w: 2048, h: 2048 },
      tagline: copy.tagline,
      stats: [
        { value: copy.stats[0], label: copy.statLabels[0], url: TIKTOK },
        { value: copy.stats[1], label: copy.statLabels[1], url: INSTAGRAM },
        { value: copy.stats[2], label: copy.statLabels[2], url: TIKTOK },
      ],
      verified: true,
      locale,
    },
    blocks,
  };
}

export const elijahEn: Page = elijahPage("en");
export const elijahDe: Page = elijahPage("de");
