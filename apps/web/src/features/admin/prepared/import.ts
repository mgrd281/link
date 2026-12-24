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
import { forgetDraft, sendUnder, sha256 } from "./device";
import { withEnding } from "./ending";
import { inTime } from "./patience";
import { look, pageOf, takePage, takeRow, wordOf } from "./store";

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

interface Along {
  pages: Pages;
  /** The files that were copied into the page's folder, and those the page still shows where they were. */
  copied: string[];
  left: string[];
}

/** The pages with their pictures below `prepared/<link>/`; null when one did not go up. */
async function takePicturesAlong(pages: Pages, link: string): Promise<Along | null> {
  const folder = `prepared/${link}`;
  // One memory for all languages: a picture that stands in three of them goes up once.
  const uploaded = new Map<string, string>();
  const deps = mediaDepsFor(folder);
  const sent = await mapPages(pages, (page) => migrateDataUrls(page, (url) => inTime(() => uploadDataUrl(url, deps)), { uploaded }));
  if (picturesOf(sent).some((src) => src.startsWith("data:"))) return null;
  const copied: string[] = [];
  const bucket = browserSupabase().storage.from("media");
  // What this member may not read, or what is gone, keeps its address: the server copies it when the page is published.
  const moved = await movePictures(
    sent,
    `${folder}/${String(new Date().getUTCFullYear())}/`,
    (path) => !path.startsWith(`${folder}/`),
    async (from, to) => {
      const { error } = await inTime(() => bucket.copy(from, to));
      const verdict = copyVerdict(error);
      if (verdict === "done") copied.push(from);
      return verdict;
    },
  );
  return { pages: moved.pages, copied, left: moved.left };
}

/**
 * The originals nobody needs any more: this member's own files that were copied, and that neither another draft, nor their
 * own page, nor a page of the team shows. The last are known by what stayed behind when they went from here (`originals`).
 */
async function removeOriginals(copied: readonly string[]): Promise<void> {
  const { data } = await browserSupabase().auth.getSession();
  const own = data.session?.user.id;
  if (!own) return;
  const account = accountStore.getSnapshot();
  if (account.status !== "signedIn") return;
  const { page, release } = account.site;
  const { drafts, originals = [] } = adminStore.all();
  const shown = [...Object.values(drafts).map((draft) => draft.pages), { de: page }, ...(release ? [{ de: release.page }] : [])].flatMap(picturesOf);
  const paths = copied.filter((path) => path.startsWith(`${own}/`) && !originals.includes(path) && !shown.some((src) => src.includes(`${STORAGE_MEDIA_PATH}${path}`)));
  if (paths.length > 0) await inTime(() => browserSupabase().storage.from("media").remove(paths));
}

interface Options {
  /** The links the code uses. */
  taken: readonly string[];
  withInvites: boolean;
  /** Who does it. */
  by: string;
}

/** What tells one page from another whatever happened to its pictures: its languages, their names and the blocks on them. */
const marks = (pages: Pages): string => JSON.stringify(Object.entries(pages).sort(([one], [other]) => one.localeCompare(other)).map(([locale, { profile, blocks }]) => [locale, profile.displayName, blocks.map(({ id }) => id)]));

/** Whether the team has this draft under the link it was sent with. Null: that could not be asked. */
async function arrived(link: string, draft: PreparedDraft, by: string): Promise<boolean | null> {
  const page = await look(link);
  if (page === "failed") return null;
  if (page?.createdBy !== by || page.username !== draft.username || marks(page.pages) !== marks(draft.pages)) return false;
  takePage(page);
  return true;
}

