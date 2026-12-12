/**
 * The smart music link (ADR 0123): a creator pastes one release link in the music block's sheet, the
 * server finds the same release on other stores, and the creator confirms what to add. These types
 * are shared by the route (server) and the sheet's lazy panel (browser); no runtime code lives here
 * beyond the store order, so importing them costs nothing.
 */

/** The stores the lookup knows, in the order the sheet lists them (and adds their links). */
export const MUSIC_STORES = ["spotify", "applemusic", "youtubemusic", "deezer", "tidal", "anghami"] as const;
export type MusicStore = (typeof MUSIC_STORES)[number];

/**
 * How a suggestion was found:
 * - `link`: it is the address the creator pasted;
 * - `isrc` / `upc`: the store has the same recording code (ISRC, a track) or barcode (UPC, an album);
 * - `name`: the store has a release with exactly the same title and artist, which can still be another one.
 */
export type MatchHow = "link" | "isrc" | "upc" | "name";

export interface MusicSuggestion {
  platform: MusicStore;
  url: string;
  how: MatchHow;
  /** `high` for the pasted link and code matches; `check` for name matches ("please check"). */
  confidence: "high" | "check";
}

/** The block's own kinds (the `kind` of a music block). */
export type ReleaseKind = "single" | "ep" | "album";

export interface MusicRelease {
  title: string;
  /** Empty when the pasted link did not say (Spotify's oEmbed names no artist). */
  artist: string;
  /** What the pasted link is: one song or a whole release. */
  type: "track" | "album";
  /** The block kind it suggests (a song is a single). */
  kind: ReleaseKind;
  /** YYYY-MM-DD, only when the store gave the full day. */
  releaseDate?: string;
  /** A cover on a host our image optimizer re-serves (never hot-linked on a creator page). */
  cover?: string;
  isrc?: string;
  upc?: string;
  /** The store the pasted link is from. */
  source: MusicStore;
  /** True when the release was only identified by its name (no store gave its codes). */
  byName?: boolean;
}

/**
 * What became of each store:
 * - `found`: a suggestion is listed (or it is the pasted link's own store);
 * - `notFound`: searched, nothing (also when the store did not answer in time);
 * - `off`: not searched, because this server has no key for it;
 * - `manual`: never searched (no official lookup, e.g. Anghami): the creator pastes that link.
 */
export type StoreState = "found" | "notFound" | "off" | "manual";

export interface StoreOutcome {
  store: MusicStore;
  state: StoreState;
}

export interface MusicLookupResult {
  release: MusicRelease;
  suggestions: MusicSuggestion[];
  stores: StoreOutcome[];
  /** The demo's made-up answer: the sheet says it is a sample. */
  sample?: boolean;
}

/** Which stores this server searches (GET /api/music-links). */
export interface MusicAvailability {
  /** Stores searched for the release (`on`), without a key (`off`), or never (`manual`). */
  stores: { store: MusicStore; state: "on" | "off" | "manual" }[];
  /** Stores whose links can be pasted (read) at all. */
  sources: MusicStore[];
  /** The demo's sample resolver. */
  sample?: boolean;
}

/**
 * Why a lookup gave nothing:
 * - link problems (400): `invalid`, `shortLink` (spotify.link, deezer.page.link: we never open a pasted address),
 *   `notRelease` (an artist or playlist page), `unsupportedLink` (a store we cannot read), `sourceOff` (a store
 *   whose key this server lacks), `needArtist` (the pasted link names no artist and the sheet has none yet);
 * - `notFound` (404): the store does not know the release;
 * - `failed` (502): the store did not answer;
 * - `unavailable` (503): the lookup is switched off; `rateLimited` (429); `unauthorized` (401);
 * - `offline`: the browser could not reach Linkyo.
 */
export type MusicLookupError =
  | "invalid"
  | "shortLink"
  | "notRelease"
  | "unsupportedLink"
  | "sourceOff"
  | "needArtist"
  | "notFound"
  | "failed"
  | "unavailable"
  | "rateLimited"
  | "unauthorized"
  | "offline";
