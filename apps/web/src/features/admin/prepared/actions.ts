"use client";

import { useMemo } from "react";

import { accessToken } from "@/lib/supabase/access-token";
import { browserSupabase } from "@/lib/supabase/browser";
import { toJson } from "@/lib/supabase/json";

import { refreshLive } from "../live";
import { mfaRefusal } from "../mfa/answers";
import { refusalWord } from "../mfa/route-refusal";
import { STEP_UP_CANCELLED, withStepUp, type StepUpCancelled } from "../mfa/step-up";
import { useAdmin } from "../session";
import { adminStore } from "../store";
import type { ActivityEvent, PreparedDraft } from "../types";
import { sha256 } from "./device";
import { deletePage, editPage, pageOf, patchPage, readWhole, saver, takeRow, wordOf } from "./store";

/**
 * Why something did not happen. `unsaved`: the page's last change is not stored, and the save line says so already;
 * every word a screen has no sentence for counts as "failed".
 */
const WORDS = ["conflict", "notReady", "usernameTaken", "pictures", "builtIn", "notFound", "slugTaken", "duplicate", "limit", "unsaved"] as const;
export type Refusal = (typeof WORDS)[number] | "failed";
/** The action worked, the member closed the code dialog (say nothing more), or a word. Test for `=== true`. */
export type Outcome = true | StepUpCancelled | Refusal;

type Draft = Omit<PreparedDraft, "updatedAt" | "createdBy" | "server">;
type DbError = { message?: string | undefined; code?: string | undefined } | null;
interface Answer {
  data?: unknown;
  error: DbError;
}

/** No answer at all, or one nobody understands. */
const LOST: Answer = { error: {} };

const refusalOf = (word: unknown): Refusal => (word === "alreadyDone" ? "duplicate" : (WORDS.find((known) => known === word) ?? "failed"));

/** One action of a page after the other, so none of them starts from what another is just changing. */
const turns = new Map<string, Promise<unknown>>();

/**
 * Runs an action on a page that is stored: what waits goes out first, and while the action is on its way nothing is
 * saved beside it. `unsaved` is the answer when something is not stored; then nothing is asked at all.
 */
function onStored<T>(slug: string, act: () => Promise<T>, unsaved: T): Promise<T> {
  const mine = (turns.get(slug) ?? Promise.resolve()).then(async () => {
    if (!(await saver.settled(slug))) return unsaved;
    saver.hold(slug);
    try {
      return await act();
    } finally {
      saver.release(slug, pageOf(slug)?.server?.version);
    }
  });
  const over = mine.then(
    () => undefined,
    () => undefined,
  );
  turns.set(slug, over);
  void over.then(() => {
    if (turns.get(slug) === over) turns.delete(slug);
  });
  return mine;
}

/** Asks the database; whatever goes wrong on the way is an answer too, and so is the question for a code. */
const ask = (run: () => PromiseLike<Answer>): Promise<Answer | StepUpCancelled> =>
  withStepUp(
    async () => {
      try {
        const { data, error } = await run();
        return { data, error };
      } catch {
        return LOST;
      }
    },
    ({ error }) => mfaRefusal(error),
  );

/** What everybody sees is read again after an action, the log with it. What did not work may have worked all the same. */
async function told(outcome: Outcome): Promise<Outcome> {
  if (outcome === STEP_UP_CANCELLED || outcome === "unsaved") return outcome;
  if (outcome === true) await refreshLive();
  else void refreshLive();
  return outcome;
}

/** One function of the database on one page. `took` puts what it changed on the screen before the list is read again. */
async function change(slug: string, run: () => PromiseLike<Answer>, took: (page: PreparedDraft, data: unknown) => PreparedDraft = (page) => page): Promise<Outcome> {
  const answer = await ask(run);
  if (answer === STEP_UP_CANCELLED) return answer;
  if (answer.error) return refusalOf(wordOf(answer.error));
  patchPage(slug, (page) => took(page, answer.data));
  return true;
}

/**
 * Our server for what the database alone cannot do: pictures are copied, or deleted, and cached pages are dropped
 * (/api/admin/prepared). Its answers are words like the database's.
 */
