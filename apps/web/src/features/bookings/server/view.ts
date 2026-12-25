import "server-only";

/**
 * The manage page's view of a booking (ADR 0110 §9), from `booking_for_manage`: what the visitor may see of their own
 * booking and of the creator, in the JSON the island and B4's page read. The video link comes only once confirmed (SQL).
 */

export interface ManageRow {
  id: string;
  reference: string;
  status: string;
  starts_at: string;
  ends_at: string;
  minutes: number;
  /** Null once the creator deleted the service or the option (the booking keeps its title, place and price). */
  service_id: string | null;
  option_id: string | null;
  service_title: string;
  price_mode: string;
  price_cents: number | null;
  currency: string | null;
  place: { kind: string; label: string; detail: string | null };
  visitor: { name: string | null; email: string | null; phone: string | null; address: string | null; note: string | null; locale: string; time_zone: string | null };
  expires_at: string | null;
  sequence: number;
  token_version: number;
  /** What was agreed for a booking with a price: the right to withdraw, when it ends (the first moment after), whether it was used. */
  agreement?: { withdrawal: string; contract_at: string | null; withdraw_until: string | null; withdrawn_at: string | null } | null | undefined;
  reschedules: number;
  reschedule_max: number | null;
  cancel_until: string;
  account: {
    username: string;
    display_name: string | null;
    time_zone: string | null;
    policy: string | null;
    payment_note: string | null;
    legal: { name: string; address: string; email: string | null; phone: string | null } | null;
  };
}

export const isManageRow = (value: unknown): value is ManageRow =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as ManageRow).id === "string" &&
  typeof (value as ManageRow).starts_at === "string" &&
  typeof (value as ManageRow).account === "object";

const iso = (value: string | null) => (value === null ? null : new Date(value).toISOString());

/** The statuses that still hold a time (booking_visitor_forget refuses them until the end). */
const OPEN = new Set(["pending_code", "requested", "confirmed"]);

/** Days after its end a booking's manage link still opens (read-only, §9). */
export const MANAGE_DAYS_AFTER_END = 30;

/** Whether the manage link still opens at `now`: until 30 days after the end. */
export const stillOpens = (row: Pick<ManageRow, "ends_at">, now: Date): boolean =>
  now.getTime() <= Date.parse(row.ends_at) + MANAGE_DAYS_AFTER_END * 86_400_000;

export function manageView(row: ManageRow, now: Date) {
  const live = row.status === "requested" || row.status === "confirmed";
  return {
    reference: row.reference,
    status: row.status,
    startsAt: iso(row.starts_at),
    endsAt: iso(row.ends_at),
    minutes: row.minutes,
    serviceId: row.service_id,
    optionId: row.option_id,
    serviceTitle: row.service_title,
    price: { mode: row.price_mode, cents: row.price_cents, currency: row.currency },
    place: row.place,
    visitor: {
      name: row.visitor.name,
      email: row.visitor.email,
      phone: row.visitor.phone,
      address: row.visitor.address,
      note: row.visitor.note,
      locale: row.visitor.locale,
      timeZone: row.visitor.time_zone,
    },
    expiresAt: iso(row.expires_at),
    reschedules: row.reschedules,
    rescheduleMax: row.reschedule_max,
    cancelUntil: iso(row.cancel_until),
    agreement: row.agreement
      ? { withdrawal: row.agreement.withdrawal, contractAt: iso(row.agreement.contract_at), withdrawUntil: iso(row.agreement.withdraw_until), withdrawnAt: iso(row.agreement.withdrawn_at) }
      : null,
    /** Moves and cancellations are open until the cut-off; afterwards the creator's contact, no buttons. */
    changeable: live && now.getTime() <= Date.parse(row.cancel_until),
    /** "Meine Angaben löschen": for a closed or past booking. */
    forgettable: !(OPEN.has(row.status) && Date.parse(row.ends_at) > now.getTime()),
    account: {
      username: row.account.username,
      displayName: row.account.display_name,
      timeZone: row.account.time_zone,
      policy: row.account.policy,
      paymentNote: row.account.payment_note,
      legal: row.account.legal,
    },
  };
}
