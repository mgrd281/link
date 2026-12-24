import { afterEach, describe, expect, it, vi } from "vitest";

import type { PurgeBucket, PurgeQueue, PurgeRow, StorageApi } from "./storage-purge";

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abcd.supabase.co";
  process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
});

const { drainStoragePurge, PAGE, REMOVE_MS, removeAccountFiles, removePrefix, removeQueued, supabasePurgeQueue } = await import("./storage-purge");
const { serviceSupabase } = await import("../supabase/server");

/** A stub Storage: folders and files by path, listed page by page like the real API. */
function stubStorage(files: Record<PurgeBucket, string[]>, failOn?: { bucket: PurgeBucket; error: string }) {
  const removed: { bucket: PurgeBucket; paths: string[] }[] = [];
  const listings: { bucket: PurgeBucket; folder: string; offset: number }[] = [];
  const storage: StorageApi = {
    list(bucket, folder, { limit, offset }) {
      if (failOn?.bucket === bucket) return Promise.reject(new Error(failOn.error));
      listings.push({ bucket, folder, offset });
      const prefix = folder ? `${folder}/` : "";
      const children = new Map<string, boolean>();
      for (const path of files[bucket]) {
        if (!path.startsWith(prefix)) continue;
        const [name = "", ...rest] = path.slice(prefix.length).split("/");
        children.set(name, rest.length > 0 || (children.get(name) ?? false));
      }
      const entries = [...children.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, folder]) => ({ name, folder }));
      return Promise.resolve(entries.slice(offset, offset + limit));
    },
    remove(bucket, paths) {
      removed.push({ bucket, paths });
      files[bucket] = files[bucket].filter((path) => !paths.includes(path));
      return Promise.resolve();
    },
  };
  return { storage, removed, listings };
}

/** A queue that lets every row be taken; a test says what is different. */
const stubQueue = (different: Partial<PurgeQueue> = {}): PurgeQueue => ({
  due: () => Promise.resolve([]),
  claim: () => Promise.resolve(true),
  done: () => Promise.resolve(),
  failed: () => Promise.resolve(),
  add: () => Promise.resolve(),
  gone: () => Promise.resolve(),
  ...different,
});

const many = (folder: string, count: number) => Array.from({ length: count }, (_, index) => `${folder}/${String(index).padStart(3, "0")}.jpg`);

describe("removing files through the Storage API", () => {
  it("pages through a folder and its sub-folders and removes every object", async () => {
    const files = { media: [...many("ana/2025", 150), ...many("ana/2026", 3), ...many("ben/2026", 2)], briefing: [], deliverables: [] };
    const { storage, removed, listings } = stubStorage(files);
    expect(await removePrefix("media", "ana/", storage)).toBe(153);
    // The 2025 folder took two pages of 100.
    expect(listings.filter((entry) => entry.folder === "ana/2025").map((entry) => entry.offset)).toEqual([0, PAGE]);
    expect(removed.every((batch) => batch.paths.length <= PAGE)).toBe(true);
    expect(files.media).toEqual(many("ben/2026", 2));
  });

  it("removes a single object, and refuses an empty or climbing prefix", async () => {
    const files = { media: ["ana/2026/a.jpg", "ana/2026/b.jpg"], briefing: [], deliverables: [] };
    const { storage } = stubStorage(files);
    expect(await removePrefix("media", "ana/2026/a.jpg", storage)).toBe(1);
    expect(files.media).toEqual(["ana/2026/b.jpg"]);
    await expect(removePrefix("media", "", storage)).rejects.toThrow();
    await expect(removePrefix("media", "../x/", storage)).rejects.toThrow();
  });

  it("drains the queue: done rows go, a failure stays with one more attempt", async () => {
    const files = { media: ["ana/2026/a.jpg"], briefing: ["ana/order-1/p.jpg"], deliverables: [] };
    const { storage } = stubStorage(files, { bucket: "deliverables", error: "storage down" });
    const rows: PurgeRow[] = [
      { id: 1, bucket: "briefing", prefix: "ana/order-1/", attempts: 0 },
      { id: 2, bucket: "deliverables", prefix: "ana/order-1/", attempts: 2 },
      { id: 3, bucket: "media", prefix: "ana/", attempts: 0 },
    ];
    const done = vi.fn<PurgeQueue["done"]>(() => Promise.resolve());
    const failed = vi.fn<PurgeQueue["failed"]>(() => Promise.resolve());
    const queue = stubQueue({ due: (limit) => Promise.resolve(rows.slice(0, limit)), done, failed });
    expect(await drainStoragePurge(100, { queue, storage })).toEqual({ removed: 2, failed: 1 });
    expect(done).toHaveBeenCalledWith(1);
    expect(done).toHaveBeenCalledWith(3);
    expect(done).not.toHaveBeenCalledWith(2);
    expect(failed).toHaveBeenCalledWith(rows[1], "storage down");
    expect(files).toEqual({ media: [], briefing: [], deliverables: [] });
  });

  it("leaves a row alone that another run took since the list was read: the folder may belong to a page again", async () => {
    const files = { media: ["prepared/juna/2026/new.jpg"], briefing: [], deliverables: [] };
    const { storage, listings } = stubStorage(files);
    const claim = vi.fn<PurgeQueue["claim"]>(() => Promise.resolve(false));
    const never = vi.fn(() => Promise.resolve());
    const queue = stubQueue({ due: () => Promise.resolve([{ id: 7, bucket: "media", prefix: "prepared/juna/", attempts: 0 }]), claim, done: never, failed: never });
    expect(await drainStoragePurge(100, { queue, storage })).toEqual({ removed: 0, failed: 0 });
    expect(claim).toHaveBeenCalledWith(7);
    expect(listings).toEqual([]);
    expect(files.media).toHaveLength(1);
    expect(never).not.toHaveBeenCalled();
  });

  it("removes a folder the database has queued already, and frees its link only once the files are gone", async () => {
    const files = { media: ["prepared/juna/2026/a.jpg"], briefing: [], deliverables: [] };
    const gone = vi.fn<PurgeQueue["gone"]>(() => {
      expect(files.media).toEqual([]);
      return Promise.resolve();
    });
    expect(await removeQueued("media", "prepared/juna/", { queue: stubQueue({ gone }), storage: stubStorage(files).storage })).toBe(true);
    expect(gone).toHaveBeenCalledWith("media", "prepared/juna/");
  });

  it("leaves that row in the queue when Storage fails", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const gone = vi.fn<PurgeQueue["gone"]>(() => Promise.resolve());
    const { storage } = stubStorage({ media: [], briefing: [], deliverables: [] }, { bucket: "media", error: "storage down" });
    expect(await removeQueued("media", "prepared/juna/", { queue: stubQueue({ gone }), storage })).toBe(false);
    expect(gone).not.toHaveBeenCalled();
    expect(said).toHaveBeenCalledTimes(1);
  });

  it("removes an account's three folders and queues what fails", async () => {
    const files = { media: ["ana/2026/a.jpg", "ben/2026/b.jpg"], briefing: ["ana/o/p.jpg"], deliverables: [] };
    const { storage } = stubStorage(files, { bucket: "deliverables", error: "timeout" });
    const add = vi.fn<PurgeQueue["add"]>(() => Promise.resolve());
    const queue = stubQueue({ add });
    expect(await removeAccountFiles("ana", { queue, storage })).toEqual({ removed: 2, queued: 1 });
    expect(add).toHaveBeenCalledWith("deliverables", "ana/", "timeout");
    expect(files.media).toEqual(["ben/2026/b.jpg"]);
  });
});

