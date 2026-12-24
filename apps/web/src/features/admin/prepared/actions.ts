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
import { inTime } from "./patience";
import { deletePage, editPage, look, lost, pageOf, patchPage, renew, saver, takePage, takeRow, visit, wordOf } from "./store";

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
/** Our server copies pictures before it answers. */
const SERVER_PATIENCE = 120_000;

const refusalOf = (word: unknown): Refusal => (word === "alreadyDone" ? "duplicate" : (WORDS.find((known) => known === word) ?? "failed"));

/**
 * Runs an action on the page as it is at the moment of the press: what was changed before goes out first, and `act` gets
 * the version that is stored in; what is changed after it waits until the action is through. The actions of a page run one
 * after the other. `unsaved` is the answer when something is not stored; then nothing is asked at all.
 */
async function onStored<T>(slug: string, act: (version: number) => Promise<T>, unsaved: T): Promise<T> {
  const fence = saver.fence(slug, pageOf(slug)?.server?.version ?? 0);
  try {
    const version = await fence.stored;
    return version === null ? unsaved : await act(version);
  } finally {
    fence.release(pageOf(slug)?.server?.version);
  }
}

/** Whoever signed out meanwhile gets no word, and nothing of the answer goes to whoever is here now. */
async function forWhoAsked<T>(run: () => Promise<T | StepUpCancelled>): Promise<T | StepUpCancelled> {
  const mine = visit();
  const answer = await run();
  return mine === visit() ? answer : STEP_UP_CANCELLED;
}

/** Asks the database; whatever goes wrong on the way is an answer too, and so is the question for a code. */
const ask = (run: (signal: AbortSignal) => PromiseLike<Answer>): Promise<Answer | StepUpCancelled> =>
  forWhoAsked(() =>
    withStepUp(
      async () => {
        try {
          const { data, error } = await inTime(run);
          return { data, error };
        } catch {
          return LOST;
        }
      },
      ({ error }) => mfaRefusal(error),
    ),
  );

/** No answer is no refusal: the page itself says whether it was done (`did`; null: there is none any more). Answers it when it was. */
async function happened(slug: string, did: (page: PreparedDraft | null) => boolean): Promise<{ page: PreparedDraft | null } | null> {
  const page = await look(slug);
  return page !== "failed" && did(page) ? { page } : null;
}

/** What everybody sees is read again after an action, the log with it. */
async function told(outcome: Outcome): Promise<Outcome> {
  if (outcome === STEP_UP_CANCELLED || outcome === "unsaved") return outcome;
  if (outcome === true) await refreshLive();
  else void refreshLive();
  return outcome;
}

/**
 * One function of the database on one page. `took` puts what it changed on the screen before the list is read again, and
 * `did` recognizes it on the page when the answer was lost.
 */
async function change(
  slug: string,
  run: (signal: AbortSignal) => PromiseLike<Answer>,
  did: (page: PreparedDraft) => boolean,
  took: (page: PreparedDraft, data: unknown) => PreparedDraft = (page) => page,
): Promise<Outcome> {
  const answer = await ask(run);
  if (answer === STEP_UP_CANCELLED) return answer;
  let { data } = answer;
  if (answer.error) {
    const word = wordOf(answer.error);
    if (word !== null) return refusalOf(word);
    const since = await happened(slug, (page) => page !== null && did(page));
    if (!since) return "failed";
    data = { version: since.page?.server?.version };
  }
  patchPage(slug, (page) => took(page, data));
  return true;
}

/** Somebody else changed the page: their version comes onto the screen, unless something here is not stored. That stays, and the save line says so. */
async function withNewest(slug: string, outcome: Outcome): Promise<Outcome> {
  if (outcome === "conflict") await renew(slug);
  return told(outcome);
}

interface Said {
  ok: boolean;
  page?: unknown;
  error?: unknown;
}

/**
 * Our server for what the database alone cannot do: pictures are copied, or deleted, and cached pages are dropped
 * (/api/admin/prepared). Its answers are words like the database's; `error` is null when nobody knows what became of it.
 */
async function askServer(body: { action: "publish" | "unpublish" | "delete"; slug: string; version?: number }): Promise<Said> {
  try {
    return await inTime(async (signal) => {
      const token = await accessToken();
      const response = await fetch("/api/admin/prepared", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
        signal,
      });
      const answer = ((await response.json().catch(() => null)) ?? {}) as { ok?: unknown; page?: unknown; error?: unknown };
      return response.ok && answer.ok === true ? { ok: true, page: answer.page } : { ok: false, error: answer.error === "server" ? null : (answer.error ?? null) };
    }, SERVER_PATIENCE);
  } catch {
    return { ok: false, error: null };
  }
}
/** `did` as with `change`; `took` gets the page our server answered with. */
async function throughServer(
  body: Parameters<typeof askServer>[0],
  did: (page: PreparedDraft | null) => boolean,
  took: (row: unknown) => unknown = () => undefined,
): Promise<Outcome> {
  const answer = await forWhoAsked(() => withStepUp(() => askServer(body), (said) => (said.ok ? null : refusalWord(said.error))));
  if (answer === STEP_UP_CANCELLED) return answer;
  if (answer.ok) {
    await took(answer.page);
    return true;
  }
  if (answer.error !== null) return refusalOf(answer.error);
  const since = await happened(body.slug, did);
  if (since?.page) takePage(since.page);
  return since ? true : "failed";
}

