import "server-only";

import { Resolver as NodeResolver } from "node:dns/promises";

import { fakeDnsUrl } from "./config";

/**
 * Custom domains (ADR 0125): the DNS lookups a check makes, behind one interface, so the check runs against the real
 * DNS in production, an in-memory table in unit tests and the Vercel stand-in's table in the real-mode e2e suite.
 * Every lookup answers what the name holds (nothing is an empty list) or throws DnsFailed (no answer in time, a server
 * failure): "not there" and "could not ask" are different things to the creator.
 */
export interface Resolver {
  /** The TXT records of `name`, each as its chunks. */
  txt(name: string): Promise<string[][]>;
  /** The CNAME targets of `name`. */
  cname(name: string): Promise<string[]>;
  /** The IPv4 addresses of `name`. */
  a(name: string): Promise<string[]>;
}

export class DnsFailed extends Error {
  constructor(reason: string) {
    super(`dns lookup failed: ${reason}`);
    this.name = "DnsFailed";
  }
}

/** Answers that mean "the name holds no such record". */
const EMPTY = new Set(["ENODATA", "ENOTFOUND", "ENONAME", "NXDOMAIN"]);

async function orEmpty<T>(lookup: Promise<T[]>): Promise<T[]> {
  try {
    return await lookup;
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? String((error as { code?: unknown }).code) : "";
    if (EMPTY.has(code)) return [];
    throw new DnsFailed(code || "unknown");
  }
}

/** The machine's resolvers, at most `timeoutMs` a try and two tries. */
export function systemResolver(timeoutMs = 2500): Resolver {
  const resolver = new NodeResolver({ timeout: timeoutMs, tries: 2 });
  return {
    txt: (name) => orEmpty(resolver.resolveTxt(name)),
    cname: (name) => orEmpty(resolver.resolveCname(name)),
    a: (name) => orEmpty(resolver.resolve4(name)),
  };
}

/** Records by name for tests: `{ "_linkyo.mila.de": { TXT: [["token"]] }, "mila.de": { A: ["76.76.21.21"] } }`; `fail` names that cannot be asked. */
export interface FakeZone {
  records: Readonly<Record<string, { TXT?: string[][]; CNAME?: string[]; A?: string[] }>>;
  fail?: readonly string[];
}

export function memoryResolver(zone: FakeZone): Resolver {
  const answer = <K extends "TXT" | "CNAME" | "A">(name: string, type: K) => {
    const key = name.toLowerCase().replace(/\.$/, "");
    if (zone.fail?.includes(key)) return Promise.reject(new DnsFailed("ESERVFAIL"));
    return Promise.resolve(zone.records[key]?.[type] ?? []);
  };
  return { txt: (name) => answer(name, "TXT"), cname: (name) => answer(name, "CNAME"), a: (name) => answer(name, "A") };
}

/** The stand-in's table: GET `<url>?name=&type=` answers `{ answers: [...] }`, 503 for a name set to fail. */
export function standInResolver(url: string, send: typeof fetch = fetch): Resolver {
  const ask = async <T>(name: string, type: string): Promise<T[]> => {
    const address = new URL(url);
    address.searchParams.set("name", name.toLowerCase().replace(/\.$/, ""));
    address.searchParams.set("type", type);
    let response: Response;
    try {
      response = await send(address, { cache: "no-store", signal: AbortSignal.timeout(2500) });
    } catch {
      throw new DnsFailed("stand-in");
    }
    if (!response.ok) throw new DnsFailed(`stand-in ${String(response.status)}`);
    const body = (await response.json().catch(() => null)) as { answers?: unknown } | null;
    return Array.isArray(body?.answers) ? (body.answers as T[]) : [];
  };
  return { txt: (name) => ask<string[]>(name, "TXT"), cname: (name) => ask<string>(name, "CNAME"), a: (name) => ask<string>(name, "A") };
}

/** The resolver this server uses: the stand-in's in a test run that names one (`fakeDnsUrl`), else the real DNS. */
export function resolverFor(env: Readonly<Record<string, string | undefined>> = process.env): Resolver {
  const fake = fakeDnsUrl(env);
  return fake ? standInResolver(fake) : systemResolver();
}
