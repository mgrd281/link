import type { BlockType, Platform } from "./schema";

/**
 * Smart detect (brand promise: "add anything in one paste").
 * Pure + synchronous so the editor can create the right block optimistically (< 1 ms);
 * metadata (title, image, price…) is fetched afterwards on the server.
 */
export interface Detection {
  type: BlockType;
  /** Platform/provider when known. */
  platform?: Platform | "vimeo" | "eventbrite" | "eventim" | "ticketmaster" | "shopify" | "pdf" | "image" | "phone" | "appstore" | "googleplay" | undefined;
  /** Provider-specific id (e.g. YouTube video id). */
  id?: string | undefined;
  /** Normalized URL (https, no tracking params). */
  url: string;
  /** Human label for the optimistic block title until metadata arrives. */
  label: string;
}

const TRACKING = /^(utm_\w+|fbclid|gclid|igsh|si|feature|ref_src|mc_cid|mc_eid)$/i;

export function normalizeUrl(input: string): URL | null {
  const raw = input.trim();
  if (!raw) return null;
  if (/^(mailto|tel):/i.test(raw)) {
    try {
      return new URL(raw);
    } catch {
      return null;
    }
  }
  // An address with a path ("tiktok.com/@name.x") is a link, never an e-mail.
  if (!raw.includes("/") && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(raw)) return new URL(`mailto:${raw}`);
  if (/^\+?[\d\s()/-]{7,}$/.test(raw)) return new URL(`tel:${raw.replace(/[^\d+]/g, "")}`);
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) return null;
    url.protocol = "https:";
    for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
    url.hash = url.hash === "#" ? "" : url.hash;
    return url;
  } catch {
    return null;
  }
}

const host = (url: URL): string => url.hostname.replace(/^(www|m|music|open|on|vm)\./, "");

/**
 * Ticketmaster's own sites, one per country (ADR 0104). The dot boundary keeps look-alikes out: "faketicketmaster.de"
 * and "ticketmaster.de.example.com" are not Ticketmaster.
 */
export const TICKETMASTER_HOST = /(^|\.)ticketmaster\.(com|de|at|ch|nl|be|co\.uk|ie|fr|es|it|pl|dk|se|no|fi|cz|ca|com\.au|co\.nz|com\.mx|ae|co\.za)$/;

/** First path segments on github.com that are GitHub's own pages, not a user's repository. */
const GITHUB_PAGES = new Set(["orgs", "sponsors", "settings", "marketplace", "topics", "collections", "features", "about", "login", "join", "explore", "trending", "pricing", "apps", "search", "notifications", "pulls", "issues", "codespaces", "enterprise"]);

/**
 * "owner/repo", or "owner/repo/path/to/folder" when the link points at a folder (a skill) or at a
 * file in it (its SKILL.md): github.com/owner/repo/tree/<branch>/<path>. Null for profiles.
 */
export function githubRepo(segments: readonly string[]): string | null {
  const [owner, name, view, , ...rest] = segments;
  if (!owner || !name || GITHUB_PAGES.has(owner.toLowerCase())) return null;
  const repo = `${owner}/${name.replace(/\.git$/, "")}`;
  if (view !== "tree" && view !== "blob") return repo;
  const path = (rest.at(-1)?.toLowerCase() === "skill.md" ? rest.slice(0, -1) : view === "blob" ? rest.slice(0, -1) : rest).join("/");
  return path ? `${repo}/${path}` : repo;
}

