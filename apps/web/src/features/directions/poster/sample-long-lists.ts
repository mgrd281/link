import type { Block, BlockOf, Page } from "@linkyo/blocks";
import { MAX_EVENT_DATES, MAX_GALLERY_IMAGES } from "@linkyo/blocks/rules";

/**
 * The Poster sample with both blocks full (ADR 0096): `/<locale>/directions/poster?page=long-lists`.
 * The sample's tour ("Shows & Tickets") holds 100 dates instead of its six, and a gallery of 50 photos
 * follows it (each block's cap, `MAX_EVENT_DATES` and `MAX_GALLERY_IMAGES`), so the fold of a long date list, the month tabs over ten months and a full gallery can be
 * looked at, measured and tested without an account. The dates start on 2027-01-03, three days apart,
 * with mixed sales states and times; twice a matinee and an evening show share a day and a city (rows
 * are keyed by position, so they never collide). The photos cycle through the sample's pictures, so a
 * browser fetches each file once. No second events block: the page keeps one "Shows & Tickets" region.
 */
export function longListsSample(page: Page, locale: string): Page {
  const words = WORDS[locale === "ar" || locale === "en" ? locale : "de"];
  const blocks = page.blocks.flatMap((block): Block[] => (block.id === "tour" && block.type === "events" ? [{ ...block, items: dates(words) }, gallery(words)] : [block]));
  return { ...page, blocks };
}

interface Words {
  cities: readonly string[];
  venues: readonly string[];
  matinee: string;
  evening: string;
  galleryTitle: string;
  photo: string;
}

const WORDS: Record<"de" | "en" | "ar", Words> = {
  de: {
    cities: ["Berlin", "Hamburg", "München", "Köln", "Leipzig", "Wien", "Zürich", "Dresden", "Frankfurt", "Stuttgart", "Bremen", "Graz"],
    venues: ["Halle am Fluss", "Studio Nord", "Lichthof", "Werk 9", "Kesselhaus", "Alte Feuerwache", "Hafenbühne"],
    matinee: "Matinee",
    evening: "Abendshow",
    galleryTitle: "Fotos von der Tour",
    photo: "Foto",
  },
  en: {
    cities: ["Berlin", "Hamburg", "Munich", "Cologne", "Leipzig", "Vienna", "Zurich", "Dresden", "Frankfurt", "Stuttgart", "Bremen", "Graz"],
    venues: ["Halle am Fluss", "Studio Nord", "Lichthof", "Werk 9", "Kesselhaus", "Alte Feuerwache", "Hafenbühne"],
    matinee: "Matinee",
    evening: "Evening show",
    galleryTitle: "Photos from the tour",
    photo: "Photo",
  },
  ar: {
    cities: ["بيروت", "عمّان", "دبي", "القاهرة", "الدوحة", "الرياض", "تونس", "الدار البيضاء", "مسقط", "الكويت", "المنامة", "جدة"],
    venues: ["مسرح المدينة", "قاعة الصوت", "ساحة الفن", "دار الأوبرا", "المسرح المكشوف", "بيت الموسيقى", "Werk 9"],
    matinee: "عرض نهاري",
    evening: "عرض مسائي",
    galleryTitle: "صور من الجولة",
    photo: "صورة",
  },
};

const FIRST_DAY = Date.UTC(2027, 0, 3);
const DAY = 86_400_000;
const TIMES = ["20:00", "19:30", "21:00", null] as const;
/** The dates that take the day and city of the date before them: a matinee before an evening show. */
const SECOND_SHOWS = new Set([21, 61]);
/** The sample's own pictures, about fourteen files: the gallery repeats them. */
const PHOTOS = [
  "sample:gallery-1",
  "sample:event-berlin",
  "sample:event-hamburg",
  "sample:mix-01",
  "sample:mix-02",
  "sample:mix-03",
  "sample:mix-04",
  "sample:short-1",
  "sample:short-2",
  "sample:short-3",
  "sample:short-4",
  "sample:video-live",
  "sample:mila-wide",
  "sample:gear-headphones",
] as const;

type EventItem = BlockOf<"events">["items"][number];

function dates(words: Words): EventItem[] {
  const items: EventItem[] = [];
  for (let index = 0; index < MAX_EVENT_DATES; index += 1) {
    const before = items[index - 1];
    const second = SECOND_SHOWS.has(index) && before !== undefined;
    const date = second ? before.date : new Date(FIRST_DAY + 3 * index * DAY).toISOString().slice(0, 10);
    const city = second ? before.city : (words.cities[index % words.cities.length] ?? "");
    const time = second ? "20:00" : TIMES[index % TIMES.length];
    const status: EventItem["status"] = index % 11 === 5 ? "soldout" : index % 7 === 3 ? "few" : "onsale";
    const item: EventItem = {
      date,
      city,
      venue: words.venues[index % words.venues.length] ?? "",
      url: `https://tickets.example.com/tour-2027/${String(index + 1)}`,
      status,
      ...(time ? { time } : {}),
      ...(second ? { name: words.evening } : {}),
    };
    // The show before a second show on the same day is its matinee.
    if (second) items[index - 1] = { ...before, name: words.matinee, time: "15:00" };
    items.push(item);
  }
  return items;
}

function gallery(words: Words): BlockOf<"gallery"> {
  return {
    id: "tour-photos",
    type: "gallery",
    visible: true,
    highlight: false,
    title: words.galleryTitle,
    images: Array.from({ length: MAX_GALLERY_IMAGES }, (_, index) => ({ src: PHOTOS[index % PHOTOS.length] ?? "sample:gallery-1", alt: `${words.photo} ${String(index + 1)}` })),
  };
}