/**
 * What a member does with a prepared page. A page of the team goes to the database, a draft of this browser stays here
 * (`pageOf` decides, page by page), so the demo and a database without the migration keep what they always did.
 *
 * An action takes the page as it is when it is called: the screen hands over what its editor holds back right before
 * (`flush`), and awaits nothing in between.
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
      const answer = await ask((signal) => browserSupabase().rpc("admin_prepared_create", { draft: toJson({ slug, username, name, theme, pages, verified, invites }) }).abortSignal(signal));
      if (answer === STEP_UP_CANCELLED) return answer;
      if (answer.error) {
        const word = wordOf(answer.error);
        // Made by this member a moment ago, when only the answer was lost: that is the page they asked for.
        const same = (page: PreparedDraft | null) => page?.createdBy === actor && page.username === username && Object.entries(name).every(([locale, said]) => page.name[locale as keyof typeof name] === said);
        const since = word === null || word === "slugTaken" ? await happened(slug, same) : null;
        if (!since?.page) return told(refusalOf(word));
        takePage(since.page);
      } else if (await takeRow(answer.data).catch(() => null)) {
        // It is on the screen already; what could not be read here comes with the list.
        void refreshLive();
        return true;
      }
      await refreshLive();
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
      const outcome = await onStored<Outcome>(
        slug,
        (expected) =>
          change(
            slug,
            (signal) => browserSupabase().rpc("admin_prepared_status", { page_slug: slug, expected, next_status: next }).abortSignal(signal),
            (page) => page.status === next && page.server?.version === expected,
            (page) => ({ ...page, status: next }),
          ),
        "unsaved",
      );
      return withNewest(slug, outcome);
    },

    async verify(slug: string, verified: boolean): Promise<Outcome> {
      if (!pageOf(slug)) return inBrowser(slug, (draft) => ({ ...draft, verified }), verified ? "page.verify" : "page.unverify") || "failed";
      const outcome = await onStored<Outcome>(
        slug,
        async (expected) => {
          const done = await change(
            slug,
            (signal) => browserSupabase().rpc("admin_prepared_verify", { page_slug: slug, expected, is_verified: verified }).abortSignal(signal),
            (page) => page.verified === verified && page.server?.version === expected + 1,
            (page, data) => {
              if (!page.server) return page;
              // The badge is part of the page: it raises the version, and what is online does not have it yet.
              const version = Math.max(page.server.version, Number((data as { version?: unknown } | null)?.version) || 0);
              return { ...page, verified, server: { ...page.server, changed: page.server.changed || version !== page.server.version, version } };
            },
          );
          // It may be stored all the same: then the next save is not a colleague's fault.
          if (done === "failed") lost(slug, expected, { verified });
          return done;
        },
        "unsaved",
      );
      return withNewest(slug, outcome);
    },

    /** The address is only ever sent as a checksum. */
    async invite(slug: string, email: string): Promise<Outcome> {
      if (!pageOf(slug)) return inBrowser(slug, (draft) => ({ ...draft, invites: [...draft.invites, email] }), "invite.add") || "failed";
      const email_sha256 = await sha256(email);
      const before = pageOf(slug)?.server?.invites.map(({ id }) => id) ?? [];
      return told(
        await change(
          slug,
          (signal) => browserSupabase().rpc("admin_prepared_invite", { page_slug: slug, email_sha256 }).abortSignal(signal),
          (page) => page.server?.invites.some(({ id, by }) => by === actor && !before.includes(id)) === true,
        ),
      );
    },

    /** `invite`: the invite's id, or for a draft of this browser its address. */
    async uninvite(slug: string, invite: string): Promise<Outcome> {
      if (!pageOf(slug)) return inBrowser(slug, (draft) => ({ ...draft, invites: draft.invites.filter((item) => item !== invite) }), "invite.remove") || "failed";
      const without = (page: PreparedDraft): PreparedDraft => (page.server ? { ...page, server: { ...page.server, invites: page.server.invites.filter(({ id }) => id !== invite) } } : page);
      const outcome = await change(
        slug,
        (signal) => browserSupabase().rpc("admin_prepared_uninvite", { page_slug: slug, invite_id: invite }).abortSignal(signal),
        (page) => page.server?.invites.every(({ id }) => id !== invite) === true,
        without,
      );
      if (outcome !== "notFound") return told(outcome);
      // It is gone already, which is what was asked for.
      patchPage(slug, without);
      return told(true);
    },

    /** Puts online what was on the screen at the press, in the version it is stored in. After a conflict see `withNewest`. */
    async publish(slug: string): Promise<Outcome> {
      const outcome = await onStored<Outcome>(
        slug,
        (version) =>
          throughServer(
            { action: "publish", slug, version },
            (page) => page?.server?.version === version && page.server.online !== null && !page.server.changed,
            (row) => takeRow(row).catch(() => null),
          ),
        "unsaved",
      );
      return withNewest(slug, outcome);
    },

    async unpublish(slug: string): Promise<Outcome> {
      const offline = () => {
        patchPage(slug, (page) => (page.server ? { ...page, server: { ...page.server, online: null } } : page));
      };
      return told(await onStored<Outcome>(slug, () => throughServer({ action: "unpublish", slug }, (page) => page !== null && page.server?.online === null, offline), "unsaved"));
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
      const fence = saver.fence(slug, pageOf(slug)?.server?.version ?? 0);
      try {
        // Stored or not does not matter here, only that nothing is saved beside it.
        await fence.stored;
        const outcome = await throughServer({ action: "delete", slug }, (page) => page === null);
        if (outcome === STEP_UP_CANCELLED) return outcome;
        // Somebody else was faster: it is gone, which is what was asked for.
        if (outcome !== true && outcome !== "notFound") return await told(outcome);
        leave();
        deletePage(slug);
      } finally {
        fence.release(pageOf(slug)?.server?.version);
      }
      return told(true);
    },
  };
}

export function usePageActions(): ReturnType<typeof pageActions> {
  const { me } = useAdmin();
  return useMemo(() => pageActions(me.email), [me.email]);
}
