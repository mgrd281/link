import { MUSIC_STORES, type MatchHow, type MusicAvailability, type MusicLookupError, type MusicLookupResult, type MusicRelease, type MusicStore, type MusicSuggestion, type ReleaseKind, type StoreOutcome } from "@/features/music-links/types";

/**
 * The smart music link (ADR 0123): how the music sheet asks for the same release on other stores. One interface, two
 * clients: the live one asks our own route (`/api/music-links`, bearer from the session); the demo one (`sample.ts`)
 * answers in the browser from made-up sample links. Neither throws: every failure is a refusal.
 */
export type MusicResult<T> = { ok: true; value: T } | { ok: false; error: MusicLookupError; store?: string };

export interface MusicClient {
  /** Which stores are searched, which are not set up, and whose links can be pasted. */
  availability(): Promise<MusicResult<MusicAvailability>>;
  /** The same release on the other stores. `artist`: the sheet's, for a link that names none. */
  lookup(url: string, artist?: string): Promise<MusicResult<MusicLookupResult>>;
}

/** The signed-in session's access token, or null (`accessToken` in lib/supabase, handed in by the sheet). */
export type AccessToken = () => Promise<string | null>;

const ERRORS: ReadonlySet<string> = new Set<MusicLookupError>([
  "invalid",
  "shortLink",
  "notRelease",
  "unsupportedLink",
  "sourceOff",
  "needArtist",
  "notFound",
  "failed",
  "unavailable",
  "rateLimited",
  "unauthorized",
  "offline",
]);
const HOWS: ReadonlySet<string> = new Set<MatchHow>(["link", "isrc", "upc", "name"]);
const KINDS: ReadonlySet<string> = new Set<ReleaseKind>(["single", "ep", "album"]);
const STATES: ReadonlySet<string> = new Set<StoreOutcome["state"]>(["found", "notFound", "off", "manual"]);

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const isStore = (value: unknown): value is MusicStore => typeof value === "string" && (MUSIC_STORES as readonly string[]).includes(value);
const text = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);

function asRelease(raw: unknown): MusicRelease | null {
  if (!isObject(raw)) return null;
  const { title, artist, type, kind, source } = raw;
  if (typeof title !== "string" || typeof artist !== "string" || (type !== "track" && type !== "album") || typeof kind !== "string" || !KINDS.has(kind) || !isStore(source)) return null;
  const releaseDate = text(raw.releaseDate);
  const cover = text(raw.cover);
  return {
    title,
    artist,
    type,
    kind: kind as ReleaseKind,
    source,
    ...(releaseDate && /^\d{4}-\d{2}-\d{2}$/.test(releaseDate) ? { releaseDate } : {}),
    ...(cover?.startsWith("https://") ? { cover } : {}),
    ...(raw.byName === true ? { byName: true } : {}),
  };
}

function asSuggestion(raw: unknown): MusicSuggestion | null {
  if (!isObject(raw)) return null;
  const { platform, url, how, confidence } = raw;
  if (!isStore(platform) || typeof url !== "string" || !url.startsWith("https://") || typeof how !== "string" || !HOWS.has(how)) return null;
  return { platform, url, how: how as MatchHow, confidence: confidence === "high" ? "high" : "check" };
}

export function asResult(body: Json): MusicLookupResult | null {
  const release = asRelease(body.release);
  if (!release || !Array.isArray(body.suggestions) || !Array.isArray(body.stores)) return null;
  const suggestions = body.suggestions.flatMap((entry) => asSuggestion(entry) ?? []);
  const stores = body.stores.flatMap((entry) => (isObject(entry) && isStore(entry.store) && typeof entry.state === "string" && STATES.has(entry.state) ? [{ store: entry.store, state: entry.state as StoreOutcome["state"] }] : []));
  return { release, suggestions, stores };
}

export function asAvailability(body: Json): MusicAvailability | null {
  if (!Array.isArray(body.stores) || !Array.isArray(body.sources)) return null;
  const stores = body.stores.flatMap((entry): MusicAvailability["stores"] => {
    if (!isObject(entry) || !isStore(entry.store)) return [];
    const { state } = entry;
    return state === "on" || state === "off" || state === "manual" ? [{ store: entry.store, state }] : [];
  });
  return { stores, sources: body.sources.filter(isStore) };
}

function refusal(status: number, body: unknown): MusicResult<never> {
  const said = isObject(body) ? body.error : null;
  const error: MusicLookupError = typeof said === "string" && ERRORS.has(said) ? (said as MusicLookupError) : status === 401 ? "unauthorized" : status === 404 ? "unavailable" : "failed";
  const store = isObject(body) ? text(body.store) : undefined;
  return { ok: false, error, ...(store ? { store } : {}) };
}

async function call<T>(accessToken: AccessToken, init: RequestInit, read: (body: Json) => T | null): Promise<MusicResult<T>> {
  let token: string | null;
  try {
    token = await accessToken();
  } catch {
    return { ok: false, error: "unauthorized" };
  }
  if (!token) return { ok: false, error: "unauthorized" };
  let response: Response;
  try {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    response = await fetch("/api/music-links", { ...init, headers, cache: "no-store" });
  } catch {
    return { ok: false, error: "offline" };
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || !isObject(body) || body.ok !== true) return refusal(response.status, body);
  const value = read(body);
  return value === null ? { ok: false, error: "failed" } : { ok: true, value };
}

/** The client of real accounts: our own route, with the signed-in session's bearer (handed in, not imported). */
export function createLiveMusicClient(accessToken: AccessToken): MusicClient {
  return {
    availability: () => call(accessToken, { method: "GET" }, asAvailability),
    lookup: (url, artist) => call(accessToken, { method: "POST", body: JSON.stringify({ url, ...(artist?.trim() ? { artist: artist.trim().slice(0, 120) } : {}) }) }, asResult),
  };
}
