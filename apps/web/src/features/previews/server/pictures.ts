import "server-only";

import type { Page } from "@linkyo/blocks";

import { serviceSupabase } from "@/lib/supabase/server";

import { copyVerdict, movePictures, type Copied } from "../move-pictures";

/** A prepared page's pictures, copied by the server (H3.4): the Storage API only, never a row of its tables. */
type Pages = Partial<Record<"de" | "en" | "ar", Page>>;

export async function copyInMedia(from: string, to: string): Promise<Copied> {
  const { error } = await serviceSupabase().storage.from("media").copy(from, to);
  return copyVerdict(error);
}

/** `movePictures`, or null as soon as one picture could not be copied: the caller answers "try again". */
export async function movePicturesOnServer(pages: Pages, folder: string, from: (path: string) => boolean): Promise<Pages | null> {
  const moved = await movePictures(pages, folder, from, copyInMedia);
  return moved.left.length > 0 ? null : moved.pages;
}
