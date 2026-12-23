import type { Block, BlockOf, LinkIcon, Page, Platform, VideoPlayback } from "@linkyo/blocks";
import { MAX_GALLERY_IMAGES } from "@linkyo/blocks/rules";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";

/**
 * Concept pages for well-known people: how their Linkyo page could look, from public, verified facts.
 * Every link goes to their official channels or to reputable sources; videos are official uploads or
 * the rights holder's highlights (they play only after a tap, in YouTube's privacy mode). Photos are
 * free-licensed (Wikimedia Commons, credited on the page) or their own video thumbnail. Labelled as a
 * concept, never listed in the gallery, never indexed.
 *
 * Each page speaks one language: every caption is written per language, and articles appear only on
 * the page in their own language (a German page never lists an Arabic article, and the other way round).
 */
export type StarLocale = "de" | "en" | "ar";
type Text = Record<StarLocale, string>;
/** A text per language, or one string that reads the same everywhere (a name, a song title). */
type Localized = Text | string;

export interface Star {
  slug: string;
  name: Text;
  tagline: Text;
  bio: Text;
  location?: Text | undefined;
  stats: { value: string; label: Text }[];
  socials: { platform: Platform; url: string }[];
  website?: string | undefined;
  videos: { id: string; title: Localized }[];
  /** How the videos play after the tap (default: the whole video on the page). */
  videoPlayback?: VideoPlayback | undefined;
  music?: { title: Localized; kind: "single" | "album" | "ep"; links: { platform: Platform; url: string }[] }[] | undefined;
  /** Prominent buttons above the official website (e.g. "Follow @… on Instagram"). */
  highlights?: { title: Text; url: string; subtitle?: Text | undefined }[] | undefined;
  /**
   * The story the person is known for (e.g. Argentina and the World Cup): a big card, an optional
   * video and smaller story cards. Links may differ per language (an article in that language).
   */
  spotlight?: { heading: Text; featured: Story; video?: { id: string; title: Text } | undefined; stories: Story[] } | undefined;
  /** Clubs, teams or companies: picture, name, years and what happened there. */
  career?: Story[] | undefined;
  /** Titled groups of links with an icon and a second line (companies, projects …). */
  linkGroups?: { heading: Text; items: { title: Text; subtitle: Text; url: string; icon?: LinkIcon | undefined }[] }[] | undefined;
  gallery?: { image: string; alt: Text }[] | undefined;
  works?: { title: Text; year: number; url: string }[] | undefined;
  /** Shown only on the page in the article's own language. */
  articles: { title: string; url: string; source: string; language: StarLocale }[];
  /** A sample media key ("sample:star-…"), the person's own video thumbnail, or NO_IMAGE. */
  photo: string;
  /**
   * Where the photo stays in view when it is cropped (0–1, 0–1): on laptops the hero is lower than it is wide
   * (poster/hero.tsx). Without one a face in the top third is kept.
   */
  focal?: [number, number] | undefined;
  /** "short": the photo fades only in its last band, so the chin of a face that fills the photo stays clear. */
  fade?: "short" | undefined;
  credit?: string | undefined;
  theme: CreatorThemeConfig;
}

/** A picture card: title, one or two lines of description, a link (per language if needed). */
interface Story {
  title: Text;
  description: Text;
  url: Localized;
  image: string;
  alt: Text;
}

const HEADINGS: Record<"videos" | "music" | "career" | "moments" | "works" | "press" | "official", Text> = {
  videos: { de: "Videos", en: "Videos", ar: "فيديوهات" },
  music: { de: "Musik", en: "Music", ar: "موسيقى" },
  career: { de: "Karriere", en: "Career", ar: "المسيرة" },
  moments: { de: "Momente", en: "Moments", ar: "لحظات" },
  works: { de: "Ausgewählte Werke", en: "Selected work", ar: "أعمال مختارة" },
  press: { de: "Presse & Artikel", en: "Press & articles", ar: "صحافة ومقالات" },
  official: { de: "Offizielle Website", en: "Official website", ar: "الموقع الرسمي" },
};

const MAX_VIDEOS = 4;
const MAX_ARTICLES = 4;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const pick = (text: Localized, locale: StarLocale) => (typeof text === "string" ? text : text[locale]);

