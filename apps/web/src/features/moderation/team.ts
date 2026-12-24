"use client";

import { useEffect, useMemo, useState } from "react";

import { inTime, refreshLive } from "@/features/admin/live";
import { mfaRefusal } from "@/features/admin/mfa/answers";
import { routeRefusal } from "@/features/admin/mfa/route-refusal";
import { backToGate, STEP_UP_CANCELLED, type StepUpCancelled } from "@/features/admin/mfa/step-up";
import { atOnce, changed, useRevision } from "@/features/admin/revision";
import { adminStore } from "@/features/admin/store";
import type { ActivityEvent } from "@/features/admin/types";
import { accessToken } from "@/lib/supabase/access-token";
import { browserSupabase } from "@/lib/supabase/browser";
import { supabaseEnabled } from "@/lib/supabase/config";
import { fromJson } from "@/lib/supabase/json";

import type { DecideAnswer, DecideError, Decision, Ground, InForce, ModerationTarget, Report, YearCounts } from "./types";

/*
 * The team console's side of notice and action.
 * - Real accounts: team-only database functions read the queue (`admin_reports`, each checks
 *   `reports.manage`); decisions go through our server (`/api/admin/moderation`), which decides as the
 *   member, drops the cached page and sends the e-mails. A database without the functions reads as
 *   `unavailable`: the screen and the badge say so or stay hidden, never a 0.
 * - Demo: made-up reports (sample.ts) in this browser's memory; decisions change them and the demo
 *   activity log, and nothing is sent. Loaded when somebody asks for a report: the shell counts the
 *   queue on every page of the console, and with real accounts nobody ever needs them.
 */

export type LoadStatus = "loading" | "ready" | "error" | "unavailable";

const missingFunction = (error: { code?: string | undefined; message?: string | undefined }) =>
  error.code === "PGRST202" || error.code === "42883" || /could not find the function/i.test(error.message ?? "");

// ── Demo ────────────────────────────────────────────────────────────────────────────────────────
interface DemoState {
  reports: Report[];
  targets: Map<string, ModerationTarget>;
}
let demo: Promise<DemoState> | null = null;
async function loadDemo(): Promise<DemoState> {
  const { SAMPLES } = await import("./sample");
  const now = Date.now();
  return {
    reports: SAMPLES.map((sample) => sample.report(now)),
    targets: new Map(SAMPLES.flatMap((sample) => (sample.target ? [[sample.target.id, structuredClone(sample.target)] as const] : []))),
  };
}
/** One state for every reader; a load that failed is tried again by the next one. */
const demoState = (): Promise<DemoState> =>
  (demo ??= loadDemo().catch((error: unknown) => {
    demo = null;
    throw error;
  }));

// ── Reading ─────────────────────────────────────────────────────────────────────────────────────
interface Loaded<T> {
  status: LoadStatus;
  data: T | null;
}

/**
 * Loads on mount, with every reload of the console (revision.ts: also after each decision) and on `reload()`: a failure
 * then gives way to "loading" at once, so that the press is seen.
 */
function useLoad<T>(load: (() => Promise<{ status: LoadStatus; data: T | null }>) | null, key: string): { status: LoadStatus; data: T | null; reload: () => void } {
  const shared = useRevision();
  const [own, setOwn] = useState(0);
  const [state, setState] = useState<{ key: string; status: LoadStatus; data: T | null }>({ key, status: "loading", data: null });
  useEffect(() => {
    if (!load) return;
    let live = true;
    load().then(
      (answer) => {
        if (live) setState({ key, ...answer });
      },
      () => {
        if (live) setState((current) => ({ key, status: "error", data: current.key === key ? current.data : null }));
      },
    );
    return () => {
      live = false;
    };
    // `shared` and `own` are the reasons to load again.
  }, [load, key, shared, own]);
  const current = state.key === key ? state : { status: "loading" as const, data: null };
  const reload = () => {
    setState((before) => (before.status === "error" ? { ...before, status: "loading" } : before));
    setOwn((count) => count + 1);
  };
  return { status: load ? current.status : "unavailable", data: current.data, reload };
}

