/**
 * The database does not have a function or table yet: production runs ahead of the hosted database (build plan §1),
 * so a code path a build flag does not switch off meets a missing migration as "not there yet", never as an error.
 * PostgREST answers "function not found" (PGRST202) or "table not found" (PGRST205); Postgres itself 42883
 * (undefined function) or 42P01 (undefined table). The message pattern covers a client that loses the code.
 *
 * Shared by every feature (statistics re-export it as `missingStats`, tour dates use it in their routes, the job and
 * the public page). Pure, so server and browser code may both import it.
 */
export const missingInDatabase = (error: { code?: string | undefined; message?: string | undefined } | null | undefined): boolean =>
  error !== null &&
  error !== undefined &&
  (error.code === "PGRST202" ||
    error.code === "PGRST205" ||
    error.code === "42883" ||
    error.code === "42P01" ||
    /could not find the (function|table)|(function|relation) \S+ does not exist/i.test(error.message ?? ""));
