import { accountStore } from "@/features/account/store";

import type { BookingsClient, BookingsState } from "./types";

/*
 * Accepting the contract for data processing (ADR 0110 §3, §17). The database keeps the acceptance with the name and
 * the address of the legal notice as the account has it at that moment. What was typed into the notice here waits up to
 * half a second before it is saved, so it is saved first; if that fails, nothing is accepted.
 */

type Accepts = Pick<BookingsClient, "acceptDpa">;

/** Accepts this version, once what is typed on this page is saved. */
export async function acceptDpa(client: Accepts, version: string): Promise<void> {
  await accountStore.flush();
  await client.acceptDpa(version);
}

/**
 * The legal notice has just been completed: an acceptance made before it had no name or address to keep and gets them
 * now, by accepting the same version once more (its time stays, and so does what it holds already). A version that is
 * not the newest is left alone, since only the newest can be accepted and nobody has read that one here.
 */
export async function nameAcceptance(client: Accepts, dpa: Pick<BookingsState["dpa"], "accepted" | "newest"> | undefined): Promise<void> {
  await accountStore.flush();
  if (dpa?.accepted && dpa.accepted === dpa.newest) await client.acceptDpa(dpa.accepted);
}
