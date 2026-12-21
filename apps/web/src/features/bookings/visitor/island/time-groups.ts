import { formatOffset, formatTime } from "@/features/bookings/format";
import { dayIn, offsetMinutes, wallClock, type Day } from "@/lib/time/zoned-core";

export type Period = "morning" | "afternoon" | "evening";

/** The part of the day a wall-clock minute falls in: before 12:00, before 17:00, after. */
export const periodOf = (minute: number): Period => (minute < 720 ? "morning" : minute < 1020 ? "afternoon" : "evening");

/** Times in one part of one day of the zone shown. */
export interface TimeGroup {
  period: Period;
  day: Day;
  slots: { value: string; label: string }[];
}

/**
 * A day's free times as step 2 lists them (ADR 0110 §6, §8): in the zone shown, in the order they happen (the slot
 * engine's), a new group wherever the part of the day or the date changes. A creator's day can reach into the visitor's
 * next or previous date (`tz=visitor`: a Berlin afternoon is a Tokyo night): those times form groups of their own, on
 * their own date, where they fall in time, never among the morning before the evening. The second of two equal wall
 * times on the day the clocks go back carries its offset.
 */
export function timeGroups(times: readonly { start: string; repeated: boolean }[], zone: string, locale: string): TimeGroup[] {
  const groups: TimeGroup[] = [];
  for (const time of times) {
    const at = new Date(time.start);
    const clock = wallClock(zone, at);
    const period = periodOf(clock.hour * 60 + clock.minute);
    const day = dayIn(zone, at);
    const label = formatTime(locale, zone, at);
    let group = groups.at(-1);
    if (group?.period !== period || group.day !== day) groups.push((group = { period, day, slots: [] }));
    group.slots.push({ value: time.start, label: time.repeated ? `${label} (${formatOffset(offsetMinutes(zone, at))})` : label });
  }
  return groups;
}