/** A team function's answer: ready with its JSON, `unavailable` on a database without it, or a thrown error. */
async function rpc(call: PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>): Promise<{ status: LoadStatus; data: unknown }> {
  const { data, error } = await inTime(call);
  if (error) {
    if (missingFunction(error)) return { status: "unavailable", data: null };
    if (mfaRefusal(error) === "mfaRequired") await backToGate();
    throw new Error(error.message);
  }
  return { status: "ready", data: fromJson(data as never) };
}

/** One read brings this many reports at most: of the open ones the oldest, of the decided ones the newest (`admin_reports`). */
export const REPORTS_READ = 200;
const liveReports = (state: "open" | "decided") => atOnce(async () => (await rpc(browserSupabase().rpc("admin_reports", { state, max_rows: REPORTS_READ }))) as Loaded<Report[]>);
/** What real accounts read; each throws when it could not be read. Exported for their test. */
export const liveReads = {
  open: liveReports("open"),
  decided: liveReports("decided"),
  /** One account's blocks and restrictions. */
  target: async (customer: string) => (await rpc(browserSupabase().rpc("admin_moderation_target", { customer }))) as Loaded<ModerationTarget>,
  /** This year's figures. */
  counts: async () => (await rpc(browserSupabase().rpc("admin_moderation_counts", {}))) as Loaded<YearCounts>,
} as const;
const demoReports = (state: "open" | "decided") => async () => ({ status: "ready" as const, data: (await demoState()).reports.filter((report) => report.state === state) });
const DEMO = { open: demoReports("open"), decided: demoReports("decided") } as const;

/** The queue (`open`, oldest first) or the decided reports (newest first). `enabled` false asks nothing. */
export function useReports(state: "open" | "decided", enabled = true): { status: LoadStatus; reports: Report[]; reload: () => void } {
  const source = supabaseEnabled ? liveReads : DEMO;
  const { status, data, reload } = useLoad(enabled ? source[state] : null, state);
  return { status, reports: data ?? [], reload };
}

/** One account's blocks and restrictions in force (null id: nothing to load). */
export function useModerationTarget(customerId: string | null): { status: LoadStatus; target: ModerationTarget | null; reload: () => void } {
  const load = useMemo(() => {
    if (!customerId) return null;
    if (supabaseEnabled) return () => liveReads.target(customerId);
    return async () => ({ status: "ready" as const, data: (await demoState()).targets.get(customerId) ?? null });
  }, [customerId]);
  const { status, data, reload } = useLoad(load, customerId ?? "");
  return { status, target: data, reload };
}

async function demoCounts(): Promise<{ status: LoadStatus; data: YearCounts }> {
  const { reports } = await demoState();
  const byAction: YearCounts["byAction"] = {};
  const byCategory: YearCounts["byCategory"] = {};
  for (const report of reports) byCategory[report.category] = (byCategory[report.category] ?? 0) + 1;
  for (const report of reports) if (report.decision) byAction[report.decision.action] = (byAction[report.decision.action] ?? 0) + 1;
  const decided = reports.filter((report) => report.decidedAt);
  const hours = decided.map((report) => (Date.parse(report.decidedAt ?? "") - Date.parse(report.receivedAt)) / 3_600_000).sort((a, b) => a - b);
  const middle = hours.length ? (hours.length % 2 ? (hours[(hours.length - 1) / 2] ?? 0) : ((hours[hours.length / 2 - 1] ?? 0) + (hours[hours.length / 2] ?? 0)) / 2) : null;
  return {
    status: "ready",
    data: {
      year: new Date().getFullYear(),
      received: reports.length,
      byCategory,
      byAction,
      byGround: {},
      fromReports: decided.length,
      lifted: 0,
      medianHours: middle === null ? null : Math.round(middle * 10) / 10,
      openNow: reports.length - decided.length,
    },
  };
}

