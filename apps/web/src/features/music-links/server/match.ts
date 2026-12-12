import type { ReleaseKind } from "../types";

/**
 * Comparing names across stores (ADR 0123). A name match is only ever exact after these small,
 * predictable clean-ups (case, Unicode form, quotes and dashes, spaces, Apple's " - Single" and
 * " - EP" suffixes); there is no fuzzy score, so a near miss stays "not found" instead of a wrong link.
 */

const QUOTES = /[‘’‚‛′´`]/g;
const DOUBLE_QUOTES = /[“”„‟″]/g;
const DASHES = /[‐-―−]/g;

export function normalizeName(value: string): string {
  return value.normalize("NFKC").replace(QUOTES, "'").replace(DOUBLE_QUOTES, '"').replace(DASHES, "-").replace(/\s+/g, " ").trim().toLocaleLowerCase("und");
}

/** Apple names a single or an EP "Title - Single" / "Title - EP". */
const APPLE_SUFFIX = /\s+-\s+(single|ep)$/i;

export function appleTitle(value: string): { title: string; kind?: ReleaseKind } {
  const suffix = APPLE_SUFFIX.exec(value.trim());
  if (!suffix) return { title: value.trim() };
  return { title: value.trim().slice(0, suffix.index), kind: suffix[1]?.toLowerCase() === "ep" ? "ep" : "single" };
}

export function sameName(a: string, b: string): boolean {
  const left = normalizeName(a);
  return left !== "" && left === normalizeName(b);
}

/**
 * "Mila Aurel, Jonas Berg", "Mila Aurel & Jonas Berg", "Mila Aurel feat. Jonas Berg". Not "and" or "x": too many
 * single artists are named so ("Florence and the Machine").
 */
const ARTIST_SPLIT = /\s*(?:,|&|\bfeat\.?|\bft\.|\bfeaturing\b)\s*/i;

function artists(value: string): string[] {
  return normalizeName(value)
    .split(ARTIST_SPLIT)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** The store's artist is the one we look for: the same name, or the first of the names it lists is. */
export function sameArtist(candidate: string, wanted: string): boolean {
  if (sameName(candidate, wanted)) return true;
  const want = normalizeName(wanted);
  const [first] = artists(candidate);
  return want !== "" && first === want;
}

/** YYYY-MM-DD when the value starts with a real day (Deezer answers "0000-00-00" for unknown dates). */
export function isoDay(value: string | undefined): string | undefined {
  const day = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  if (!day) return undefined;
  const [, year, month, date] = day;
  const parsed = new Date(`${year}-${month}-${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || Number(year) < 1900) return undefined;
  const iso = parsed.toISOString().slice(0, 10);
  return iso === `${year}-${month}-${date}` ? iso : undefined;
}

/** A recording code: 12 characters, country, registrant, year, number (ISO 3901). */
export function isrcOf(value: string | undefined): string | undefined {
  const code = (value ?? "").replace(/[-\s]/g, "").toUpperCase();
  return /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(code) ? code : undefined;
}

/** A barcode: 12 (UPC) or 13 (EAN) digits; stores disagree on the leading zero. */
export function upcOf(value: string | undefined): string | undefined {
  const code = (value ?? "").replace(/\s/g, "");
  return /^\d{11,14}$/.test(code) ? code : undefined;
}

/** The forms one barcode is stored under: as given, without leading zeros, as 12 and as 13 digits. */
export function upcVariants(upc: string): string[] {
  const bare = upc.replace(/^0+/, "");
  const forms = [upc, bare.padStart(12, "0"), bare.padStart(13, "0")];
  return [...new Set(forms)].filter((form) => form.length >= 12 && form.length <= 14);
}

/** The block kind for a store's record type (Spotify calls an EP a single; four or more songs make it one). */
export function kindOf(recordType: string | undefined, tracks?: number): ReleaseKind {
  const type = (recordType ?? "").toLowerCase();
  if (type === "ep") return "ep";
  if (type === "single") return tracks !== undefined && tracks >= 4 ? "ep" : "single";
  return "album";
}
