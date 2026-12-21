/**
 * About 80 common time zones with their city in German, English and Arabic and their country (ADR 0110 §6). Intl has
 * no display names for zones, only for their rules ("Mitteleuropäische Zeit"), so a person looks for "Dubai" or "دبي"
 * here. The zone Combobox lists `zoneOptions` and searches them with the command palette's `filterCommands` (city in
 * all three languages, country in all three, the long name and the id, with Arabic folding); other zones are found by
 * id. The country also decides whether Zeiten offers the German states' holidays and which week a new account starts
 * with (week.ts).
 *
 * Ids are IANA primary names (zones.ts); scripts/check-zone-parity.mjs reads the ids from the rows below (one zone per
 * line) and compares Node's offsets with Postgres's for each.
 */
import { offsetMinutes } from "@/lib/time/zoned-core";

import { formatOffset, zoneLongName } from "./format";
import { canonicalZone } from "./zones";

export type ZoneLang = "de" | "en" | "ar";

export interface ZoneName {
  id: string;
  /** ISO 3166 country code; null for UTC. */
  country: string | null;
  de: string;
  en: string;
  ar: string;
  /** More words it is found by (an older spelling, a bigger city in the same zone). */
  also: readonly string[];
}

type Row = readonly [id: string, country: string, de: string, en: string, ar: string, also?: readonly string[]];

