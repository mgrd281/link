import "server-only";

import * as z from "zod";

import type { DnsRecord } from "../types";

import type { VercelConfig } from "./config";

/**
 * Custom domains (ADR 0125): the few calls of Vercel's REST API a domain needs, from our server only (the token never
 * reaches a browser). A domain is added to the project once its owner proved it is theirs (the TXT record), so the
 * project only ever holds domains their owners control; Vercel then serves it and issues its certificate once its DNS
 * points at Vercel. Answers are read defensively (zod, unknown fields ignored); anything unexpected is VercelFailed,
 * and nothing from Vercel (no message, no address) is passed on to the creator.
 *
 *   POST   /v10/projects/:project/domains               add       { name }
 *   GET    /v9/projects/:project/domains/:domain        the project's domain: verified, verification[]
 *   POST   /v9/projects/:project/domains/:domain/verify ask Vercel to check its own records again
 *   DELETE /v9/projects/:project/domains/:domain        remove
 *   GET    /v6/domains/:domain/config                   misconfigured: whether its DNS points at Vercel
 *
 * every one with `?teamId=` when the project belongs to a team, and `Authorization: Bearer <token>`.
 */

export class VercelFailed extends Error {
  constructor(reason: string) {
    super(`vercel: ${reason}`);
    this.name = "VercelFailed";
  }
}

const verificationSchema = z.object({ type: z.string(), domain: z.string(), value: z.string() });
const projectDomainSchema = z.object({ name: z.string(), verified: z.boolean(), verification: z.array(z.unknown()).optional() });
const configSchema = z.object({ misconfigured: z.boolean() });
const errorSchema = z.object({ error: z.object({ code: z.string().optional() }) });

/** The records Vercel asks for, as the pane can show them: TXT, CNAME or A, short values, at most four. */
function recordsOf(verification: readonly unknown[] = []): DnsRecord[] {
  return verification.flatMap((entry): DnsRecord[] => {
    const parsed = verificationSchema.safeParse(entry);
    if (!parsed.success) return [];
    const type = parsed.data.type.toUpperCase();
    if ((type !== "TXT" && type !== "CNAME" && type !== "A") || parsed.data.domain.length > 253 || parsed.data.value.length > 255) return [];
    return [{ type, name: parsed.data.domain.toLowerCase(), value: parsed.data.value }];
  }).slice(0, 4);
}

export interface ProjectDomain {
  verified: boolean;
  /** What Vercel still wants set before it serves the domain (empty once verified). */
  records: DnsRecord[];
}

export interface VercelClient {
  /** Adds the domain to the project: "added" (also when it already was), or "refused" (used elsewhere on Vercel). */
  add(name: string): Promise<"added" | "refused">;
  /** The project's domain, or null when the project does not hold it. */
  domain(name: string): Promise<ProjectDomain | null>;
  /** Asks Vercel to check its records again; whether it is verified now. */
  verify(name: string): Promise<boolean>;
  /** Whether the domain's DNS points at Vercel (Vercel's own verdict). */
  configured(name: string): Promise<boolean>;
  /** Removes the domain from the project (gone already is fine). */
  remove(name: string): Promise<void>;
}

/** Error codes of an add that mean "this domain is not yours to add here" rather than "something broke". */
const REFUSED = new Set(["domain_already_in_use", "domain_taken", "domain_not_allowed", "invalid_domain", "domain_is_reserved", "not_found"]);

export function vercelClient(config: VercelConfig, send: typeof fetch = fetch): VercelClient {
  const team = config.teamId ? `?teamId=${encodeURIComponent(config.teamId)}` : "";
  const project = encodeURIComponent(config.projectId);
  const call = async (method: string, path: string, body?: object): Promise<{ status: number; json: unknown }> => {
    let response: Response;
    try {
      response = await send(`${config.base}${path}${team}`, {
        method,
        headers: { Authorization: `Bearer ${config.token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new VercelFailed(`${method} no answer`);
    }
    return { status: response.status, json: await response.json().catch(() => null) };
  };
  const domainPath = (name: string) => `/v9/projects/${project}/domains/${encodeURIComponent(name)}`;

  const domain = async (name: string): Promise<ProjectDomain | null> => {
    const { status, json } = await call("GET", domainPath(name));
    if (status === 404) return null;
    const parsed = projectDomainSchema.safeParse(json);
    if (status !== 200 || !parsed.success) throw new VercelFailed(`domain ${String(status)}`);
    return { verified: parsed.data.verified, records: parsed.data.verified ? [] : recordsOf(parsed.data.verification) };
  };

  return {
    domain,
    async add(name) {
      const { status, json } = await call("POST", `/v10/projects/${project}/domains`, { name });
      if (status === 200 || status === 201) return "added";
      if (status === 400 || status === 409) {
        // Already on this project counts as added; held by another project or account is refused.
        if ((await domain(name)) !== null) return "added";
        const code = errorSchema.safeParse(json).data?.error.code ?? "";
        if (status === 409 || REFUSED.has(code)) return "refused";
      }
      throw new VercelFailed(`add ${String(status)}`);
    },
    async verify(name) {
      const { status, json } = await call("POST", `${domainPath(name)}/verify`);
      if (status === 400) return false;
      const parsed = projectDomainSchema.safeParse(json);
      if (status !== 200 || !parsed.success) throw new VercelFailed(`verify ${String(status)}`);
      return parsed.data.verified;
    },
    async configured(name) {
      const { status, json } = await call("GET", `/v6/domains/${encodeURIComponent(name)}/config`);
      const parsed = configSchema.safeParse(json);
      if (status !== 200 || !parsed.success) throw new VercelFailed(`config ${String(status)}`);
      return !parsed.data.misconfigured;
    },
    async remove(name) {
      const { status } = await call("DELETE", domainPath(name));
      if (status !== 200 && status !== 204 && status !== 404) throw new VercelFailed(`remove ${String(status)}`);
    },
  };
}
