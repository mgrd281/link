/** Types of restore-drill.mjs for its test (src/lib/restore-drill.test.ts). */

export interface Difference {
  /** Lines only the original has. */
  missing: string[];
  /** Lines only the copy has. */
  extra: string[];
}

/** The statement that stops our jobs, and the one that answers `t` once none is running: both stand in docs/BACKUPS.md. */
export declare const STOP_JOBS: string;
export declare const JOBS_STOPPED: string;

/** What the drill loses in the copy to try its own comparison, and the kinds of line that must then differ. */
export declare const LOSSES: { what: string; kinds: string[]; sql: string }[];

export declare function compareLines(before: string[], after: string[]): Difference;

/** The count of each kind of line. */
export declare function summary(lines: string[]): Record<string, number>;

/** Whether the list of lines was not cut off. */
export declare function isWhole(lines: string[]): boolean;

/** The lines of a CSV file of Supabase's SQL editor. */
export declare function csvLines(text: string): string[];

/** A live project and its restored backup: `rows` may differ, `missing` and `extra` may not. */
export declare function compareBackup(before: string[], after: string[]): Difference & { rows: { table: string; before: string; after: string }[] };
