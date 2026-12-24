import { withIdentity } from "@/features/previews/identity";

import { adminStore } from "../store";
import type { PreparedDraft } from "../types";
import { withEnding } from "./ending";

/*
 * What only the console does with the drafts of this browser. `../store.ts` comes with the dashboard too (it asks whether
 * somebody is on the team), so these stay out of it.
 */

const change = (update: (draft: PreparedDraft) => PreparedDraft | null): boolean =>
  adminStore.move((db) => ({
    ...db,
    drafts: Object.fromEntries(
      Object.values(db.drafts).flatMap((draft) => {
        const next = update(draft);
        return next ? [[next.slug, next]] : [];
      }),
    ),
  }));

/**
 * The links of the team's pages: a draft made here that has one of them moves to a link of its own, because the screens
 * know a page by its link and the two would hide each other. Nothing else about it changes, and no link that somebody
 * was sent breaks: a draft of this browser never was online. A copy of a page of the code keeps the page's link. Answers
 * the new link of each that moved.
 */
export function rekey(slugs: readonly string[]): Map<string, string> {
  const { drafts } = adminStore.all();
  const moving = slugs.filter((slug) => drafts[slug] && drafts[slug].publishedInvites === undefined);
  const links = new Map(moving.map((slug) => [slug, withEnding(slug)]));
  if (links.size > 0) change((draft) => ({ ...draft, slug: links.get(draft.slug) ?? draft.slug }));
  return links;
}

/**
 * The link a draft goes to the team under is written on it before it is sent: whatever happens to the answer, the next
 * try asks for that page first, and no second one is made. False: this browser keeps nothing more.
 */
export const sendUnder = ({ slug, updatedAt }: PreparedDraft, link: string): boolean =>
  change((draft) => (draft.slug === slug ? { ...draft, sent: { link, at: updatedAt } } : draft));

/** A draft that lies with the team now: it is gone here, and the log says nothing, because nobody deleted a page. */
export const forgetDraft = (slug: string): boolean => change((draft) => (draft.slug === slug ? null : draft));

/** SHA-256 in the browser: invites leave the team area only as hashes. */
export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text.trim().toLowerCase()));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The file `scripts/prepare-page.mjs --add` publishes (same shape as the server's prepared pages). */
export async function exportPrepared(draft: PreparedDraft) {
  return {
    slug: draft.slug,
    name: draft.name,
    username: draft.username,
    theme: draft.theme,
    pages: withIdentity(draft.pages, draft),
    verified: draft.verified,
    invite: { emailSha256: await Promise.all(draft.invites.map(sha256)) },
  };
}
