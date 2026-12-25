import "server-only";

import { siteUrl } from "@/lib/site-url";
import { supabaseEnabled } from "@/lib/supabase/config";

import { hostConfig, linkOrigin } from "../routing";

/**
 * Where the links in sign-in e-mails lead (`/api/auth/code`'s `emailRedirectTo`, ADR 0125 decision 5a): the request's
 * origin on Linkyo's own hosts, the same list `proxy.ts` keeps, else the site URL. Read per request from the server's
 * variables (a few address parses), so it follows the switch exactly as the proxy does.
 */
export function emailLinkOrigin(request: Request, env: Readonly<Record<string, string | undefined>> = process.env, accounts: boolean = supabaseEnabled): string {
  return linkOrigin(request.url, hostConfig(env, accounts), siteUrl().origin);
}
