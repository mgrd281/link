import "server-only";

import { parseUserAgent } from "@/features/account/device";
import { addressKey, MINUTE, rateLimit } from "@/lib/rate-limit";
import { missingInDatabase } from "@/lib/supabase/missing";
import { serviceSupabase } from "@/lib/supabase/server";

import type { VitalsReport } from "../report";

/** Reports one address may send a minute. In this server's memory is enough: the closed list of pages and the table's caps hold the rest. */
const ADDRESS_LIMIT = rateLimit({ name: "vitals", max: 30, windowMs: MINUTE });

/**
 * One loading time into `web_vitals` (web_vitals_record, service key). The address only counts towards the limit and the
 * browser string only gives the device class; neither goes to the database or the log. Never throws: the route answers
 * 204 whatever happens.
 */
export async function storeVitals(report: VitalsReport, { address, userAgent }: { address: string; userAgent: string }): Promise<void> {
  if (!ADDRESS_LIMIT.take(addressKey(address)).ok) return;
  try {
    const { error } = await serviceSupabase()
      .rpc("web_vitals_record", { report: { ...report, device: parseUserAgent(userAgent).type } })
      .abortSignal(AbortSignal.timeout(3000));
    // A database without the table (the hosted one before the migration) simply keeps nothing.
    if (error && !missingInDatabase(error)) console.error("vitals: not stored", error.code);
  } catch {
    console.error("vitals: not stored");
  }
}
