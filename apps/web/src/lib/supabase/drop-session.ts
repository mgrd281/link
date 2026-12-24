import { SUPABASE_URL } from "./config";

/** The name the browser's client keeps the session under: the cookie (`.0`, `.1` when long), and the channel its tabs talk on. */
const keptUnder = (): string => `sb-${new URL(SUPABASE_URL).hostname.split(".")[0] ?? ""}-auth-token`;

/**
 * Takes the session out of this browser by hand, where the library cannot: it renews a token that has run out before it
 * lets go of the session, and on a line that does not answer it waits for that. The cookies go (a sign-in left halfway with
 * them), and every tab, this one included, hears what the library would have told it. An answer that still comes brings
 * nothing back: the library keeps no renewed session once the one it came from is gone. The server learns nothing of it.
 */
export function dropSession(): void {
  const key = keptUnder();
  for (const cookie of document.cookie.split(";")) {
    const name = cookie.split("=", 1)[0]?.trim() ?? "";
    if (name.startsWith(key)) document.cookie = `${name}=; path=/; max-age=0`;
  }
  const tabs = new BroadcastChannel(key);
  tabs.postMessage({ event: "SIGNED_OUT", session: null });
  tabs.close();
}
