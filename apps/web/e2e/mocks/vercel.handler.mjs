// A local stand-in for the parts of Vercel's REST API that custom domains use (ADR 0125), and for the DNS a domain
// check reads, for the real-mode e2e suite and unit tests only. It is never reached from Vercel: the app takes a base
// address other than Vercel's own only on a loopback address and only off Vercel, and reads the fake DNS only in a
// test run (features/custom-domains/server/config.ts). Every domain here is made up (`*.example.test`).
//
// Isolated per test by its hostnames: a `@real` test connects `<tag>.example.test` (e2e/real.ts, 16 hex characters),
// so the desktop and mobile workers never share a domain and there is no reset.
//
// The API (every call 403 without `Authorization: Bearer vercel-local-test`; `?teamId=` is taken and ignored):
//   POST   /v10/projects/:project/domains { name }     adds the domain: 200 { name, verified, verification? }. A name
//                                                     beginning with `held-` belongs to another Vercel account (409
//                                                     domain_already_in_use); one beginning with `challenge-` waits
//                                                     for Vercel's own TXT record (verified false, one record in
//                                                     `verification`); already on the project: 409 as Vercel answers.
//   GET    /v9/projects/:project/domains/:name        the project's domain, or 404 not_found.
//   POST   /v9/projects/:project/domains/:name/verify verified once the challenge record is in the fake DNS below;
//                                                     400 missing_txt_record before.
//   DELETE /v9/projects/:project/domains/:name        200 {}; 404 when the project does not hold it.
//   GET    /v6/domains/:name/config                   { misconfigured }: false once the fake DNS sends the name to
//                                                     cname.vercel-dns.com or only to 76.76.21.21 (Vercel's defaults).
//
// The fake DNS (LINKYO_FAKE_DNS=http://127.0.0.1:<port>/__dns), what features/custom-domains/server/dns.ts asks:
//   GET    /__dns?name=&type=TXT|CNAME|A                { answers }: TXT as lists of chunks, the others as strings;
//                                                     503 for a name set to fail.
//   POST   /__dns { name, TXT?, CNAME?, A?, fail? }   replaces that name's records (TXT as strings or chunk lists).
//   DELETE /__dns?name=                               forgets the name.
//
// Test controls: GET /__vercel/domains/:name → { present, verified, project } and GET /__vercel/calls?name= → { count }
// of API requests that named the domain.

export const port = Number(process.env.MOCK_VERCEL_PORT ?? 54395);

const TOKEN = "vercel-local-test";
const CNAME_TARGET = "cname.vercel-dns.com";
const A_TARGETS = ["76.76.21.21"];
const NAME = /^[a-z0-9_.-]{1,253}$/;

/** Domains on projects: name → { project, verified, challenge }. */
const domains = new Map();
/** Fake DNS: name → { TXT: string[][], CNAME: string[], A: string[], fail: boolean }. */
const zone = new Map();
/** API requests per domain name. */
const calls = new Map();
/** Every API request as { method, path }, for unit tests that run this handler in-process. */
export const requests = [];

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
};
const failure = (res, status, code, message) => json(res, status, { error: { code, message } });

const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"));
      } catch {
        resolve(null);
      }
    });
    req.on("error", () => resolve(null));
  });

const clean = (name) =>
  String(name ?? "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");

const recordsOf = (name) => zone.get(clean(name)) ?? { TXT: [], CNAME: [], A: [], fail: false };

/** Vercel's own TXT challenge for a domain it holds elsewhere: `_vercel.<name>` = `vc-domain-verify=<name>,<hex>`. */
const challengeOf = (name) => ({
  type: "TXT",
  domain: `_vercel.${name}`,
  value: `vc-domain-verify=${name},${Buffer.from(name).toString("hex").slice(0, 20)}`,
  reason: "pending_domain_verification",
});

const shown = (name, entry) => ({
  name,
  apexName: name.split(".").slice(-2).join("."),
  projectId: entry.project,
  verified: entry.verified,
  ...(entry.verified ? {} : { verification: [challengeOf(name)] }),
});

const counted = (name) => calls.set(name, (calls.get(name) ?? 0) + 1);

