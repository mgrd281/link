import { bookingsEnabled } from "@/lib/flags";

import type { ActivityEvent, Permission } from "../types";

/**
 * What an entry of the activity log is about, one list for the database and the browser: LIKE patterns, a whole action or
 * a family with a % at its end. `admin_activity_page` takes them as they are, `matches()` reads them here (the demo, and
 * the last 300 entries of a database without that function). A new action needs a group: groups.test.ts fails without.
 */
export const ACTIVITY_GROUPS = {
  all: [],
  customers: ["customer.%", "ip.%", "referral.%", "reward.%", "verification.%"],
  money: ["customer.plan", "customer.trial", "customer.cancel", "customer.resume", "customer.refund", "order.%", "withdrawal.%", "cancellation.%"],
  pages: ["page.%", "invite.%"],
  moderation: ["moderation.%", "report.%"],
  bookings: ["booking.%"],
  team: ["member.%", "team.setup"],
  system: ["ai.%", "team.mfa_on", "team.mfa_off"],
} as const satisfies Record<string, readonly string[]>;
export type ActivityGroup = keyof typeof ACTIVITY_GROUPS;

/** The groups to choose from, in their order: bookings only where Linkyo has them and the role sees them. */
export const groupsFor = (allowed: (permission: Permission) => boolean): ActivityGroup[] =>
  (Object.keys(ACTIVITY_GROUPS) as ActivityGroup[]).filter((group) => group !== "bookings" || (bookingsEnabled && allowed("bookings.view")));

/** Whether an entry is of one of these kinds; no pattern at all asks for every kind. */
export const matches = (event: ActivityEvent, patterns: readonly string[]): boolean =>
  patterns.length === 0 || patterns.some((pattern) => (pattern.endsWith("%") ? event.action.startsWith(pattern.slice(0, -1)) : event.action === pattern));

/** One customer: the account, and the name that stands in entries without one. */
export interface About {
  id: string;
  username: string;
}

/** An entry with an account is about that account, whatever it was called then; one without (the demo) goes by the name. */
export const isAbout = (event: ActivityEvent, about: About): boolean => (event.targetId ? event.targetId === about.id : event.target === about.username);

/** What is looked for, as the database reads it: without the spaces around it, 80 letters at most. */
export const searchText = (text: string | undefined): string => (text ?? "").trim().slice(0, 80);

/** What of the log somebody wants to see. */
export interface ActivityQuery {
  /** Patterns of `ACTIVITY_GROUPS`, or of a screen's own; none: every kind. */
  kinds?: readonly string[] | undefined;
  /** Plain text in what was changed or in who did it. */
  search?: string | undefined;
  /** The addresses of members whose name holds the search text; the log knows addresses only. */
  actors?: readonly string[] | undefined;
  about?: About | undefined;
}

/** The conditions of `admin_activity_page`, in the browser. */
export function picks(event: ActivityEvent, { kinds = [], search, actors = [], about }: ActivityQuery): boolean {
  if (!matches(event, kinds) || (about && !isAbout(event, about))) return false;
  const needle = searchText(search).toLowerCase();
  return needle === "" || event.target.toLowerCase().includes(needle) || event.actor.toLowerCase().includes(needle) || actors.includes(event.actor);
}
