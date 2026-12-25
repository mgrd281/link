/**
 * The one field a visitor fills in. An address is stored in lower case (one row per account and address), at most
 * 254 characters (RFC 5321), with a local part of at most 64 and a domain of dot-separated labels ending in a
 * top-level domain (letters, or an IDN's `xn--` form). Stricter than the table's check
 * (supabase/migrations/20261212110000_fan_list.sql, `email_shape`), never looser. Pure: the form and the route share it.
 */

export const FAN_EMAIL_MAX = 254;

const LOCAL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}$/;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TOP = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/** The address as stored (trimmed, lower case), or null when it cannot be one. */
export function cleanFanEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (email.length < 6 || email.length > FAN_EMAIL_MAX) return null;
  const at = email.indexOf("@");
  if (at < 1 || at !== email.lastIndexOf("@")) return null;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (!LOCAL.test(local) || local.startsWith(".") || local.endsWith(".") || local.includes("..")) return null;
  const labels = domain.split(".");
  if (labels.length < 2 || domain.length > 253) return null;
  const top = labels[labels.length - 1] ?? "";
  return labels.every((label) => LABEL.test(label)) && TOP.test(top) ? email : null;
}
