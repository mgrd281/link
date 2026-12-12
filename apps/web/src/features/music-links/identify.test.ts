import { describe, expect, it } from "vitest";

import { identifyRelease, looksLikeMusicLink } from "./identify";

const SPOTIFY_TRACK = "0NachtstromTrack000001";
const SPOTIFY_ALBUM = "0GlaslandAlbum00000001";

describe("identifyRelease: the links we read", () => {
  it.each([
    // Spotify: plain, with tracking, with a language step, embedded, the old player and the app's own address.
    [`https://open.spotify.com/track/${SPOTIFY_TRACK}`, "spotify", "track", SPOTIFY_TRACK, `https://open.spotify.com/track/${SPOTIFY_TRACK}`],
    [`https://open.spotify.com/track/${SPOTIFY_TRACK}?si=abc123&utm_source=copy-link`, "spotify", "track", SPOTIFY_TRACK, `https://open.spotify.com/track/${SPOTIFY_TRACK}`],
    [`https://open.spotify.com/intl-de/track/${SPOTIFY_TRACK}`, "spotify", "track", SPOTIFY_TRACK, `https://open.spotify.com/track/${SPOTIFY_TRACK}`],
    [`https://open.spotify.com/intl-pt-br/album/${SPOTIFY_ALBUM}`, "spotify", "album", SPOTIFY_ALBUM, `https://open.spotify.com/album/${SPOTIFY_ALBUM}`],
    [`open.spotify.com/album/${SPOTIFY_ALBUM}`, "spotify", "album", SPOTIFY_ALBUM, `https://open.spotify.com/album/${SPOTIFY_ALBUM}`],
    [`https://open.spotify.com/embed/track/${SPOTIFY_TRACK}`, "spotify", "track", SPOTIFY_TRACK, `https://open.spotify.com/track/${SPOTIFY_TRACK}`],
    [`https://play.spotify.com/album/${SPOTIFY_ALBUM}`, "spotify", "album", SPOTIFY_ALBUM, `https://open.spotify.com/album/${SPOTIFY_ALBUM}`],
    [`spotify:track:${SPOTIFY_TRACK}`, "spotify", "track", SPOTIFY_TRACK, `https://open.spotify.com/track/${SPOTIFY_TRACK}`],
    // Apple Music: an album, a song inside an album (?i=), a song page, without a slug, without a country, the old iTunes address.
    ["https://music.apple.com/de/album/nachtstrom/1712345678", "applemusic", "album", "1712345678", "https://music.apple.com/de/album/nachtstrom/1712345678"],
    ["https://music.apple.com/de/album/nachtstrom/1712345678?i=1712345679&ls=1&uo=4", "applemusic", "track", "1712345679", "https://music.apple.com/de/album/nachtstrom/1712345678?i=1712345679"],
    ["https://music.apple.com/us/song/nachtstrom/1712345679", "applemusic", "track", "1712345679", "https://music.apple.com/us/song/nachtstrom/1712345679"],
    ["https://music.apple.com/de/album/1712345678", "applemusic", "album", "1712345678", "https://music.apple.com/de/album/1712345678"],
    ["https://music.apple.com/album/nachtstrom/1712345678", "applemusic", "album", "1712345678", "https://music.apple.com/album/nachtstrom/1712345678"],
    ["https://itunes.apple.com/de/album/nachtstrom/id1712345678?i=1712345679", "applemusic", "track", "1712345679", "https://music.apple.com/de/album/nachtstrom/1712345678?i=1712345679"],
    ["https://geo.music.apple.com/ae/album/x/1712345678", "applemusic", "album", "1712345678", "https://music.apple.com/ae/album/x/1712345678"],
    // Deezer: with and without a language step.
    ["https://www.deezer.com/track/3135556", "deezer", "track", "3135556", "https://www.deezer.com/track/3135556"],
    ["https://www.deezer.com/de/track/3135556", "deezer", "track", "3135556", "https://www.deezer.com/track/3135556"],
    ["https://deezer.com/en/album/302127", "deezer", "album", "302127", "https://www.deezer.com/album/302127"],
    ["https://www.deezer.com/pt-br/album/302127?utm_source=x", "deezer", "album", "302127", "https://www.deezer.com/album/302127"],
    // YouTube Music: a song and an album playlist.
    ["https://music.youtube.com/watch?v=dQw4w9WgXcQ&feature=share", "youtubemusic", "track", "dQw4w9WgXcQ", "https://music.youtube.com/watch?v=dQw4w9WgXcQ"],
    [
      "https://music.youtube.com/playlist?list=OLAK5uy_kVJnT3l4Y3s4Z6xQwErTyUiOpAsDfGhJk",
      "youtubemusic",
      "album",
      "OLAK5uy_kVJnT3l4Y3s4Z6xQwErTyUiOpAsDfGhJk",
      "https://music.youtube.com/playlist?list=OLAK5uy_kVJnT3l4Y3s4Z6xQwErTyUiOpAsDfGhJk",
    ],
    // TIDAL: the web player, the share address and the old listen host.
    ["https://tidal.com/browse/track/77646172", "tidal", "track", "77646172", "https://tidal.com/browse/track/77646172"],
    ["https://tidal.com/browse/album/77646170/u", "tidal", "album", "77646170", "https://tidal.com/browse/album/77646170"],
    ["https://listen.tidal.com/track/77646172", "tidal", "track", "77646172", "https://tidal.com/browse/track/77646172"],
    ["https://tidal.com/track/77646172?u", "tidal", "track", "77646172", "https://tidal.com/browse/track/77646172"],
  ])("%s → %s %s", (input, store, type, id, url) => {
    const identified = identifyRelease(input);
    expect(identified).toMatchObject({ ok: true, ref: { store, type, id }, url });
  });

  it("keeps the country of an Apple link, which says in which store to look", () => {
    expect(identifyRelease("https://music.apple.com/ae/album/x/1712345678")).toMatchObject({ ok: true, ref: { country: "ae" } });
    const plain = identifyRelease("https://music.apple.com/album/x/1712345678");
    expect(plain.ok && "country" in plain.ref).toBe(false);
  });
});

