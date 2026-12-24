/** Types of the parts of check-route-budgets.mjs that TypeScript code reads (the e2e checks). */

/** The budgets, in bytes (gzip for code and HTML, brotli for style sheets, the file itself for pictures). */
export declare const BUDGETS: Readonly<{
  creatorPageCode: number;
  appFirstLoad: number;
  authFirstLoad: number;
  editorFirstLoad: number;
  creatorCss: number;
  bookingCss: number;
  siteHtml: number;
  ogImage: number;
  laufbahnPageScripts: number;
  bookingPageCode: number;
  bookingIsland: number;
  bookingsFirstLoad: number;
}>;

/** gzip size of a buffer at zlib's default level (what `next start` sends). */
export declare function gzipSize(buffer: Uint8Array): number;

/** The framework's files as the browser asks for them (`/_next/static/chunks/…`). */
export declare function frameworkFiles(appDir: string): Set<string>;

/** Buchungen's four panes in the dashboard (plan B6), each budgeted at `BUDGETS.bookingsFirstLoad`. */
export declare const BOOKINGS_ROUTES: readonly string[];

/** The first loads with a limit in bytes (gzip), by route: sign-up and login, Home, the heavy dashboard screens, Buchungen. */
export declare const FIRST_LOAD_BUDGETS: Readonly<Record<string, number>>;

/** First-load ratchets in bytes (gzip), by route: what a route measured, and 2 % (ADR 0137). */
export declare const FIRST_LOAD_RATCHETS: Readonly<Record<string, number>>;

/** Page-code ratchets in bytes (gzip), by route: the public page's +0 B of ADR 0110. */
export declare const PAGE_CODE_RATCHETS: Readonly<Record<string, number>>;

/** First-load budgets before compression, in bytes, by route: the report form (programme H2.6) and the team's screens. */
export declare const RAW_BUDGETS: Readonly<Record<string, number>>;

/** A row of the report: what was measured, against its budget. */
export interface BudgetRow {
  name: string;
  value: number;
  budget: number;
  ok: boolean;
  count?: boolean;
  detail?: string;
}

/** A row as the script prints it, to the byte where a limit is missed. */
export declare function rowLine(row: BudgetRow): string;

/** The rows of the first loads: limits (gzip and uncompressed) and ratchets. */
export declare function firstLoadResults(routes: Readonly<Record<string, { total: { raw: number; gzip: number }; page: { gzip: number } }>>): BudgetRow[];

/** The row about Zod: the routes whose first load carries it, budgeted at none. */
export declare function zodResults(routes: Readonly<Record<string, Pick<RouteStats, "zodChunks">>>): BudgetRow[];

/** The pages whose style sheets are budgeted: a creator's page, a project, the media kit, the booking flow. */
export declare const STYLE_PAGES: readonly Readonly<{ route: string; appPath: string; budget: number }>[];

/** A rule only the creator sheet has among a creator page's style sheets. */
export declare const CREATOR_SHEET: string;

/** The style sheets those pages load, with their size in brotli (null for a page whose manifest names none), and whether the creator sheet is there. */
export declare function readStyles(appDir: string): { route: string; budget: number; files: string[]; brotli: number | null; creator: boolean }[];

/** Their rows; a page without a style sheet fails, and one without the creator sheet. */
export declare function styleResults(pages: ReturnType<typeof readStyles>): BudgetRow[];

/** The chunks the given first-load files can load later through dynamic imports, followed to the end (absolute paths). */
export declare function dynamicChunks(distDir: string, files: string[], textOf: (file: string) => string): string[];

/** What a route's first load is, as far as TypeScript code reads it (the unit test hands it on to `failureReportResults`). */
export interface RouteStats {
  total: { raw: number; gzip: number };
  page: { raw: number; gzip: number };
  /** The first-load files that carry Zod. */
  zodChunks: string[];
  /** The first-load files that carry the failure reports' crash event and address (`FAILURE_REPORT_MARKERS`). */
  failureChunks: { crash: string[]; send: string[] };
}

