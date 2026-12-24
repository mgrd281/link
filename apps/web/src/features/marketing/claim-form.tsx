"use client";

import { isUsernameFormat } from "@linkyo/blocks/rules";
import { Button, cn, Icon, icons } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { KnownUsername } from "@/features/account/types";
import { addressFromTyped } from "@/features/account/username";
import { CHECK_DELAY, checkUsername } from "@/features/account/username-check";
import { useRouter } from "@/i18n/navigation";
import { useEarlyInput } from "@/lib/early-input";
import { CREATOR_DOMAIN } from "@/lib/page-url";

/** What the line under the field says: the rules, which address a name becomes, that it is free, taken, reserved or not one, or that sign-up opens. */
type Line = "hint" | "becomes" | "free" | "taken" | "reserved" | "invalid" | "going";

const LINE: Record<KnownUsername, Line> = { ok: "free", usernameTaken: "taken", reservedUsername: "reserved", invalidUsername: "hint", unknown: "hint" };
const REFUSED: readonly Line[] = ["taken", "reserved", "invalid"];

/**
 * What is known about the name in the field: asked once typing rests, and only for a well-formed one (the format itself is
 * said when the form is sent, not while someone is still typing). `null` until then; "unknown" in the demo and offline.
 */
function useKnownUsername(name: string): KnownUsername | null {
  const [answer, setAnswer] = useState<{ name: string; status: KnownUsername } | null>(null);
  useEffect(() => {
    if (!isUsernameFormat(name)) return;
    const stop = new AbortController();
    const timer = window.setTimeout(() => {
      void checkUsername(name, stop.signal).then((status) => {
        if (!stop.signal.aborted) setAnswer({ name, status });
      });
    }, CHECK_DELAY);
    return () => {
      stop.abort();
      window.clearTimeout(timer);
    };
  }, [name]);
  return answer?.name === name ? answer.status : null;
}

/** The arrow leans forward when the button is hovered (mirrored in Arabic). */
const ARROW = "transition-transform duration-micro group-hover/button:translate-x-0.5 rtl:group-hover/button:-translate-x-0.5";

/** Anything but an e-mail address, which must never stand in an address bar ("@nora" and "linkyo.app/@nora" may). */
const NO_EMAIL = "(?!.*[^\\s\\/]@\\S).*";

/** The page's name inside a line: it keeps its own direction in Arabic. */
const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;

/**
 * Claim your address. What is typed need not be one yet: "Nora Müller" claims nora-muller, a pasted
 * "https://linkyo.app/nora" claims nora (`addressFromTyped`), and the line under the field names the address then. While a
 * name is typed, that line also says whether the address is free (real accounts only,
 * `/api/username`, ADR 0130; the demo cannot know and says nothing); a taken or reserved one stays here to be changed.
 * Everything else goes on to sign-up with the address filled in, an empty field without one: a slow or missing answer
 * never holds anyone up, the server decides when the account is made.
 * Sent before the page's scripts are there, the plain form does the same: it opens sign-up with what was typed (`?name=`),
 * and sign-up makes the address of it.
 * `tone="brand"` is for a Linkyo Teal surface: white button with teal text, white messages.
 */
