import { paymentsEnabled } from "@/lib/flags";
import { supabaseEnabled } from "@/lib/supabase/config";

/**
 * Whether money has a place in the console here: the demo keeps its sample money; real accounts only once Linkyo takes
 * payments. Always together with the role: `moneyShown && can("billing.view")`.
 */
export const moneyShown: boolean = paymentsEnabled || !supabaseEnabled;
