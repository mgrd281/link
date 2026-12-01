import { useTranslations } from "next-intl";

import { CopyButton } from "../shared/copy-button";

/**
 * A link's code (ADR 0094, audit item 22): the code to read or select, and a button that copies it, under
 * the link and never inside it (a button inside a link is no button). One row at least 44 px high, in the
 * page's spot colour under its guarded label (`bg-creator-spot`, `text-creator-spot-fg`; a page without a
 * spot gets surface-2 and the body colour from the same classes). Its edge is `border-creator-line-strong`,
 * because a bright spot on a light page is about 1.2:1 and the button must still show where it is.
 *
 * The chip sits in the middle under its link. The code reads left to right in every language, and a tap selects it whole. Without JavaScript the
 * button could not copy, so it is not shown (`scripting: none`): the code stays, as text to select. The
 * button's name says what it copies; after a copy screen readers hear "Code copied".
 */
export function LinkCode({ code }: { code: string }) {
  const t = useTranslations("creator.linkCode");
  return (
    <div data-link-code className="flex max-w-full justify-self-center">
      <p className="flex min-h-touch-target min-w-0 items-center gap-2 rounded-s-creator-button border border-e-0 border-creator-line-strong bg-creator-spot px-3 py-2 text-small text-creator-spot-fg [@media(scripting:none)]:rounded-e-creator-button [@media(scripting:none)]:border-e">
        <span className="text-caption font-semibold tracking-wide uppercase rtl:tracking-normal rtl:normal-case">{t("label")}</span>{" "}
        {/* The space keeps "Code WELCOME10" one phrase for screen readers and voice control. */}
        <bdi dir="ltr" className="min-w-0 font-mono font-semibold tracking-wide wrap-anywhere select-all">
          {code}
        </bdi>
      </p>
      <CopyButton
        value={code}
        label={t("copy", { code })}
        announce={t("copied")}
        className="relative grid min-h-touch-target w-touch-target shrink-0 place-items-center rounded-e-creator-button border border-creator-line-strong bg-creator-spot text-creator-spot-fg after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:bg-current after:opacity-0 after:transition-opacity after:duration-micro hover:after:opacity-hover active:after:opacity-pressed motion-reduce:after:transition-none [@media(scripting:none)]:hidden"
      />
    </div>
  );
}
