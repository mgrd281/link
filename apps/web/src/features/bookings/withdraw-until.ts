import { dayIn, type Day } from "@/lib/time/zoned-core";

/** The zone the law's period is counted in (`booking_withdraw_until`), whatever the creator's or the visitor's is. */
export const WITHDRAW_ZONE = "Europe/Berlin";

/**
 * The last day of the right to withdraw. The database keeps the first moment after it (`withdraw_until`, midnight in
 * Berlin); people read "until" and the last day itself, the same in the e-mails, the dashboard and the CSV file.
 */
export const lastWithdrawDay = (until: string | Date): Day => dayIn(WITHDRAW_ZONE, new Date(new Date(until).getTime() - 1));
