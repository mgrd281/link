import "server-only";

import type { ReleaseRef } from "../identify";
import type { MusicStore, ReleaseKind } from "../types";
import type { Fetch } from "./http";

/**
 * The provider interface of the smart music link (ADR 0123): one module per store (deezer.ts,
 * apple.ts, spotify.ts, youtube.ts, tidal.ts). A provider reads a release by its own id (a pasted
 * link) and finds a release it was told about, by code first, then by exact name. Every method
 * throws `StoreFailed` only, or answers null for "not there".
 */
export interface LookupContext {
  signal: AbortSignal;
  /** The storefront to look in (two letters, lower case). */
  country: string;
}

/** A release as one store tells it. */
export interface StoreRelease {
  title: string;
  artist: string;
  type: "track" | "album";
  kind: ReleaseKind;
  releaseDate?: string;
  cover?: string;
  isrc?: string;
  upc?: string;
  /** A track's album barcode (Apple finds a song through its album). */
  albumUpc?: string;
  /** The release's address on this store. */
  url: string;
  /** Apple: the album a pasted song is on (to confirm a barcode names the same album). */
  albumId?: string;
}

/** What to look for. */
export interface WantedRelease {
  type: "track" | "album";
  title: string;
  artist: string;
  isrc?: string;
  upc?: string;
  albumUpc?: string;
}

export interface StoreMatch {
  url: string;
  how: "isrc" | "upc" | "name";
  /** The store's own id for it, to read its codes (the name anchor, ADR 0123). */
  ref?: ReleaseRef;
}

export interface StoreProvider {
  store: MusicStore;
  /** The release behind a pasted link of this store. */
  read?: (ref: ReleaseRef, context: LookupContext) => Promise<StoreRelease | null>;
  /** The same release on this store. */
  find: (wanted: WantedRelease, context: LookupContext) => Promise<StoreMatch | null>;
  /**
   * Whether `upc` is the barcode of the pasted release (Apple: its barcode lookup names the same album).
   * A release identified by name becomes a code match once its own store confirms the code.
   */
  confirm?: (release: StoreRelease, ref: ReleaseRef, upc: string, context: LookupContext) => Promise<boolean>;
}

export interface ProviderOptions {
  base: string;
  fetch: Fetch;
}
