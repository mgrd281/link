import "server-only";

import { createHmac, hkdfSync } from "node:crypto";

import { berlinDay } from "@/features/analytics/days";
import { addressPart, MINUTE, rateLimit, SECOND, valueKey, type RateLimitOptions, type Verdict } from "@/lib/rate-limit";
import { supabaseEnabled } from "@/lib/supabase/config";
import { missingInDatabase } from "@/lib/supabase/missing";
import { serviceSupabase } from "@/lib/supabase/server";

/** How long the database may take before this server's own count decides. */
const ANSWER_MS = 1.5 * SECOND;
/** After no answer: how long it is not asked again, so that an outage slows one request and not all of them. */
const PAUSE_MS = 30 * SECOND;
/** An answer that took longer is slow (a few milliseconds are usual). The second one in a row is treated like none. */
const SLOW_MS = 0.5 * SECOND;
/** A database without the table (20261230110000_rate_limits.sql) is asked again after this. */
const MISSING_MS = 10 * MINUTE;
/** Refusals of the database kept at most, per limit; past it the database is simply asked again. */
const MAX_REFUSED = 10_000;

/** Until then the database is left alone, by every limit of this server. */
let pausedUntil = 0;
/** Slow answers since the last quick one. A single one is a server that has just started, not a slow database. */
let slow = 0;
/** What the log was told about the database last; "" once it answers. An outage is one line, not one every 30 seconds. */
let told = "";

/** No verdict from the database: leaves it alone for a while and says so once, never with a value (an error's details repeat it). */
function leaveAlone(ms: number, reason: string): void {
  pausedUntil = Date.now() + ms;
  if (told === reason) return;
  told = reason;
  console.warn(`shared limit: ${reason}; each server counts alone`);
}

const serverKey = () => process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

/**
 * The key one value is counted under: an HMAC with a key made from the server's own, over the Berlin day, so that nobody
 * without that key can read anything back from it and nothing links one day to the next (as lib/server/ip-hash.ts). 43
 * characters, as the table asks.
 */
export function sharedKey(name: string, kind: string, value: string, now: Date = new Date()): string {
  const key = Buffer.from(hkdfSync("sha256", serverKey(), "", "linkyo-rate-limits", 32));
  return createHmac("sha256", key).update([berlinDay(now), name, kind, value].join("\n")).digest("base64url");
}

export type LimitKind = "address" | "pair" | "email" | "account" | "contact";

export interface SharedLimit {
  /**
   * Counts one request. "address" takes a client's address as `requestPlace` gives it; "pair" a value and that address,
   * counted together; every other kind the value itself. Without a client address (or with this machine's own) "address"
   * and "pair" are never counted, as in lib/rate-limit.ts.
   */
  take(kind: LimitKind, value: string, ip?: string): Promise<Verdict>;
  /**
   * For what counts only once it has happened (an e-mail that went out): holds a place in this server's count, or answers
   * null when the share is used up. The database is asked by `count()` alone, so a server learns with its next one that
   * others have used the share up: at most one more per server.
   */
  hold(kind: Exclude<LimitKind, "address" | "pair">, value: string): HeldPlace | null;
}

/** A place that ends one way or the other; whatever is called after the first call does nothing. */
export interface HeldPlace {
  /** It happened: counted here and in the database. */
  count(): Promise<void>;
  /** Nothing happened: the place is free again. */
  release(): void;
}

/** What is counted for a request; null: nothing to count. */
function counted(kind: LimitKind, value: string, ip: string): string | null {
  if (kind === "address") return addressPart(value);
  if (kind !== "pair") return value;
  const part = addressPart(ip);
  return part === null ? null : `${value}\n${part}`;
}

