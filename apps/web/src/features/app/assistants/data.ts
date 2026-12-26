import { browserSupabase } from "@/lib/supabase/browser";

/**
 * Settings › KI-Assistenten's data (ADR 0126): the account's connections and waiting suggestions, read under
 * row-level security (the owner's rows only; the queries name the account too, as the export does), and the two
 * things the owner does with them, through functions: end a connection, close a suggestion.
 */

export interface Connection {
  id: string;
  /** As the assistant named itself: untrusted text, shown in <bdi>; null when it gave none. */
  clientName: string | null;
  redirectHost: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface WaitingSuggestion {
  id: string;
  clientName: string | null;
  ops: unknown;
  createdAt: string;
  updatedAt: string;
}

export async function loadConnections(accountId: string): Promise<Connection[]> {
  const { data, error } = await browserSupabase()
    .from("mcp_grants")
    .select("id, client_name, redirect_host, created_at, last_used_at")
    .eq("profile_id", accountId)
    .is("revoked_at", null)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data.map((row) => ({ id: row.id, clientName: row.client_name, redirectHost: row.redirect_host, createdAt: row.created_at, lastUsedAt: row.last_used_at }));
}

/** Whether the account has Pro now (ADR 0144): the rule the server holds every call to, asked by the account itself. */
export async function loadPro(): Promise<boolean> {
  const { data, error } = await browserSupabase().rpc("my_mcp_pro");
  if (error) throw new Error(error.message);
  return data;
}

export async function loadSuggestions(accountId: string): Promise<WaitingSuggestion[]> {
  const { data, error } = await browserSupabase()
    .from("mcp_suggestions")
    .select("id, client_name, ops, created_at, updated_at")
    .eq("profile_id", accountId)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data.map((row) => ({ id: row.id, clientName: row.client_name, ops: row.ops, createdAt: row.created_at, updatedAt: row.updated_at }));
}

export async function loadSuggestion(accountId: string, id: string): Promise<WaitingSuggestion | null> {
  const { data, error } = await browserSupabase()
    .from("mcp_suggestions")
    .select("id, client_name, ops, created_at, updated_at")
    .eq("profile_id", accountId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { id: data.id, clientName: data.client_name, ops: data.ops, createdAt: data.created_at, updatedAt: data.updated_at } : null;
}

/** Ends a connection: its tokens stop at once; a waiting suggestion stays for review. */
export async function revokeConnection(id: string): Promise<boolean> {
  const { data, error } = await browserSupabase().rpc("revoke_my_mcp_grant", { connection: id });
  return !error && data;
}

/** A suggestion applied or discarded: it is removed. */
export async function closeSuggestion(id: string): Promise<boolean> {
  const { error } = await browserSupabase().rpc("close_my_mcp_suggestion", { suggestion: id });
  return !error;
}

/** A suggestion's address in the dashboard. */
export const suggestionHref = (id: string): string => `/app/suggestions/${id}`;

/** UUIDs as the database hands them out: anything else is no suggestion. */
export const isSuggestionId = (id: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

/** A name inside a plain string (a dialog's title, a toast), isolated as <bdi> would: FSI … PDI. */
export const isolate = (text: string): string => `\u2068${text}\u2069`;
