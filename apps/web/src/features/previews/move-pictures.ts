import type { Page } from "@linkyo/blocks";

import { mapSources } from "@/features/account/media-migrate";
import { inPool } from "@/features/app/pool";
import { isStorageImage, STORAGE_MEDIA_PATH } from "@/features/directions/shared/remote-images";

/**
 * A prepared page's pictures belong to the page (H3.4): they are copied into its folder, or out of it into the folder of
 * the creator who takes it over. Pure: the copying is passed in, so the browser and the server use the same function.
 */
type Pages = Partial<Record<"de" | "en" | "ar", Page>>;

export type Copied = "done" | "gone" | "failed";

/**
 * What Storage's error says: the file is there already ("done"), it is not there any more ("gone"), or nobody knows.
 * Both fields are asked: Storage answers HTTP 400 with the real code in `statusCode`. Everything unknown is "failed", so
 * a picture that was only refused for a moment is never given up.
 */
export function copyVerdict(error: { status?: number | undefined; statusCode?: string | undefined } | null): Copied {
  if (!error) return "done";
  if (error.status === 409 || error.statusCode === "409") return "done";
  if (error.status === 404 || error.statusCode === "404") return "gone";
  return "failed";
}

/** The object's path in the bucket: what follows the folder of public files, without a query. Null: leave it alone. */
function objectPath(src: string): string | null {
  if (!isStorageImage(src)) return null;
  const path = src.slice(src.indexOf(STORAGE_MEDIA_PATH) + STORAGE_MEDIA_PATH.length).split(/[?#]/)[0] ?? "";
  const parts = path.split("/");
  return path && parts.every((part) => part !== "" && part !== "." && part !== "..") ? path : null;
}

/**
 * The pages with every picture `from` accepts copied into `folder` (ending in "/") and its address rewritten. `left`: the
 * paths that could not be copied; their addresses stay.
 */
export async function movePictures(
  pages: Pages,
  folder: string,
  from: (path: string) => boolean,
  copy: (from: string, to: string) => Promise<Copied>,
): Promise<{ pages: Pages; left: string[] }> {
  const wanted = new Set<string>();
  for (const page of Object.values(pages)) {
    mapSources(page, (src) => {
      const path = objectPath(src);
      if (path !== null && from(path) && !path.startsWith(folder)) wanted.add(path);
      return src;
    });
  }
  const paths = [...wanted];
  const target = (path: string) => folder + (path.split("/").at(-1) ?? "");
  const settled = await inPool(paths, 6, (path) => copy(path, target(path)));
  const verdicts = new Map(paths.map((path, index) => {
    const result = settled[index];
    return [path, result?.status === "fulfilled" ? result.value : "failed"] as const;
  }));
  const moved = Object.fromEntries(
    Object.entries(pages).map(([locale, page]) => [
      locale,
      mapSources(page, (src) => {
        const path = objectPath(src);
        if (path === null || verdicts.get(path) !== "done") return src;
        return `${src.slice(0, src.indexOf(STORAGE_MEDIA_PATH) + STORAGE_MEDIA_PATH.length)}${target(path)}`;
      }),
    ]),
  );
  return { pages: moved, left: paths.filter((path) => verdicts.get(path) === "failed") };
}
