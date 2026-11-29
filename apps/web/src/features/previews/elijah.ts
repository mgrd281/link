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
 * - YouTube @elijahbuchan (channel UCnaoQIlhW3dd4JwL8ktNH_g): 10.7K subscribers, every video ID checked
 *   with oEmbed (author "Elijah Buchan"); the "Behind Buchan" series; views from the channel's feed or
 *   its tabs (shorts rounded as YouTube shows them);
 * - buchan.store: the shop's best-selling order, prices in EUR, "Our Story" (his own words), the
 *   business e-mail from his newest video descriptions;
 * - Vinted member 25416729 (elbuchan, Gent): 4.8 stars from 1,107 reviews;
 * - the Buchan Podcast on Spotify (20 episodes, in Dutch).
 *
 * Pictures are his own and his brand's, never copied: the channel avatar and video thumbnails
 * (yt3.googleusercontent.com, i.ytimg.com) and the shop's product and campaign photos
 * (cdn.shopify.com), all re-served by our image optimizer (PROXIED_IMAGE_HOSTS), so a visitor's
 * browser only talks to Linkyo. Temporary campaigns (the Black Friday sale and the Porsche giveaway,
 * both ending 30 Nov 2026) and unverified figures (revenue, customer counts) are left out on purpose.
 * The verified look is an example, said so on the page. Not listed anywhere, not indexed, removed on
 * request.
 */

type Locale = "de" | "en";

const SHOP = "https://buchan.store";
const CDN = "https://cdn.shopify.com/s/files/1/0625/3235/4307/files";
/** The shop's photos at the width a page needs (the originals are up to 5,000 px). */
const shopPhoto = (file: string) => `${CDN}/${file}${file.includes("?") ? "&" : "?"}width=1600`;

const TIKTOK = "https://www.tiktok.com/@elijah_buchan";
const INSTAGRAM = "https://www.instagram.com/elijah_buchan/";
const YOUTUBE = "https://www.youtube.com/@elijahbuchan";

const AVATAR = "https://yt3.googleusercontent.com/HJXVKtkJym-DWiy3sO4h1iZC1KxSVDTa7wt7FR5Cs60iSsJ8pc9Z8mrkkSdOfwM4OU2jwnpJi5I=s900-c-k-c0x00ffffff-no-rj";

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
  lookbook: string;
  lookbookAlts: [string, string, string, string, string, string];
  behind: string;
  videos: [string, string, string, string];
  shorts: string;
  shortTitles: [string, string, string, string, string, string, string];
  story: { title: string; text: string; facts: [string, string][] };
  more: string;
  vinted: { title: string; subtitle: string; url: string };
  podcast: { title: string; subtitle: string };
  brandInstagram: { title: string; subtitle: string };
  brandTiktok: { title: string; subtitle: string };
  business: string;
  contact: { title: string; subtitle: string };
}

