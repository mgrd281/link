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

/** What the drill damages in the copy to try its own comparison, and the kinds of line that must then differ. */
export declare const LOSSES: { what: string; kinds: string[]; sql: string }[];

/** The change the comparison of the dumps must notice: one entry, and what is done to a row of it. */
export declare const CHANGED_ROW: { entry: string; sql: string };

export declare function compareLines(before: string[], after: string[]): Difference;

/** The count of each kind of line. */
export declare function summary(lines: string[]): Record<string, number>;

/** The lines without the last one, which counts them; undefined if some are missing. */
export declare function wholeList(lines: string[]): string[] | undefined;

/** One line for each entry of a dump (text of `pg_restore -f -`): its name and a checksum. */
export declare function entries(text: string): string[];

/** The lines of a CSV file of Supabase's SQL editor. */
export declare function csvLines(text: string): string[];

/** A live project and its restored backup: `numbers` may differ, no job may be `running` in the copy, `missing` and `extra` must be empty. */
export declare function compareBackup(before: string[], after: string[]): Difference & { numbers: { name: string; before: string; after: string }[]; running: string[] };