/** What the database says about one request, or null when it says nothing that can be used. */
async function askDatabase({ name, max, windowMs }: RateLimitOptions, key: string): Promise<{ ok: boolean; retryAfter: number } | null> {
  const windowSeconds = Math.ceil(windowMs / SECOND);
  const start = performance.now();
  try {
    const { data, error } = await serviceSupabase()
      .rpc("rate_limit_take", { limit_name: name, limit_key: key, max_count: max, window_seconds: windowSeconds })
      .abortSignal(AbortSignal.timeout(ANSWER_MS));
    if (missingInDatabase(error)) {
      leaveAlone(MISSING_MS, "the database has no rate_limit_take() yet");
      return null;
    }
    if (error) {
      leaveAlone(PAUSE_MS, error.code ? `no answer from the database (${error.code})` : "no answer from the database");
      return null;
    }
    const answer = data as { ok?: unknown; retryAfter?: unknown } | null;
    if (typeof answer?.ok !== "boolean" || typeof answer.retryAfter !== "number") {
      leaveAlone(PAUSE_MS, "an unreadable answer from the database");
      return null;
    }
    slow = performance.now() - start > SLOW_MS ? slow + 1 : 0;
    if (slow > 1) leaveAlone(PAUSE_MS, "slow answers from the database");
    else told = "";
    return { ok: answer.ok, retryAfter: Math.min(windowSeconds, Math.max(1, answer.retryAfter)) };
  } catch {
    leaveAlone(PAUSE_MS, "no answer from the database");
    return null;
  }
}

/** One value's two keys: in this server's memory, and in the database ("": it is counted here alone). */
interface Keys {
  here: string;
  there: string;
}

/**
 * A limit counted once for the whole site (programme H2.7). This server's own count comes first (lib/rate-limit.ts): what
 * it refuses never reaches the database, and it alone decides while the database is silent or slow, has no such table, or is
 * not there (the demo). So the limit is never weaker than before, and never the reason nobody can sign in.
 *
 * What the database refuses is refused here until its window ends, without asking again, and a refused request counts
 * nowhere. With that window ends everything this server has counted for the same value, so whoever waited as long as
 * `Retry-After` said is let through by every server.
 */
export function sharedLimit(options: RateLimitOptions): SharedLimit {
  const own = rateLimit(options);
  const refused = new Map<string, number>();
  const remember = (key: string, until: number): boolean => {
    if (refused.size >= MAX_REFUSED) for (const [old, end] of refused) if (end <= Date.now()) refused.delete(old);
    if (refused.size >= MAX_REFUSED) return false;
    refused.set(key, until);
    return true;
  };
  const keysOf = (kind: LimitKind, part: string): Keys => ({
    here: valueKey(kind, part),
    there: supabaseEnabled && serverKey() !== "" ? sharedKey(options.name, kind, part) : "",
  });
  /** What this server knows: the database's last refusal, then its own count. */
  const takeHere = ({ here, there }: Keys): Verdict => {
    const left = (refused.get(there) ?? 0) - Date.now();
    return left > 0 ? { ok: false, retryAfter: Math.ceil(left / SECOND) } : own.take(here);
  };
  /** Counts in the database; what it refuses, or null when it lets the request through or says nothing. */
  const takeThere = async ({ here, there }: Keys): Promise<Extract<Verdict, { ok: false }> | null> => {
    if (there === "" || Date.now() < pausedUntil) return null;
    const answer = await askDatabase(options, there);
    if (!answer || answer.ok) return null;
    if (remember(there, Date.now() + answer.retryAfter * SECOND)) own.forget(here);
    return { ok: false, retryAfter: answer.retryAfter };
  };
  return {
    async take(kind, value, ip = "") {
      const part = counted(kind, value, ip);
      if (part === null) return own.take(null);
      const keys = keysOf(kind, part);
      const here = takeHere(keys);
      return here.ok ? ((await takeThere(keys)) ?? here) : here;
    },
    hold(kind, value) {
      const keys = keysOf(kind, value);
      if (!takeHere(keys).ok) return null;
      let open = true;
      return {
        async count() {
          if (!open) return;
          open = false;
          await takeThere(keys);
        },
        release() {
          if (open) own.giveBack(keys.here);
          open = false;
        },
      };
    },
  };
}
