/** Types of the parts of bookings-fixtures.mjs that TypeScript code reads (bookings-fixtures.test.ts). */

/** The marker lines around the generated block in supabase/tests/bookings.test.sql. */
export declare const BEGIN: string;
export declare const END: string;
export declare const TEST_FILE: string;

/** supabase/tests/bookings.test.sql as the fixtures make it. */
export declare function expectedTestFile(): string;
