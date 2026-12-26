"use server";

import { headers } from "next/headers";

import { actionPost, bookingRoutesOn } from "@/features/bookings/server/guard";
import { isManageRefusal, runManage, type ManageInput, type ManageResult } from "@/features/bookings/server/manage-run";
import { isTimeRefusal, type Refusal } from "@/features/bookings/server/respond";
import type { FlowLang } from "@/features/bookings/visitor/flow";

import { forgettable, manageState, movesLeft, readAuth, readOp, type ManageAuth, type ManageNotice, type ManageScreen } from "./model";
import { openRevoke, sendRevoke } from "./revoke";
import { bookingScreen, cancelScreen, codeScreen, forgetScreen, forgottenScreen, moveScreen, type BookingContext } from "./screens";

/**
 * The manage page's one server action (ADR 0110 §9, plan B4 item 2), used through `useActionState`: it answers the
 * screen to show next, made on the server as data (screens.ts). With JavaScript the island calls it (the token read
 * from the fragment); without, the page's form POSTs to it and Next.js renders the page with its answer in the POST's
 * own response (`no-store`), so the token, or the reference and the code, stay in hidden fields and never enter an
 * address. It runs B3's checks (`actionPost`, the `manage` brake) and B3's work (`runManage`); a GET never reaches it.
 * "Vertrag widerrufen" has its own two steps with its own brake (revoke.ts): they need no booking and never end in an error.
 */

const value = (form: FormData, name: string): string => {
  const entry = form.get(name);
  return typeof entry === "string" ? entry : "";
};

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LANGS: readonly FlowLang[] = ["de", "en", "ar"];

const authInput = (auth: ManageAuth): Pick<ManageInput, "token" | "reference" | "code"> => ("token" in auth ? { token: auth.token } : { reference: auth.reference, code: auth.code });

/** Why nothing opened, for the code form. */
const openNotice = (outcome: Refusal): ManageNotice => (outcome.error === "notFound" || outcome.error === "invalid" ? "notFound" : outcome.error === "limit" ? "locked" : "failed");

export async function manageAction(lang: string, _previous: ManageScreen | null, form: FormData): Promise<ManageScreen | null> {
  // Bookings off (or no accounts): nothing answers, and the page itself is the 404.
  if (!bookingRoutesOn()) return null;
  const language = LANGS.find((item) => item === lang) ?? "de";
  const op = readOp(value(form, "op"));
  if (op.op === "revoke") return openRevoke(language, await headers(), form);
  if (op.op === "revokeYes") return sendRevoke(language, await headers(), form);
  const auth = readAuth(value(form, "token"), value(form, "reference"), value(form, "code"));
  const typed = "reference" in auth ? auth.reference : "";
  /** The code form with a word on why nothing opened; a link that only failed can be tried again. */
  const shut = (notice: ManageNotice) => codeScreen(language, { reference: typed, notice, unopened: notice === "failed" && "token" in auth });
  try {
    const call = await actionPost(await headers(), "manage", form);
    if ("ok" in call) return await shut(openNotice(call));
    const run = (input: Omit<ManageInput, "token" | "reference" | "code">) => runManage(call, { ...authInput(auth), ...input });
    const viewed = await run({ action: "view" });
    if (isManageRefusal(viewed)) return await shut(openNotice(viewed));
    const context = (result: ManageResult): BookingContext & { call: typeof call; id: string } => ({ lang: language, auth, row: result.row, now: call.now, call, id: result.id });
    const ctx = context(viewed);
    const state = manageState(viewed.row, call.now);
    const movable = state === "changeable" && viewed.row.option_id !== null && movesLeft(viewed.row) !== 0;
    /** The booking read again after a change (or a refusal that may mean it changed under the visitor). */
    const fresh = async (options: Parameters<typeof bookingScreen>[1]) => {
      const again = await run({ action: "view" });
      return bookingScreen(isManageRefusal(again) ? ctx : context(again), options);
    };

    switch (op.op) {
      case "open":
      case "view":
        return await bookingScreen(ctx);
      case "cancel":
        return await (state === "changeable" ? cancelScreen(ctx) : bookingScreen(ctx));
      case "cancelYes": {
        if (state !== "changeable") return await bookingScreen(ctx);
        const key = value(form, "idempotencyKey");
        const cancelled = await run({ action: "cancel", reason: value(form, "reason").trim().slice(0, 300), ...(GUID.test(key) ? { idempotencyKey: key.toLowerCase() } : {}) });
        if (isManageRefusal(cancelled)) return await fresh({ notice: cancelled.error === "cutoff" || cancelled.error === "state" ? null : "failed" });
        return await fresh({ done: viewed.row.status === "requested" ? "withdrawn" : "cancelled" });
      }
      case "move":
        return await (movable ? moveScreen(ctx, { day: op.day }) : bookingScreen(ctx, { notice: state === "changeable" && movesLeft(viewed.row) === 0 ? "noMoves" : null }));
      case "moveTo": {
        if (!movable) return await bookingScreen(ctx);
        const day = readOp(`day:${value(form, "day")}`);
        const dayOf = day.op === "move" ? day.day : null;
        const startsAt = value(form, "startsAt");
        if (startsAt === "") return await moveScreen(ctx, { day: dayOf, notice: "pickTime" });
        const key = value(form, "idempotencyKey");
        const moved = await run({ action: "reschedule", startsAt, idempotencyKey: GUID.test(key) ? key.toLowerCase() : crypto.randomUUID() });
        if (!isManageRefusal(moved)) return await fresh({ done: "moved" });
        if (isTimeRefusal(moved.error)) {
          const nearest = Array.isArray(moved.extra?.nearest) ? (moved.extra.nearest as { start?: unknown }[]).map((slot) => slot.start).filter((start): start is string => typeof start === "string") : [];
          return await moveScreen(ctx, { day: dayOf, notice: "gone", nearest });
        }
        if (moved.error === "moves") return await fresh({ notice: "noMoves" });
        if (moved.error === "cutoff" || moved.error === "state" || moved.error === "option") return await fresh({});
        return await moveScreen(ctx, { day: dayOf, notice: "failed" });
      }
      case "forget":
        return await (forgettable(viewed.row, call.now) ? forgetScreen(ctx) : bookingScreen(ctx));
      case "forgetYes": {
        if (!forgettable(viewed.row, call.now)) return await bookingScreen(ctx);
        const forgot = await run({ action: "forget" });
        return await (isManageRefusal(forgot) ? fresh({ notice: "failed" }) : forgottenScreen(ctx));
      }
    }
  } catch (error) {
    console.error("bookings: manage action failed", error instanceof Error ? error.name : "unknown");
    return shut("failed");
  }
}