describe("identifyRelease: the links we refuse, honestly", () => {
  it.each([
    // Short links would have to be opened to learn where they lead: we never fetch a pasted address.
    ["https://spotify.link/AbCdEf123", "shortLink", "spotify"],
    ["https://spoti.fi/3xYz", "shortLink", "spotify"],
    ["https://deezer.page.link/AbCd", "shortLink", "deezer"],
    ["https://link.deezer.com/s/30ABC", "shortLink", "deezer"],
    ["https://apple.co/3AbCdE", "shortLink", "applemusic"],
    // A store's page that is no single release.
    ["https://open.spotify.com/artist/0OdUWJ0sBjDrqHygGUXeCF", "notRelease", "spotify"],
    ["https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M", "notRelease", "spotify"],
    ["spotify:artist:0OdUWJ0sBjDrqHygGUXeCF", "notRelease", "spotify"],
    ["https://music.apple.com/de/artist/mila-aurel/123", "notRelease", "applemusic"],
    ["https://music.apple.com/de/playlist/x/pl.u-123", "notRelease", "applemusic"],
    ["https://www.deezer.com/de/artist/27", "notRelease", "deezer"],
    ["https://www.deezer.com/de/playlist/53362031", "notRelease", "deezer"],
    ["https://music.youtube.com/playlist?list=PLabcdefghijklmnop", "notRelease", "youtubemusic"],
    ["https://music.youtube.com/channel/UC123", "notRelease", "youtubemusic"],
    ["https://tidal.com/browse/artist/123", "notRelease", "tidal"],
    // A store we cannot read: no official lookup (Anghami, Amazon Music), or no release codes (SoundCloud, Bandcamp).
    ["https://play.anghami.com/song/1234567", "unsupportedLink", "anghami"],
    ["https://open.anghami.com/album/7654321", "unsupportedLink", "anghami"],
    ["https://music.amazon.de/albums/B0C1234567", "unsupportedLink", "amazonmusic"],
    ["https://soundcloud.com/mila/nachtstrom", "unsupportedLink", "soundcloud"],
    ["https://milaaurel.bandcamp.com/album/nachtstrom", "unsupportedLink", "bandcamp"],
    ["https://music.youtube.com/browse/MPREb_abcdefghijk", "unsupportedLink", "youtubemusic"],
    // Broken ids.
    ["https://open.spotify.com/track/short", "invalid", "spotify"],
    ["https://www.deezer.com/track/abc", "invalid", "deezer"],
    ["https://music.apple.com/de/album/x/notanumber", "invalid", "applemusic"],
    ["https://music.youtube.com/watch?v=x", "invalid", "youtubemusic"],
  ])("%s → %s (%s)", (input, error, store) => {
    expect(identifyRelease(input)).toEqual({ ok: false, error, store });
  });

  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "unsupportedLink"],
    ["https://milaaurel.com/nachtstrom", "unsupportedLink"],
    ["", "invalid"],
    ["just some words", "invalid"],
    ["ftp://open.spotify.com/track/x", "invalid"],
    ["https://user:pw@open.spotify.com/track/0NachtstromTrack000001", "invalid"],
    [`https://open.spotify.com/track/${"x".repeat(2100)}`, "invalid"],
  ])("%s → %s, no store", (input, error) => {
    expect(identifyRelease(input)).toEqual({ ok: false, error });
  });
});

describe("looksLikeMusicLink", () => {
  it("starts a search for any address on a music store we know, also one it will refuse", () => {
    expect(looksLikeMusicLink(`https://open.spotify.com/track/${SPOTIFY_TRACK}`)).toBe(true);
    expect(looksLikeMusicLink("https://spotify.link/AbCdEf123")).toBe(true);
    expect(looksLikeMusicLink("https://play.anghami.com/song/1")).toBe(true);
    expect(looksLikeMusicLink("https://milaaurel.com")).toBe(false);
    expect(looksLikeMusicLink("Nachtstrom")).toBe(false);
  });
});