const COPY: Record<Locale, Copy> = {
  en: {
    bio: "Ghent 🇧🇪 Building BUCHAN since 2020 and taking you behind the scenes: the designs, the trips, the team.",
    location: "Ghent, Belgium",
    tagline: "Founder & creative director of BUCHAN",
    stats: ["83.1K", "68K", "2.5M"],
    statLabels: ["TikTok followers", "Instagram followers", "Likes on TikTok"],
    heroAlt: "Elijah Buchan in a BUCHAN rain jacket in front of a Scottish castle and a road sign that reads Buchan",
    shop: { title: "Shop BUCHAN", subtitle: "Water-reactive rain jackets & more" },
    bestsellers: "Bestsellers",
    products: ["Cheetah Rain Jacket", "Reversible Fleece", "Cheetah Puffer", "Reversible Beanie"],
    productAlts: ["The black Water Reactive Cheetah Rain Jacket, its print showing", "The Reversible Buchan Fleece in brown and beige", "The Water Reactive Cheetah Puffer in brown", "The black Reversible Beanie with the buchan lettering"],
    lookbook: "Lookbook",
    lookbookAlts: [
      "A woman in the brown and a man in the pink cheetah rain jacket in front of a waterfall",
      "Two women in the pink and the burgundy rain jacket on a cliff above the sea",
      "Two people in BUCHAN rain jackets beside a black off-roader in front of a Scottish castle",
      "Two men in the water-reactive cheetah rain set with two dogs on the shore of a loch",
      "Two people from behind in the BUCHAN Studios fleeces, cheetah and fawn print, beside a helicopter",
      "Friends in BUCHAN knits and hoodies making a heart with their hands by a lake at sunset",
    ],
    behind: "Behind Buchan",
    videos: ["A week in the Scottish countryside as an 8-figure founder", "pov: you're a 23-year-old brand owner doing business in China", "Visiting my manufacturer in Istanbul", "I flew my entire team out to New York"],
    shorts: "Shorts",
    shortTitles: [
      "The rain jacket whose cheetah print appears when it gets wet",
      "Surprising ACID with custom shoes",
      "I made shoes for Joost Klein",
      "Are BUCHAN jackets waterproof?",
      "When it rains: the print comes through",
      "I'm opening a store in Brussels!",
      "I built my own store at 21",
    ],
    story: {
      title: "My story",
      text: "I started BUCHAN in 2020 not in a design studio, but in my bedroom. I taught myself everything, cut my first pieces by hand, and sold my first 10 hoodies without a playbook.\n\nWhat grew from that isn't just a brand. It's a community of people who create, who move, who wear what they live. The mission is still the same: ideas turned into physical form.",
      facts: [
        ["Based in", "Ghent, Belgium"],
        ["BUCHAN since", "2020"],
        ["Known for", "Water-reactive cheetah print"],
        ["Ships", "Worldwide"],
      ],
    },
    more: "More from me",
    vinted: { title: "My Vinted", subtitle: "BUCHAN samples · 4.8 ★ (1,107)", url: "https://www.vinted.com/member/25416729" },
    podcast: { title: "Buchan Podcast", subtitle: "20 episodes · in Dutch" },
    brandInstagram: { title: "BUCHAN on Instagram", subtitle: "678K followers · @buchan" },
    brandTiktok: { title: "BUCHAN on TikTok", subtitle: "102.7K followers · @buchan" },
    business: "Business",
    contact: { title: "Business & collabs", subtitle: "info@buchan-official.com" },
  },
  de: {
    bio: "Gent 🇧🇪 Ich baue BUCHAN seit 2020 auf und nehme euch mit hinter die Kulissen: Designs, Reisen, das Team.",
    location: "Gent, Belgien",
    tagline: "Gründer & Creative Director von BUCHAN",
    stats: ["83.100", "68.000", "2,5 Mio."],
    statLabels: ["TikTok-Follower", "Instagram-Follower", "Likes auf TikTok"],
    heroAlt: "Elijah Buchan in einer BUCHAN-Regenjacke vor einem schottischen Schloss und einem Ortsschild mit der Aufschrift Buchan",
    shop: { title: "Zum BUCHAN Shop", subtitle: "Wasserreaktive Regenjacken & mehr" },
    bestsellers: "Bestseller",
    products: ["Cheetah-Regenjacke", "Wende-Fleece", "Cheetah-Pufferjacke", "Wende-Beanie"],
    productAlts: ["Die schwarze wasserreaktive Cheetah-Regenjacke mit sichtbarem Muster", "Das Buchan Wende-Fleece in Braun und Beige", "Die wasserreaktive Cheetah-Pufferjacke in Braun", "Die schwarze Wende-Beanie mit dem Schriftzug buchan"],
    lookbook: "Lookbook",
    lookbookAlts: [
      "Eine Frau in der braunen und ein Mann in der rosa Cheetah-Regenjacke vor einem Wasserfall",
      "Zwei Frauen in der rosa und der weinroten Regenjacke auf einer Klippe über dem Meer",
      "Zwei Menschen in BUCHAN-Regenjacken neben einem schwarzen Geländewagen vor einem schottischen Schloss",
      "Zwei Männer im wasserreaktiven Cheetah-Regenset mit zwei Hunden am Ufer eines Sees",
      "Zwei Menschen von hinten in den BUCHAN-Studios-Fleeces mit Cheetah- und Rehkitz-Muster neben einem Hubschrauber",
      "Freunde in BUCHAN-Strick und -Hoodies formen bei Sonnenuntergang am See mit den Händen ein Herz",
    ],
    behind: "Behind Buchan",
    videos: ["Eine Woche auf dem schottischen Land als Gründer einer achtstelligen Marke", "POV: Du bist 23, hast eine Marke und machst Geschäfte in China", "Besuch bei meinem Hersteller in Istanbul", "Ich habe mein ganzes Team nach New York geflogen"],
    shorts: "Shorts",
    shortTitles: [
      "Die Regenjacke, deren Cheetah-Muster erst bei Nässe erscheint",
      "Überraschung für ACID mit Custom-Schuhen",
      "Ich habe Schuhe für Joost Klein gemacht",
      "Sind BUCHAN-Jacken wasserdicht?",
      "Wenn es regnet, kommt das Muster",
      "Ich eröffne einen Store in Brüssel!",
      "Mein eigener Store mit 21",
    ],
    story: {
      title: "Meine Geschichte",
      text: "Ich habe BUCHAN 2020 gegründet, nicht in einem Designstudio, sondern in meinem Zimmer. Ich habe mir alles selbst beigebracht, die ersten Teile von Hand zugeschnitten und meine ersten 10 Hoodies ohne Plan verkauft.\n\nDaraus ist nicht nur eine Marke geworden, sondern eine Community von Menschen, die etwas erschaffen, die in Bewegung sind und tragen, was sie leben. Die Mission ist dieselbe geblieben: Ideen, die Form annehmen.",
      facts: [
        ["Zu Hause in", "Gent, Belgien"],
        ["BUCHAN seit", "2020"],
        ["Bekannt für", "Wasserreaktives Cheetah-Muster"],
        ["Versand", "Weltweit"],
      ],
    },
    more: "Mehr von mir",
    vinted: { title: "Mein Vinted", subtitle: "BUCHAN-Samples · 4,8 ★ (1.107)", url: "https://www.vinted.de/member/25416729-elbuchan" },
    podcast: { title: "Buchan Podcast", subtitle: "20 Folgen · auf Niederländisch" },
    brandInstagram: { title: "BUCHAN auf Instagram", subtitle: "678.000 Follower · @buchan" },
    brandTiktok: { title: "BUCHAN auf TikTok", subtitle: "102.700 Follower · @buchan" },
    business: "Business",
    contact: { title: "Business & Kooperationen", subtitle: "info@buchan-official.com" },
  },
};

