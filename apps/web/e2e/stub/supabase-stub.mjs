// A stand-in for the Supabase HTTP API, for the stub specs (e2e/stub-app.spec.ts, E2E_STUB=1). It
// answers the few requests the app makes on the screens those specs open (the session's user, the
// account's profile and page, orders, the public page and its tour dates, the functions that delete,
// suspend and rename, has_permission() by a seeded role), from data a test seeds over POST /__stub/seed. It is not a database: no row-level
// security, no SQL. What it gives is a real-mode build that runs without the local stack, so the
// browser behaviour of public pages, the order screen and the checkouts can be driven end to end.
//
// Tour dates (ADR 0104): there is no event_feeds table here. `public_event_feeds` answers [] for every
// page except one whose events blocks name the stub's sample artists (STUB_FEED below, fictional, with
// shows dated from now so they never end; STUB_ZONE_FEED, whose shows carry their venue's zone and one of
// which has always ended there): that page gets those feeds, as SQL would hand them out. A
// paused page gets [] (as in SQL). A run that seeds `{ "missing": ["public_event_feeds"] }` gets the answer
// of a database without that function (404, PGRST202), as the hosted database answers before the
// migration; `"public_event_feeds@<username>"` answers so for that page only, so one test's missing function
// never reaches a page another worker opens meanwhile. Reads of the event_feeds and event_feed_seen tables
// always answer that the table does not exist (404, PGRST205).
//
// The team console's own reads (20261230100000_console_reads.sql) answer as a database without them, from the start
// and after every reset: the console then counts from admin_customers(), as it does until the migration has run. So does
// `public_page_extras`: a build with bookings asks for it first and then takes `public_event_feeds`. A seed with
// `{ "answers": { "<name>": <value> } }` gives a function an answer, and with it these are there too.
//
// Storage answers every picture of the public bucket. `{ "late": { "<path after media/>": true } }` in a seed makes one
// answer 503, as when Storage has trouble of its own, until a seed says `false`.
//
// Prepared pages (20261231110000_prepared_pages.sql) are missing the same way, all fourteen functions. A seed with
// `{ "prepared": { "<slug>": <answer of prepared_page> } }` puts `prepared_page` and `prepared_claim` there: the first
// answers from the seed (null for another slug), the second `{ kind: "none" }` unless the seed has a `claim`.
// `{ "prepared": null }` takes both away again and leaves everybody else's data alone, which a reset does not.
//
//   STUB_SUPABASE_PORT=55103 node e2e/stub/supabase-stub.mjs
import { randomUUID } from "node:crypto";
import http from "node:http";

const PORT = Number(process.env.STUB_SUPABASE_PORT ?? 55103);

// 1 × 1 pictures for the public `media` bucket: the optimizer can decode both.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const WEBP = Buffer.from("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==", "base64");

/** What this database does not have from the start: the console's reads, and the bookings' part of a public page. */
const MISSING = ["admin_customers_page", "admin_customer", "admin_customer_lookup", "admin_overview", "admin_analytics", "admin_sign_ins_page", "public_page_extras"];

/** The functions of 20261231110000_prepared_pages.sql a caller may use; the hosted database has none before it has run. */
const PREPARED = [
  ...["pages", "page", "create", "save", "status", "verify", "invite", "uninvite", "publish", "unpublish", "delete"].map((name) => `admin_prepared_${name}`),
  "prepared_page",
  "prepared_claim",
  "queue_prepared_orphans",
];

/** @returns {{ users: Record<string, { id: string, email: string }>, profiles: Record<string, any>, sites: Record<string, any>, orders: Record<string, any>, entitlements: Record<string, any>, roles: Record<string, string>, answers: Record<string, any>, late: Record<string, boolean>, prepared: Record<string, any>, claim: any, missing: string[], calls: string[] }} */
const empty = () => ({ users: {}, profiles: {}, sites: {}, orders: {}, entitlements: {}, roles: {}, answers: {}, late: {}, prepared: {}, claim: null, missing: [...MISSING, ...PREPARED], calls: [] });
let state = empty();

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
  "access-control-allow-headers": "*",
  "access-control-expose-headers": "*",
  "access-control-max-age": "600",
};

const send = (res, status, body, headers = {}) => {
  const payload = body === undefined ? "" : Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { ...CORS, ...(Buffer.isBuffer(body) ? {} : { "content-type": "application/json" }), ...headers });
  res.end(payload);
};

