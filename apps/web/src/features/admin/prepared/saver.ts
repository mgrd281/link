import type { PreparedDraft } from "../types";

/** How the last change of a page stands: stored, on its way, or why it is not stored. */
export type Saving = "saved" | "saving" | "failed" | "conflict" | "tooLarge";

/** What a save may change. `pages` is always the whole object of all languages: the database replaces the column. */
export type Changes = Partial<Pick<PreparedDraft, "username" | "name" | "theme" | "pages">>;

export interface Stored {
  version: number;
  status: PreparedDraft["status"];
  updatedAt: string;
}

/** `gone`: the page is not there any more. */
export type Sent = { ok: true; stored: Stored } | { ok: false; why: "failed" | "conflict" | "tooLarge" | "gone" };

interface Queue {
  /** The version the next request names. */
  version: number;
  /** What is not on its way yet, later changes over earlier ones. */
  waiting: Changes | null;
  sending: boolean;
  state: Saving;
  /** Who waits for the page to be stored (`settled`). */
  waiters: ((stored: boolean) => void)[];
}

export interface Saver {
  /** A change made here; `version` is the newest one this browser knows of the page. */
  change: (slug: string, version: number, changes: Changes) => void;
  /** True once nothing waits and all of it is stored; false when it is not going to be without somebody's doing. */
  settled: (slug: string) => Promise<boolean>;
  /** Sends once more what could not be stored. */
  retry: (slug: string) => void;
  /** Before a page is read anew or deleted, and on sign-out: forgets what waits and does not listen to what is on its way. */
  drop: (slug: string) => void;
  /** Something is not stored: of this page, or of any. */
  waiting: (slug?: string) => boolean;
  /** While an action of this page is on its way nothing is sent beside it: it may raise the version (the badge, publishing). */
  hold: (slug: string) => void;
  /** The action is through; `version` is the page's since then. What came meanwhile starts from it. */
  release: (slug: string, version?: number) => void;
}

/**
 * The queue between the editor and the database: for each page one request at a time, and what comes while it is on its
 * way joined into one next request. Pure, with the sending passed in. Nothing is ever dropped because it failed: it stays
 * here until it is stored, or until somebody decides against it.
 */
export function createSaver({
  send,
  onState,
  onStored,
}: {
  send: (slug: string, version: number, changes: Changes) => Promise<Sent>;
  onState: (slug: string, state: Saving) => void;
  onStored: (slug: string, stored: Stored) => void;
}): Saver {
  /** Only pages with something that is not stored have a queue. */
  const queues = new Map<string, Queue>();
  const held = new Set<string>();

  const say = (slug: string, queue: Queue, state: Saving) => {
    if (queue.state === state) return;
    queue.state = state;
    onState(slug, state);
  };
  const tell = (queue: Queue, stored: boolean) => {
    for (const waiter of queue.waiters.splice(0)) waiter(stored);
  };

  const next = (slug: string, queue: Queue): void => {
    const changes = queue.waiting;
    if (queue.sending || held.has(slug) || changes === null || queue.state === "conflict") return;
    queue.waiting = null;
    queue.sending = true;
    say(slug, queue, "saving");
    void send(slug, queue.version, changes).then((answer) => {
      // Read anew, deleted or signed out since: what this says is about a page that is not the one shown.
      if (queues.get(slug) !== queue) return;
      queue.sending = false;
      if (answer.ok) {
        queue.version = answer.stored.version;
        onStored(slug, answer.stored);
        if (queue.waiting !== null) {
          next(slug, queue);
          return;
        }
        queues.delete(slug);
        say(slug, queue, "saved");
        tell(queue, true);
        return;
      }
      if (answer.why === "gone") {
        queues.delete(slug);
        tell(queue, false);
        return;
      }
      const newer = queue.waiting !== null;
      queue.waiting = { ...changes, ...queue.waiting };
      // What came meanwhile has not been tried yet: a page that was too large may fit now. Nothing goes over a colleague's.
      if (newer && answer.why !== "conflict") {
        next(slug, queue);
        return;
      }
      say(slug, queue, answer.why);
      tell(queue, false);
    });
  };

  return {
    change(slug, version, changes) {
      const known = queues.get(slug);
      const queue: Queue = known ?? { version, waiting: null, sending: false, state: "saved", waiters: [] };
      if (!known) queues.set(slug, queue);
      queue.waiting = { ...queue.waiting, ...changes };
      if (queue.state === "conflict") return;
      say(slug, queue, "saving");
      next(slug, queue);
    },
    settled(slug) {
      const queue = queues.get(slug);
      if (!queue) return Promise.resolve(true);
      if (queue.state !== "saving") return Promise.resolve(false);
      return new Promise((resolve) => {
        queue.waiters.push(resolve);
      });
    },
    retry(slug) {
      const queue = queues.get(slug);
      if (queue) next(slug, queue);
    },
    drop(slug) {
      const queue = queues.get(slug);
      if (!queue) return;
      queues.delete(slug);
      say(slug, queue, "saved");
      tell(queue, false);
    },
    waiting: (slug) => (slug === undefined ? queues.size > 0 : queues.has(slug)),
    hold: (slug) => {
      held.add(slug);
    },
    release(slug, version) {
      held.delete(slug);
      const queue = queues.get(slug);
      if (!queue) return;
      if (version !== undefined && !queue.sending) queue.version = Math.max(queue.version, version);
      next(slug, queue);
    },
  };
}
