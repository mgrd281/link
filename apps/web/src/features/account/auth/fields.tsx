"use client";

import { Icon, icons } from "@linkyo/ui";

export function FormError({ message, id }: { message: string | null; id?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" tabIndex={-1} className="flex items-start gap-2 rounded-md border border-danger-strong bg-danger-subtle p-3 text-small text-fg focus-visible:focus-ring">
      <Icon icon={icons.error} size="sm" className="mt-0.5 shrink-0 text-danger-strong" />
      {message}
    </p>
  );
}

