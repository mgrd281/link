// A local stand-in for the music stores the smart music link asks (ADR 0123): Deezer's public API, Apple's iTunes
// Search/Lookup API, Spotify's Web API, accounts service and oEmbed, the YouTube Data API v3 and TIDAL's Open API v2.
// For the real-mode e2e suite and unit tests only. It is never reached from Vercel: the app takes a base address other
// than a store's own only on a loopback address and only off Vercel (features/music-links/server/config.ts). Every
// release, artist, id, code and picture address here is made up.
//
// One server, one path prefix per store (point the app's variables at them, port MOCK_MUSIC_PORT, default 54396):
//
//   DEEZER_API_BASE        http://127.0.0.1:54396/deezer
//   ITUNES_API_BASE        http://127.0.0.1:54396/itunes
//   SPOTIFY_API_BASE       http://127.0.0.1:54396/spotify/v1       (Bearer mock-spotify-token, else 401)
//   SPOTIFY_ACCOUNTS_BASE  http://127.0.0.1:54396/spotify-accounts (Basic mock-spotify-id:mock-spotify-secret)
//   SPOTIFY_OEMBED_BASE    http://127.0.0.1:54396/spotify-oembed
//   YOUTUBE_API_BASE       http://127.0.0.1:54396/youtube/v3       (key=mock-youtube-key, else 403)
//   TIDAL_API_BASE         http://127.0.0.1:54396/tidal/v2         (Bearer mock-tidal-token, else 401)
//   TIDAL_AUTH_BASE        http://127.0.0.1:54396/tidal-auth/v1    (Basic mock-tidal-id:mock-tidal-secret)
//
// Four fixed releases by the made-up artist "Mila Aurel":
//   - "Nachtstrom", a single song with its ISRC on every store (and its album barcode on Apple);
//   - "Glasland", an EP found by its barcode (Spotify keeps it with a leading zero, the others without);
//   - "Kupferlicht", a song only found by its name (no other store knows its codes; TIDAL, code only, has nothing);
//   - "Leerlauf", a song only Deezer has.
// Deezer answers its errors as the real API does: HTTP 200 with { error: { code: 800 } } for no data.
//
//   POST /__music/fail  { store, status?, quota?, delayMs?, count? }  the next `count` (default 1) requests to `store`
//                       (deezer, itunes, spotify, youtube, tidal) answer `status`, Deezer's quota error (`quota`), or
//                       wait `delayMs` first. Unit tests only: the e2e workers share this server.
//   POST /__music/reset                                               forgets the failures and the requests.
//   GET  /__music/requests                                            { requests: [{ store, path, identifying }] } (no
//                       keys; `identifying`: the names of any header that could say who asked, which must stay empty).

export const port = Number(process.env.MOCK_MUSIC_PORT ?? 54396);

/** Requests seen, for tests: the store, the path with its query (keys removed) and any identifying header's name. */
export const requests = [];
/** Headers that would tell a store about the creator or their browser. */
const IDENTIFYING = ["x-forwarded-for", "x-real-ip", "forwarded", "cookie", "referer", "x-vercel-forwarded-for", "cf-connecting-ip", "true-client-ip"];
const failures = new Map();

const ARTIST = "Mila Aurel";
const SPOTIFY_TOKEN = "mock-spotify-token";
const TIDAL_TOKEN = "mock-tidal-token";
const YOUTUBE_KEY = "mock-youtube-key";
const basic = (id, secret) => `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`;
const SPOTIFY_BASIC = basic("mock-spotify-id", "mock-spotify-secret");
const TIDAL_BASIC = basic("mock-tidal-id", "mock-tidal-secret");

const deezerCover = (hash) => `https://cdn-images.dzcdn.net/images/cover/${hash}/1000x1000-000000-80-0-0.jpg`;
const appleArtwork = (hash) => `https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/${hash}/source/100x100bb.jpg`;
const spotifyImage = (hash) => `https://i.scdn.co/image/ab67616d0000b273${hash.slice(0, 24)}`;

/**
 * The catalog. `deezer`, `apple`, `spotify`, `youtube`, `tidal`: where each store has the release (absent: it has not).
 * `codes`: which stores answer a code lookup for it (ISRC for songs, the barcode for albums).
 */