/** This year's figures (the transparency count). */
export function useYearCounts(enabled = true): { status: LoadStatus; counts: YearCounts | null; reload: () => void } {
  const { status, data, reload } = useLoad(enabled ? (supabaseEnabled ? liveReads.counts : demoCounts) : null, "year");
  return { status, counts: data, reload };
}

/**
 * How many open reports there are when one read brought this many: where the queue is longer than one read
 * (`REPORTS_READ`), the database's own number. `open` is null while nobody knows it, `openFailed` says that it could not
 * be read. Both were read apart: one more that came in between is no reason to say fewer than are on the screen.
 */
export function openOf(read: number, year: { status: LoadStatus; counts: Pick<YearCounts, "openNow"> | null }): { open: number | null; openFailed: boolean } {
  if (read < REPORTS_READ) return { open: read, openFailed: false };
  return { open: year.status === "ready" && year.counts ? Math.max(read, year.counts.openNow) : null, openFailed: year.status === "error" };
}

/** The open reports, and how many there are (`openOf`). */
export function useOpenReports(enabled = true): { status: LoadStatus; reports: Report[]; open: number | null; openFailed: boolean; reload: () => void } {
  const queue = useReports("open", enabled);
  const read = queue.reports.length;
  const year = useYearCounts(enabled && read >= REPORTS_READ);
  if (queue.status !== "ready") return { ...queue, open: null, openFailed: false };
  const reload = () => {
    queue.reload();
    if (read >= REPORTS_READ) year.reload();
  };
  return { ...queue, ...openOf(read, year), reload };
}

// ── Writing ─────────────────────────────────────────────────────────────────────────────────────
export interface DecideRequest {
  decision: Decision;
  report: Report | null;
  customer: string | null;
  reason: string;
  ground: Ground | null;
  block: string | null;
  /** Who decides (the demo log). */
  actor: string;
}

const KNOWN_ERRORS = new Set<DecideError>([
  "invalid",
  "unauthorized",
  "forbidden",
  "mfaRequired",
  "notFound",
  "alreadyDecided",
  "alreadyDone",
  "blockNotFound",
  "mismatch",
  "notYourself",
  "unavailable",
  "server",
]);

const AUDIT: Record<Decision, ActivityEvent["action"]> = {
  hide_block: "moderation.hide",
  unpublish: "moderation.unpublish",
  suspend: "customer.suspend",
  dismiss: "report.dismiss",
};

async function decideInDemo(request: DecideRequest): Promise<DecideAnswer> {
  const state = await demoState();
  const report = request.report ? state.reports.find((item) => item.id === request.report?.id) : undefined;
  if (request.report && report?.state !== "open") return { ok: false, error: "alreadyDecided" };
  const target = request.customer ? state.targets.get(request.customer) : undefined;
  const now = new Date().toISOString();
  // One id for the decision and the restriction it put in force, as in the database.
  const id = crypto.randomUUID();
  let blockLabel: string | null = null;
  if (request.decision !== "dismiss") {
    if (!target) return { ok: false, error: "notFound" };
    if (request.decision === "hide_block") {
      const block = target.blocks.find((item) => item.id === request.block);
      if (!block) return { ok: false, error: "blockNotFound" };
      if (block.hidden) return { ok: false, error: "alreadyDone" };
      block.hidden = true;
      blockLabel = block.label;
    }
    if (target.inForce.some((item) => item.action === request.decision && (request.decision !== "hide_block" || item.blockId === request.block))) return { ok: false, error: "alreadyDone" };
    const entry: InForce = {
      id,
      action: request.decision,
      blockId: request.block,
      blockLabel,
      ground: request.ground ?? "terms",
      reason: request.reason,
      at: now,
      report: report?.id ?? null,
    };
    target.inForce = [entry, ...target.inForce];
    if (request.decision === "suspend") target.status = "suspended";
  }
  if (report) {
    report.state = "decided";
    report.decidedAt = now;
    report.decision = { id, action: request.decision, ground: request.ground, reason: request.reason, blockLabel, at: now, by: request.actor, liftedAt: null };
    if (report.account) {
      report.account = { ...report.account, status: target?.status ?? report.account.status, offline: target?.inForce.some((item) => item.action === "unpublish") ?? false };
    }
  }
  adminStore.record(request.actor, AUDIT[request.decision], target?.username ?? report?.page ?? "");
  changed();
  return { ok: true, creatorMailed: false, reporterMailed: false };
}

