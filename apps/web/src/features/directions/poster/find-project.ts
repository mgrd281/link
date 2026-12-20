import { isBlockActive, type BlockOf, type Page } from "@linkyo/blocks";

type Project = BlockOf<"project">;

export type ProjectLookup = { kind: "found"; project: Project } | { kind: "moved"; slug: string } | null;

/**
 * Which project an address part names on a page: an active project with that slug (the first in
 * page order when a slug is stored twice), else the active project that used it before (`was`, the
 * route redirects there), else none. Hidden and scheduled-out projects answer none: their address
 * says "not found" like any unknown one. The one helper behind every old project address: the
 * project routes and the booking flow's `/termin` and `/termine` (ADR 0110 §1) read it alike.
 */
export function findProject(page: Page, slug: string, now: Date = new Date()): ProjectLookup {
  const projects = page.blocks.filter((block): block is Project => block.type === "project" && isBlockActive(block, now));
  const found = projects.find((project) => project.slug === slug);
  if (found) return { kind: "found", project: found };
  const moved = projects.find((project) => project.was?.includes(slug));
  return moved ? { kind: "moved", slug: moved.slug } : null;
}
