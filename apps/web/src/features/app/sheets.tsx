"use client";

/*
 * The Add and Edit sheets in one file (./sheets-lazy.tsx loads it): both carry every block's form and with them the picture
 * tools, the link metadata, the block rules and their schemas, which a file for each would bring twice (ADR 0008, ADR 0137).
 */
export { AddSheet } from "./add-sheet";
export { EditSheet } from "./edit-sheet";
