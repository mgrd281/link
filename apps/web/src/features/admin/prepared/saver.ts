import type { PreparedDraft } from "../types";

/** How the last change of a page stands: stored, on its way, or why it is not stored. */
export type Saving = "saved" | "saving" | "failed" | "conflict" | "tooLarge" | "forbidden";

/** What a save may change. `pages` is always the whole object of all languages: the database replaces the column. */
export type Changes = Partial<Pick<PreparedDraft, "username" | "name" | "theme" | "pages">>;

export interface Stored {
  version: number;
  status: PreparedDraft["status"];
  updatedAt: string;
}

/**
 * `gone`: the page is not there any more. `version`: an earlier save turned out to be stored on the way to this answer, so
 * the next try goes on from there.
 */
export type Sent = { ok: true; stored: Stored } | { ok: false; why: "failed" | "conflict" | "tooLarge" | "forbidden" | "gone"; version?: number };

/** An action of the page (publishing, the badge): what was changed before it goes out first, what comes after it waits. */
export interface Fence {
  /** The version in which everything from before it is stored; null when that is not going to be without somebody's doing. */
  stored: Promise<number | null>;
  /** The action is through; `version` is the page's since then. What came meanwhile starts from it. */
  release: (version?: number) => void;
}

interface Held {
  changes: Changes | null;
  tell: (version: number | null) => void;
}
interface Queue {
  /** The version the next request names. */
  version: number;
  /** What may go out and is not on its way yet, later changes over earlier ones. */
  waiting: Changes | null;
  /** The actions on their way, in the order they were pressed, each with what was changed after it. */
  fences: Held[];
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
  /** Before an action, at the moment of the press; `version` as with `change`. The actions of a page run one after the other. */
  fence: (slug: string, version: number) => Fence;
}

/** Nothing of these goes out by itself: the page has to be read anew first. */
const over = (state: Saving) => state === "conflict" || state === "forbidden";
const open = (queue: Queue) => queue.sending || queue.waiting !== null || queue.fences.some(({ changes }) => changes !== null);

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
  /** Only pages with something that is not stored, or with an action on its way, have a queue. */
  const queues = new Map<string, Queue>();

  const queueOf = (slug: string, version: number): Queue => {
    const known = queues.get(slug);
    if (known) {
      if (!open(known)) known.version = version;
      return known;
    }
    const queue: Queue = { version, waiting: null, fences: [], sending: false, state: "saved", waiters: [] };
    queues.set(slug, queue);
    return queue;
  };
  const say = (slug: string, queue: Queue, state: Saving) => {
    if (queue.state === state) return;
    queue.state = state;
    onState(slug, state);
  };
  const tell = (queue: Queue, stored: boolean) => {
    for (const waiter of queue.waiters.splice(0)) waiter(stored);
    if (!stored) for (const fence of queue.fences) fence.tell(null);
  };

  const next = (slug: string, queue: Queue): void => {
    if (queue.sending || over(queue.state)) return;
    const changes = queue.waiting;
    if (changes === null) {
      queue.fences[0]?.tell(queue.version);
      if (open(queue)) return;
      if (queue.fences.length === 0) queues.delete(slug);
      say(slug, queue, "saved");
      tell(queue, true);
      return;
    }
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
        next(slug, queue);
        return;
      }
      if (answer.why === "gone") {
        queues.delete(slug);
        tell(queue, false);
        return;
      }
      if (answer.version !== undefined) queue.version = answer.version;
      const newer = queue.waiting !== null;
      queue.waiting = { ...changes, ...queue.waiting };
      // What came meanwhile has not been tried yet: a page that was too large may fit now. Nothing goes over a colleague's.
      if (newer && !over(answer.why)) {
        next(slug, queue);
        return;
      }
      say(slug, queue, answer.why);
      tell(queue, false);
    });
  };

  return {
    change(slug, version, changes) {
      const queue = queueOf(slug, version);
      const place = queue.fences.at(-1);
      if (place) place.changes = { ...place.changes, ...changes };
      else queue.waiting = { ...queue.waiting, ...changes };
      if (over(queue.state)) return;
      // Behind an action nothing is tried now: what could not be stored before it is still that.
      if (place && queue.state !== "saved") return;
      say(slug, queue, "saving");
      next(slug, queue);
    },
    settled(slug) {
      const queue = queues.get(slug);
      if (!queue || !open(queue)) return Promise.resolve(true);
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
      // An action goes on, and what is changed on the page read since still waits for it.
      const fences = queue.fences.map((fence) => Object.assign(fence, { changes: null }));
      if (fences.length > 0) queues.set(slug, { ...queue, waiting: null, fences, sending: false, state: "saved", waiters: [] });
      say(slug, queue, "saved");
      tell(queue, false);
    },
    waiting: (slug) => [...queues].some(([key, queue]) => (slug === undefined || key === slug) && open(queue)),
    fence(slug, version) {
      const queue = queueOf(slug, version);
      let tellIt: Held["tell"] = () => undefined;
      const stored = new Promise<number | null>((resolve) => (tellIt = resolve));
      const fence: Held = { changes: null, tell: tellIt };
      queue.fences.push(fence);
      if (queue.state === "saved") next(slug, queue);
      else if (queue.state !== "saving") tellIt(null);
      return {
        stored,
        release(since) {
          const now = queues.get(slug);
          const at = now?.fences.indexOf(fence) ?? -1;
          if (!now || at < 0) return;
          now.fences.splice(at, 1);
          const before = now.fences[at - 1];
          if (fence.changes !== null) {
            if (before) before.changes = { ...before.changes, ...fence.changes };
            else now.waiting = { ...now.waiting, ...fence.changes };
          }
          if (since !== undefined && !now.sending) now.version = Math.max(now.version, since);
          // What failed is tried again with something new, or by hand.
          if (now.state === "saved" || now.state === "saving" || fence.changes !== null) next(slug, now);
        },
      };
    },
  };
}