const RELEASES = [
  {
    key: "nachtstrom",
    type: "track",
    title: "Nachtstrom",
    date: "2024-03-01",
    isrc: "DEA172400101",
    album: { title: "Nachtstrom", recordType: "single", tracks: 1, upc: "4260123456781" },
    hash: "0f1e2d3c4b5a69788796a5b4c3d2e1f0",
    deezer: { id: 900000101, albumId: 900000100 },
    apple: { id: 1900000101, albumId: 1900000100 },
    spotify: { id: "0NachtstromTrack000001", albumId: "0NachtstromAlbum000001" },
    youtube: { id: "Nchtstrm001" },
    tidal: { id: "900000101", albumId: "900000100" },
    codes: ["deezer", "apple", "spotify", "tidal"],
  },
  {
    key: "glasland",
    type: "album",
    title: "Glasland",
    date: "2025-06-13",
    album: { title: "Glasland", recordType: "ep", tracks: 5, upc: "196922000017" },
    spotifyUpc: "0196922000017",
    hash: "a1b2c3d4e5f60718293a4b5c6d7e8f90",
    deezer: { id: 900000200 },
    apple: { id: 1900000200 },
    spotify: { id: "0GlaslandAlbum00000001" },
    youtube: { id: "OLAK5uy_mockGlasland0000000000000000000000" },
    tidal: { id: "900000200" },
    codes: ["deezer", "apple", "spotify", "tidal"],
  },
  {
    key: "kupferlicht",
    type: "track",
    title: "Kupferlicht",
    date: "2025-09-05",
    isrc: "DEA172400301",
    album: { title: "Kupferlicht", recordType: "single", tracks: 1, upc: "4260123456804" },
    hash: "11223344556677889900aabbccddeeff",
    deezer: { id: 900000301, albumId: 900000300 },
    apple: { id: 1900000301, albumId: 1900000399 },
    spotify: { id: "0KupferlichtTrack00001", albumId: "0KupferlichtAlbum00001" },
    youtube: { id: "Kpfrlicht01" },
    codes: ["deezer"],
  },
  {
    key: "leerlauf",
    type: "track",
    title: "Leerlauf",
    date: "2025-11-21",
    isrc: "DEA172400401",
    album: { title: "Leerlauf", recordType: "single", tracks: 1, upc: "4260123456811" },
    hash: "ffeeddccbbaa00998877665544332211",
    deezer: { id: 900000401, albumId: 900000400 },
    codes: ["deezer"],
  },
];

/** Near misses every name search also returns first: a remix and another artist's song of the same name. */
const DECOYS = (title) => [
  { title: `${title} (Remix)`, artist: ARTIST },
  { title, artist: "Mila Aurelia" },
];

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json;charset=utf-8" });
  res.end(JSON.stringify(body));
};

const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => resolve(""));
  });

const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const has = (release, store) => release[store] !== undefined;
const knowsCode = (release, store) => release.codes.includes(store);

// ---------- Deezer ----------

const deezerNoData = { error: { type: "DataException", message: "no data", code: 800 } };

function deezerAlbum(release) {
  const id = release.type === "album" ? release.deezer.id : release.deezer.albumId;
  return {
    id,
    title: release.album.title,
    upc: release.album.upc,
    link: `https://www.deezer.com/album/${String(id)}`,
    cover_big: deezerCover(release.hash).replace("1000x1000", "500x500"),
    cover_xl: deezerCover(release.hash),
    nb_tracks: release.album.tracks,
    release_date: release.date,
    record_type: release.album.recordType,
    artist: { id: 27, name: ARTIST, type: "artist" },
    type: "album",
  };
}

function deezerTrack(release) {
  return {
    id: release.deezer.id,
    readable: true,
    title: release.title,
    isrc: release.isrc,
    link: `https://www.deezer.com/track/${String(release.deezer.id)}`,
    duration: 214,
    release_date: release.date,
    artist: { id: 27, name: ARTIST, type: "artist" },
    album: { id: release.deezer.albumId, title: release.album.title, cover_big: deezerCover(release.hash).replace("1000x1000", "500x500"), cover_xl: deezerCover(release.hash), type: "album" },
    type: "track",
  };
}

/** artist:"X" track:"Y" (or album:"Y"), Deezer's advanced search. */
function deezerQuery(q) {
  const artist = /artist:"([^"]*)"/.exec(q)?.[1] ?? "";
  const title = /(?:track|album):"([^"]*)"/.exec(q)?.[1] ?? "";
  return { artist: artist.trim(), title: title.trim() };
}

