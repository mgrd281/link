import { Button, Icon, icons, Logo } from "@linkyo/ui";

import { NotFoundFrame } from "./not-found-frame";

/**
 * An address nobody has (yet): Linkyo's own calm page with the way to make one, and the way to the home page (a mistyped
 * address of the site can end up here as well, ADR 0124). Its words come from the not-found files
 * (`app/u/[username]/not-found.tsx`, through `./missing-page.tsx`), which load this through `./not-found-lazy.tsx`, so
 * the button's code comes with this page only and not with every creator page (ADR 0008).
 */
export function CreatorNotFoundScreen({ title, body, cta, href, home }: { title: string; body: string; cta: string; href: string; home: { label: string; href: string } }) {
  return (
    <NotFoundFrame
      logo={<Logo className="h-8" title="Linkyo" />}
      title={title}
      body={body}
      actions={
        <>
          <Button asChild variant="primary" size="cta" className="group w-full sm:w-auto">
            <a href={href}>
              {cta}
              <Icon icon={icons.forward} size="md" className="duration-micro transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
            </a>
          </Button>
          <Button asChild variant="tinted" size="cta" className="w-full sm:w-auto">
            <a href={home.href}>{home.label}</a>
          </Button>
        </>
      }
    />
  );
}
