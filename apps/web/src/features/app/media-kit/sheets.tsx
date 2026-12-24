"use client";

import { AudienceSheet } from "./audience-sheet";
import { CollabSheet, type CollabEditing } from "./collab-sheet";
import { OfferSheet, type OfferEditing } from "./offer-sheet";
import type { ReachEditing } from "./reach-list";
import { ReachSheet } from "./reach-sheet";
import { UpdateNumbersSheet } from "./update-numbers-sheet";
import { WorkSheet } from "./work-sheet";

/*
 * The kit's six sheets in one file (./sheets-lazy.tsx loads it): they share the sheet's parts, the fields and the check
 * behind them (./validate-kit.ts, with the schema's Zod), which a file for each would bring again and again (ADR 0137).
 */

/** The sheet that is open: one at a time. */
export type OpenKitSheet =
  | { sheet: "reach"; editing: ReachEditing }
  | { sheet: "update" }
  | { sheet: "audience" }
  | { sheet: "collab"; editing: CollabEditing }
  | { sheet: "work" }
  | { sheet: "offer"; editing: OfferEditing };

const sheetKey = (editing: { kind: "create" } | { kind: "edit"; id: string }): string => (editing.kind === "edit" ? editing.id : "new");

export function KitSheet({ open, onDone }: { open: OpenKitSheet; onDone: () => void }) {
  if (open.sheet === "reach") return <ReachSheet key={sheetKey(open.editing)} editing={open.editing} onDone={onDone} />;
  if (open.sheet === "update") return <UpdateNumbersSheet onDone={onDone} />;
  if (open.sheet === "audience") return <AudienceSheet onDone={onDone} />;
  if (open.sheet === "collab") return <CollabSheet key={sheetKey(open.editing)} editing={open.editing} onDone={onDone} />;
  if (open.sheet === "work") return <WorkSheet onDone={onDone} />;
  return <OfferSheet key={sheetKey(open.editing)} editing={open.editing} onDone={onDone} />;
}
