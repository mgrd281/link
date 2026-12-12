import type { MusicStore } from "./types";

/**
 * Which release a pasted link names (ADR 0123): the store, whether it is one song (`track`) or a whole
 * release (`album`), and the store's own id. Pure string work, shared by the route (which asks the
 * store about it) and the sheet (which starts a search when such a link is pasted). Nothing is ever
 * fetched from the pasted address itself: a short link (spotify.link, deezer.page.link …) would have
 * to be opened to learn where it leads, so it is refused honestly (`shortLink`).
 */
export type ReleaseRef =
  | { store: "spotify" | "deezer" | "tidal"; type: "track" | "album"; id: string }
  | { store: "applemusic"; type: "track" | "album"; id: string; country?: string }
  /** A track is a video id (watch?v=); an album is its album playlist (list=OLAK5uy_…). */
  | { store: "youtubemusic"; type: "track" | "album"; id: string };

export type LinkProblem = "invalid" | "shortLink" | "notRelease" | "unsupportedLink";

export type Identified =
  | { ok: true; ref: ReleaseRef; /** The release's own address on that store, cleaned of tracking. */ url: string }
  | {
      ok: false;
      error: LinkProblem;
      /** The store the address belongs to, when it is one we know (also Amazon Music, SoundCloud, Bandcamp). */
      store?: MusicStore | "amazonmusic" | "soundcloud" | "bandcamp";
    };

const MAX_LENGTH = 2048;

const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
const NUMERIC_ID = /^\d{1,15}$/;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
/** YouTube Music's album playlists; any other list is someone's playlist. */
const ALBUM_LIST = /^OLAK5uy_[A-Za-z0-9_-]{10,60}$/;
/** A country or language step in a path: /de/, /intl-de/, /pt-br/. */
const SPOTIFY_LOCALE = /^intl-[a-z]{2}(?:-[a-z]{2})?$/i;
const PATH_LOCALE = /^[a-z]{2}(?:-[a-z]{2})?$/i;

/** Paths that are a store's page but not one release: an artist, a playlist, a podcast. */
const NOT_RELEASE = new Set(["artist", "playlist", "show", "episode", "user", "profile", "station", "curator", "radio", "mix", "video", "genre", "search", "browse", "collection", "podcast", "room"]);

const SHORT_HOSTS: Readonly<Record<string, MusicStore>> = {
  "spotify.link": "spotify",
  "spoti.fi": "spotify",
  "deezer.page.link": "deezer",
  "dzr.page.link": "deezer",
  "link.deezer.com": "deezer",
  "apple.co": "applemusic",
  "tidal.link": "tidal",
};

const problem = (error: LinkProblem, store?: Exclude<Identified, { ok: true }>["store"]): Identified => (store ? { ok: false, error, store } : { ok: false, error });
const found = (ref: ReleaseRef, url: string): Identified => ({ ok: true, ref, url });

function spotifyUri(input: string): Identified {
  const [, kind, id] = input.split(":");
  if ((kind === "track" || kind === "album") && id && SPOTIFY_ID.test(id)) return found({ store: "spotify", type: kind, id }, `https://open.spotify.com/${kind}/${id}`);
  return problem(kind && NOT_RELEASE.has(kind) ? "notRelease" : "invalid", "spotify");
}

function spotify(segments: string[]): Identified {
  let rest = segments;
  if (rest[0] && SPOTIFY_LOCALE.test(rest[0])) rest = rest.slice(1);
  if (rest[0] === "embed") rest = rest.slice(1);
  const [kind, id] = rest;
  if (kind === "track" || kind === "album") {
    return id && SPOTIFY_ID.test(id) ? found({ store: "spotify", type: kind, id }, `https://open.spotify.com/${kind}/${id}`) : problem("invalid", "spotify");
  }
  return problem("notRelease", "spotify");
}

