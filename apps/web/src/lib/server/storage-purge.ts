import { missingInDatabase } from "../supabase/missing";
import { serviceSupabase, type Db } from "../supabase/server";

/**
 * Deleting files. Linkyo removes Storage objects only through the Storage API (never with SQL on
 * `storage.objects`, which would leave the files behind): right away when an account is deleted,
 * and from the `storage_purge` queue for everything the database schedules (briefing photos after
 * their retention period, a deletion that failed). Server only; uses the service client.
 */

export type PurgeBucket = "media" | "briefing" | "deliverables";

/** What we need of the Storage API (Supabase's client in production, a stub in tests). */
export interface StorageApi {
  list(bucket: PurgeBucket, folder: string, page: { limit: number; offset: number }): Promise<{ name: string; folder: boolean }[]>;
  remove(bucket: PurgeBucket, paths: string[]): Promise<void>;
}

export const PAGE = 100;

/**
 * How long one folder may take, as long as the copies of a page's pictures (features/previews/server/pictures.ts). A Storage
 * that says nothing holds up neither the person who deleted something nor the folders behind it: what is not gone by then is
 * tried again by the next run of the queue.
 */
export const REMOVE_MS = 30_000;

export function supabaseStorage(db: Db): StorageApi {
  return {
    async list(bucket, folder, { limit, offset }) {
      const { data, error } = await db.storage.from(bucket).list(folder, { limit, offset, sortBy: { column: "name", order: "asc" } });
      if (error) throw new Error(`list ${bucket}/${folder}: ${error.message}`);
      // Sub-folders come back without an id (they are prefixes, not objects).
      return data.map((entry) => ({ name: entry.name, folder: entry.id === null }));
    },
    async remove(bucket, paths) {
      const { error } = await db.storage.from(bucket).remove(paths);
      if (error) throw new Error(`remove from ${bucket}: ${error.message}`);
    },
  };
}

/** Every object under a folder, its sub-folders included, read page by page. */
async function objectsUnder(storage: StorageApi, bucket: PurgeBucket, folder: string): Promise<string[]> {
  const found: string[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const entries = await storage.list(bucket, folder, { limit: PAGE, offset });
    for (const entry of entries) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.folder) found.push(...(await objectsUnder(storage, bucket, path)));
      else found.push(path);
    }
    if (entries.length < PAGE) return found;
  }
}

/** Supabase's Storage, with a limit of its own for each removal. */
const withinLimit = (): StorageApi => supabaseStorage(serviceSupabase(AbortSignal.timeout(REMOVE_MS)));

/**
 * Removes a folder (`<uid>/`, `<uid>/<order>/`: a path ending in "/") with everything in it, or a
 * single object. Lists everything first, then removes in batches, so paging never skips a file.
 * Answers how many objects went.
 */
export async function removePrefix(bucket: PurgeBucket, prefix: string, storage: StorageApi = withinLimit()): Promise<number> {
  const clean = prefix.replace(/^\/+/, "");
  if (!clean || clean.includes("..")) throw new Error(`refusing to remove "${prefix}" from ${bucket}`);
  const paths = clean.endsWith("/") ? await objectsUnder(storage, bucket, clean.replace(/\/+$/, "")) : [clean];
  for (let start = 0; start < paths.length; start += PAGE) await storage.remove(bucket, paths.slice(start, start + PAGE));
  return paths.length;
}

export interface PurgeRow {
  id: number;
  bucket: PurgeBucket;
  prefix: string;
  attempts: number;
}

/** The `storage_purge` queue (service client only: no policy lets anyone else read or write it). */
export interface PurgeQueue {
  due(limit: number): Promise<PurgeRow[]>;
  /** Takes a due row for this run; false when another run has it, or was through with it already. */
  claim(id: number): Promise<boolean>;
  done(id: number): Promise<void>;
  failed(row: PurgeRow, error: string): Promise<void>;
  add(bucket: PurgeBucket, prefix: string, error?: string): Promise<void>;
  /** The files of this folder are gone: whatever waits for exactly that is through. */
  gone(bucket: PurgeBucket, prefix: string): Promise<void>;
}

/** How long a run keeps a row it took: longer than any run may last. Should the run be stopped, the row is due again then. */
const CLAIM_MS = 15 * 60_000;

const BUCKETS: readonly PurgeBucket[] = ["media", "briefing", "deliverables"];
const isBucket = (value: string): value is PurgeBucket => (BUCKETS as readonly string[]).includes(value);

