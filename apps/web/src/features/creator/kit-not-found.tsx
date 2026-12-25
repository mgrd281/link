"use client";

import { Button, Icon, icons, Logo } from "@linkyo/ui";
import { useParams } from "next/navigation";
import { useLocale } from "next-intl";

import { creatorKeyPath } from "@/lib/creator-key";
import { useHeadScript } from "@/lib/use-head-script";

/** The page's two lines in one language. */
export interface KitNotFoundWords {
  title: string;
  back: string;
}

/**
 * A media kit that is not there (ADR 0095): switched off, never made, or on a page that does not exist. Linkyo's
 * calm page, with the way to the page it would belong to: `/<username>` for a creator, `/<locale>/p/<slug>` for a
 * prepared page. A `not-found.tsx` receives no params and must not read the request (it would make the kit's own
 * route dynamic), so this reads the address in the browser and takes its words in the address's language from
 * `words`: a prepared page's address names its language; a creator's (`/<username>/media-kit`) does not, and there
 * the layout's provider speaks the page's own (`app/u/[username]/layout.tsx`); `fallback` when neither is known. The
 * words arrive as props, so no `mediaKit` message enters a client group. Loaded through `./kit-not-found-lazy.tsx`,
 * so its code comes with this page only (ADR 0008).
 */
export function KitNotFound({ words, fallback }: { words: Readonly<Record<string, KitNotFoundWords>>; fallback: string }) {
  const params = useParams<{ username?: string; locale?: string; slug?: string }>();
  const provided = useLocale();
  // A prepared page's missing kit is drawn in the browser alone: Linkyo's page takes the visitor's look there too.
  useHeadScript();
  const said = words[params.locale ?? provided] ?? words[fallback];
  // The route's key (ADR 0124): "mila~en" leads to "/en/mila", a visitor's ranking to the plain "/mila".
  const href = params.username ? creatorKeyPath(params.username) : params.locale && params.slug ? `/${params.locale}/p/${params.slug}` : null;
  if (!said) return null;
  return (
    <main className="bg-canvas text-fg grid min-h-dvh place-items-center px-4 py-16">
      <div className="grid max-w-prose justify-items-center gap-6 text-center">
        <Logo className="h-8" title="Linkyo" />
        <h1 className="text-h2 font-semibold text-balance">{said.title}</h1>
        {href ? (
          <Button asChild variant="primary" size="cta" className="group">
            <a href={href} data-kit-back>
              {said.back}
              <Icon icon={icons.forward} size="md" className="duration-micro transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
            </a>
          </Button>
        ) : null}
      </div>
    </main>
  );
}
