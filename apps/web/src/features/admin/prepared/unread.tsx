"use client";

import { useState } from "react";

import { LoadFailed } from "../orders/load";

/** `LoadFailed` for a read that says when it is through: the button shows that it works until then. */
export function Unread({ title, onRetry }: { title?: string; onRetry: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const again = async () => {
    setBusy(true);
    await onRetry();
    setBusy(false);
  };
  return <LoadFailed title={title} busy={busy} onRetry={again} />;
}
