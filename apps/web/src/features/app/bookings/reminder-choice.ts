import type { BookingMail } from "./types";

/*
 * The reminder settings (ADR 0110 §12, "Honest reminders"; plan B5 item 6): `reminder_minutes` holds at most two
 * distinct lead times of 30 minutes to 7 days (the constraint `reminder_minutes_valid`). The first is the earlier
 * reminder, the second the one closer to the start. They show only while `siteState().bookingReminders` is on; while
 * it is off nothing in the dashboard speaks of reminders, not even the reminder rows the database keeps.
 */

/** The lead times offered, in minutes. */
export const REMINDER_PRESETS: readonly number[] = [30, 60, 120, 240, 720, 1440, 2880, 10080];
export const REMINDER_MIN = 30;
export const REMINDER_MAX = 10080;

/** Whether a list passes `reminder_minutes_valid`: at most two distinct whole minutes of 30 to 10080. */
export function validReminders(list: readonly number[]): boolean {
  return list.length <= 2 && new Set(list).size === list.length && list.every((minutes) => Number.isInteger(minutes) && minutes >= REMINDER_MIN && minutes <= REMINDER_MAX);
}

/** The stored lead times as the two rows show them: the earlier reminder first. */
export const reminderSlots = (list: readonly number[]): [number | null, number | null] => {
  const [first = null, second = null] = [...new Set(list)].sort((a, b) => b - a);
  return [first, second];
};

/**
 * The list to save after one row changed: no first reminder means none at all; a second equal to the first is dropped;
 * the earlier one is stored first.
 */
export function withReminder(list: readonly number[], slot: 0 | 1, minutes: number | null): number[] {
  const [first, second] = reminderSlots(list);
  if (slot === 0) return minutes === null ? [] : [...new Set([minutes, ...(second === null ? [] : [second])])].sort((a, b) => b - a);
  if (first === null) return minutes === null ? [] : [minutes];
  return [...new Set([first, ...(minutes === null ? [] : [minutes])])].sort((a, b) => b - a);
}

/** The e-mails the detail lists: reminder rows only while reminders are on (the database keeps them either way). */
export const shownMails = (mails: readonly BookingMail[], reminders: boolean): BookingMail[] => mails.filter((mail) => reminders || mail.kind !== "reminder");

/** The e-mails the export lists: a reminder that went out always, one that waits or was never sent as the detail does. */
export const exportedMails = <Mail extends BookingMail>(mails: readonly Mail[], reminders: boolean): Mail[] =>
  mails.filter((mail) => reminders || mail.kind !== "reminder" || mail.state === "sent");
