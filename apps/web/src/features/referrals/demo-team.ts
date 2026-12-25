import { countedFor, filled, parseDb, type DemoReward } from "@/features/account/local-store";

import type { CustomerReferrals, ReferralQueue, RewardKind } from "./types";

/*
 * The demo team console's reads of the invite program (ADR 0064): the queue and one customer's program, from the demo
 * store's JSON (`raw`, under STORAGE_KEY in this browser). Here rather than in local-store.ts, which the dashboard
 * loads first (ADR 0120 made room there); the writes (review, invites, rewards) stay with the store.
 */

const DAY = 86_400_000;

/** Open verification requests (and 30 days of decisions), held invites (none in the demo), every reward. */
export function demoTeamQueue(raw: string | null): ReferralQueue {
  const db = parseDb(raw);
  const since = Date.now() - 30 * DAY;
  const label = (id: string) => db.accounts.find((account) => account.id === id)?.username ?? "";
  const verifications = Object.entries(db.verifications ?? {})
    .flatMap(([customerId, requests]) =>
      requests
        .filter((request) => request.state === "requested" || (request.decidedAt !== undefined && Date.parse(request.decidedAt) > since))
        .map((request) => ({
          id: request.id,
          customerId,
          username: label(customerId),
          name: filled(db.sites[customerId]?.page.profile.displayName) ?? label(customerId),
          verified: db.sites[customerId]?.page.profile.verified ?? false,
          links: request.links,
          note: request.note,
          state: request.state,
          at: request.at,
          decidedAt: request.decidedAt ?? null,
          declineReason: request.declineReason ?? null,
          reviewer: null,
          invites: countedFor(db, customerId),
        })),
    )
    .sort((a, b) => a.at.localeCompare(b.at));
  const rewards = Object.entries(db.rewards ?? {})
    .flatMap(([customerId, owned]) =>
      (Object.entries(owned) as [RewardKind, DemoReward][]).map(([kind, reward]) => ({
        customerId,
        username: label(customerId),
        kind,
        source: reward.source,
        at: reward.at,
        revokedAt: reward.revokedAt ?? null,
        counted: countedFor(db, customerId),
      })),
    )
    .sort((a, b) => b.at.localeCompare(a.at));
  return { verifications, held: [], rewards };
}

/** One demo account's program, as the customer's Invites tab shows it; null for an unknown account. */
export function demoTeamCustomer(raw: string | null, accountId: string): CustomerReferrals | null {
  const db = parseDb(raw);
  if (!db.accounts.some((account) => account.id === accountId)) return null;
  const label = (id: string | null) => (id ? (db.accounts.find((account) => account.id === id)?.username ?? null) : null);
  const by = (db.referrals ?? []).find((entry) => entry.inviteeId === accountId);
  const rewards: CustomerReferrals["rewards"] = {};
  for (const [kind, reward] of Object.entries(db.rewards?.[accountId] ?? {}) as [RewardKind, DemoReward][])
    rewards[kind] = { at: reward.at, source: reward.source, revokedAt: reward.revokedAt ?? null, reason: reward.reason ?? null };
  return {
    code: db.referralCodes?.[accountId] ?? "",
    counted: countedFor(db, accountId),
    invitedBy: by ? { id: by.inviterId, username: label(by.inviterId) ?? "", state: by.state, reason: by.reason ?? null, signals: {}, at: by.at } : null,
    invited: (db.referrals ?? [])
      .filter((entry) => entry.inviterId === accountId)
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((entry) => ({
        id: entry.id,
        inviteeId: entry.inviteeId,
        username: label(entry.inviteeId),
        status: entry.inviteeId ? ("active" as const) : null,
        state: entry.state,
        reason: entry.reason ?? null,
        signals: {},
        at: entry.at,
        settledAt: entry.at,
      })),
    rewards,
    verifications: [...(db.verifications?.[accountId] ?? [])]
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((request) => ({
        id: request.id,
        state: request.state,
        links: request.links,
        note: request.note,
        at: request.at,
        decidedAt: request.decidedAt ?? null,
        declineReason: request.declineReason ?? null,
      })),
  };
}
