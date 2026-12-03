import "server-only";

import type { FeedProblem } from "../types";

/**
 * A provider could not be read (ADR 0104): rate limited, down or unreadable, too slow, or our key refused. The only
 * error a FeedProvider throws. Its message is the code alone: never the request address, which holds the key, nor the
 * search term. Kept apart from provider.ts so the clients can throw it without importing the registry that imports them.
 */
export class FeedUnavailable extends Error {
  constructor(readonly code: FeedProblem) {
    super(code);
    this.name = "FeedUnavailable";
  }
}
