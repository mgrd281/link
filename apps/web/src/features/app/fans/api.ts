"use client";

import type { FanList } from "@/features/fans/list";
import { accessToken } from "@/lib/supabase/access-token";

/**
 * The Fans screen's two calls (ADR 0122), as the signed-in creator: the list (GET /api/fans) and deleting one entry
 * (DELETE /api/fans?id=). Real accounts only; the demo shows samples and calls nothing.
 */

const headers = async (): Promise<HeadersInit> => {
  const token = await accessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
};

export async function loadFans(): Promise<FanList> {
  const response = await fetch("/api/fans", { headers: await headers(), cache: "no-store" });
  if (!response.ok) throw new Error(`fans ${String(response.status)}`);
  return (await response.json()) as FanList;
}

export async function deleteFan(id: string): Promise<void> {
  const response = await fetch(`/api/fans?id=${encodeURIComponent(id)}`, { method: "DELETE", headers: await headers() });
  if (!response.ok) throw new Error(`delete ${String(response.status)}`);
}
