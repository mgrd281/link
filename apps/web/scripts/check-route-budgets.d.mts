/** Types of the parts of check-route-budgets.mjs that TypeScript code reads (the e2e checks). */

/** The budgets, in bytes (gzip for code and HTML, the file itself for pictures). */
export declare const BUDGETS: Readonly<{ creatorPageCode: number; appFirstLoad: number; homeHtml: number; ogImage: number; laufbahnPageScripts: number; bookingPageCode: number; bookingIsland: number; bookingsFirstLoad: number }>;

/** gzip size of a buffer at zlib's default level (what `next start` sends). */
export declare function gzipSize(buffer: Uint8Array): number;

/** The framework's files as the browser asks for them (`/_next/static/chunks/…`). */
export declare function frameworkFiles(appDir: string): Set<string>;

/** Buchungen's four panes in the dashboard (plan B6), each budgeted at `BUDGETS.bookingsFirstLoad`. */
export declare const BOOKINGS_ROUTES: readonly string[];

/** First-load ratchets in bytes (gzip), by route (programme phase G.1). */
export declare const FIRST_LOAD_RATCHETS: Readonly<Record<string, number>>;

/** The chunks the given first-load files can load later through dynamic imports, followed to the end (absolute paths). */
export declare function dynamicChunks(distDir: string, files: string[], textOf: (file: string) => string): string[];

/** The prerendered Laufbahn page whose scripts are budgeted (programme phase L). */
export declare const LAUFBAHN_PAGE: Readonly<{ route: string; html: string }>;

/** What a chunk must not carry on a Laufbahn page, each with the test that finds it in a chunk's text. */
export declare const LAUFBAHN_FORBIDDEN: readonly Readonly<{ name: string; test: (text: string) => boolean }>[];

/** The scripts a prerendered page names, with their gzip sizes and what each carries; null when the page is not prerendered. */
export declare function readPageScripts(appDir: string, html: string): { scripts: { file: string; gzip: number; carries: string[] }[]; gzip: number } | null;

/** The booking flow's route, its page's app path and the island's entry (the end of the page's client entry module). */
export declare const BOOKING_FLOW: Readonly<{ route: string; appPath: string; entry: string }>;

/** The visitor's booking pages (the flow, the examples' flows, the manage page), budgeted alike (plan B4 item 6). */
export declare const BOOKING_PAGES: readonly Readonly<{ route: string; appPath: string; entry: string; label: string }>[];

/** A booking page's island (by default the flow's): its chunks with their gzip sizes and what each carries; null when the build has none. */
export declare function readIsland(appDir: string, page?: Readonly<{ appPath: string; entry: string }>): { scripts: { file: string; gzip: number; carries: string[] }[]; gzip: number } | null;
