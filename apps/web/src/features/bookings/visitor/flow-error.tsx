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

/** The last words read, with the text they were read from: a snapshot stays the same object while nothing changed. */
let read: { text: string | null; words: ErrorWords | null } | undefined;

/**
 * The words the flow's root layout wrote into the page (app/b/[key]/layout.tsx), in the flow's language. Parsed once per
 * text: `useSyncExternalStore` renders again whenever a snapshot is a new object, so a fresh parse on each call would
 * render the view without end (and take the tab down with it).
 */
function readWords(): ErrorWords | null {
  const text = document.getElementById("booking-flow-words")?.textContent ?? null;
  if (read?.text === text) return read.words;
  let words: ErrorWords | null = null;
  try {
    words = JSON.parse(text ?? "null") as ErrorWords | null;
  } catch {
    words = null;
  }
  read = { text, words };
  return words;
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
