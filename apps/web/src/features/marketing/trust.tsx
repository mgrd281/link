import { Icon } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { order } from "./hero";
import { bdi } from "./pages/text";
import type { SiteState } from "./pricing";
import { PROMISE_ICONS } from "./promise-icons";
import { PROMISES, promiseBody } from "./promises";
import { Shell } from "./section";

/** The three promises on soft cards, each with its glyph in Linkyo Teal. */
export function Trust({ state }: { state: SiteState }) {
  const t = useTranslations("marketing");
  return (
    <Shell wide labelledBy="trust-title" className="pb-12 md:pb-24">
      <h2 id="trust-title" className="sr-only">
        {t("trust.title")}
      </h2>
      {/* Phones: one grouped list (icon beside the words, hairlines between); wide screens: three cards. */}
      <ul className="grid grid-cols-1 overflow-clip rounded-xl bg-canvas-muted max-md:divide-y max-md:divide-line md:grid-cols-3 md:gap-4 md:overflow-visible md:rounded-none md:bg-transparent">
        {PROMISES.map((promise, index) => (
          <li
            key={promise}
            className="mk-reveal grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-1 p-5 md:grid-cols-1 md:content-start md:gap-4 md:rounded-xl md:bg-canvas-muted md:p-8"
            style={order(index)}
          >
            <span aria-hidden className="row-span-2 grid size-control-md place-items-center rounded-full bg-tinted text-tinted-fg md:row-span-1">
              <Icon icon={PROMISE_ICONS[promise]} size="md" />
            </span>
            <h3 className="text-body-lg font-semibold text-balance md:text-h3">{t(`trust.items.${promise}.title`)}</h3>
            <p className="text-small text-pretty text-fg-secondary md:text-body">{t.rich(promiseBody(promise, state).key, { bdi })}</p>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
