/**
 * A video place's link (ADR 0110 §10): the only address of a creator's that a visitor's e-mail, the success view and
 * the manage page ever carry, so it has a rule of its own. Linkyo had no link-safety module to reuse (blocks check only
 * the scheme, `packages/blocks/src/schema.ts`). A link passes when it is:
 *
 * - `https:` only;
 * - without user info (`https://bank.example@evil.example/` reads as one host and goes to another);
 * - on a named host, never an IP literal (v4, v6, or the decimal and hex forms browsers still accept);
 * - without a port;
 * - at most 200 characters;
 * - not on a Linkyo host (a "video link" to a Linkyo page could pass for a message from Linkyo).
 *
 * It is printed by its host only ("Videolink: meet.example.com", `videoLinkHost`), with the full address as the target.
 */

export const VIDEO_LINK_MAX = 200;

export type VideoLinkProblem = "empty" | "long" | "address" | "https" | "userinfo" | "ip" | "port" | "linkyo";

export type VideoLinkCheck = { ok: true; url: string; host: string } | { ok: false; problem: VideoLinkProblem };

/** Hosts that are Linkyo's own beside the site's address: every name with a `linkyo` label. */
const LINKYO_LABEL = /(?:^|\.)linkyo(?:-[a-z0-9-]+)?\./;

/** A host that is an address rather than a name: IPv6 in brackets, dotted IPv4, or a number in any base. */
const IP_HOST = /^\[.*\]$|^(?:\d+|0x[0-9a-f]+)(?:\.(?:\d+|0x[0-9a-f]+)){0,3}\.?$/i;

/**
 * Whether `raw` may be a video place's link. `ownHosts` are the hosts this deployment answers on (`siteUrl().host`, a
 * preview's), refused with every subdomain beside every host with a `linkyo` label.
 */
export function checkVideoLink(raw: string, ownHosts: readonly string[] = []): VideoLinkCheck {
  const value = raw.trim();
  if (value === "") return { ok: false, problem: "empty" };
  if (value.length > VIDEO_LINK_MAX) return { ok: false, problem: "long" };
  // Spaces and control characters inside make no address a person meant (and could hide a second one).
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is refused here
  if (/[\s\u0000-\u001f\u007f]/.test(value)) return { ok: false, problem: "address" };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, problem: "address" };
  }
  if (url.protocol !== "https:") return { ok: false, problem: "https" };
  if (url.username !== "" || url.password !== "" || /^https:\/\/[^/?#]*@/i.test(value)) return { ok: false, problem: "userinfo" };
  if (url.port !== "" || /^https:\/\/[^/?#]*:\d*(?:[/?#]|$)/i.test(value)) return { ok: false, problem: "port" };
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (IP_HOST.test(host) || !host.includes(".")) return { ok: false, problem: "ip" };
  const own = ownHosts.map((name) => name.toLowerCase().replace(/^www\./, "").replace(/:\d+$/, ""));
  if (LINKYO_LABEL.test(`${host}.`) || own.some((name) => host === name || host.endsWith(`.${name}`))) return { ok: false, problem: "linkyo" };
  return { ok: true, url: url.toString(), host };
}

/** The words a video link is printed with: its host without "www." ("meet.example.com"). */
export const videoLinkHost = (host: string): string => host.replace(/^www\./, "");