function deezer(path, url, res) {
  let match;
  if ((match = /^\/track\/isrc:([A-Z0-9]+)$/.exec(path))) {
    const release = RELEASES.find((entry) => entry.type === "track" && entry.isrc === match[1] && knowsCode(entry, "deezer"));
    return json(res, 200, release ? deezerTrack(release) : deezerNoData);
  }
  if ((match = /^\/album\/upc:(\d+)$/.exec(path))) {
    const release = RELEASES.find((entry) => has(entry, "deezer") && knowsCode(entry, "deezer") && entry.album.upc === match[1]);
    return json(res, 200, release ? deezerAlbum(release) : deezerNoData);
  }
  if ((match = /^\/track\/(\d+)$/.exec(path))) {
    const release = RELEASES.find((entry) => entry.type === "track" && String(entry.deezer?.id) === match[1]);
    return json(res, 200, release ? deezerTrack(release) : deezerNoData);
  }
  if ((match = /^\/album\/(\d+)$/.exec(path))) {
    const release = RELEASES.find((entry) => has(entry, "deezer") && String(entry.type === "album" ? entry.deezer.id : entry.deezer.albumId) === match[1]);
    return json(res, 200, release ? deezerAlbum(release) : deezerNoData);
  }
  if ((match = /^\/search\/(track|album)$/.exec(path))) {
    const { artist, title } = deezerQuery(url.searchParams.get("q") ?? "");
    const kind = match[1];
    const found = RELEASES.filter((entry) => has(entry, "deezer") && entry.type === kind && same(entry.title, title) && same(ARTIST, artist));
    const decoys = title ? DECOYS(title).map((decoy, index) => ({ id: 800000000 + index, title: decoy.title, artist: { name: decoy.artist }, type: kind })) : [];
    const data = [...decoys, ...found.map((entry) => (kind === "track" ? deezerTrack(entry) : deezerAlbum(entry)))];
    return json(res, 200, { data, total: data.length });
  }
  return json(res, 200, { error: { type: "MissingParameterException", message: "mock: unknown path", code: 501 } });
}

// ---------- Apple (iTunes Search / Lookup) ----------

function appleCollection(release, country) {
  const id = release.type === "album" ? release.apple.id : release.apple.albumId;
  const suffix = release.album.recordType === "single" ? " - Single" : release.album.recordType === "ep" ? " - EP" : "";
  return {
    wrapperType: "collection",
    collectionType: "Album",
    artistId: 1900000001,
    collectionId: id,
    artistName: ARTIST,
    collectionName: `${release.album.title}${suffix}`,
    collectionViewUrl: `https://music.apple.com/${country}/album/${release.key}/${String(id)}?uo=4`,
    artworkUrl100: appleArtwork(release.hash),
    trackCount: release.album.tracks,
    country: "DEU",
    releaseDate: `${release.date}T07:00:00Z`,
  };
}

function appleSong(release, country) {
  return {
    wrapperType: "track",
    kind: "song",
    artistId: 1900000001,
    collectionId: release.apple.albumId,
    trackId: release.apple.id,
    artistName: ARTIST,
    collectionName: `${release.album.title} - Single`,
    trackName: release.title,
    collectionViewUrl: `https://music.apple.com/${country}/album/${release.key}/${String(release.apple.albumId)}?uo=4`,
    trackViewUrl: `https://music.apple.com/${country}/album/${release.key}/${String(release.apple.albumId)}?i=${String(release.apple.id)}&uo=4`,
    artworkUrl100: appleArtwork(release.hash),
    releaseDate: `${release.date}T07:00:00Z`,
    country: "DEU",
  };
}

const appleAnswer = (results) => ({ resultCount: results.length, results });

function apple(path, url, res) {
  const country = (url.searchParams.get("country") ?? "us").toLowerCase();
  if (path === "/lookup") {
    const id = url.searchParams.get("id");
    const upc = url.searchParams.get("upc");
    if (id) {
      const song = RELEASES.find((entry) => entry.type === "track" && String(entry.apple?.id) === id);
      if (song) return json(res, 200, appleAnswer([appleSong(song, country)]));
      const album = RELEASES.find((entry) => has(entry, "apple") && String(entry.type === "album" ? entry.apple.id : entry.apple.albumId) === id);
      return json(res, 200, appleAnswer(album ? [appleCollection(album, country)] : []));
    }
    if (upc) {
      // Exactly as Apple keeps the barcode: another form of it (a leading zero more or less) finds nothing.
      const release = RELEASES.find((entry) => has(entry, "apple") && knowsCode(entry, "apple") && entry.album.upc === upc);
      if (!release) return json(res, 200, appleAnswer([]));
      const songs = release.type === "track" && url.searchParams.get("entity") === "song" ? [appleSong(release, country)] : [];
      return json(res, 200, appleAnswer([appleCollection(release, country), ...songs]));
    }
    return json(res, 400, { errorMessage: "mock: id or upc", queryParameters: {} });
  }
  if (path === "/search") {
    const term = (url.searchParams.get("term") ?? "").toLowerCase();
    const entity = url.searchParams.get("entity") ?? "song";
    const kind = entity === "album" ? "album" : "track";
    const found = RELEASES.filter((entry) => has(entry, "apple") && entry.type === kind && term.includes(entry.title.toLowerCase()) && term.includes(ARTIST.toLowerCase()));
    return json(res, 200, appleAnswer(found.map((entry) => (kind === "track" ? appleSong(entry, country) : appleCollection(entry, country)))));
  }
  return json(res, 404, { errorMessage: "mock: unknown path" });
}

