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
 * - never two on their way: what is saved meanwhile goes in another one afterwards. Only a page that may run no more
 *   code sends beside one;
 * - one that got lost goes again at once if somebody asked meanwhile, else with the next save or `now` (the line is back,
 *   the tab too). Past the server's limit nothing is sent before the time it named. Nobody is told: the page itself is
 *   saved, and visitors get it a visit later.
 */
export class VisitorNews {
  /** A saved change the server has not heard of. */
  private owed = false;
  private timer: number | null = null;
  /** The timer ends the time the server named, and nothing else does. */
  private refused = false;
  private running: Promise<void> | null = null;
  /** Asked for while one was on its way: if there is something left to say then, it follows at once. */
  private next = false;
  /** A word with `late` is on its way: it speaks for the saves beside it, also when the page is hidden and then closed. */
  private late = false;
  private session = 0;

  /** `tell` sends one word and must have sent it when it returns; `late`: a save is still on its way beside it. */
  constructor(private readonly tell: (late: boolean) => Promise<Heard>) {}

  /** Something visitors can see is saved. `atOnce`: a switch, or a tab nobody looks at; the rest waits for a quiet moment. */
  saved(atOnce: boolean): void {
    this.owed = true;
    if (atOnce) void this.now();
    else if (!this.refused) this.plan(QUIET);
  }

  /** What waits goes now. Resolves once the server has heard it, or it got lost, or has to wait past the server's limit. */
  now(): Promise<void> {
    if (this.running) this.next = true;
    else if (this.owed && !this.refused) this.running = this.run(this.session, false);
    return this.running ?? Promise.resolve();
  }

  /**
   * Maybe the last code this page runs (closed, or hidden with a save on its way: a phone may freeze it): what waits
   * leaves now, also beside one on its way. `late`: so does a save that visitors will see, and it may land after the word
   * (the route drops the copies a second time then).
   */
  leave(late: boolean): void {
    if (!this.owed && (!late || this.late)) return;
    if (this.running) void this.say(late, this.session);
    else this.running = this.run(this.session, late);
  }

  /** The session is over, or another account takes this tab: nothing is said for the last one any more. */
  forget(): void {
    this.session += 1;
    this.running = null;
    // A timer that is left finds nothing to say.
    this.owed = this.next = this.refused = this.late = false;
  }

  private async run(session: number, late: boolean): Promise<void> {
    await this.say(late, session);
    while (session === this.session && this.next && this.owed && !this.refused) await this.say(false, session);
    if (session === this.session) this.running = null;
  }

  private async say(late: boolean, session: number): Promise<void> {
    this.owed = this.next = false;
    this.late ||= late;
    const heard = await this.tell(late);
    if (session !== this.session) return;
    if (late) this.late = false;
    if (heard.ok) return;
    this.owed = true;
    if (heard.again === undefined) return;
    this.plan(heard.again);
    this.refused = true;
  }

  private plan(delay: number): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.refused = false;
      void this.now();
    }, delay);
  }
}
