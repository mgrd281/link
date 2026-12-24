import { shownPage, visibleOnly } from "@/features/publishing/release";
import { canonical } from "@/lib/canonical-json";

import type { Release, Site } from "./types";

/*
 * The browser writes the page to the database itself, and visitors get copies the server keeps (app/u/[username]). So
 * once a version of this tab's own is saved, the store tells the server (/api/account/revalidate), which drops them:
 * the next visitor, and the messenger that keeps a share card for weeks, gets what was saved. One mechanism for every
 * screen, in the real accounts' store alone, which knows what was saved and by whom: a version that came from elsewhere
 * says nothing (that tab or device did), and the demo has no store like it and no public page.
 */

/** How long nothing must be saved before typing is told: one word for a line that was typed, not one for each save. */
export const QUIET = 3_000;

/** The part of a site that is saved and can be seen. */
export type SavedPage = Pick<Site, "page" | "theme" | "legal" | "onboarded">;

/**
 * What visitors get of a saved page while `release` is the published copy (none: they get the page itself), as two keys
 * to compare. `switches` is what appears or goes away as a whole (the blocks, the kit, the settings of Sichtbarkeit),
 * `all` everything they could see. A page whose welcome flow has not ended is not online: there both are empty.
 */
export function visitorsGet({ page, theme, legal, onboarded }: SavedPage, release: Release | undefined): { all: string; switches: string } {
  if (!onboarded) return { all: "", switches: "" };
  const { profile, blocks } = visibleOnly(shownPage(page, release));
  // The address and the badge are the server's own words: who changes those tells it (features/creator/refresh.ts).
  const { username: _username, verified: _verified, mediaKit, visibility: { paused, search, desktopQr } = {}, ...rest } = profile;
  const kit = mediaKit?.on === true ? mediaKit : undefined;
  return {
    all: canonical([{ ...rest, visibility: profile.visibility, mediaKit: kit }, blocks, release?.theme ?? theme, legal]),
    switches: canonical([paused === true, search !== false, desktopQr !== false, kit !== undefined, kit?.footerLink !== false, blocks.map((block) => block.id).sort()]),
  };
}

/** What became of a word to the server; `again`: ms until it takes the next one (past its limit). */
export interface Heard {
  ok: boolean;
  again?: number;
}

/**
 * When to tell the server. It says nothing about what: the server drops everything it keeps of the account's page, so
 * one word covers every change saved before it.
 * - never two on their way: what is saved meanwhile goes in another one afterwards;
 * - one that got lost waits for the next save or for `now` (the line is back, the tab too), one past the server's limit
 *   for the time it named. Nobody is told: the page itself is saved, and visitors get it a visit later.
 */
export class VisitorNews {
  /** A saved change the server has not heard of. */
  private owed = false;
  private timer: number | null = null;
  private running: Promise<void> | null = null;
  /** Asked for while one was on its way: the next one follows it at once. */
  private next = false;
  private session = 0;

  /** `tell` sends one word and must have sent it when it returns; `late`: a save is still on its way beside it. */
  constructor(private readonly tell: (late: boolean) => Promise<Heard>) {}

  /** Something visitors can see is saved. `atOnce`: a switch, or a tab nobody looks at; the rest waits for a quiet moment. */
  saved(atOnce: boolean): void {
    this.owed = true;
    if (atOnce) void this.now();
    else this.plan(QUIET);
  }

  /** What waits goes now. Resolves once the server has heard it, or it got lost. */
  now(): Promise<void> {
    this.unplan();
    this.next = this.owed;
    if (!this.owed) return this.running ?? Promise.resolve();
    this.running ??= this.run(this.session);
    return this.running;
  }

  /**
   * The last code this page runs: what waits leaves now, also beside one on its way. `late`: so does a save that visitors
   * will see, and it may land after the word (the route drops the copies a second time then).
   */
  leave(late: boolean): void {
    if (!this.owed && !late) return;
    this.unplan();
    this.owed = false;
    const session = this.session;
    void this.tell(late).then((heard) => {
      // Only a page that came back (the back/forward cache) reads this.
      if (!heard.ok && session === this.session) this.owed = true;
    });
  }

  /** The session is over, or another account takes this tab: nothing is said for the last one any more. */
  forget(): void {
    this.session += 1;
    this.unplan();
    this.owed = this.next = false;
    this.running = null;
  }

  private async run(session: number): Promise<void> {
    while (this.next) {
      this.next = this.owed = false;
      const heard = await this.tell(false);
      if (session !== this.session) return;
      if (!heard.ok) {
        this.owed = true;
        if (heard.again !== undefined) this.plan(heard.again);
        break;
      }
    }
    this.running = null;
  }

  private plan(delay: number): void {
    this.unplan();
    this.timer = window.setTimeout(() => void this.now(), delay);
  }

  private unplan(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }
}
