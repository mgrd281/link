import { csvText } from "@/lib/csv";

import type { StatsDay } from "./stats";

/*
 * The Statistik screen's export, apart from stats.ts: Home reads stats.ts on the dashboard's first load, and the CSV
 * writer only the Statistik screen needs.
 */

/**
 * The days on screen as CSV: one row per day, oldest first. A day before counting began has empty
 * cells, never a 0; `visitors` false leaves that column out (the demo's samples have none).
 */
export function statsCsv(days: readonly StatsDay[], header: { date: string; views: string; visitors: string; clicks: string }, visitors: boolean): string {
  const head = [header.date, header.views, ...(visitors ? [header.visitors] : []), header.clicks];
  const rows = days.map((day) => [day.date, day.views, ...(visitors ? [day.visitors] : []), day.clicks]);
  return csvText([head, ...rows], "\n");
}