// prettier-ignore
const ROWS: readonly Row[] = [
  ["Europe/Berlin", "DE", "Berlin", "Berlin", "برلين", ["Deutschland", "Germany", "München", "Hamburg", "Köln", "Frankfurt"]],
  ["Europe/Vienna", "AT", "Wien", "Vienna", "فيينا"],
  ["Europe/Zurich", "CH", "Zürich", "Zurich", "زيورخ", ["Bern", "Genf", "Geneva", "Basel"]],
  ["Europe/London", "GB", "London", "London", "لندن", ["Manchester", "Edinburgh"]],
  ["Europe/Dublin", "IE", "Dublin", "Dublin", "دبلن"],
  ["Europe/Paris", "FR", "Paris", "Paris", "باريس"],
  ["Europe/Brussels", "BE", "Brüssel", "Brussels", "بروكسل"],
  ["Europe/Amsterdam", "NL", "Amsterdam", "Amsterdam", "أمستردام"],
  ["Europe/Luxembourg", "LU", "Luxemburg", "Luxembourg", "لوكسمبورغ"],
  ["Europe/Madrid", "ES", "Madrid", "Madrid", "مدريد", ["Barcelona"]],
  ["Europe/Lisbon", "PT", "Lissabon", "Lisbon", "لشبونة"],
  ["Europe/Rome", "IT", "Rom", "Rome", "روما", ["Mailand", "Milan"]],
  ["Europe/Malta", "MT", "Valletta", "Valletta", "فاليتا"],
  ["Europe/Copenhagen", "DK", "Kopenhagen", "Copenhagen", "كوبنهاغن"],
  ["Europe/Stockholm", "SE", "Stockholm", "Stockholm", "ستوكهولم"],
  ["Europe/Oslo", "NO", "Oslo", "Oslo", "أوسلو"],
  ["Europe/Helsinki", "FI", "Helsinki", "Helsinki", "هلسنكي"],
  ["Atlantic/Reykjavik", "IS", "Reykjavík", "Reykjavik", "ريكيافيك"],
  ["Europe/Warsaw", "PL", "Warschau", "Warsaw", "وارسو"],
  ["Europe/Prague", "CZ", "Prag", "Prague", "براغ"],
  ["Europe/Budapest", "HU", "Budapest", "Budapest", "بودابست"],
  ["Europe/Bucharest", "RO", "Bukarest", "Bucharest", "بوخارست"],
  ["Europe/Sofia", "BG", "Sofia", "Sofia", "صوفيا"],
  ["Europe/Athens", "GR", "Athen", "Athens", "أثينا"],
  ["Europe/Istanbul", "TR", "Istanbul", "Istanbul", "إسطنبول", ["Ankara"]],
  ["Europe/Kyiv", "UA", "Kyjiw", "Kyiv", "كييف", ["Kiew", "Kiev"]],
  ["Europe/Moscow", "RU", "Moskau", "Moscow", "موسكو"],
  ["Europe/Belgrade", "RS", "Belgrad", "Belgrade", "بلغراد"],
  ["Europe/Zagreb", "HR", "Zagreb", "Zagreb", "زغرب"],
  ["Europe/Riga", "LV", "Riga", "Riga", "ريغا"],
  ["Europe/Vilnius", "LT", "Vilnius", "Vilnius", "فيلنيوس"],
  ["Europe/Tallinn", "EE", "Tallinn", "Tallinn", "تالين"],
  ["Europe/Minsk", "BY", "Minsk", "Minsk", "مينسك"],
  ["Europe/Chisinau", "MD", "Chișinău", "Chisinau", "كيشيناو"],
  ["Asia/Dubai", "AE", "Dubai", "Dubai", "دبي", ["Abu Dhabi", "أبوظبي"]],
  ["Asia/Riyadh", "SA", "Riad", "Riyadh", "الرياض", ["Dschidda", "Jeddah", "جدة", "Mekka", "Mecca", "مكة"]],
  ["Asia/Qatar", "QA", "Doha", "Doha", "الدوحة"],
  ["Asia/Kuwait", "KW", "Kuwait", "Kuwait City", "الكويت"],
  ["Asia/Bahrain", "BH", "Manama", "Manama", "المنامة"],
  ["Asia/Muscat", "OM", "Maskat", "Muscat", "مسقط"],
  ["Asia/Baghdad", "IQ", "Bagdad", "Baghdad", "بغداد", ["Erbil", "أربيل"]],
  ["Asia/Amman", "JO", "Amman", "Amman", "عمّان"],
  ["Asia/Beirut", "LB", "Beirut", "Beirut", "بيروت"],
  ["Asia/Damascus", "SY", "Damaskus", "Damascus", "دمشق", ["Aleppo", "حلب"]],
  ["Asia/Hebron", "PS", "Hebron", "Hebron", "الخليل", ["Ramallah", "رام الله"]],
  ["Asia/Jerusalem", "IL", "Jerusalem", "Jerusalem", "القدس", ["Tel Aviv"]],
  ["Asia/Tehran", "IR", "Teheran", "Tehran", "طهران"],
  ["Asia/Aden", "YE", "Aden", "Aden", "عدن", ["Sanaa", "صنعاء"]],
  ["Africa/Cairo", "EG", "Kairo", "Cairo", "القاهرة", ["Alexandria", "الإسكندرية"]],
  ["Africa/Casablanca", "MA", "Casablanca", "Casablanca", "الدار البيضاء", ["Rabat", "الرباط", "Marrakesch", "Marrakesh"]],
  ["Africa/Algiers", "DZ", "Algier", "Algiers", "الجزائر"],
  ["Africa/Tunis", "TN", "Tunis", "Tunis", "تونس"],
  ["Africa/Tripoli", "LY", "Tripolis", "Tripoli", "طرابلس"],
  ["Africa/Khartoum", "SD", "Khartum", "Khartoum", "الخرطوم"],
  ["Africa/Lagos", "NG", "Lagos", "Lagos", "لاغوس"],
  ["Africa/Accra", "GH", "Accra", "Accra", "أكرا"],
  ["Africa/Nairobi", "KE", "Nairobi", "Nairobi", "نيروبي"],
  ["Africa/Addis_Ababa", "ET", "Addis Abeba", "Addis Ababa", "أديس أبابا"],
  ["Africa/Johannesburg", "ZA", "Johannesburg", "Johannesburg", "جوهانسبرغ", ["Kapstadt", "Cape Town"]],
  ["Asia/Kabul", "AF", "Kabul", "Kabul", "كابل"],
  ["Asia/Karachi", "PK", "Karatschi", "Karachi", "كراتشي", ["Lahore", "Islamabad"]],
  ["Asia/Kolkata", "IN", "Kolkata", "Kolkata", "كولكاتا", ["Kalkutta", "Calcutta", "Mumbai", "Neu-Delhi", "New Delhi", "Bangalore"]],
  ["Asia/Dhaka", "BD", "Dhaka", "Dhaka", "دكا"],
  ["Asia/Kathmandu", "NP", "Kathmandu", "Kathmandu", "كاتماندو"],
  ["Asia/Tashkent", "UZ", "Taschkent", "Tashkent", "طشقند"],
  ["Asia/Almaty", "KZ", "Almaty", "Almaty", "ألماتي", ["Astana"]],
  ["Asia/Baku", "AZ", "Baku", "Baku", "باكو"],
  ["Asia/Tbilisi", "GE", "Tiflis", "Tbilisi", "تبليسي"],
  ["Asia/Yerevan", "AM", "Jerewan", "Yerevan", "يريفان"],
  ["Asia/Bangkok", "TH", "Bangkok", "Bangkok", "بانكوك"],
  ["Asia/Ho_Chi_Minh", "VN", "Ho-Chi-Minh-Stadt", "Ho Chi Minh City", "مدينة هو تشي منه", ["Saigon", "Hanoi"]],
  ["Asia/Jakarta", "ID", "Jakarta", "Jakarta", "جاكرتا"],
  ["Asia/Kuala_Lumpur", "MY", "Kuala Lumpur", "Kuala Lumpur", "كوالالمبور"],
  ["Asia/Singapore", "SG", "Singapur", "Singapore", "سنغافورة"],
  ["Asia/Manila", "PH", "Manila", "Manila", "مانيلا"],
  ["Asia/Shanghai", "CN", "Shanghai", "Shanghai", "شنغهاي", ["Peking", "Beijing"]],
  ["Asia/Hong_Kong", "HK", "Hongkong", "Hong Kong", "هونغ كونغ"],
  ["Asia/Taipei", "TW", "Taipeh", "Taipei", "تايبيه"],
  ["Asia/Seoul", "KR", "Seoul", "Seoul", "سول"],
  ["Asia/Tokyo", "JP", "Tokio", "Tokyo", "طوكيو"],
  ["Australia/Perth", "AU", "Perth", "Perth", "بيرث"],
  ["Australia/Adelaide", "AU", "Adelaide", "Adelaide", "أديلايد"],
  ["Australia/Brisbane", "AU", "Brisbane", "Brisbane", "بريزبن"],
  ["Australia/Sydney", "AU", "Sydney", "Sydney", "سيدني", ["Canberra"]],
  ["Australia/Melbourne", "AU", "Melbourne", "Melbourne", "ملبورن"],
  ["Australia/Lord_Howe", "AU", "Lord-Howe-Insel", "Lord Howe Island", "جزيرة لورد هاو"],
  ["Pacific/Auckland", "NZ", "Auckland", "Auckland", "أوكلاند", ["Wellington"]],
  ["Pacific/Honolulu", "US", "Honolulu", "Honolulu", "هونولولو", ["Hawaii"]],
  ["America/Anchorage", "US", "Anchorage", "Anchorage", "أنكوريج", ["Alaska"]],
  ["America/Los_Angeles", "US", "Los Angeles", "Los Angeles", "لوس أنجلوس", ["San Francisco", "Seattle"]],
  ["America/Vancouver", "CA", "Vancouver", "Vancouver", "فانكوفر"],
  ["America/Phoenix", "US", "Phoenix", "Phoenix", "فينكس"],
  ["America/Denver", "US", "Denver", "Denver", "دنفر"],
  ["America/Chicago", "US", "Chicago", "Chicago", "شيكاغو", ["Houston", "Dallas"]],
  ["America/Mexico_City", "MX", "Mexiko-Stadt", "Mexico City", "مكسيكو سيتي"],
  ["America/New_York", "US", "New York", "New York", "نيويورك", ["Washington", "Boston", "Miami"]],
  ["America/Toronto", "CA", "Toronto", "Toronto", "تورونتو", ["Montreal", "Ottawa"]],
  ["America/Halifax", "CA", "Halifax", "Halifax", "هاليفاكس"],
  ["America/Bogota", "CO", "Bogotá", "Bogotá", "بوغوتا"],
  ["America/Lima", "PE", "Lima", "Lima", "ليما"],
  ["America/Caracas", "VE", "Caracas", "Caracas", "كاراكاس"],
  ["America/Santiago", "CL", "Santiago de Chile", "Santiago", "سانتياغو"],
  ["America/Asuncion", "PY", "Asunción", "Asunción", "أسونسيون"],
  ["America/Argentina/Buenos_Aires", "AR", "Buenos Aires", "Buenos Aires", "بوينس آيرس"],
  ["America/Sao_Paulo", "BR", "São Paulo", "São Paulo", "ساو باولو", ["Rio de Janeiro"]],
  ["America/Nuuk", "GL", "Nuuk", "Nuuk", "نوك"],
  ["UTC", "", "UTC", "UTC", "التوقيت العالمي", ["GMT"]],
];

