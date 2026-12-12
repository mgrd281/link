import "server-only";

import { supabaseEnabled } from "@/lib/supabase/config";
import { serviceSupabase } from "@/lib/supabase/server";

import { isFanLocale, type FanLocale } from "../states";
import { isFanToken, tokenHash } from "../tokens";
import { fanListEnabled } from "./config";
import { missingFunction } from "./subscribe";

/**
 * The two links' pages and their buttons (ADR 0122). A link's page only reads (`fan_link`); its button posts, and the
 * route then changes the row (`fan_confirm`, `fan_unsubscribe`) and leads back to the page, which shows the new state.
 * Confirming needs the fan list switched on; leaving a list never depends on the switch.
 */

export type LinkKind = "confirm" | "unsubscribe";

/** What a link's page shows: the row's state (never the fan's address) and the page it belongs to. */
export interface LinkView {
  state: "pending" | "expired" | "confirmed" | "listed" | "unsubscribed" | "unknown" | "unavailable";
  locale: FanLocale | null;
  username: string | null;
  name: string | null;
}

const UNKNOWN: LinkView = { state: "unknown", locale: null, username: null, name: null };
const UNAVAILABLE: LinkView = { state: "unavailable", locale: null, username: null, name: null };

const STATES: ReadonlySet<string> = new Set(["pending", "expired", "confirmed", "listed", "unsubscribed", "unknown"]);

/** A function's answer as a view (anything unexpected is "unknown"). */
export function linkView(value: unknown, states: ReadonlySet<string> = STATES): LinkView {
  const record = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const state = typeof record.state === "string" && states.has(record.state) ? (record.state as LinkView["state"]) : "unknown";
  const text = (key: string) => {
    const found = record[key];
    return typeof found === "string" && found !== "" ? found : null;
  };
  return { state, locale: isFanLocale(record.locale) ? record.locale : null, username: text("username"), name: text("name") };
}

const switchedOn = (kind: LinkKind): boolean => (kind === "confirm" ? fanListEnabled() : supabaseEnabled);

/** What the link's page shows. */
export async function readLink(kind: LinkKind, token: unknown): Promise<LinkView> {
  if (!switchedOn(kind)) return UNAVAILABLE;
  if (!isFanToken(token)) return UNKNOWN;
  try {
    const { data, error } = await serviceSupabase().rpc("fan_link", { link_kind: kind, link_hash: tokenHash(token) });
    if (error) return missingFunction(error) ? UNAVAILABLE : UNKNOWN;
    return linkView(data);
  } catch {
    return UNAVAILABLE;
  }
}

/** The button: confirms or unsubscribes. Answers the row's page language, for the way back to the link's page. */
export async function actOnLink(kind: LinkKind, token: unknown): Promise<{ done: boolean; locale: FanLocale | null }> {
  if (!switchedOn(kind) || !isFanToken(token)) return { done: false, locale: null };
  try {
    const hash = tokenHash(token);
    const db = serviceSupabase();
    const { data, error } = kind === "confirm" ? await db.rpc("fan_confirm", { link_hash: hash }) : await db.rpc("fan_unsubscribe", { link_hash: hash });
    if (error) {
      console.error(JSON.stringify({ evt: `fan_${kind}_failed`, code: error.code }));
      return { done: false, locale: null };
    }
    const view = linkView(data, new Set(["confirmed", "already", "unsubscribed", "expired", "unknown"]));
    return { done: view.state !== "unknown", locale: view.locale };
  } catch {
    return { done: false, locale: null };
  }
}