export function detectLink(input: string): Detection | null {
  const url = normalizeUrl(input);
  if (!url) return null;
  const href = url.toString();

  if (url.protocol === "mailto:") return { type: "link", platform: "email", url: href, label: url.pathname };
  if (url.protocol === "tel:") return { type: "link", platform: "phone", url: href, label: url.pathname };

  const h = host(url);
  const path = url.pathname;
  const segments = path.split("/").filter(Boolean);

  // Music first: music.youtube.com is music, youtube.com is video.
  if (url.hostname === "music.youtube.com") return { type: "music", platform: "youtubemusic", url: href, label: "YouTube Music" };
  if (h === "spotify.com" && ["track", "album", "playlist", "artist", "episode", "show"].includes(segments[0] ?? "")) {
    return { type: "music", platform: "spotify", id: segments[1], url: href, label: "Spotify" };
  }
  if (h === "apple.com" && url.hostname.startsWith("music.")) return { type: "music", platform: "applemusic", url: href, label: "Apple Music" };
  if (h === "soundcloud.com") return { type: "music", platform: "soundcloud", url: href, label: "SoundCloud" };
  if (h === "deezer.com" || h === "deezer.page.link") return { type: "music", platform: "deezer", url: href, label: "Deezer" };
  if (h === "tidal.com") return { type: "music", platform: "tidal", url: href, label: "TIDAL" };
  if (h.endsWith("bandcamp.com")) return { type: "music", platform: "bandcamp", url: href, label: "Bandcamp" };

  if (h === "youtube.com" || h === "youtu.be" || h === "youtube-nocookie.com") {
    if (h === "youtu.be" && segments[0]) return { type: "video", platform: "youtube", id: segments[0], url: href, label: "YouTube" };
    if (segments[0] === "shorts" && segments[1]) return { type: "video", platform: "youtube", id: segments[1], url: href, label: "YouTube Short" };
    const v = url.searchParams.get("v");
    if (v) return { type: "video", platform: "youtube", id: v, url: href, label: "YouTube" };
    if (segments[0]?.startsWith("@") || segments[0] === "channel" || segments[0] === "c") {
      return { type: "shorts", platform: "youtube", id: segments[0].startsWith("@") ? segments[0] : segments[1], url: href, label: "YouTube" };
    }
  }
  if (h === "vimeo.com" && /^\d+$/.test(segments[0] ?? "")) return { type: "video", platform: "vimeo", id: segments[0], url: href, label: "Vimeo" };
  if (h === "tiktok.com") {
    const id = segments[1] === "video" ? segments[2] : undefined;
    return id
      ? { type: "video", platform: "tiktok", id, url: href, label: "TikTok" }
      : { type: "link", platform: "tiktok", url: href, label: "TikTok" };
  }
  if (h === "instagram.com") {
    if (["p", "reel", "reels", "tv"].includes(segments[0] ?? "")) {
      return { type: "video", platform: "instagram", id: segments[1], url: href, label: "Instagram" };
    }
    return { type: "link", platform: "instagram", url: href, label: "Instagram" };
  }
  if (h === "twitch.tv" && segments[0]) return { type: "live", platform: "twitch", id: segments[0], url: href, label: "Twitch" };

  // Ticket shops: the address is all a link tells. When and where a show is, only its owner can say,
  // so a detection never carries a date, a city or a venue (the app asks for them).
  if (h.endsWith("eventbrite.com") || h.endsWith("eventbrite.de")) return { type: "events", platform: "eventbrite", url: href, label: "Eventbrite" };
  if (h.endsWith("eventim.de") || h.endsWith("eventim.com")) return { type: "events", platform: "eventim", url: href, label: "Eventim" };
  if (TICKETMASTER_HOST.test(h)) {
    // An artist page (`/artist/<slug>-tickets/<digits>` or `/<slug>-tickets/artist/<digits>`) names the artist whose
    // dates the events block can take from Ticketmaster (ADR 0104); still no date, city or venue.
    const artist = segments.includes("artist") ? segments.find((segment) => /^\d{3,12}$/.test(segment)) : undefined;
    return { type: "events", platform: "ticketmaster", url: href, label: "Ticketmaster", ...(artist ? { id: `artist:${artist}` } : {}) };
  }

  if (h === "wa.me" || h === "api.whatsapp.com") return { type: "link", platform: "whatsapp", url: href, label: "WhatsApp" };
  if (h === "t.me") return { type: "link", platform: "telegram", url: href, label: "Telegram" };
  if (h === "x.com" || h === "twitter.com") return { type: "link", platform: "x", url: href, label: "X" };
  if (h === "threads.net" || h === "threads.com") return { type: "link", platform: "threads", url: href, label: "Threads" };
  if (h === "bsky.app") return { type: "link", platform: "bluesky", url: href, label: "Bluesky" };
  if (h === "discord.gg" || h === "discord.com") return { type: "link", platform: "discord", url: href, label: "Discord" };
  if (h === "linkedin.com") return { type: "link", platform: "linkedin", url: href, label: "LinkedIn" };
  // Apps: a store page is an app (Apple's id is the last segment, Google's the "id" parameter).
  if (url.hostname === "apps.apple.com") {
    const id = /^id(\d+)$/.exec(segments.at(-1) ?? "")?.[1];
    if (id) return { type: "app", platform: "appstore", id, url: href, label: "App Store" };
  }
  if (url.hostname === "play.google.com" && segments[0] === "store" && segments[1] === "apps") {
    const id = url.searchParams.get("id");
    if (id) return { type: "app", platform: "googleplay", id, url: href, label: "Google Play" };
  }
  if (h === "github.com" && segments[0]) {
    const repo = githubRepo(segments);
    if (repo) return { type: "repo", platform: "github", id: repo, url: href, label: repo };
    return { type: "link", platform: "github", url: href, label: "GitHub" };
  }

  if (/\.(png|jpe?g|webp|avif|gif)$/i.test(path)) return { type: "image", platform: "image", url: href, label: segments.at(-1) ?? h };
  if (/\.pdf$/i.test(path)) return { type: "link", platform: "pdf", url: href, label: segments.at(-1) ?? "PDF" };
  if (segments[0] === "products" && segments[1]) return { type: "product", platform: "shopify", url: href, label: h };

  return { type: "card", platform: "website", url: href, label: h };
}

/**
 * The artist a Ticketmaster artist link names (ADR 0104): its numeric id, and a search term from the `<slug>-tickets`
 * segment ("nachtfalter-tickets" → "nachtfalter"; empty when the link has no such segment). Null for anything that is
 * not a Ticketmaster artist link, event links included. Only the Add sheet's hint and the lookup route read it.
 */
export function ticketmasterArtist(url: string): { query: string; artistId: string } | null {
  const detection = detectLink(url);
  if (detection?.platform !== "ticketmaster" || !detection.id?.startsWith("artist:")) return null;
  const slug = new URL(detection.url).pathname.split("/").find((segment) => segment.endsWith("-tickets")) ?? "";
  let words = slug.slice(0, -"-tickets".length);
  try {
    words = decodeURIComponent(words);
  } catch {
    // A broken escape stays as it was typed.
  }
  return { query: words.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim(), artistId: detection.id.slice("artist:".length) };
}

/** Bulk add: one detection per URL found in pasted text. */
export function detectMany(text: string): Detection[] {
  const candidates = text.split(/[\s,]+/).filter(Boolean);
  const seen = new Set<string>();
  const result: Detection[] = [];
  for (const candidate of candidates) {
    const detection = detectLink(candidate);
    if (detection && !seen.has(detection.url)) {
      seen.add(detection.url);
      result.push(detection);
    }
  }
  return result;
}
