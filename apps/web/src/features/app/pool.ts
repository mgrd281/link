/**
 * Runs a task for every item, at most `parallel` at a time (ADR 0096). The dashboard prepares many
 * pictures with it: a 12 MP photo decodes to about 48 MB, so fifty decoded at once would end the tab
 * on a phone. The same worker-pool shape as `migrateDataUrls` (features/account/media-migrate.ts).
 */

/** What became of one item: its task's value, its task's failure, or never started (after an abort). */
export type PoolSettled<R> = { status: "fulfilled"; value: R } | { status: "rejected"; reason: unknown } | { status: "skipped" };

/**
 * Answers every item's outcome in the items' order, whatever order the tasks finish in. Items start in
 * their order, never more than `parallel` at once (at least one). A failing task is that item's
 * `"rejected"` and the others go on, so the pool itself never rejects. `onSettled` hears each task
 * that ran as it settles (in the order they finish). Once `signal` is aborted no further item starts:
 * tasks already running finish and are reported, and the items never started are `"skipped"`.
 */
export async function inPool<I, R>(
  items: readonly I[],
  parallel: number,
  task: (item: I, index: number) => Promise<R>,
  options: { onSettled?: (settled: PoolSettled<R>, index: number) => void; signal?: AbortSignal } = {},
): Promise<PoolSettled<R>[]> {
  const { onSettled, signal } = options;
  const results: PoolSettled<R>[] = items.map(() => ({ status: "skipped" }));
  let next = 0;
  const worker = async () => {
    while (next < items.length && !signal?.aborted) {
      const index = next;
      next += 1;
      let settled: PoolSettled<R>;
      try {
        settled = { status: "fulfilled", value: await task(items[index] as I, index) };
      } catch (reason) {
        settled = { status: "rejected", reason };
      }
      results[index] = settled;
      onSettled?.(settled, index);
    }
  };
  const workers = Math.min(items.length, Math.max(1, Math.floor(parallel) || 1));
  await Promise.all(Array.from({ length: workers }, worker));
  return results;
}