const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      try {
        resolve(text ? JSON.parse(text) : {});
      } catch {
        resolve({});
      }
    });
  });

/** The account a bearer token stands for: the `sub` of its (unsigned) payload, if such a user was seeded. */
function caller(req) {
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "")?.[1] ?? "";
  try {
    const { sub } = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"));
    return state.users[sub] ?? null;
  } catch {
    return null;
  }
}

const authUser = (user) => ({ id: user.id, aud: "authenticated", role: "authenticated", email: user.email, email_confirmed_at: "2026-11-01T00:00:00Z", app_metadata: {}, user_metadata: {}, created_at: "2026-11-01T00:00:00Z" });

/** `column=eq.value` filters of a PostgREST query string. */
const filters = (url) => [...url.searchParams].flatMap(([key, value]) => (value.startsWith("eq.") ? [[key, value.slice(3)]] : []));
const matching = (rows, url) => rows.filter((row) => filters(url).every(([key, value]) => String(row[key]) === value));

/** Rows as PostgREST answers them: one object when the client asked for exactly one, else a list. */
function rows(req, res, list) {
  if ((req.headers.accept ?? "").includes("vnd.pgrst.object")) {
    if (list.length === 1) send(res, 200, list[0]);
    else send(res, 406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: null, hint: null });
    return;
  }
  send(res, 200, list);
}

/** What `public_page()` answers: active, onboarded accounts only. */
function publicPage(handle) {
  const profile = Object.values(state.profiles).find((row) => row.username === String(handle).trim().toLowerCase());
  const site = profile ? state.sites[profile.id] : null;
  if (!profile || !site || profile.status !== "active" || !site.onboarded) return null;
  // "Mit Linkyo gemacht" (ADR 0121): hidden only when the owner switched it off and has Pro, as public_page() decides.
  const hideCredit = site.page?.profile?.visibility?.credit === false && hasPro(profile.id);
  return { page: site.page, theme: site.theme ?? {}, legal: site.legal ?? {}, updatedAt: site.updated_at, ...(hideCredit ? { hideCredit: true } : {}) };
}

/**
 * public.has_pro(), for the stub's seeded entitlements: a running Pro (active or past due) inside its period. The
 * invite program's Pro for life and the team's `subscriptions` are not part of the stub.
 */
function hasPro(id) {
  return Object.values(state.entitlements).some(
    (row) =>
      row.profile_id === id &&
      row.product === "pro" &&
      (row.status === "active" || row.status === "past_due") &&
      (!row.current_period_end || Date.parse(row.current_period_end) > Date.now()),
  );
}

/**
 * The stub's one connected artist (fictional): a page names it with an events block's
 * `feed: { provider: "ticketmaster", id: "stub-nachtfalter", name: "Nachtfalter" }`.
 */
const STUB_FEED = { provider: "ticketmaster", id: "stub-nachtfalter" };
const DAY = 86_400_000;

/** The sample artist's shows, from now on: +5, +12 (a matinee and an evening show in one city), +40 days. */
function stubShows() {
  const day = (days) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
  const show = (n, days, city, venue, extra = {}) => ({ id: `stub-nf-${String(n)}`, date: day(days), city, venue, url: `https://example.com/tickets/nachtfalter/${String(n)}`, status: "onsale", ...extra });
  return [
    show(1, 5, "Hamburg", "Halle am Fluss", { time: "20:00", country: "DE" }),
    show(2, 12, "Wien", "Saal Morgenrot", { time: "15:00", country: "AT" }),
    show(3, 12, "Wien", "Saal Morgenrot", { time: "20:00", country: "AT" }),
    show(4, 40, "Zürich", "Studio Weststrand", { country: "CH" }),
  ];
}

/**
 * The second sample artist (fictional), whose shows end at their venue (ADR 0104, a show's own time zone): two on the
 * UTC date of ten hours ago, one in Kiritimati (UTC+14), whose day ended there at 10:00 UTC on that date, so always
 * before now, and one in Pago Pago (UTC−11), whose day ends at 11:00 UTC on the next date, so at least an hour after
 * now; and one in Hamburg in five days. As the server stores them, so with a `timezone` each.
 */
const STUB_ZONE_FEED = { provider: "ticketmaster", id: "stub-zonen" };

