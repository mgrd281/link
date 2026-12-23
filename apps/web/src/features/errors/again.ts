/**
 * "Try again" on a page that failed. A file of ours that did not load (Turbopack's ChunkLoadError) stays failed for the
 * whole page load, however often the screen is drawn again: only a reload fetches it.
 */
export function again(error: unknown, retry: () => void): void {
  if (error instanceof Error && error.name === "ChunkLoadError") window.location.reload();
  else retry();
}