/** The first load of every route in the build, by route. */
export declare function readRoutes(appDir: string): Record<string, RouteStats>;

/** The failure reports' strings in the browser's code (ADR 0128): the crash event and the address reports go to. */
export declare const FAILURE_REPORT_MARKERS: Readonly<{ crash: string; send: string }>;

/** The failure reports' two rows: other routes with the crash event, and all routes with the address, both budgeted at none. */
export declare function failureReportResults(routes: Readonly<Record<string, Pick<RouteStats, "failureChunks">>>): { name: string; value: number; budget: number; ok: boolean; count: boolean; detail?: string }[];

/** The website's prerendered pages whose HTML is budgeted at `BUDGETS.siteHtml`: the home page and the prices. */
export declare const SITE_HTML: readonly Readonly<{ route: string; html: string }>[];

/** The HTML of those pages, raw and gzip; `size` is null for a page the build did not prerender. */
export declare function readSiteHtml(appDir: string): { route: string; html: string; size: { raw: number; gzip: number } | null }[];

/** Their rows: each page's HTML against `BUDGETS.siteHtml`; a page that was not prerendered fails. */
export declare function siteHtmlResults(pages: ReturnType<typeof readSiteHtml>): { name: string; value: number; budget: number; ok: boolean; detail?: string }[];

/** The prerendered Laufbahn page whose scripts are budgeted (programme phase L). */
export declare const LAUFBAHN_PAGE: Readonly<{ route: string; html: string }>;

/** What a chunk must not carry on a Laufbahn page, each with the test that finds it in a chunk's text. */
export declare const LAUFBAHN_FORBIDDEN: readonly Readonly<{ name: string; test: (text: string) => boolean }>[];

/** The scripts a prerendered page names, with their gzip sizes and what each carries; null when the page is not prerendered. */
export declare function readPageScripts(appDir: string, html: string): { scripts: { file: string; gzip: number; carries: string[] }[]; gzip: number } | null;

/** The booking flow's route, its page's app path and the island's entry (the end of the page's client entry module). */
export declare const BOOKING_FLOW: Readonly<{ route: string; appPath: string; entry: string }>;

/** The visitor's booking pages (the flow, the examples' flows, the manage page), budgeted alike (plan B4 item 6); `steps`: its steps load islands of their own. */
export declare const BOOKING_PAGES: readonly Readonly<{ route: string; appPath: string; entry: string; label: string; steps: boolean }>[];

/** The flow's step islands (island/steps.tsx), each found among a page's `next/dynamic` chunks by an attribute only it draws. */
export declare const STEP_ISLANDS: readonly Readonly<{ step: string; marker: string }>[];

/** The strings that give a date library away in a chunk (Moment, Day.js, Luxon, date-fns). */
export declare const DATE_LIBRARIES: readonly string[];

/** What a booking page loads before any tap must not carry (Laufbahn's list and a date library). */
export declare const ISLAND_FORBIDDEN: readonly Readonly<{ name: string; test: (text: string) => boolean }>[];

/** What a booking page can load later through `import()` must not carry (zod, the blocks barrel, a date library). */
export declare const LATER_FORBIDDEN: readonly Readonly<{ name: string; test: (text: string) => boolean }>[];

/** A script of a booking page: its file, gzip size and what it carries of the forbidden lists. */
export interface IslandScript {
  file: string;
  gzip: number;
  carries: string[];
}

/**
 * A booking page's island (by default the flow's): its entry's chunks, each step island's path before any tap (the
 * entry and the island), `gzip` the largest step's (or the entry's), and the chunks it can load later; null when the
 * build has no such page.
 */
export declare function readIsland(
  appDir: string,
  page?: Readonly<{ appPath: string; entry: string }>,
): { scripts: IslandScript[]; steps: { step: string; scripts: IslandScript[]; gzip: number }[]; gzip: number; later: IslandScript[] } | null;
