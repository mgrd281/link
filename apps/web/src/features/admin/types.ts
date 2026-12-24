import type { Page } from "@linkyo/blocks";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";

/**
 * The team area. Roles map to permissions in one place, so the UI and the database's team functions
 * and row-level security policies enforce exactly the same rules.
 */
export const ROLES = ["owner", "admin", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "pages.create",
  "pages.edit",
  "pages.publish",
  "pages.delete",
  "creators.verify",
  "invites.manage",
  "team.manage",
  "activity.view",
  "customers.view",
  "customers.export",
  "customers.manage",
  "customers.delete",
  "orders.view",
  "billing.view",
  "billing.manage",
  "security.view",
  "security.manage",
  "analytics.view",
  // Reports from the public form (DSA notice and action, 20261128100000_reports.sql): read and decide.
  "reports.manage",
  // Creators' bookings (ADR 0110 §15, 20261225100000_booking_team.sql): read with the visitor masked; send an e-mail
  // again, show a visitor's contact, cancel, find by address.
  "bookings.view",
  "bookings.manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/**
 * Owners can do everything; admins everything but the team itself and deleting customers. Editors
 * build pages and work on page-service orders without seeing customers (no e-mail addresses);
 * viewers read everything but export nothing. Reports (names and e-mail addresses of the people who
 * report, and the decisions) are for owners and admins only. Editors see nothing of bookings; viewers see them masked.
 * Mirrored in `public.role_permissions` (supabase/migrations/…_team.sql, …_admin_money.sql, …_reports.sql and
 * …_booking_team.sql; the pgTAP matrix compares the counts).
 */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  admin: PERMISSIONS.filter((permission) => permission !== "team.manage" && permission !== "customers.delete"),
  editor: ["pages.create", "pages.edit", "activity.view", "orders.view", "analytics.view"],
  viewer: ["activity.view", "customers.view", "orders.view", "billing.view", "security.view", "analytics.view", "bookings.view"],
};

export const can = (role: Role | null, permission: Permission) => role !== null && ROLE_PERMISSIONS[role].includes(permission);

/**
 * What a role may read of the activity log: entries on bookings only with `bookings.view`. The database leaves them out
 * for a member without it (admin_activity); here for the demo and for an owner who looks at the console as an editor.
 */
export const readableActivity = (events: readonly ActivityEvent[], allowed: (permission: Permission) => boolean): ActivityEvent[] =>
  events.filter((event) => !event.action.startsWith("booking.") || allowed("bookings.view"));

export interface Member {
  email: string;
  name: string;
  role: Role;
  addedAt: string;
}

export type Locale = "de" | "en" | "ar";

/** A page the team prepares for a creator, before it is published for them to claim. */
export interface PreparedDraft {
  slug: string;
  /** Who it is for, per language (the list and the preview label). */
  name: Partial<Record<Locale, string>>;
  username: string;
  /** One page per language; the creator gets the one for the language they sign up in. */
  pages: Partial<Record<Locale, Page>>;
  theme: CreatorThemeConfig;
  /** The emails the creator gave the team (kept in the team area; published only as SHA-256). */
  invites: string[];
  /** A copy of a published page: how many invites it already has (they stay valid on publish). */
  publishedInvites?: number | undefined;
  /** Verified by the team: the badge stays when the creator takes the page over. */
  verified: boolean;
  status: "draft" | "ready";
  createdBy: string;
  updatedAt: string;
  /** A draft of this browser on its way to the team: the link it was sent under, and its `updatedAt` then (prepared/import.ts). */
  sent?: { link: string; at: string } | undefined;
  /** Kept in the database for the whole team (H3.4); absent: a draft of this browser. */
  server?: {
    /** The newest version this browser knows: of the last read, save, badge or publish. The next save starts from it. */
    version: number;
    /** False: the row of the list; its pages hold the profile and no blocks, and must never be written back. */
    whole: boolean;
    /** The version the open editor was filled from; it changes only when the page is read again: the editor's `revision`. */
    read: number;
    /** Something differs from what is online. */
    changed: boolean;
    online: { at: string; by: string | null; username: string } | null;
    invites: { id: string; at: string; by: string | null }[];
  };
}

export const LOCALES: readonly Locale[] = ["de", "en", "ar"];

/** The name to show for a draft or published page: the current language first, then any. */
export const nameIn = (name: Partial<Record<Locale, string>>, locale: string) => name[locale as Locale] ?? Object.values(name).find(Boolean) ?? "";

export interface ActivityEvent {
  id: string;
  at: string;
  actor: string;
  action:
    | "team.setup"
    | "member.add"
    | "member.role"
    | "member.remove"
    // The second step (H2.1, ADR 0128): set up, reset by an owner, made a must for the team or no longer. The database's.
    | "member.mfa"
    | "member.mfa_reset"
    | "team.mfa_on"
    | "team.mfa_off"
    | "page.create"
    | "page.copy"
    | "page.edit"
    | "page.verify"
    | "page.unverify"
    | "page.ready"
    | "page.draft"
    | "page.export"
    | "page.delete"
    | "page.language"
    // Prepared pages in the database (H3.4): written by the database's own functions.
    | "page.publish"
    | "page.unpublish"
    | "page.import"
    | "invite.add"
    | "invite.remove"
    | "customer.plan"
    | "customer.trial"
    | "customer.cancel"
    | "customer.resume"
    | "customer.refund"
    | "customer.suspend"
    | "customer.unsuspend"
    | "customer.verify"
    | "customer.unverify"
    | "customer.signout"
    | "customer.note"
    | "customer.delete"
    // The CSV export of the customer list (target: the row count), written only by the database.
    | "customer.export"
    | "ip.block"
    | "ip.unblock"
    // The invite program (ADR 0064): the database writes the same names on real accounts.
    | "referral.release"
    | "referral.revoke"
    | "referral.restore"
    | "reward.verification"
    | "reward.pro"
    | "reward.revoke"
    | "reward.restore"
    | "verification.request"
    | "verification.approve"
    | "verification.decline"
    // Orders, contracts and the AI switch (v7, ADR 0065/0066): written only by the database.
    | "order.assign"
    | "order.proposal"
    | "order.deliver"
    | "order.refund"
    | "withdrawal.accepted"
    | "withdrawal.rejected"
    | "withdrawal.handled"
    | "cancellation.scheduled"
    | "cancellation.ended"
    | "cancellation.rejected"
    | "cancellation.resumed"
    | "cancellation.handled"
    | "ai.enabled"
    | "ai.disabled"
    // Notice and action (20261128100000_reports.sql): written only by the database. A suspension with
    // its reason stays `customer.suspend`; lifting one is `customer.unsuspend`.
    | "moderation.hide"
    | "moderation.unpublish"
    | "moderation.lift"
    | "report.dismiss"
    // The team's work on bookings (ADR 0110 §15): the target is the booking's number, for cancel_future the page, for find
    // nothing. Written by the database (and by the demo).
    | "booking.cancel"
    | "booking.resend"
    | "booking.contact_viewed"
    | "booking.cancel_future"
    | "booking.find";
  target: string;
  /** The account it was done to, where the database knows it; entries kept in this browser have none. */
  targetId?: string | null;
}

export interface AdminDb {
  version: 1;
  /** Proof the team code was entered (from /api/admin/verify; never the code itself). */
  token?: string | undefined;
  members: Member[];
  drafts: Record<string, PreparedDraft>;
  activity: ActivityEvent[];
  /** Pictures a page of the team still shows where a member had put them, because they could not be copied (prepared/import.ts). */
  originals?: string[] | undefined;
}
