import { isReferralCode } from "@/features/referrals/rules";
import type { Db } from "@/lib/supabase/server";

/** An invite-link code as a browser sent it (any case), or undefined for anything else. */
export function cleanRef(value: string | null | undefined): string | undefined {
  const ref = value?.trim().toLowerCase();
  return ref && isReferralCode(ref) ? ref : undefined;
}

/**
 * Notes who invited an account that has just got its first page, by the code its browser came with last: the row a first
 * sign-up gets from the database (`handle_new_user`). An earlier code's waiting row now names the new inviter; one that
 * is decided stays as it is, and a code nobody has, or one's own, adds nothing. `settleReferral` then checks it like
 * every other. When the database does not answer, the invite is lost (`settleReferral`, and else the hourly job, drops a
 * row that names somebody else) and the log says so. Never throws and never fails a sign-in.
 */
export async function inviteBy(service: Db, userId: string, ref: string | undefined): Promise<void> {
  if (!ref) return;
  const { data: inviter, error } = await service.from("profiles").select("id").eq("referral_code", ref).maybeSingle();
  if (error) console.error("invite not noted", error.code);
  if (!inviter || inviter.id === userId) return;
  const moved = await service.from("referrals").update({ inviter_id: inviter.id }).eq("invitee_id", userId).eq("state", "pending");
  const added = moved.error ? moved : await service.from("referrals").upsert({ inviter_id: inviter.id, invitee_id: userId }, { onConflict: "invitee_id", ignoreDuplicates: true });
  if (added.error) console.error("invite not noted", added.error.code);
}

/**
 * Decides a pending invite right after the invited person's sign-in was logged: the database runs the
 * abuse checks on the security log it now has (supabase/migrations/…_referrals.sql, ADR 0064). `ref`
 * is the invite code the confirming browser carries (the sign-up page's `?ref=`, or the one in the
 * emailed link). Without the code the pending invite was made with, the database drops the invite, so
 * nobody attaches their code to someone else's account by asking for a sign-up code first. For
 * everyone who is not a pending invitee this is one indexed lookup. Never throws and never fails a
 * sign-in: anything missed is handled by the hourly job.
 */
export async function settleReferral(service: Db, userId: string, ref: string | undefined): Promise<void> {
  try {
    const { error } = await service.rpc("settle_referral", { invitee: userId, ...(ref ? { ref } : {}) });
    if (error) console.error("settle_referral failed", error.message);
  } catch (error) {
    console.error("settle_referral failed", error instanceof Error ? error.message : error);
  }
}