export function ClaimForm({ id, className, tone = "default" }: { id: string; className?: string; tone?: "default" | "brand" }) {
  const t = useTranslations("marketing.claim");
  const [value, setValue] = useState("");
  const [sent, setSent] = useState<"invalid" | "going" | null>(null);
  const early = useEarlyInput();
  const locale = useLocale();
  const router = useRouter();
  /** Whoever is in the field is on the way to sign-up: its page comes meanwhile, once, and for nobody who only looks (as IntentLink). */
  const ahead = useRef(false);
  const name = addressFromTyped(value);
  const known = useKnownUsername(name);
  // What was typed is not the address itself: the line says which one it becomes, once typing rests.
  const made = name !== value.trim().toLowerCase();
  const line: Line = sent ?? (known === null ? "hint" : known === "unknown" && made ? "becomes" : LINE[known]);
  const refused = REFUSED.includes(line);
  const refuse = () => {
    if (!refused) setSent("invalid");
    document.getElementById(id)?.focus();
  };

  return (
    <form
      action={`/${locale}/signup`}
      onSubmit={(event) => {
        event.preventDefault();
        // Nothing typed is no mistake: sign-up needs no address (ADR 0039, the welcome flow asks for one).
        if (value.trim() === "") {
          setSent("going");
          router.push("/signup");
          return;
        }
        if (!isUsernameFormat(name) || refused) {
          refuse();
          return;
        }
        setSent("going");
        router.push(`/signup?name=${encodeURIComponent(name)}`);
      }}
      className={cn("group/claim grid min-w-0 grid-cols-1 gap-3", className)}
    >
      <label htmlFor={id} className="sr-only">
        {t("label")}
      </label>
      {/* Framed at rest (WCAG 1.4.11; ADR 0007): in the fields' border on the page, as the sign-up field is; in the
          button's white on a teal band, where the fields' grey and the box's own fill are under 3:1 in dark. */}
      <div
        className={cn(
          "flex min-w-0 flex-col gap-2 rounded-xl border bg-canvas-muted p-2 transition-colors duration-micro has-[input:focus-visible]:border-focus has-[input:focus-visible]:focus-field sm:flex-row sm:items-center",
          tone === "brand" ? "border-primary-fg" : "border-line-input",
        )}
      >
        <div dir="ltr" className="flex min-w-0 flex-1 items-center ps-3">
          <span className="shrink-0 text-body-lg text-fg-tertiary">{`${CREATOR_DOMAIN}/`}</span>
          <input
            ref={early(setValue)}
            id={id}
            name="name"
            pattern={NO_EMAIL}
            // Said in our words, under the field.
            onInvalid={(event) => {
              event.preventDefault();
              refuse();
            }}
            value={value}
            onFocus={() => {
              if (!ahead.current) router.prefetch("/signup");
              ahead.current = true;
            }}
            onChange={(event) => {
              setValue(event.target.value);
              setSent(null);
            }}
            placeholder={t("placeholder")}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            inputMode="url"
            aria-describedby={line === "hint" ? `${id}-hint` : `${id}-answer`}
            aria-invalid={refused || undefined}
            className="h-control-lg min-w-0 flex-1 bg-transparent text-body-lg font-medium text-fg outline-none placeholder:text-fg-tertiary"
          />
        </div>
        <Button type="submit" variant="primary" size="cta" className={cn("tight:control-wrap sm:h-control-lg", tone === "brand" && "bg-primary-fg text-primary hover:bg-primary-fg active:bg-primary-fg")} trailing={<Icon icon={icons.forward} size="md" className={ARROW} />}>
          {t("cta")}
        </Button>
      </div>
      {/* The rules show while the field is in use; screen readers always get them with the field. Room for two lines
          (2 × 20.3 px), so an answer that comes a moment later moves nothing (it is one or two lines long at 320 px). Only the answer is live:
          the rules are not read out again on every change. Its line stays in the accessibility tree while it is empty: a
          live region that appears together with its words is not read out everywhere. */}
      <div className={cn("grid min-h-12 content-start ps-1 text-small", tone === "brand" ? "text-primary-fg" : "text-fg-secondary", line === "hint" && "sr-only group-focus-within/claim:not-sr-only")}>
        <p id={`${id}-hint`} hidden={line !== "hint"}>
          {t("hint")}
        </p>
        <p id={`${id}-answer`} role="status" data-claim-line={line} className={cn("flex items-start gap-2", tone === "default" && refused && "text-danger-strong")}>
          {line === "hint" ? null : (
            <>
              <Icon icon={refused ? icons.error : line === "becomes" ? icons.link : icons.success} size="sm" className={cn("mt-0.5 shrink-0", tone === "default" && !refused && line !== "becomes" && "text-success-strong")} />
              <span className="min-w-0">
                {line === "becomes" || (made && (line === "free" || line === "taken")) ? t.rich(`made.${line}`, { name, bdi }) : t(line)}
              </span>
            </>
          )}
        </p>
      </div>
    </form>
  );
}