export const ZONE_NAMES: readonly ZoneName[] = ROWS.map(([id, country, de, en, ar, also = []]) => ({ id, country: country === "" ? null : country, de, en, ar, also }));

const byId = new Map(ZONE_NAMES.map((zone) => [zone.id, zone]));

/** A named zone by any name the platform knows for it (legacy ids too), or undefined. */
function lookup(zone: string): ZoneName | undefined {
  const canonical = canonicalZone(zone);
  return canonical === null ? undefined : byId.get(canonical);
}

/** The city of a named zone in a language ("دبي"), or null for a zone outside the list. */
export function zoneCity(zone: string, lang: ZoneLang): string | null {
  return lookup(zone)?.[lang] ?? null;
}

/** The country code of a named zone ("AE"), or null for a zone outside the list (and for UTC). */
export function zoneCountry(zone: string): string | null {
  return lookup(zone)?.country ?? null;
}

export interface ZoneOption {
  value: string;
  /** The city in the reader's language. */
  label: string;
  /** Everything else it is found by: the city in the other languages, the country, the long name, the id. */
  keywords: readonly string[];
  /** The offset at `at` ("UTC+4"). */
  hint: string;
}

const LANGS: readonly ZoneLang[] = ["de", "en", "ar"];
const countryNames = new Map<ZoneLang, Intl.DisplayNames>();

function countryName(lang: ZoneLang, code: string | null): string {
  if (code === null) return "";
  let names = countryNames.get(lang);
  if (!names) {
    names = new Intl.DisplayNames([lang], { type: "region" });
    countryNames.set(lang, names);
  }
  return names.of(code) ?? "";
}

/**
 * The Combobox's options for a reader in `lang`, in the city's alphabetical order: the city as the label, the offset at
 * `at` as the hint, and every other name as keywords (shape of the kit's `ComboboxOption`).
 */
export function zoneOptions(lang: ZoneLang, at: Date): ZoneOption[] {
  const collator = new Intl.Collator(lang);
  return ZONE_NAMES.map((zone) => ({
    value: zone.id,
    label: zone[lang],
    keywords: [
      ...LANGS.filter((other) => other !== lang).map((other) => zone[other]),
      ...LANGS.map((other) => countryName(other, zone.country)).filter(Boolean),
      zoneLongName(lang, zone.id, at),
      zone.id,
      ...zone.also,
    ],
    hint: formatOffset(offsetMinutes(zone.id, at)),
  })).sort((a, b) => collator.compare(a.label, b.label));
}