/** One draft to the team, under `link`: the pictures that went along, or why it did not. */
async function send(draft: PreparedDraft, link: string, { withInvites, by }: Options): Promise<Along | "slugTaken" | "limit" | "failed"> {
  const along = await takePicturesAlong(draft.pages, link);
  if (!along) return "failed";
  const invites = withInvites ? await Promise.all(draft.invites.map(sha256)) : [];
  const { username, name, theme, verified } = draft;
  const page = toJson({ slug: link, username, name, theme, pages: withIdentity(along.pages, draft), verified, invites });
  // Before it is sent, for nobody knows whether an answer comes: a page of the team shows these files from now on.
  if (along.left.length > 0) adminStore.move((db) => ({ ...db, originals: [...new Set([...(db.originals ?? []), ...along.left])] }));
  const answer = await withStepUp(
    async () => {
      try {
        return await inTime((signal) => browserSupabase().rpc("admin_prepared_create", { draft: page, origin: "import" }).abortSignal(signal));
      } catch {
        return { data: null, error: { message: "" } };
      }
    },
    ({ error }) => mfaRefusal(error),
  );
  if (answer === STEP_UP_CANCELLED) return "failed";
  if (!answer.error) {
    await takeRow(answer.data).catch(() => null);
    return along;
  }
  const word = wordOf(answer.error);
  if (word === "slugTaken" || word === "limit") return word;
  // No answer is no refusal: the page itself says whether it is there.
  return word === null && (await arrived(link, draft, by)) ? along : "failed";
}

/** One after the other, in every tab of this browser: two of them would send the same draft twice. */
const alone = <T>(run: () => Promise<T>): Promise<T> =>
  "locks" in navigator ? navigator.locks.request("linkyo:prepared-import", run) : run();

/** The draft as it lies here now; its link may be another one since (`rekey`), its time is the same. */
const here = ({ slug, updatedAt, username }: PreparedDraft): PreparedDraft | undefined => {
  const { drafts } = adminStore.all();
  return drafts[slug] ?? Object.values(drafts).find((draft) => draft.updatedAt === updatedAt && draft.username === username);
};

async function one(given: PreparedDraft, options: Options): Promise<boolean | "limit"> {
  const draft = here(given);
  // Another tab was faster: it lies with the team already.
  if (!draft) return true;
  const used = (link: string) => options.taken.includes(link) || pageOf(link) !== undefined;
  // Sent as it is now, and nobody heard whether it arrived: that is asked before anything is sent again.
  const sent = draft.sent?.at === draft.updatedAt ? draft.sent.link : null;
  const there = sent === null ? false : await arrived(sent, draft, options.by);
  if (there === null) return false;
  let copied: string[] = [];
  if (!there) {
    // The link comes first: the pictures' folder carries it.
    const link = sent !== null && !used(sent) ? sent : used(draft.slug) ? withEnding(draft.slug) : draft.slug;
    if (!sendUnder(draft, link)) return false;
    let along = await send(draft, link, options);
    if (along === "slugTaken") {
      // Somebody was faster: once more with a link of its own, from the draft as it is here, so its pictures go into that folder.
      const other = withEnding(draft.slug);
      sendUnder(here(draft) ?? draft, other);
      along = await send(draft, other, options);
    }
    if (along === "limit") return "limit";
    if (typeof along === "string") return false;
    ({ copied } = along);
  }
  // Changed in another tab meanwhile: then the draft stays beside the team's page, and nothing typed is lost.
  const left = here(draft);
  if (left?.updatedAt !== draft.updatedAt) return true;
  forgetDraft(left.slug);
  await removeOriginals(copied).catch(() => undefined);
  return true;
}

export interface Imported {
  /** How many of the drafts lie with the team now. */
  done: number;
  /** The team has as many pages as it may have. */
  full: boolean;
}

/**
 * Saves drafts of this browser for the team, one after the other. A draft leaves this browser only after the database has
 * it; whatever goes wrong before that, it stays as it is.
 */
export const importDrafts = (drafts: readonly PreparedDraft[], options: Options): Promise<Imported> =>
  alone(async () => {
    let done = 0;
    for (const draft of drafts) {
      try {
        const answer = await one(draft, options);
        if (answer === "limit") return { done, full: true };
        if (answer) done += 1;
      } catch {
        // The network went away: this draft stays here, and the next one is tried.
      }
    }
    return { done, full: false };
  });
