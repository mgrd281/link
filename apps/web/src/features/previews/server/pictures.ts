import "server-only";

import type { Page } from "@linkyo/blocks";

import { serviceSupabase } from "@/lib/supabase/server";

import { copyVerdict, movePictures, type Copied } from "../move-pictures";

/** A prepared page's pictures, copied by the server (H3.4): the Storage API only, never a row of its tables. */
type Pages = Partial<Record<"de" | "en" | "ar", Page>>;

/**
 * How long the pictures of one page may take, all together: well below what the console waits for a publish (two minutes,
 * features/admin/prepared/actions.ts). Those that were copied by then are there on the next try.
 */
export const COPY_MS = 30_000;

/** Storage's copy takes no signal of its own, so its client gets it. An end of the wait is an error like any other. */
export async function copyInMedia(from: string, to: string, signal: AbortSignal = AbortSignal.timeout(COPY_MS)): Promise<Copied> {
  const { error } = await serviceSupabase(signal).storage.from("media").copy(from, to);
  return copyVerdict(error);
}

/** `movePictures`, or null as soon as one picture could not be copied: the caller answers "try again". */
export async function movePicturesOnServer(pages: Pages, folder: string, from: (path: string) => boolean): Promise<Pages | null> {
  const signal = AbortSignal.timeout(COPY_MS);
  const moved = await movePictures(pages, folder, from, (path, to) => copyInMedia(path, to, signal));
  return moved.left.length > 0 ? null : moved.pages;
}
