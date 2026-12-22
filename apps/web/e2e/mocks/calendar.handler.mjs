// A local stand-in for the creators' own calendars (ADR 0110 §13), for the real-mode e2e suite and unit tests only. With
// BOOKING_CALENDAR_TEST_PORT on this port the server reads every calendar address here, whatever its host
// (features/bookings/server/calendar-fetch.ts; ignored on Vercel), so the address a creator adds keeps the shape of a
// real one: https://cal-<tag>.example.org/c/<name>.ics. No real calendar is ever asked.
//
// Isolated per test: every state below belongs to one <name> (letters, digits and hyphens), and a test takes names of its
// own (`uniqueName`), so parallel workers never share one and nothing needs a reset between runs.
//
//   GET  /c/<name>.ics     the calendar a test put under that name, else the provider file of that name (google, outlook
//                          and icloud: features/bookings/__fixtures__/ical/<name>.synthetic.ics), else 404. text/calendar
//                          with a strong ETag; 304 when If-None-Match names it. HEAD answers the same without a body.
//   PUT  /c/<name>.ics     body = the calendar this name serves from now on.
//   POST /mode/<name>      { status } 200, or 400 to 599: what every later read answers, until the next mode.
//                          { hold: true } keeps every read waiting without an answer, { hold: false } lets them go on.
//   GET  /count/<name>     { count, notModified }: the reads this name has seen, and those answered with a 304.
//   POST /reset/<name>     forgets the name: its calendar, its mode and its counts.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const port = Number(process.env.MOCK_CALENDAR_PORT ?? 54396);

const FIXTURES = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../src/features/bookings/__fixtures__/ical",
);
const SUFFIX = ".synthetic.ics";
/** The provider files by name. */
const providers = new Map(
  await Promise.all(
    (await readdir(FIXTURES))
      .filter((file) => file.endsWith(SUFFIX))
      .map(async (file) => [file.slice(0, -SUFFIX.length), await readFile(path.join(FIXTURES, file))]),
  ),
);

/** What each name serves and has seen. */
const names = new Map();

function stateOf(name) {
  const known = names.get(name);
  if (known) return known;
  const fresh = {
    calendar: providers.get(name) ?? null,
    status: 200,
    hold: false,
    waiting: [],
    count: 0,
    notModified: 0,
  };
  names.set(name, fresh);
  return fresh;
}

/** Lets the reads that wait go on. */
function release(state) {
  state.hold = false;
  for (const go of state.waiting.splice(0)) go();
}

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json;charset=utf-8" });
  res.end(JSON.stringify(body));
};

const plain = (res, status, text) => {
  res.writeHead(status, { "content-type": "text/plain;charset=utf-8" });
  res.end(text);
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });

const etagOf = (calendar) => `"${createHash("sha256").update(calendar).digest("hex").slice(0, 32)}"`;

/** One read of a name's calendar. */
async function serve(req, res, name) {
  const state = stateOf(name);
  state.count += 1;
  if (state.hold) await new Promise((resolve) => state.waiting.push(resolve));
  if (state.status !== 200) return plain(res, state.status, "mock: failure");
  if (state.calendar === null) return plain(res, 404, "mock: no such calendar");
  const headers = { ETag: etagOf(state.calendar), "Cache-Control": "no-cache" };
  if (req.headers["if-none-match"] === headers.ETag) {
    state.notModified += 1;
    res.writeHead(304, headers);
    return res.end();
  }
  res.writeHead(200, {
    ...headers,
    "Content-Type": "text/calendar; charset=UTF-8",
    "Content-Length": state.calendar.length,
  });
  return res.end(req.method === "HEAD" ? undefined : state.calendar);
}

/** { status } and { hold }, each optional but at least one given; null for anything else. */
function readMode(text) {
  let mode;
  try {
    mode = JSON.parse(text);
  } catch {
    return null;
  }
  const { status, hold } = mode ?? {};
  if (status === undefined && hold === undefined) return null;
  if (status !== undefined && status !== 200 && !(Number.isInteger(status) && status >= 400 && status <= 599))
    return null;
  if (hold !== undefined && typeof hold !== "boolean") return null;
  return { status, hold };
}

export async function handle(req, res) {
  const { pathname } = new URL(req.url ?? "/", "http://mock.local");

  const calendar = /^\/c\/([A-Za-z0-9][A-Za-z0-9-]{0,99})\.ics$/.exec(pathname);
  if (calendar) {
    const name = calendar[1];
    if (req.method === "GET" || req.method === "HEAD") return serve(req, res, name);
    if (req.method !== "PUT") return plain(res, 405, "mock: method");
    stateOf(name).calendar = await readBody(req);
    return json(res, 200, { ok: true });
  }

  const control = /^\/(mode|count|reset)\/([A-Za-z0-9][A-Za-z0-9-]{0,99})$/.exec(pathname);
  if (!control) return plain(res, 404, "mock: no such address");
  const [, what, name] = control;
  if (what === "count") {
    const { count, notModified } = stateOf(name);
    return json(res, 200, { count, notModified });
  }
  if (req.method !== "POST") return plain(res, 405, "mock: method");
  if (what === "reset") {
    release(stateOf(name));
    names.delete(name);
    return json(res, 200, { ok: true });
  }
  const mode = readMode((await readBody(req)).toString("utf8"));
  if (mode === null) return json(res, 400, { error: "status, hold" });
  const state = stateOf(name);
  if (mode.status !== undefined) state.status = mode.status;
  if (mode.hold === true) state.hold = true;
  if (mode.hold === false) release(state);
  return json(res, 200, { ok: true });
}