/** What goes over the line, with the real clients. */
describe("the queue and Storage on the wire", () => {
  const asked: { method: string; url: URL; body: unknown }[] = [];
  const answers = (answer: (url: URL, signal: AbortSignal | null | undefined) => Promise<Response>) => {
    asked.length = 0;
    vi.stubGlobal("fetch", (input: string | URL, init: RequestInit = {}) => {
      const url = new URL(input);
      asked.push({ method: init.method ?? "GET", url, body: typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : null });
      return answer(url, init.signal);
    });
  };
  /** A line that went dead: nothing comes until whoever asked gives up. */
  const silence = (signal: AbortSignal | null | undefined) =>
    new Promise<Response>((_resolve, reject) => {
      const end = () => {
        reject(signal?.reason as Error);
      };
      if (signal?.aborted) end();
      signal?.addEventListener("abort", end);
    });
  /** The limits, each turned off by hand. */
  const limits = () => {
    const made: AbortController[] = [];
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const over = new AbortController();
      made.push(over);
      return over.signal;
    });
    return { timeout, end: (which: number) => made[which]?.abort(new DOMException("The operation timed out.", "TimeoutError")) };
  };
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("takes a row only while it is due, for longer than a run may last", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-24T10:00:00Z"), toFake: ["Date"] });
    answers((url) => Promise.resolve(Response.json(url.searchParams.get("id") === "eq.5" ? [{ id: 5 }] : [])));
    const queue = supabasePurgeQueue(serviceSupabase());
    expect(await queue.claim(5)).toBe(true);
    expect(asked).toMatchObject([{ method: "PATCH", body: { due_at: "2026-12-24T10:15:00.000Z" } }]);
    expect(asked[0]?.url.searchParams.get("due_at")).toBe("lte.2026-12-24T10:00:00.000Z");
    expect(await queue.claim(6)).toBe(false);
  });

  it("gives a row that failed back at once, behind the others", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-24T10:00:00Z"), toFake: ["Date"] });
    answers(() => Promise.resolve(new Response(null, { status: 204 })));
    await supabasePurgeQueue(serviceSupabase()).failed({ id: 5, bucket: "media", prefix: "ana/", attempts: 2 }, "storage down");
    expect(asked).toMatchObject([{ method: "PATCH", body: { attempts: 3, last_error: "storage down", due_at: "2026-12-24T10:00:00.000Z" } }]);
  });

  it("ends a removal Storage says nothing about, and goes on with the next folder", async () => {
    const { timeout, end } = limits();
    answers((url, signal) => (url.pathname.includes("/object/list/media") ? silence(signal) : Promise.resolve(Response.json([]))));
    const failed = vi.fn<PurgeQueue["failed"]>(() => Promise.resolve());
    const done = vi.fn<PurgeQueue["done"]>(() => Promise.resolve());
    const rows: PurgeRow[] = [
      { id: 1, bucket: "media", prefix: "prepared/juna/", attempts: 0 },
      { id: 2, bucket: "briefing", prefix: "ana/order-1/", attempts: 0 },
    ];
    const run = drainStoragePurge(100, { queue: stubQueue({ due: () => Promise.resolve(rows), done, failed }) });
    await vi.waitFor(() => {
      expect(asked).toHaveLength(1);
    });
    expect(timeout).toHaveBeenCalledWith(REMOVE_MS);
    expect(REMOVE_MS).toBe(30_000);
    end(0);
    expect(await run).toEqual({ removed: 1, failed: 1 });
    expect(failed.mock.calls[0]?.[0]).toEqual(rows[0]);
    expect(done).toHaveBeenCalledWith(2);
    expect(timeout).toHaveBeenCalledTimes(2);
  });
});
