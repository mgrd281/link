import type { ReactNode } from "react";

/** The creators' "not found", as it stands on the page: the logo, the two sentences, the ways on. No browser code of its own. */
export function NotFoundFrame({ logo, title, body, actions }: { logo: ReactNode; title: string; body: string; actions: ReactNode }) {
  return (
    <main className="bg-canvas text-fg grid min-h-dvh place-items-center px-4 py-16">
      <div className="grid max-w-prose justify-items-center gap-6 text-center">
        {logo}
        <div className="grid gap-2">
          <h1 className="text-h2 font-semibold text-balance">{title}</h1>
          <p className="text-body text-fg-secondary text-pretty">{body}</p>
        </div>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:justify-center">{actions}</div>
      </div>
    </main>
  );
}