function apple(url: URL, segments: string[]): Identified {
  let rest = segments;
  let country: string | undefined;
  if (rest[0] && /^[a-z]{2}$/i.test(rest[0])) {
    country = rest[0].toLowerCase();
    rest = rest.slice(1);
  }
  const [kind] = rest;
  const id = (rest.length > 1 ? rest[rest.length - 1] : "")?.replace(/^id/, "") ?? "";
  const track = url.searchParams.get("i") ?? "";
  const where = country ? { country } : {};
  const place = country ? `${country}/` : "";
  if (kind === "album" && NUMERIC_ID.test(id)) {
    const slug = rest.length > 2 ? `${rest[1]}/` : "";
    const address = `https://music.apple.com/${place}album/${slug}${id}`;
    if (track) return NUMERIC_ID.test(track) ? found({ store: "applemusic", type: "track", id: track, ...where }, `${address}?i=${track}`) : problem("invalid", "applemusic");
    return found({ store: "applemusic", type: "album", id, ...where }, address);
  }
  if (kind === "song" && NUMERIC_ID.test(id)) {
    const slug = rest.length > 2 ? `${rest[1]}/` : "";
    return found({ store: "applemusic", type: "track", id, ...where }, `https://music.apple.com/${place}song/${slug}${id}`);
  }
  if (kind === "album" || kind === "song") return problem("invalid", "applemusic");
  return problem("notRelease", "applemusic");
}

function deezer(segments: string[]): Identified {
  const rest = segments[0] && PATH_LOCALE.test(segments[0]) && segments.length > 1 ? segments.slice(1) : segments;
  const [kind, id] = rest;
  if (kind === "track" || kind === "album") {
    return id && NUMERIC_ID.test(id) ? found({ store: "deezer", type: kind, id }, `https://www.deezer.com/${kind}/${id}`) : problem("invalid", "deezer");
  }
  return problem("notRelease", "deezer");
}

function youtubeMusic(url: URL, segments: string[]): Identified {
  const [kind] = segments;
  if (kind === "watch") {
    const id = url.searchParams.get("v") ?? "";
    return VIDEO_ID.test(id) ? found({ store: "youtubemusic", type: "track", id }, `https://music.youtube.com/watch?v=${id}`) : problem("invalid", "youtubemusic");
  }
  if (kind === "playlist") {
    const list = url.searchParams.get("list") ?? "";
    return ALBUM_LIST.test(list) ? found({ store: "youtubemusic", type: "album", id: list }, `https://music.youtube.com/playlist?list=${list}`) : problem("notRelease", "youtubemusic");
  }
  // An album page (/browse/MPREb_…) has no id the YouTube Data API can read: its "Share" link is the playlist.
  if (kind === "browse" && segments[1]?.startsWith("MPREb_")) return problem("unsupportedLink", "youtubemusic");
  return problem("notRelease", "youtubemusic");
}

function tidal(segments: string[]): Identified {
  const rest = segments[0] === "browse" ? segments.slice(1) : segments;
  const [kind, id] = rest;
  if (kind === "track" || kind === "album") {
    return id && NUMERIC_ID.test(id) ? found({ store: "tidal", type: kind, id }, `https://tidal.com/browse/${kind}/${id}`) : problem("invalid", "tidal");
  }
  return problem("notRelease", "tidal");
}

/** The release a pasted link names, or why it names none. */
export function identifyRelease(input: string): Identified {
  const text = input.trim();
  if (text === "" || text.length > MAX_LENGTH || /\s/.test(text)) return problem("invalid");
  if (/^spotify:/i.test(text)) return spotifyUri(text);
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return problem("invalid");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return problem("invalid");
  if (url.username || url.password) return problem("invalid");
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const segments = url.pathname.split("/").filter(Boolean);

  const short = SHORT_HOSTS[host];
  if (short) return problem("shortLink", short);
  if (host === "open.spotify.com" || host === "play.spotify.com") return spotify(segments);
  if (host === "music.apple.com" || host === "geo.music.apple.com" || host === "embed.music.apple.com" || host === "itunes.apple.com") return apple(url, segments);
  if (host === "deezer.com") return deezer(segments);
  if (host === "music.youtube.com") return youtubeMusic(url, segments);
  if (host === "tidal.com" || host === "listen.tidal.com") return tidal(segments);
  if (host === "anghami.com" || host.endsWith(".anghami.com")) return problem("unsupportedLink", "anghami");
  if (/^music\.amazon\.[a-z.]+$/.test(host)) return problem("unsupportedLink", "amazonmusic");
  if (host === "soundcloud.com" || host.endsWith(".soundcloud.com")) return problem("unsupportedLink", "soundcloud");
  if (host === "bandcamp.com" || host.endsWith(".bandcamp.com")) return problem("unsupportedLink", "bandcamp");
  return problem("unsupportedLink");
}

/** A pasted text the sheet should search for right away: one address on a music store we know. */
export function looksLikeMusicLink(input: string): boolean {
  const identified = identifyRelease(input);
  return identified.ok || identified.store !== undefined;
}
