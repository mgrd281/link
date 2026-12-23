import { bookingsEnabled } from "@/lib/flags";

import { PERMISSIONS, ROLE_PERMISSIONS, type Permission, type Role } from "./types";

/** The permissions a screen names: without the bookings flag nothing names bookings (ADR 0110 §16). */
export const SHOWN_PERMISSIONS: readonly Permission[] = PERMISSIONS.filter((permission) => bookingsEnabled || !permission.startsWith("bookings."));

/** What a person may do with their new role that they could not before, and what they no longer may. */
export function roleChange(from: Role, to: Role): { gains: Permission[]; loses: Permission[] } {
  const only = (role: Role, other: Role) => SHOWN_PERMISSIONS.filter((permission) => ROLE_PERMISSIONS[role].includes(permission) && !ROLE_PERMISSIONS[other].includes(permission));
  return { gains: only(to, from), loses: only(from, to) };
}
