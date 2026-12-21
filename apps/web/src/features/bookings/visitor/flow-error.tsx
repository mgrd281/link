"use client";

import { useSyncExternalStore } from "react";

interface ErrorWords {
  title: string;
  body: string;
  retry: string;
  back: string;
  home: string;
}

const noop = () => () => undefined;

/** The words the flow's root layout wrote into the page (app/b/[key]/layout.tsx), in the flow's language. */
function readWords(): ErrorWords | null {
  try {
    return JSON.parse(document.getElementById("booking-flow-words")?.textContent ?? "null") as ErrorWords | null;
  } catch {
    return null;
  }
}

/** The flow's error view: a title, a line, "Erneut versuchen" and the way back, in the default creator tone. */
export default function FlowError({ retry }: { retry: () => void }) {
  const words = useSyncExternalStore(noop, readWords, () => null);
  if (!words) return null;
  return (
    <main id="main" className="mx-auto grid min-h-dvh w-full max-w-creator content-center gap-4 px-creator-gutter py-16 font-creator-body text-creator-fg">
      <h1 className="font-creator-display text-h2 font-semibold text-balance">{words.title}</h1>
      <p className="text-body text-pretty">{words.body}</p>
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={retry}
          className="inline-flex min-h-control-xl items-center justify-center rounded-creator-button border border-creator-accent-edge bg-creator-accent px-6 text-body font-semibold text-creator-accent-fg [--color-focus:var(--creator-fg)] focus-visible:focus-ring"
        >
          {words.retry}
        </button>
        <a
          href={words.home}
          className="inline-flex min-h-touch-target items-center text-small font-semibold text-creator-accent-text transition-colors duration-micro hover:text-creator-fg [--color-focus:var(--creator-fg)] focus-visible:focus-ring motion-reduce:transition-none"
        >
          {words.back}
        </a>
      </div>
    </main>
  );
}
