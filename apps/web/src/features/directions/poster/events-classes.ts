import { cn } from "@linkyo/ui";

/**
 * The fold of a long date list (ADR 0096), as class lists joined where the page is rendered: the server
 * path of ./events.tsx draws them itself, and the month tabs' island (./events-island.tsx) gets them as a
 * prop and imports only their type, so the visitor's browser carries no class list of its own (ADR 0008,
 * the island diet of ADR 0094). The summary and its chevron are the "more than six projects" fold of
 * ./projects.tsx: a 44 px target in the link colour, the body colour under the pointer, the focus ring,
 * no underline; the `<summary>` keeps its own role, so the page statistics never count it as a tap.
 */
export interface EventsFoldClasses {
  /** The `<details>` below the first dates. */
  readonly details: string;
  /** Its `<summary>`: the words and the chevron. */
  readonly summary: string;
  /** The second list inside it, the rest of the dates. */
  readonly rest: string;
}

const SUMMARY = [
  "inline-flex min-h-touch-target cursor-pointer list-none items-center gap-2 rounded-xs",
  "text-small font-semibold text-creator-accent-text transition-colors duration-micro hover:text-creator-fg",
  "focus-visible:focus-ring [&::-webkit-details-marker]:hidden",
] as const;

export const eventsFoldClasses: EventsFoldClasses = {
  // 8 px under the tenth date, as the dates stand apart from each other.
  details: cn("group/more", "mt-2"),
  summary: cn(...SUMMARY),
  rest: cn("mt-2", "grid gap-2"),
};

/** The chevron after the summary's words: it turns when the fold opens, and stays still with reduced motion. */
export const eventsFoldChevron = cn("transition-transform duration-standard ease-standard group-open/more:rotate-180", "motion-reduce:transition-none");