async function askServer(body: { action: "publish" | "unpublish" | "delete"; slug: string; version?: number }): Promise<{ ok: true; page: unknown } | { ok: false; error: unknown }> {
  try {
    const token = await accessToken();
    const response = await fetch("/api/admin/prepared", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    const answer = ((await response.json().catch(() => null)) ?? {}) as { ok?: unknown; page?: unknown; error?: unknown };
    return response.ok && answer.ok === true ? { ok: true, page: answer.page } : { ok: false, error: answer.error };
  } catch {
    return { ok: false, error: null };
  }
}
const throughServer = (body: Parameters<typeof askServer>[0]) => withStepUp(() => askServer(body), (answer) => (answer.ok ? null : refusalWord(answer.error)));

/**
 * What a member does with a prepared page. A page of the team goes to the database, a draft of this browser stays here
 * (`pageOf` decides, page by page), so the demo and a database without the migration keep what they always did.
 */
export function pageActions(actor: string) {
  const inBrowser = (slug: string, update: (draft: PreparedDraft) => PreparedDraft, action: ActivityEvent["action"]) => adminStore.updateDraft(actor, slug, update, action);

  return {
    /** A new page, for the team or (`team` false) in this browser. */
    async create(draft: Draft, team: boolean): Promise<Outcome> {
      if (!team) {
        adminStore.createDraft(actor, draft);
        return true;
      }
      const invites = await Promise.all(draft.invites.map(sha256));
      const { slug, username, name, theme, pages, verified } = draft;
      const answer = await ask(() => browserSupabase().rpc("admin_prepared_create", { draft: toJson({ slug, username, name, theme, pages, verified, invites }) }));
      if (answer === STEP_UP_CANCELLED) return answer;
      if (answer.error) return told(refusalOf(wordOf(answer.error)));
      const page = await takeRow(answer.data).catch(() => null);
      // It is on the screen already; what could not be read here comes with the list.
      const again = refreshLive();
      if (!page) await again;
      return true;
    },

    /** Seen at once; a page of the team is stored a moment later, and its save line says how that went. False: this browser is full. */
    edit(slug: string, update: (draft: PreparedDraft) => PreparedDraft, action: "page.edit" | "page.language" = "page.edit"): boolean {
      if (!pageOf(slug)) return inBrowser(slug, update, action);
      editPage(slug, update);
      return true;
    },

    async status(slug: string, next: PreparedDraft["status"]): Promise<Outcome> {
      if (!pageOf(slug)) return inBrowser(slug, (draft) => ({ ...draft, status: next }), next === "ready" ? "page.ready" : "page.draft") || "failed";
      const run = () => browserSupabase().rpc("admin_prepared_status", { page_slug: slug, expected: pageOf(slug)?.server?.version ?? 0, next_status: next });
      return told(await onStored<Outcome>(slug, () => change(slug, run, (page) => ({ ...page, status: next })), "unsaved"));
    },

    async verify(slug: string, verified: boolean): Promise<Outcome> {
      if (!pageOf(slug)) return inBrowser(slug, (draft) => ({ ...draft, verified }), verified ? "page.verify" : "page.unverify") || "failed";
      const run = () => browserSupabase().rpc("admin_prepared_verify", { page_slug: slug, expected: pageOf(slug)?.server?.version ?? 0, is_verified: verified });
      const took = (page: PreparedDraft, data: unknown): PreparedDraft => {
        if (!page.server) return page;
        const { version } = (data ?? {}) as { version?: unknown };
        // One more than ours is the badge itself. More than that is a colleague's change this browser has not seen: the
        // version stays ours, so the next save is refused instead of going over it, and the list brings the new one.
        const own = typeof version === "number" && version <= page.server.version + 1;
        return { ...page, verified, server: { ...page.server, changed: page.server.changed || version !== page.server.version, version: own ? version : page.server.version } };
      };
      return told(await onStored<Outcome>(slug, () => change(slug, run, took), "unsaved"));
    },

    /** The address is only ever sent as a checksum. */
    async invite(slug: string, email: string): Promise<Outcome> {
      if (!pageOf(slug)) return inBrowser(slug, (draft) => ({ ...draft, invites: [...draft.invites, email] }), "invite.add") || "failed";
      const email_sha256 = await sha256(email);
      return told(await change(slug, () => browserSupabase().rpc("admin_prepared_invite", { page_slug: slug, email_sha256 })));
    },

    /** `invite`: the invite's id, or for a draft of this browser its address. */
    async uninvite(slug: string, invite: string): Promise<Outcome> {
      if (!pageOf(slug)) return inBrowser(slug, (draft) => ({ ...draft, invites: draft.invites.filter((item) => item !== invite) }), "invite.remove") || "failed";
      return told(
        await change(
          slug,
          () => browserSupabase().rpc("admin_prepared_uninvite", { page_slug: slug, invite_id: invite }),
          (page) => (page.server ? { ...page, server: { ...page.server, invites: page.server.invites.filter(({ id }) => id !== invite) } } : page),
        ),
      );
    },

    /** Puts online what is stored, in the version this browser knows. After a conflict the newest version is on the screen. */
    async publish(slug: string): Promise<Outcome> {
      const outcome = await onStored<Outcome>(
        slug,
        async () => {
          const version = pageOf(slug)?.server?.version;
          if (version === undefined) return "notFound";
          const answer = await throughServer({ action: "publish", slug, version });
          if (answer === STEP_UP_CANCELLED) return answer;
          if (!answer.ok) return refusalOf(answer.error);
          await takeRow(answer.page).catch(() => null);
          return true;
        },
        "unsaved",
      );
      if (outcome === "conflict") await readWhole(slug);
      return told(outcome);
    },

    async unpublish(slug: string): Promise<Outcome> {
      return told(
        await onStored<Outcome>(
          slug,
          async () => {
            const answer = await throughServer({ action: "unpublish", slug });
            if (answer === STEP_UP_CANCELLED) return answer;
            if (!answer.ok) return refusalOf(answer.error);
            patchPage(slug, (page) => (page.server ? { ...page, server: { ...page.server, online: null } } : page));
            return true;
          },
          "unsaved",
        ),
      );
    },

    /**
     * Deletes the page for everybody, or the draft of this browser. `leave` opens the list as soon as it is gone. Until
     * then nothing of it is given up: whoever closes the code dialog still has what was not stored.
     */
    async remove(slug: string, leave: () => void): Promise<Outcome> {
      if (!pageOf(slug)) {
        leave();
        adminStore.deleteDraft(actor, slug);
        return true;
      }
      saver.hold(slug);
      try {
        const answer = await throughServer({ action: "delete", slug });
        if (answer === STEP_UP_CANCELLED) return answer;
        // Somebody else was faster: it is gone, which is what was asked for.
        if (!answer.ok && refusalOf(answer.error) !== "notFound") return await told(refusalOf(answer.error));
        leave();
        deletePage(slug);
      } finally {
        saver.release(slug);
      }
      return told(true);
    },
  };
}

export function usePageActions(): ReturnType<typeof pageActions> {
  const { me } = useAdmin();
  return useMemo(() => pageActions(me.email), [me.email]);
}