/** The shop's four best sellers (buchan.store, sorted by best-selling): price in EUR, page, clean studio shot. */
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
  { photo: "Rain_Pants_Day3_IMG_7629.jpg?v=1795552604", w: 2200, h: 2750, tone: "light" },
  { photo: "grer.png?v=1795546547", w: 3024, h: 3780, tone: "light" },
  { photo: "IMG_0595.heic?v=1795560012", w: 2300, h: 2875, tone: "light" },
] as const;

/** "Behind Buchan", his vlog series on YouTube: the four newest episodes (seconds from the channel). */
const VIDEOS = [
  { id: "Yc-m9HyoNEg", duration: 485, tone: "light" },
  { id: "yYxc-bSt6TA", duration: 626, tone: "dark" },
  { id: "eG30fNHkxYo", duration: 482, tone: "light" },
  { id: "HTmWAZ4sTM4", duration: 694, tone: "dark" },
] as const;

/** YouTube Shorts: views as the channel shows them on 29 Nov 2026 (exact from its feed where it has them). */
const SHORTS = [
  { id: "4hhafoqNFgc", views: 19285 },
  { id: "GCsu4zFa_9E", views: 80000 },
  { id: "1FZKItC8NYw", views: 52000 },
  { id: "oJ4p-VoGE_4", views: 15000 },
  { id: "Zlpa3laGVt0", views: 8196 },
  { id: "7xBkllxRhyI", views: 1900 },
  { id: "NWaS8UqlLCs", views: 2000 },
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
        image: { src: shopPhoto(product.photo), alt: copy.productAlts[index] ?? product.id, tone: "light", w: 1600, h: 1600 },
      }),
    ),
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
        w: 1600,
        h: Math.round((1600 * picture.h) / picture.w),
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
      facts: copy.story.facts.map(([label, value]) => ({ label, value })),
    },
    { id: "more", type: "header", visible: true, highlight: false, title: copy.more },
    { id: "vinted", type: "link", visible: true, highlight: false, title: copy.vinted.title, subtitle: copy.vinted.subtitle, url: copy.vinted.url, icon: "tag" },
    { id: "podcast", type: "link", visible: true, highlight: false, title: copy.podcast.title, subtitle: copy.podcast.subtitle, url: "https://open.spotify.com/show/6F4GxX5UfMGPErvPsdSM5Y", icon: "mic" },
    { id: "brand-instagram", type: "link", visible: true, highlight: false, title: copy.brandInstagram.title, subtitle: copy.brandInstagram.subtitle, url: "https://www.instagram.com/buchan/" },
    { id: "brand-tiktok", type: "link", visible: true, highlight: false, title: copy.brandTiktok.title, subtitle: copy.brandTiktok.subtitle, url: "https://www.tiktok.com/@buchan" },
    { id: "business", type: "header", visible: true, highlight: false, title: copy.business },
    { id: "contact", type: "link", visible: true, highlight: false, title: copy.contact.title, subtitle: copy.contact.subtitle, url: "mailto:info@buchan-official.com", icon: "mail" },
  ];
  return {
    profile: {
      username: "elijahbuchan",
      displayName: "Elijah Buchan",
      bio: copy.bio,
      location: copy.location,
      avatar: { src: AVATAR, alt: "Elijah Buchan", tone: "dark", focal: [0.42, 0.42], w: 900, h: 900 },
      hero: { src: "https://i.ytimg.com/vi/Yc-m9HyoNEg/maxresdefault.jpg", alt: copy.heroAlt, tone: "light", focal: [0.62, 0.42], w: 1280, h: 720 },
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
