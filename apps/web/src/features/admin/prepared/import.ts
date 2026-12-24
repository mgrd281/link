"use client";

import type { Page } from "@linkyo/blocks";

import { mapSources, migrateDataUrls } from "@/features/account/media-migrate";
import { accountStore } from "@/features/account/store";
import { mediaDepsFor, uploadDataUrl } from "@/features/app/media-upload";
import { withIdentity } from "@/features/previews/identity";
import { copyVerdict, movePictures } from "@/features/previews/move-pictures";
import { browserSupabase } from "@/lib/supabase/browser";
import { STORAGE_MEDIA_PATH } from "@/features/directions/shared/remote-images";
import { toJson } from "@/lib/supabase/json";

import { mfaRefusal } from "../mfa/answers";
import { STEP_UP_CANCELLED, withStepUp } from "../mfa/step-up";
import { adminStore } from "../store";
import type { PreparedDraft } from "../types";
import { forgetDraft, sha256 } from "./device";
import { withEnding } from "./ending";
import { pageOf, takeRow, wordOf } from "./store";

type Pages = PreparedDraft["pages"];

/** Every picture address of these pages. */
function picturesOf(pages: Pages): string[] {
  const all: string[] = [];
  for (const page of Object.values(pages)) {
    mapSources(page, (src) => {
      all.push(src);
      return src;
    });
  }
  return all;
}

const mapPages = async (pages: Pages, change: (page: Page) => Promise<Page>): Promise<Pages> => {
  const next: [string, Page][] = [];
  for (const [locale, page] of Object.entries(pages)) next.push([locale, await change(page)]);
  return Object.fromEntries(next);
};

/** The pages with their pictures below `prepared/<link>/`, and the files that were copied there; null when one did not go up. */
async function takePicturesAlong(pages: Pages, link: string): Promise<{ pages: Pages; copied: string[] } | null> {
  const folder = `prepared/${link}`;
  // One memory for all languages: a picture that stands in three of them goes up once.
  const uploaded = new Map<string, string>();
  const deps = mediaDepsFor(folder);
  const sent = await mapPages(pages, (page) => migrateDataUrls(page, (url) => uploadDataUrl(url, deps), { uploaded }));
  if (picturesOf(sent).some((src) => src.startsWith("data:"))) return null;
  const copied: string[] = [];
  const bucket = browserSupabase().storage.from("media");
  // What this member may not read, or what is gone, keeps its address: the server copies it when the page is published.
  const moved = await movePictures(
    sent,
    `${folder}/${String(new Date().getUTCFullYear())}/`,
    (path) => !path.startsWith(`${folder}/`),
    async (from, to) => {
      const { error } = await bucket.copy(from, to);
      const verdict = copyVerdict(error);
      if (verdict === "done") copied.push(from);
      return verdict;
    },
  );
  return { pages: moved.pages, copied };
}

/** The originals nobody needs any more: this member's own files that were copied, and that neither another draft nor their own page shows. */
async function removeOriginals(copied: readonly string[]): Promise<void> {
  const { data } = await browserSupabase().auth.getSession();
  const own = data.session?.user.id;
  if (!own) return;
  const account = accountStore.getSnapshot();
  if (account.status !== "signedIn") return;
  const { page, release } = account.site;
  const shown = [...Object.values(adminStore.drafts()).map((draft) => draft.pages), { de: page }, ...(release ? [{ de: release.page }] : [])].flatMap(picturesOf);
  const paths = copied.filter((path) => path.startsWith(`${own}/`) && !shown.some((src) => src.includes(`${STORAGE_MEDIA_PATH}${path}`)));
  if (paths.length > 0) await browserSupabase().storage.from("media").remove(paths);
}

/** One draft to the team, under `link`; answers the database's refusal, or null. */
async function send(draft: PreparedDraft, link: string, withInvites: boolean): Promise<{ copied: string[] } | "slugTaken" | "failed"> {
  const along = await takePicturesAlong(draft.pages, link);
  if (!along) return "failed";
  const invites = withInvites ? await Promise.all(draft.invites.map(sha256)) : [];
  const { username, name, theme, verified } = draft;
  const page = toJson({ slug: link, username, name, theme, pages: withIdentity(along.pages, draft), verified, invites });
  const answer = await withStepUp(
    async () => browserSupabase().rpc("admin_prepared_create", { draft: page, origin: "import" }),
    ({ error }) => mfaRefusal(error),
  );
  if (answer === STEP_UP_CANCELLED) return "failed";
  if (answer.error) return wordOf(answer.error) === "slugTaken" ? "slugTaken" : "failed";
  await takeRow(answer.data).catch(() => null);
  return { copied: along.copied };
}

/**
 * Saves drafts of this browser for the team, one after the other, and answers how many went. A draft leaves this browser
 * only after the database has it; whatever goes wrong before that, it stays as it is. `taken`: the links the code uses.
 */
export async function importDrafts(drafts: readonly PreparedDraft[], { taken, withInvites }: { taken: readonly string[]; withInvites: boolean }): Promise<number> {
  let done = 0;
  for (const draft of drafts) {
    try {
      // The link comes first: the pictures' folder carries it.
      let link = taken.includes(draft.slug) || pageOf(draft.slug) ? withEnding(draft.slug) : draft.slug;
      let answer = await send(draft, link, withInvites);
      if (answer === "slugTaken") {
        // Somebody was faster: once more with a link of its own, from the draft as it is here, so its pictures go into that folder.
        link = withEnding(draft.slug);
        answer = await send(draft, link, withInvites);
      }
      if (typeof answer === "string") continue;
      done += 1;
      // Changed in another tab meanwhile: then the draft stays beside the team's page, and nothing typed is lost.
      if (adminStore.draft(draft.slug)?.updatedAt !== draft.updatedAt) continue;
      forgetDraft(draft.slug);
      await removeOriginals(answer.copied).catch(() => undefined);
    } catch {
      // The network went away: this draft stays here, and the next one is tried.
    }
  }
  return done;
}
