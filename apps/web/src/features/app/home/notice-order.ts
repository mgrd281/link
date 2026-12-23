/** What Home may have to say before the next step, each a card of its own (home-notices.tsx). */
export type HomeNotice = "proposal" | "request" | "prepared" | "changes";

/** The one notice above Home's next step; null: none. The two offers (publishing, install) wait until there is none. */
export function homeNotice(has: Readonly<Record<HomeNotice, boolean>>): HomeNotice | null {
  return (["proposal", "request", "prepared", "changes"] as const).find((kind) => has[kind]) ?? null;
}