function zoneShows() {
  const day = (days) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
  const show = (n, days, city, venue, timezone, extra = {}) => ({ id: `stub-z-${String(n)}`, date: day(days), city, venue, url: `https://example.com/tickets/zonen/${String(n)}`, status: "onsale", timezone, ...extra });
  return [
    show(1, -10 / 24, "Kiritimati", "Lagunenbühne", "Pacific/Kiritimati", { time: "20:00", country: "KI" }),
    show(2, -10 / 24, "Pago Pago", "Hafenhalle", "Pacific/Pago_Pago", { time: "20:00", country: "AS" }),
    show(3, 5, "Hamburg", "Halle am Fluss", "Europe/Berlin", { time: "20:00", country: "DE" }),
  ];
}

/** Whether a page's events blocks name this feed (public.page_names_feed). */
const namesFeed = (page, feed) => Array.isArray(page?.blocks) && page.blocks.some((block) => block?.type === "events" && block.feed?.provider === feed.provider && block.feed?.id === feed.id);

/** What `public_event_feeds()` answers: the sample feeds a shown, unpaused page names, in provider and id order; else []. */
function publicEventFeeds(handle) {
  const page = publicPage(handle)?.page;
  if (!page || page.profile?.visibility?.paused === true) return [];
  const syncedAt = new Date(Date.now() - 3_600_000).toISOString();
  return [
    [STUB_FEED, stubShows()],
    [STUB_ZONE_FEED, zoneShows()],
  ]
    .filter(([feed]) => namesFeed(page, feed))
    .sort(([a], [b]) => (a.id < b.id ? -1 : 1))
    .map(([feed, items]) => ({ ...feed, items, total: items.length, syncedAt }));
}

/** PostgREST's answers for a function or a table the database does not have. */
const missingFunction = (name) => ({ code: "PGRST202", message: `Could not find the function public.${name} in the schema cache`, details: null, hint: null });
const missingTable = (name) => ({ code: "PGRST205", message: `Could not find the table 'public.${name}' in the schema cache`, details: null, hint: null });

/** Permissions that are the owner's alone (`role_permissions`); every other one stands for "is on the team" here. */
const OWNER_ONLY = ["team.manage", "customers.delete"];

/** An account's profile and page are gone (the account was deleted). */
function forget(id) {
  const without = (table) => Object.fromEntries(Object.entries(table).filter(([key]) => key !== id));
  state.profiles = without(state.profiles);
  state.sites = without(state.sites);
}

