import { accountStore } from "@/features/account/store";

import type { BookingsClient } from "./types";

/**
 * Accepts this version of the contract for data processing (ADR 0110 §3, §17). The database keeps the acceptance with the
 * name and the address of the legal notice as the account has it at that moment. What was typed into the notice here waits
 * up to half a second before it is saved, so it is saved first; if that fails, nothing is accepted. A notice that is
 * completed later completes the acceptance by itself, in the database (`booking_dpa_name`).
 */
export async function acceptDpa(client: Pick<BookingsClient, "acceptDpa">, version: string): Promise<void> {
  await accountStore.flush();
  await client.acceptDpa(version);
}