async function bearerPost(path: string, body: unknown): Promise<Response | null> {
  const token = await accessToken();
  if (!token) return null;
  try {
    return await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  } catch {
    return null;
  }
}

async function readAnswer(response: Response | null): Promise<DecideAnswer> {
  if (!response) return { ok: false, error: "server" };
  const data = (await response.json().catch(() => null)) as { ok?: unknown; error?: unknown; creatorMailed?: unknown; reporterMailed?: unknown } | null;
  if (response.ok && data?.ok === true) return { ok: true, creatorMailed: data.creatorMailed === true, reporterMailed: data.reporterMailed === true };
  const error = typeof data?.error === "string" && KNOWN_ERRORS.has(data.error as DecideError) ? (data.error as DecideError) : "server";
  return { ok: false, error };
}

export const moderationTeam = {
  /** One decision. Real accounts: through our server (the database, the page cache, the e-mails). */
  async decide(request: DecideRequest): Promise<DecideAnswer> {
    if (!supabaseEnabled) return decideInDemo(request);
    const answer = await readAnswer(
      await bearerPost("/api/admin/moderation", {
        decision: request.decision,
        reason: request.reason,
        ...(request.customer ? { customer: request.customer } : {}),
        ...(request.ground ? { ground: request.ground } : {}),
        ...(request.block ? { block: request.block } : {}),
        ...(request.report ? { report: request.report.id } : {}),
      }),
    );
    if (answer.ok) {
      await refreshLive();
    } else if (answer.error === "mfaRequired") await backToGate();
    return answer;
  },

  /**
   * Lifts a restriction in force (`decision`: the decision that put it in force). STEP_UP_CANCELLED: the second step is
   * missing and the gate took over, so the screen says nothing.
   */
  async lift(input: { customer: string; decision: string; action: Exclude<Decision, "dismiss">; reason: string; actor: string; username: string }): Promise<boolean | StepUpCancelled> {
    if (!supabaseEnabled) {
      const state = await demoState();
      const target = state.targets.get(input.customer);
      const entry = target?.inForce.find((item) => item.id === input.decision);
      if (!target || !entry) return false;
      target.inForce = target.inForce.filter((item) => item.id !== entry.id);
      if (entry.action === "hide_block") target.blocks = target.blocks.map((block) => (block.id === entry.blockId ? { ...block, hidden: false } : block));
      if (entry.action === "suspend") target.status = "active";
      for (const report of state.reports) {
        if (report.decision?.id !== entry.id) continue;
        report.decision = { ...report.decision, liftedAt: new Date().toISOString() };
        if (report.account) report.account = { ...report.account, status: target.status, offline: target.inForce.some((item) => item.action === "unpublish") };
      }
      adminStore.record(input.actor, entry.action === "suspend" ? "customer.unsuspend" : "moderation.lift", input.username);
      changed();
      return true;
    }
    const response = await bearerPost("/api/admin/moderation/lift", { decision: input.decision, reason: input.reason });
    if (!response) return false;
    if (!response.ok) {
      if ((await routeRefusal(response)) !== "mfaRequired") return false;
      await backToGate();
      return STEP_UP_CANCELLED;
    }
    await refreshLive();
    return true;
  },
};