// ---------- Spotify ----------

function spotifyAlbum(release) {
  const id = release.type === "album" ? release.spotify.id : release.spotify.albumId;
  return {
    id,
    name: release.album.title,
    album_type: release.album.recordType === "album" ? "album" : "single",
    total_tracks: release.album.tracks,
    release_date: release.date,
    release_date_precision: "day",
    images: [
      { url: spotifyImage(release.hash), width: 640, height: 640 },
      { url: `${spotifyImage(release.hash)}-small`, width: 64, height: 64 },
    ],
    artists: [{ id: "0MilaAurelArtist000001", name: ARTIST, type: "artist" }],
    external_ids: knowsCode(release, "spotify") ? { upc: release.spotifyUpc ?? release.album.upc } : {},
    external_urls: { spotify: `https://open.spotify.com/album/${id}` },
    type: "album",
  };
}

function spotifyTrack(release) {
  const album = spotifyAlbum(release);
  delete album.external_ids;
  return {
    id: release.spotify.id,
    name: release.title,
    artists: [{ id: "0MilaAurelArtist000001", name: ARTIST, type: "artist" }],
    external_ids: knowsCode(release, "spotify") ? { isrc: release.isrc } : {},
    external_urls: { spotify: `https://open.spotify.com/track/${release.spotify.id}` },
    album,
    type: "track",
  };
}

function spotify(path, url, req, res) {
  if (req.headers.authorization !== `Bearer ${SPOTIFY_TOKEN}`) return json(res, 401, { error: { status: 401, message: "Invalid access token" } });
  let match;
  if ((match = /^\/v1\/tracks\/([A-Za-z0-9]+)$/.exec(path))) {
    const release = RELEASES.find((entry) => entry.type === "track" && entry.spotify?.id === match[1]);
    return release ? json(res, 200, spotifyTrack(release)) : json(res, 404, { error: { status: 404, message: "Resource not found" } });
  }
  if ((match = /^\/v1\/albums\/([A-Za-z0-9]+)$/.exec(path))) {
    const release = RELEASES.find((entry) => has(entry, "spotify") && (entry.type === "album" ? entry.spotify.id : entry.spotify.albumId) === match[1]);
    return release ? json(res, 200, spotifyAlbum(release)) : json(res, 404, { error: { status: 404, message: "Resource not found" } });
  }
  if (path === "/v1/search") {
    const q = url.searchParams.get("q") ?? "";
    const type = url.searchParams.get("type") === "album" ? "album" : "track";
    const isrc = /^isrc:([A-Z0-9]+)$/i.exec(q)?.[1];
    const upc = /^upc:(\d+)$/.exec(q)?.[1];
    const title = /(?:track|album):"([^"]*)"/.exec(q)?.[1]?.trim();
    const artist = /artist:"([^"]*)"/.exec(q)?.[1]?.trim();
    const pool = RELEASES.filter((entry) => has(entry, "spotify") && entry.type === type);
    const found = isrc
      ? pool.filter((entry) => knowsCode(entry, "spotify") && entry.isrc === isrc)
      : upc
        ? pool.filter((entry) => knowsCode(entry, "spotify") && (entry.spotifyUpc ?? entry.album.upc) === upc)
        : pool.filter((entry) => title !== undefined && artist !== undefined && same(entry.title, title) && same(ARTIST, artist));
    const items = found.map((entry) => (type === "track" ? spotifyTrack(entry) : spotifyAlbum(entry)));
    return json(res, 200, type === "track" ? { tracks: { items, total: items.length } } : { albums: { items, total: items.length } });
  }
  return json(res, 404, { error: { status: 404, message: "Service not found" } });
}