export function supabasePurgeQueue(db: Db): PurgeQueue {
  return {
    async due(limit) {
      const { data, error } = await db
        .from("storage_purge")
        .select("id, bucket, prefix, attempts")
        .lte("due_at", new Date().toISOString())
        .order("due_at", { ascending: true })
        .order("id", { ascending: true })
        .limit(limit);
      if (error) throw new Error(`storage_purge: ${error.message}`);
      return data.flatMap((row) => (isBucket(row.bucket) ? [{ id: row.id, bucket: row.bucket, prefix: row.prefix, attempts: row.attempts }] : []));
    },
    async claim(id) {
      const now = Date.now();
      const { data, error } = await db
        .from("storage_purge")
        .update({ due_at: new Date(now + CLAIM_MS).toISOString() })
        .eq("id", id)
        .lte("due_at", new Date(now).toISOString())
        .select("id");
      if (error) throw new Error(`storage_purge: ${error.message}`);
      return data.length > 0;
    },
    async done(id) {
      const { error } = await db.from("storage_purge").delete().eq("id", id);
      if (error) throw new Error(`storage_purge: ${error.message}`);
    },
    async failed(row, message) {
      const { error } = await db
        .from("storage_purge")
        .update({ attempts: row.attempts + 1, last_error: message.slice(0, 500), due_at: new Date().toISOString() })
        .eq("id", row.id);
      if (error) throw new Error(`storage_purge: ${error.message}`);
    },
    async add(bucket, prefix, message) {
      const { error } = await db.from("storage_purge").insert({ bucket, prefix, ...(message ? { last_error: message.slice(0, 500) } : {}) });
      if (error) throw new Error(`storage_purge: ${error.message}`);
    },
    async gone(bucket, prefix) {
      const { error } = await db.from("storage_purge").delete().eq("bucket", bucket).eq("prefix", prefix);
      if (error) throw new Error(`storage_purge: ${error.message}`);
    },
  };
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

interface PurgeDeps {
  queue?: PurgeQueue | undefined;
  storage?: StorageApi | undefined;
}

const queueOf = ({ queue }: PurgeDeps): PurgeQueue => queue ?? supabasePurgeQueue(serviceSupabase());

/**
 * Works through the due rows of `storage_purge`: each folder or object is removed and its row
 * deleted; a row that fails stays, with one more attempt and the error, for the next run. A row is
 * taken right before its files go: two runs may overlap, and a folder that another run emptied since
 * this one read its list can belong to a page again.
 */
export async function drainStoragePurge(limit = 100, deps: PurgeDeps = {}): Promise<{ removed: number; failed: number }> {
  const rows = queueOf(deps);
  let removed = 0;
  let failed = 0;
  for (const row of await rows.due(limit)) {
    if (!(await rows.claim(row.id))) continue;
    try {
      await removePrefix(row.bucket, row.prefix, deps.storage);
      await rows.done(row.id);
      removed += 1;
    } catch (error) {
      await rows.failed(row, errorText(error));
      failed += 1;
    }
  }
  return { removed, failed };
}

/**
 * Removes at once what the database has queued for later in the same step (`admin_prepared_delete`): as long as the row
 * stands there nobody makes a page under that link, and should this request end half way, the queue does the rest. False
 * when it is left to the queue.
 */
export async function removeQueued(bucket: PurgeBucket, prefix: string, deps: PurgeDeps = {}): Promise<boolean> {
  try {
    await removePrefix(bucket, prefix, deps.storage);
    await queueOf(deps).gone(bucket, prefix);
    return true;
  } catch (error) {
    console.error("storage_purge: left to the queue", errorText(error));
    return false;
  }
}

/**
 * Folders of prepared pages without a page, for over a day: an import that stopped half way, a picture that went up while
 * its page was being deleted (H3.4). The database puts them into the queue, at most `most` of them. Answers how many; none on a
 * database without the prepared pages; null when it could not look.
 */
export async function queuePreparedOrphans(most: number, db: Pick<Db, "rpc"> = serviceSupabase()): Promise<number | null> {
  try {
    const { data, error } = await db.rpc("queue_prepared_orphans", { most });
    if (!error) return data;
    if (missingInDatabase(error)) return 0;
    console.error("queue_prepared_orphans", error.message);
  } catch (error) {
    console.error("queue_prepared_orphans", errorText(error));
  }
  return null;
}

/**
 * Everything an account kept in Storage: its page pictures, order photos and delivered story
 * pictures. Removed right away when the account is deleted; whatever fails waits in the queue.
 */
export async function removeAccountFiles(profileId: string, deps: PurgeDeps = {}): Promise<{ removed: number; queued: number }> {
  const rows = queueOf(deps);
  let removed = 0;
  let queued = 0;
  for (const bucket of BUCKETS) {
    const prefix = `${profileId}/`;
    try {
      removed += await removePrefix(bucket, prefix, deps.storage);
    } catch (error) {
      await rows.add(bucket, prefix, errorText(error));
      queued += 1;
    }
  }
  return { removed, queued };
}
