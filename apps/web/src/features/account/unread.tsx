"use client";

import { useState } from "react";

import { UnreadCard } from "@/features/admin/gate-card";

import { accountStore } from "./store";

/** Signed in, and the account or its page could not be read: the way to read them again, in both areas. */
export function AccountUnread() {
  const [busy, setBusy] = useState(false);
  const again = async () => {
    // The pressed button stays where it is: a second press on it asks for nothing more.
    if (busy) return;
    setBusy(true);
    await accountStore.reload().catch(() => undefined);
    setBusy(false);
  };
  return <UnreadCard busy={busy} onRetry={() => void again()} />;
}