const RPC = {
  prepared_page: (args) => (Object.hasOwn(state.prepared, args.page_slug) ? state.prepared[args.page_slug] : null),
  prepared_claim: () => state.claim ?? { kind: "none" },
  public_page: (args) => publicPage(args.handle),
  public_event_feeds: (args) => publicEventFeeds(args.handle),
  username_status: () => "ok",
  // `roles: { "<account id>": "owner" }` in a seed puts an account on the team; nobody else has a permission.
  has_permission: (args, user) => {
    const role = user ? state.roles[user.id] : undefined;
    return role !== undefined && (role === "owner" || !OWNER_ONLY.includes(String(args.wanted)));
  },
  my_orders: (_args, user) => Object.values(state.orders).filter((order) => order.profile_id === user?.id),
  my_order: (args, user) => {
    const order = state.orders[args.target];
    return order && order.profile_id === user?.id ? order : null;
  },
  change_username: (args, user) => {
    const profile = user ? state.profiles[user.id] : null;
    if (!profile) return "unavailable";
    profile.username = String(args.candidate).trim().toLowerCase();
    const site = state.sites[profile.id];
    if (site) site.page = { ...site.page, profile: { ...site.page.profile, username: profile.username } };
    return "ok";
  },
  delete_my_account: (_args, user) => {
    if (user) forget(user.id);
    return null;
  },
  admin_delete_customer: (args) => {
    forget(args.customer);
    return null;
  },
  admin_set_status: (args) => {
    if (state.profiles[args.customer]) state.profiles[args.customer].status = args.next;
    return null;
  },
  // A team decision (20261128100000_reports.sql), as far as these cases go: a suspension with its reason and ground
  // takes the account offline and answers like the function (the decision's id, the account, its address then).
  admin_moderate: (args) => {
    const profile = state.profiles[args.customer];
    if (args.decision === "suspend" && profile && args.why && args.legal_ground) profile.status = "suspended";
    return { decision: randomUUID(), customer: args.customer, username: profile?.username ?? "", locale: "de", blockLabel: null, decidedAt: new Date().toISOString(), report: null };
  },
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${String(PORT)}`);
  const path = url.pathname;
  if (req.method === "OPTIONS") return send(res, 204);
  if (path === "/health") return send(res, 200, { ok: true });

  // Test control: replace or extend the data, and read which functions were called.
  if (path === "/__stub/seed" && req.method === "POST") {
    const seed = await readBody(req);
    for (const key of ["users", "profiles", "sites", "orders", "entitlements", "roles", "answers", "late"]) Object.assign(state[key], seed[key] ?? {});
    if (seed.prepared === null) Object.assign(state, { prepared: {}, claim: null, missing: [...new Set([...state.missing, ...PREPARED])] });
    if (seed.prepared) {
      Object.assign(state.prepared, seed.prepared);
      state.missing = state.missing.filter((name) => name !== "prepared_page" && name !== "prepared_claim");
    }
    if (seed.claim) state.claim = seed.claim;
    // Functions to answer as missing from the database (PGRST202) from now on, until a reset: "<name>" for every
    // call, "<name>@<handle>" only for calls about that page. An answer that was seeded comes first.
    if (Array.isArray(seed.missing)) state.missing = [...new Set([...state.missing, ...seed.missing.map(String)])];
    return send(res, 200, { ok: true });
  }
  if (path === "/__stub/reset" && req.method === "POST") {
    state = empty();
    return send(res, 200, { ok: true });
  }
  if (path === "/__stub/calls") return send(res, 200, state.calls);

  const user = caller(req);

  if (path === "/auth/v1/user") return user ? send(res, 200, authUser(user)) : send(res, 401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
  if (path === "/auth/v1/logout") return send(res, 204);
  if (path.startsWith("/auth/v1/")) return send(res, 400, { code: 400, error_code: "validation_failed", msg: "not available in the stub" });

  if (path.startsWith("/rest/v1/rpc/")) {
    const name = path.slice("/rest/v1/rpc/".length);
    const args = req.method === "POST" ? await readBody(req) : Object.fromEntries(url.searchParams);
    state.calls.push(name);
    if (Object.hasOwn(state.answers, name)) return send(res, 200, state.answers[name]);
    const handle = typeof args?.handle === "string" ? args.handle.trim().toLowerCase() : null;
    if (state.missing.includes(name) || (handle !== null && state.missing.includes(`${name}@${handle}`))) return send(res, 404, missingFunction(name));
    const answer = RPC[name] ? RPC[name](args, user) : null;
    return send(res, 200, answer);
  }

  if (path.startsWith("/rest/v1/")) {
    const table = path.slice("/rest/v1/".length);
    // Tour dates live in tables the stub does not have (ADR 0104; event_feed_seen, its new shows, came after).
    if (table === "event_feeds" || table === "event_feed_seen") return send(res, 404, missingTable(table));
    if (table === "profiles" && req.method === "GET") return rows(req, res, matching(Object.values(state.profiles), url));
    if (table === "sites") {
      const found = matching(Object.values(state.sites), url);
      if (req.method === "GET") return rows(req, res, found);
      if (req.method === "PATCH") {
        const patch = await readBody(req);
        for (const row of found) Object.assign(row, patch);
        return (req.headers.prefer ?? "").includes("return=representation") ? rows(req, res, found) : send(res, 204);
      }
    }
    if (table === "orders" && req.method === "GET") return rows(req, res, matching(Object.values(state.orders), url));
    // An owner's Pro entitlements (the Plan pane's portal route reads its Stripe customer from them).
    if (table === "entitlements" && req.method === "GET") return rows(req, res, matching(Object.values(state.entitlements), url));
    // Every other table is empty; writes are accepted and forgotten.
    return req.method === "GET" ? rows(req, res, []) : send(res, 204);
  }

  // Storage: the public media bucket serves a tiny picture (WebP for *.webp), listings are empty.
  if (path.startsWith("/storage/v1/object/public/media/")) {
    if (state.late[path.slice("/storage/v1/object/public/media/".length)]) return send(res, 503, { statusCode: "503", error: "Service Unavailable", message: "stub" });
    const webp = path.endsWith(".webp");
    return send(res, 200, webp ? WEBP : PNG, { "content-type": webp ? "image/webp" : "image/png", "cache-control": "max-age=3600" });
  }
  if (path.startsWith("/storage/v1/object/list/")) return send(res, 200, []);
  if (path.startsWith("/storage/v1/")) return send(res, 200, []);

  return send(res, 404, { message: "not in the stub" });
});

server.listen(PORT, "127.0.0.1", () => {
  console.warn(`Supabase stub on http://127.0.0.1:${String(PORT)}`);
});