async function spotifyAccounts(path, req, res) {
  if (path !== "/api/token" || req.method !== "POST") return json(res, 404, { error: "not_found" });
  const body = await readBody(req);
  if (req.headers.authorization !== SPOTIFY_BASIC || !body.includes("grant_type=client_credentials")) return json(res, 400, { error: "invalid_client" });
  return json(res, 200, { access_token: SPOTIFY_TOKEN, token_type: "Bearer", expires_in: 3600 });
}

function spotifyOembed(path, url, res) {
  if (path !== "/oembed") return json(res, 404, {});
  const address = url.searchParams.get("url") ?? "";
  const id = /^https:\/\/open\.spotify\.com\/(track|album)\/([A-Za-z0-9]{22})$/.exec(address);
  const release = id && RELEASES.find((entry) => has(entry, "spotify") && entry.type === id[1] && entry.spotify.id === id[2]);
  if (!release) return json(res, 404, { error: "not found" });
  return json(res, 200, {
    html: `<iframe src="https://open.spotify.com/embed/${id[1]}/${id[2]}"></iframe>`,
    width: 456,
    height: 152,
    version: "1.0",
    provider_name: "Spotify",
    provider_url: "https://spotify.com",
    type: "rich",
    title: release.title,
    thumbnail_url: spotifyImage(release.hash),
    thumbnail_width: 300,
    thumbnail_height: 300,
  });
}

// ---------- YouTube Data API v3 ----------

function youtubeSnippet(release) {
  return {
    publishedAt: `${release.date}T07:00:00Z`,
    channelId: "UCmockMilaAurelTopic0001",
    title: release.type === "album" ? `Album - ${release.title}` : release.title,
    channelTitle: `${ARTIST} - Topic`,
    thumbnails: { high: { url: `https://i.ytimg.com/vi/${release.youtube.id}/hqdefault.jpg`, width: 480, height: 360 } },
  };
}

function youtube(path, url, res) {
  if (url.searchParams.get("key") !== YOUTUBE_KEY) return json(res, 403, { error: { code: 403, message: "mock: API key not valid", errors: [{ reason: "forbidden" }] } });
  if (path === "/v3/videos" || path === "/v3/playlists") {
    const kind = path === "/v3/videos" ? "track" : "album";
    const id = url.searchParams.get("id") ?? "";
    const release = RELEASES.find((entry) => entry.type === kind && entry.youtube?.id === id);
    return json(res, 200, { kind: "youtube#listResponse", items: release ? [{ kind: "youtube#item", id, snippet: youtubeSnippet(release) }] : [] });
  }
  if (path === "/v3/search") {
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    const kind = url.searchParams.get("type") === "playlist" ? "album" : "track";
    const found = RELEASES.filter((entry) => has(entry, "youtube") && entry.type === kind && q.includes(entry.title.toLowerCase()) && q.includes(ARTIST.toLowerCase()));
    const items = found.map((entry) => ({
      kind: "youtube#searchResult",
      id: kind === "track" ? { kind: "youtube#video", videoId: entry.youtube.id } : { kind: "youtube#playlist", playlistId: entry.youtube.id },
      snippet: youtubeSnippet(entry),
    }));
    // A fan's upload of the same song, on someone else's channel, is never the release.
    const fan = { kind: "youtube#searchResult", id: { kind: "youtube#video", videoId: "FanUpload01" }, snippet: { title: q, channelTitle: "Fan Kanal" } };
    return json(res, 200, { kind: "youtube#searchListResponse", items: [fan, ...items] });
  }
  return json(res, 404, { error: { code: 404, message: "mock: unknown path" } });
}

// ---------- TIDAL Open API v2 ----------

function tidalResource(release, type) {
  if (type === "tracks") return { id: release.tidal.id, type: "tracks", attributes: { title: release.title, isrc: release.isrc, duration: "PT3M34S" } };
  const id = release.type === "album" ? release.tidal.id : release.tidal.albumId;
  return {
    id,
    type: "albums",
    attributes: { title: release.album.title, barcodeId: release.album.upc, releaseDate: release.date, numberOfItems: release.album.tracks, type: release.album.recordType.toUpperCase() },
  };
}

const tidalArtist = { id: "900000001", type: "artists", attributes: { name: ARTIST } };