function dns(req, res, url) {
  if (req.method === "GET") {
    const name = clean(url.searchParams.get("name"));
    const type = (url.searchParams.get("type") ?? "").toUpperCase();
    if (!NAME.test(name) || !["TXT", "CNAME", "A"].includes(type)) return json(res, 400, { error: "name, type" });
    const records = recordsOf(name);
    if (records.fail) return json(res, 503, { error: "SERVFAIL" });
    return json(res, 200, { answers: records[type] });
  }
  if (req.method === "DELETE") {
    zone.delete(clean(url.searchParams.get("name")));
    return json(res, 200, { ok: true });
  }
  if (req.method !== "POST") return json(res, 405, { error: "method" });
  return readBody(req).then((body) => {
    const name = clean(body?.name);
    if (!NAME.test(name)) return json(res, 400, { error: "name" });
    const strings = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === "string") : []);
    const txt = Array.isArray(body?.TXT) ? body.TXT.map((value) => (Array.isArray(value) ? strings(value) : [String(value)])) : [];
    zone.set(name, { TXT: txt, CNAME: strings(body?.CNAME).map(clean), A: strings(body?.A), fail: body?.fail === true });
    return json(res, 200, { ok: true });
  });
}

function configured(name) {
  const records = recordsOf(name);
  if (records.CNAME.length > 0) return records.CNAME.includes(CNAME_TARGET);
  return records.A.length > 0 && records.A.every((address) => A_TARGETS.includes(address));
}

export async function handle(req, res) {
  const url = new URL(req.url ?? "/", "http://mock.local");
  const path = url.pathname;

  if (path === "/__dns") return dns(req, res, url);
  const look = /^\/__vercel\/domains\/([^/]+)$/.exec(path);
  if (look && req.method === "GET") {
    const entry = domains.get(clean(decodeURIComponent(look[1])));
    return json(res, 200, { present: Boolean(entry), verified: entry?.verified ?? false, project: entry?.project ?? null });
  }
  if (path === "/__vercel/calls" && req.method === "GET") return json(res, 200, { count: calls.get(clean(url.searchParams.get("name"))) ?? 0 });

  requests.push({ method: req.method, path });
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return failure(res, 403, "forbidden", "Not authorized");

  const add = /^\/v10\/projects\/([^/]+)\/domains$/.exec(path);
  if (add && req.method === "POST") {
    const project = decodeURIComponent(add[1]);
    const body = await readBody(req);
    const name = clean(body?.name);
    if (!NAME.test(name) || !name.includes(".")) return failure(res, 400, "invalid_domain", "Invalid domain name");
    counted(name);
    if (name.startsWith("held-")) return failure(res, 409, "domain_already_in_use", "The domain is already in use by another account");
    const held = domains.get(name);
    if (held) return failure(res, 409, held.project === project ? "domain_already_in_project" : "domain_already_in_use", "The domain is already assigned");
    const entry = { project, verified: !name.startsWith("challenge-") };
    domains.set(name, entry);
    return json(res, 200, shown(name, entry));
  }

  const one = /^\/v9\/projects\/([^/]+)\/domains\/([^/]+)(\/verify)?$/.exec(path);
  if (one) {
    const project = decodeURIComponent(one[1]);
    const name = clean(decodeURIComponent(one[2]));
    counted(name);
    const entry = domains.get(name);
    const ours = entry && entry.project === project ? entry : null;
    if (one[3]) {
      if (req.method !== "POST") return failure(res, 405, "method_not_allowed", "Method not allowed");
      if (!ours) return failure(res, 404, "not_found", "The domain was not found on the project");
      if (!ours.verified) {
        const wanted = challengeOf(name);
        if (!recordsOf(wanted.domain).TXT.some((chunks) => chunks.join("") === wanted.value)) return failure(res, 400, "missing_txt_record", "The TXT record is missing");
        ours.verified = true;
      }
      return json(res, 200, shown(name, ours));
    }
    if (req.method === "GET") return ours ? json(res, 200, shown(name, ours)) : failure(res, 404, "not_found", "The domain was not found on the project");
    if (req.method === "DELETE") {
      if (!ours) return failure(res, 404, "not_found", "The domain was not found on the project");
      domains.delete(name);
      return json(res, 200, {});
    }
    return failure(res, 405, "method_not_allowed", "Method not allowed");
  }

  const config = /^\/v6\/domains\/([^/]+)\/config$/.exec(path);
  if (config && req.method === "GET") {
    const name = clean(decodeURIComponent(config[1]));
    counted(name);
    const ok = configured(name);
    return json(res, 200, { configuredBy: ok ? (recordsOf(name).CNAME.length > 0 ? "CNAME" : "A") : null, acceptedChallenges: [], misconfigured: !ok });
  }

  return failure(res, 404, "not_found", "Not found");
}
