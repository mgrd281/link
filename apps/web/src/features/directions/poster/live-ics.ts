import type { BlockOf } from "@linkyo/blocks";

import { buildCalendar } from "@/lib/ics";

/*
 * The live reminder's calendar file, loaded only on the tap of the bell (`remind()` in ./live-time.ts), so the
 * calendar writer never weighs on a creator page's first load.
 */

type Live = BlockOf<"live">;

/** The file the reminder hands over, and what it is. */
export const REMINDER_FILE = { name: "live.ics", mime: "text/calendar" } as const;

/**
 * The reminder's calendar file (`lib/ics.ts`): the live as a one-hour event with a display alarm ten minutes before.
 * Its UID stays the one earlier reminders carried (the block and the start), so a calendar that already holds it
 * updates it instead of adding a second one. Null without a start.
 */
export function liveIcs(block: Pick<Live, "id" | "url" | "startsAt">, summary: string, now: Date = new Date()): string | null {
  if (!block.startsAt) return null;
  const start = new Date(block.startsAt);
  const stamp = start.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return buildCalendar({
    prodId: "-//Linkyo//Live//EN",
    events: [
      {
        uid: `${block.id}-${stamp}@linkyo.app`,
        stamp: now,
        start,
        duration: "PT1H",
        summary,
        url: block.url,
        description: block.url,
        alarm: { trigger: "-PT10M", description: summary },
      },
    ],
  });
}