function tidal(path, url, req, res) {
  if (req.headers.authorization !== `Bearer ${TIDAL_TOKEN}`) return json(res, 401, { errors: [{ status: "401", code: "UNAUTHORIZED" }] });
  let match;
  if ((match = /^\/v2\/(tracks|albums)\/(\d+)$/.exec(path))) {
    const type = match[1];
    const release = RELEASES.find((entry) => has(entry, "tidal") && (type === "tracks" ? entry.type === "track" && entry.tidal.id === match[2] : (entry.type === "album" ? entry.tidal.id : entry.tidal.albumId) === match[2]));
    return release ? json(res, 200, { data: tidalResource(release, type), included: [tidalArtist] }) : json(res, 404, { errors: [{ status: "404", code: "NOT_FOUND" }] });
  }
  if (path === "/v2/tracks" || path === "/v2/albums") {
    const isrc = url.searchParams.get("filter[isrc]");
    const barcode = url.searchParams.get("filter[barcodeId]");
    const found = RELEASES.filter(
      (entry) => has(entry, "tidal") && knowsCode(entry, "tidal") && (path === "/v2/tracks" ? entry.type === "track" && entry.isrc === isrc : entry.type === "album" && entry.album.upc === barcode),
    );
    return json(res, 200, { data: found.map((entry) => tidalResource(entry, path === "/v2/tracks" ? "tracks" : "albums")) });
  }
  return json(res, 404, { errors: [{ status: "404", code: "NOT_FOUND" }] });
}

async function tidalAuth(path, req, res) {
  if (path !== "/v1/oauth2/token" || req.method !== "POST") return json(res, 404, {});
  const body = await readBody(req);
  if (req.headers.authorization !== TIDAL_BASIC || !body.includes("grant_type=client_credentials")) return json(res, 401, { error: "invalid_client" });
  return json(res, 200, { access_token: TIDAL_TOKEN, token_type: "Bearer", expires_in: 86400 });
}

// ---------- Routing ----------

const STORES = [
  ["/deezer", "deezer"],
  ["/itunes", "itunes"],
  ["/spotify-accounts", "spotify"],
  ["/spotify-oembed", "spotify"],
  ["/spotify", "spotify"],
  ["/youtube", "youtube"],
  ["/tidal-auth", "tidal"],
  ["/tidal", "tidal"],
];

export async function handle(req, res) {
  const url = new URL(req.url ?? "/", "http://mock.local");
  const path = url.pathname;

  if (path === "/__music/requests" && req.method === "GET") return json(res, 200, { requests });
  if (path === "/__music/reset" && req.method === "POST") {
    requests.length = 0;
    failures.clear();
    return json(res, 200, { ok: true });
  }
  if (path === "/__music/fail" && req.method === "POST") {
    let body = null;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      body = null;
    }
    const store = String(body?.store ?? "");
    if (!STORES.some(([, name]) => name === store)) return json(res, 400, { error: "store" });
    failures.set(store, { status: Number(body?.status ?? 0), quota: body?.quota === true, delayMs: Number(body?.delayMs ?? 0), count: Number(body?.count ?? 1) });
    return json(res, 200, { ok: true });
  }

  const entry = STORES.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`));
  if (!entry) return json(res, 404, { error: "mock: unknown store" });
  const [prefix, store] = entry;
  const rest = path.slice(prefix.length);
  const query = new URLSearchParams(url.search);
  query.delete("key");
  // Which headers that could say who asked came along (none should: the app sends the release, never the creator).
  const identifying = IDENTIFYING.filter((name) => req.headers[name] !== undefined);
  requests.push({ store, path: `${rest}${query.size > 0 ? `?${query.toString()}` : ""}`, prefix, identifying });

  const failure = failures.get(store);
  if (failure && failure.count > 0) {
    failure.count -= 1;
    if (failure.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, failure.delayMs));
    if (failure.quota) return json(res, 200, { error: { type: "Exception", message: "Quota limit exceeded", code: 4 } });
    if (failure.status >= 400) return json(res, failure.status, { error: "mock: failure" });
  }

  if (prefix === "/deezer") return deezer(rest, url, res);
  if (prefix === "/itunes") return apple(rest, url, res);
  if (prefix === "/spotify-accounts") return spotifyAccounts(rest, req, res);
  if (prefix === "/spotify-oembed") return spotifyOembed(rest, url, res);
  if (prefix === "/spotify") return spotify(rest, url, req, res);
  if (prefix === "/youtube") return youtube(rest, url, res);
  if (prefix === "/tidal-auth") return tidalAuth(rest, req, res);
  return tidal(rest, url, req, res);
}