export function starPage(star: Star, locale: StarLocale): Page {
  let count = 0;
  const base = (type: string) => ({ id: `${type}-${++count}`, visible: true, highlight: false });
  const image = { src: star.photo, alt: star.name[locale], ...(star.focal ? { focal: star.focal } : {}) };
  const thumb = (id: string) => ({ src: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, alt: "" });
  const header = (title: string): BlockOf<"header"> => ({ ...base("header"), type: "header", title });
  const link = (title: string, url: string, extra: Partial<BlockOf<"link">> = {}): BlockOf<"link"> => ({ ...base("link"), type: "link", title: clip(title, 120), url, ...extra });
  const card = (title: string, description: string, url: string, picture: { src: string; alt: string }, highlight = false): BlockOf<"card"> => ({
    ...base("card"),
    highlight,
    type: "card",
    title: clip(title, 120),
    description: clip(description, 240),
    url,
    image: picture,
  });

  const blocks: Block[] = [];
  if (star.socials.length) blocks.push({ ...base("socials"), type: "socials", items: star.socials.slice(0, 12) });
  for (const button of star.highlights ?? []) blocks.push(link(button.title[locale], button.url, { highlight: true, ...(button.subtitle ? { subtitle: button.subtitle[locale] } : {}) }));
  if (star.website) blocks.push(link(HEADINGS.official[locale], star.website, { highlight: !star.highlights?.length, icon: "globe" }));

  for (const release of star.music ?? []) {
    blocks.push({
      ...base("music"),
      type: "music",
      title: clip(pick(release.title, locale), 120),
      artist: clip(star.name[locale], 120),
      kind: release.kind,
      cover: star.videos[0] ? thumb(star.videos[0].id) : image,
      links: release.links.slice(0, 10),
    });
  }

  const story = (item: Story, highlight = false) => card(item.title[locale], item.description[locale], pick(item.url, locale), { src: item.image, alt: item.alt[locale] }, highlight);
  const video = (id: string, title: Localized): BlockOf<"video"> => ({
    ...base("video"),
    type: "video",
    title: clip(pick(title, locale), 120),
    provider: "youtube",
    url: `https://www.youtube.com/watch?v=${id}`,
    poster: thumb(id),
    ...(star.videoPlayback ? { playback: star.videoPlayback } : {}),
  });

  if (star.spotlight) {
    const { heading, featured, video: film, stories } = star.spotlight;
    blocks.push(header(heading[locale]), story(featured, true));
    if (film) blocks.push(video(film.id, film.title));
    for (const item of stories) blocks.push(story(item));
  }

  if (star.videos.length) {
    blocks.push(header(HEADINGS.videos[locale]));
    for (const item of star.videos.slice(0, MAX_VIDEOS)) blocks.push(video(item.id, item.title));
  }

  if (star.career?.length) {
    blocks.push(header(HEADINGS.career[locale]));
    for (const step of star.career) blocks.push(story(step));
  }

  for (const group of star.linkGroups ?? []) {
    blocks.push(header(group.heading[locale]));
    for (const item of group.items) blocks.push(link(item.title[locale], item.url, { subtitle: item.subtitle[locale], ...(item.icon ? { icon: item.icon } : {}) }));
  }

  if (star.gallery?.length) {
    blocks.push({ ...base("gallery"), type: "gallery", title: HEADINGS.moments[locale], images: star.gallery.slice(0, MAX_GALLERY_IMAGES).map((photo) => ({ src: photo.image, alt: photo.alt[locale] })) });
  }

  if (star.works?.length) {
    blocks.push(header(HEADINGS.works[locale]));
    for (const work of star.works.slice(0, 4)) blocks.push(link(`${work.title[locale]} (${work.year})`, work.url, { icon: "play" }));
  }

  // Only articles in the page's language: the address under each title already names the source.
  // The official website already has its own button; it is not repeated as an article.
  const same = (a: string, b: string | undefined) => a.replace(/\/$/, "") === b?.replace(/\/$/, "");
  const articles = star.articles.filter((article) => article.language === locale && !same(article.url, star.website)).slice(0, MAX_ARTICLES);
  if (articles.length) {
    blocks.push(header(HEADINGS.press[locale]));
    for (const article of articles) blocks.push(link(article.title, article.url, { icon: "newspaper" }));
  }

  return {
    profile: {
      username: star.slug,
      displayName: clip(star.name[locale], 60),
      tagline: clip(star.tagline[locale], 80),
      bio: clip(star.bio[locale], 160),
      ...(star.location ? { location: clip(star.location[locale], 60) } : {}),
      avatar: image,
      hero: { ...image, ...(star.fade ? { fade: star.fade } : {}) },
      ...(star.stats.length ? { stats: star.stats.slice(0, 3).map((stat) => ({ value: clip(stat.value, 12), label: clip(stat.label[locale], 24) })) } : {}),
      verified: false,
      locale,
    },
    blocks,
  };
}
