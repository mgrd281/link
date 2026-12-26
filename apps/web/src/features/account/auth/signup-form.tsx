"use client";

import { Badge, Button, Icon, icons, TextField } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useEffect, useState, useSyncExternalStore, type ReactNode, type SubmitEvent } from "react";

import { isConnectPath } from "@/features/app/assistants/before-welcome";
import { legalLinksVisible } from "@/features/legal/company";
import { IntentLink } from "@/features/marketing/intent-link";
import { isReferralCode } from "@/features/referrals/rules";
import { useEarlyInput } from "@/lib/early-input";
import { isEmail } from "@/lib/is-email";
import { CREATOR_DOMAIN, pageAddress } from "@/lib/page-url";
import { supabaseEnabled } from "@/lib/supabase/config";

import { accountStore } from "../store";
import { hasTryDraft } from "../try-draft-key";
import type { AuthError, CodeRequest, SignUpInput } from "../types";
import { addressFromTyped, localUsernameStatus, newProvisionalUsername } from "../username";
import { AuthHeading } from "./auth-heading";
import { CodeStep } from "./code-step";
import { FormError } from "./fields";
import { useLeaveWhenSignedIn, useSearchParam, useUsernameStatus, withNext } from "./shared";
import type { Asked, Start } from "./start-from";

/** The page from "Try it", small: loaded only for a visitor who brings one. When its file does not come, the form stands without it. */
const DraftThumbnail = dynamic(() => import("./draft-thumbnail").then((module) => module.DraftThumbnail, () => () => null), { ssr: false });
const noop = () => () => undefined;

type Field = "username" | "email";
/** "required" is the form's own: an empty email field. */
type Errors = Partial<Record<Field, AuthError | "required" | undefined>>;
const FIELD_OF: Partial<Record<AuthError, Field>> = {
  invalidUsername: "username",
  reservedUsername: "username",
  usernameTaken: "username",
  invalidEmail: "email",
  emailTaken: "email",
  inviteMismatch: "email",
  reservedForCreator: "username",
};

type Prepared =
  | { kind: "match"; username: string; theme: NonNullable<SignUpInput["prepared"]>["theme"]; page: NonNullable<SignUpInput["prepared"]>["page"] }
  | { kind: "reserved" | "mismatch" | "none" };

/** Asks the server whether the Linkyo team prepared a page for this email (the invite list stays there). */
async function lookUpPrepared(input: { email: string; username: string; invite: string; locale: string }): Promise<Prepared> {
  try {
    const response = await fetch("/api/prepared", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...input, invite: input.invite || undefined }),
    });
    return response.ok ? ((await response.json()) as Prepared) : { kind: "none" };
  } catch {
    return { kind: "none" };
  }
}

/** An empty field says what is missing; only a typed address that is not one "looks incomplete". */
const emailError = (email: string): "required" | "invalidEmail" | undefined => (email.trim() === "" ? "required" : isEmail(email) ? undefined : "invalidEmail");
const locales = ["de", "en", "ar"] as const;
const focusLater = (id: string) => window.setTimeout(() => document.getElementById(id)?.focus(), 0);
/** Stands in for a name while a message is formatted (messages take plain values). */
const NAME_SLOT = "\u0000";

/**
 * A legal page named in the consent sentence: a link once the legal pages are published (the company
 * data is in, or a payments test build), else the plain words, as in the footer (LegalLinks). A plain
 * link, not the router's: nothing is fetched ahead for a page that is rarely opened. It opens in a
 * new tab, so the e-mail address already typed into the form is still there afterwards. Marked by
 * colour and weight, never a line under it (ADR 0041).
 */
function LegalWord({ href, locale, children }: { href: "/agb" | "/datenschutz"; locale: string; children: ReactNode }) {
  if (!legalLinksVisible) return <>{children}</>;
  return (
    <a
      href={`/${locale}${href}`}
      target="_blank"
      rel="noopener"
      className="rounded-xs font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring"
    >
      {children}
    </a>
  );
}

/** A message around a name, the name in <bdi> so it keeps its own direction (an Arabic name in English text, and back). */
function WithName({ message, name }: { message: (slot: string) => string; name: string }) {
  const [before = "", after = ""] = message(NAME_SLOT).split(NAME_SLOT);
  return (
    <>
      {before}
      <bdi>{name}</bdi>
      {after}
    </>
  );
}

/**
 * Who invited this visitor (an invite link, `?ref=<code>`): the inviter's public page name, `name: null`
 * when their page isn't public yet, `null` for a code nobody has (then nothing shows). `undefined`
 * while the answer is on its way. Only for the line: the code itself is sent either way.
 */
function useInviter(ref: string): { name: string | null } | null | undefined {
  const [answer, setAnswer] = useState<{ ref: string; inviter: { name: string | null } | null } | null>(null);
  useEffect(() => {
    if (!isReferralCode(ref)) return;
    let live = true;
    accountStore.referralInviter(ref).then(
      (inviter) => {
        if (live) setAnswer({ ref, inviter });
      },
      () => {
        if (live) setAnswer({ ref, inviter: null });
      },
    );
    return () => {
      live = false;
    };
  }, [ref]);
  if (!isReferralCode(ref)) return null;
  return answer?.ref === ref ? answer.inviter : undefined;
}

/**
 * Whether the look in the address is one of ours: said once the list of them says so, never before, because an old link can
 * name a page that is gone. The list is loaded only when the address names something to start from (and is then there when
 * the form is sent); when it does not come, the form keeps the sentence that is true for everybody.
 */
function useKnownLook(look: string, wanted: boolean): boolean {
  const [known, setKnown] = useState<string | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    import("./start-from").then(
      ({ startFrom }) => {
        if (live && startFrom({ kind: "", look, template: "", accent: "" })?.example) setKnown(look);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [look, wanted]);
  return known === look;
}

/**
 * One field, one button, no password: the email. The next step is the 6-digit code from the email.
 * An address claimed on the homepage comes along and shows as one line (with "Change"); everyone
 * else picks their address in the welcome flow.
 */
export function SignupForm() {
  const t = useTranslations("auth");
  const locale = useLocale();
  // As typed, when the home page's form was sent before its scripts were there: the same address comes of it.
  const prefill = addressFromTyped(useSearchParam("name"));
  // From a prepared page's invite link: the address is theirs, only the email decides.
  const invite = useSearchParam("invite").replace(/[^a-z0-9-]/g, "").slice(0, 64);
  // From an example page ("?kind=journalist"): the new page starts with that kind's template.
  // From the template gallery ("?look=…"): exactly that example's look.
  const kindParam = useSearchParam("kind");
  const lookParam = useSearchParam("look");
  // From the homepage playground ("?template=pulse&accent=ff7a00&display=Juno Kade"): that look and name.
  const templateParam = useSearchParam("template");
  const accentParam = useSearchParam("accent").replace(/[^0-9a-f]/gi, "");
  const displayName = useSearchParam("display").trim().slice(0, 60);
  const asked: Asked = { kind: kindParam, look: lookParam, template: templateParam, accent: accentParam };
  const wanted = Boolean(kindParam || lookParam || templateParam);
  const fromTemplate = useKnownLook(lookParam, wanted);
  const draft = useSyncExternalStore(noop, hasTryDraft, () => false);
  // From someone's invite link (`/i/<code>` → "?ref=<code>"): the program's word is "referral", not the prepared-page `invite`.
  const ref = useSearchParam("ref").toLowerCase().replace(/[^2-9a-hjkmnp-z]/g, "").slice(0, 8);
  const inviter = useInviter(ref);
  const [typed, setTyped] = useState<string | null>(null);
  const username = typed ?? prefill;
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState("");
  const early = useEarlyInput();
  const [errors, setErrors] = useState<Errors>({});
  const [banner, setBanner] = useState<AuthError | "invitedTaken" | null>(null);
  const [busy, setBusy] = useState(false);
  const [request, setRequest] = useState<CodeRequest | null>(null);
  const [demoCode, setDemoCode] = useState<string | undefined>(undefined);
  // The sign-up this form has made: when only its e-mail address was wrong, the page's address moves to the right one.
  const [made, setMade] = useState<{ username: string; email: string; held: string } | null>(null);
  const leaving = useLeaveWhenSignedIn();
  // From an AI assistant that is being connected (ADR 0144): the form says what comes after it.
  const next = useSearchParam("next");
  const connecting = isConnectPath(next);

  const status = useUsernameStatus(username);
  const usernameError = errors.username ?? (username.length >= 3 && status && status !== "ok" && status !== "checking" && status !== "unknown" ? status : undefined);
  // "Free" is only said where it can be known: the demo has no other accounts to ask (D3.5).
  const free = supabaseEnabled && status === "ok";
  const locked = Boolean(invite && prefill);
  // The address field only shows to change the claimed address or when it has a problem.
  const showField = !locked && (editing || Boolean(usernameError));

  // Once it is on the page: unlike a field, it was not there to be focused when the answer came.
  useEffect(() => {
    if (locked && banner) document.getElementById("signup-error")?.focus();
  }, [locked, banner]);

  const showError = (error: AuthError) => {
    const field = FIELD_OF[error];
    // On an invite link the address is a line and no field: what is wrong with it is said by the form.
    if (field === "username" && locked) {
      setBanner(error === "usernameTaken" ? "invitedTaken" : error);
    } else if (field) {
      setErrors({ [field]: error } satisfies Errors);
      if (field === "username") setEditing(true);
      focusLater(`signup-${field}`);
    } else setBanner(error);
  };

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    // The button only looks busy (`Button loading`): a second Enter in the field would ask for a second code.
    if (busy) return;
    const next: Errors = {};
    // Only what can be said here; whether the address is free is the server's answer to this request (a page the team
    // prepared belongs to its owner's e-mail address, whatever the check of the name said).
    if (username) {
      const local = localUsernameStatus(username);
      if (local !== "ok" && locked) {
        setErrors(next);
        showError(local);
        return;
      }
      if (local !== "ok") next.username = local;
    }
    next.email = emailError(email);
    setErrors(next);
    setBanner(null);
    const first = (["username", "email"] as const).find((field) => next[field]);
    if (first) {
      if (first === "username") setEditing(true);
      focusLater(`signup-${first}`);
      return;
    }
    setBusy(true);
    let start: Start | null = null;
    if (wanted) {
      try {
        start = (await import("./start-from")).startFrom(asked);
      } catch {
        // Without it the page would start as another one than the visitor chose: better to say so and try again.
        setBusy(false);
        setBanner("serverError");
        return;
      }
    }
    const signupLocale = locales.find((code) => code === locale) ?? "de";
    const prepared = await lookUpPrepared({ email, username, invite, locale: signupLocale });
    if (prepared.kind === "mismatch" || prepared.kind === "reserved") {
      setBusy(false);
      showError(prepared.kind === "mismatch" ? "inviteMismatch" : "reservedForCreator");
      return;
    }
    const ask = (address: string): CodeRequest => ({
      email: email.trim(),
      locale: signupLocale,
      signUp: {
        username: address,
        prepared: prepared.kind === "match" ? { page: prepared.page, theme: prepared.theme } : undefined,
        invite: invite || undefined,
        start: start ? { kind: start.kind, theme: start.theme, displayName: displayName || undefined } : undefined,
        // Any well-formed code, even while the inviter lookup is on its way or failed: the server keeps
        // it only if it belongs to someone. The lookup only decides the "invited by" line.
        ref: isReferralCode(ref) ? ref : undefined,
        earlier: made?.username === address ? { email: made.email, held: made.held } : undefined,
      },
    });
    const chosen = prepared.kind === "match" ? prepared.username : username;
    let codeRequest = ask(chosen || newProvisionalUsername());
    let result = await accountStore.requestCode(codeRequest);
    // The random address was somebody's after all: another one, without a word (nobody typed it).
    if (!chosen && !result.ok && result.error === "usernameTaken") {
      codeRequest = ask(newProvisionalUsername());
      result = await accountStore.requestCode(codeRequest);
    }
    setBusy(false);
    if (result.ok) {
      setDemoCode(result.demoCode);
      setRequest(codeRequest);
      const address = codeRequest.signUp?.username ?? "";
      // Asked again with the same two, the sign-up stands already, and only its first answer says that this form made it.
      if (result.held && (made?.username !== address || made.email !== codeRequest.email)) setMade({ username: address, email: codeRequest.email, held: result.held });
    } else showError(result.error);
  };

  if (request) {
    return (
      <CodeStep
        email={request.email}
        intent="signUp"
        demoCode={demoCode}
        // A correct code signs in; useLeaveWhenSignedIn then opens the welcome flow.
        onVerify={(code) => accountStore.verifyCode({ ...request, code })}
        onResend={async () => {
          const result = await accountStore.requestCode(request);
          if (result.ok) setDemoCode(result.demoCode);
          return result;
        }}
        onChangeEmail={() => {
          setRequest(null);
          setDemoCode(undefined);
          focusLater("signup-email");
        }}
      />
    );
  }

  return (
    <>
      {invite ? <AuthHeading title={t("signup.preparedTitle")} lead={t("signup.preparedLead")} /> : <AuthHeading title={t(connecting ? "signup.connectTitle" : "signup.title")} lead={t(connecting ? "signup.connectLead" : fromTemplate ? "signup.fromTemplate" : "signup.lead")} />}
      {/* The page built in "Try it", in sight while signing up (only when there is one). */}
      {draft && !invite ? <DraftThumbnail /> : null}
      <form method="dialog" noValidate onSubmit={(event) => void submit(event)} className="grid grid-cols-1 gap-4">
        <FormError id="signup-error" message={banner ? t(`errors.${banner}`) : null} />
        {username && !showField ? (
          // The address claimed on the homepage (or reserved by an invite), as one quiet line.
          <div className="flex min-h-control-lg items-center gap-3 rounded-lg border border-line px-4 py-2 text-small" data-claimed-address>
            <Icon icon={icons.link} size="sm" className="shrink-0 text-fg-tertiary" />
            {/* The whole address, on as many lines as it needs (30 characters at 320 px); what is known of it beside or under it. */}
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
              <bdi id="signup-address" dir="ltr" className="min-w-0 font-medium wrap-anywhere text-fg">
                {pageAddress(username)}
              </bdi>
              {/* There before its words are, so they are read out; out of the row while it is empty. */}
              <span role="status" className="empty:sr-only">
                {(locked && banner !== "invitedTaken") || free ? (
                  <Badge tone="success">
                    <Icon icon={icons.success} size="xs" />
                    {t(locked ? "fields.addressReserved" : "fields.addressFree")}
                  </Badge>
                ) : null}
              </span>
            </div>
            {locked ? null : (
              <button
                type="button"
                onClick={() => {
                  setEditing(true);
                  focusLater("signup-username");
                }}
                aria-describedby="signup-address"
                className="-me-2 inline-flex min-h-touch-target min-w-touch-target shrink-0 items-center justify-center rounded-full px-2 font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring active:bg-pressed"
              >
                {t("fields.changeAddress")}
              </button>
            )}
          </div>
        ) : null}
        {showField ? (
          <TextField
            id="signup-username"
            label={t("fields.username")}
            variant="filled"
            size="xl"
            ltr
            leading={`${CREATOR_DOMAIN}/`}
            value={username}
            onChange={(event) => {
              setTyped(event.target.value.toLowerCase());
              setErrors((current) => ({ ...current, username: undefined }));
            }}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={30}
            error={usernameError ? t(`errors.${usernameError}`) : undefined}
            hint={
              free ? (
                <span className="flex items-start gap-2 text-success-strong">
                  <Icon icon={icons.success} size="sm" className="mt-0.5 shrink-0" />
                  <span className="min-w-0 wrap-anywhere">{t("fields.usernameOk", { name: username })}</span>
                </span>
              ) : (
                t("fields.usernameHint")
              )
            }
          />
        ) : null}
        {inviter ? (
          // Who invited them, as one quiet line: not a field, so the sign-up keeps its one field (ADR 0039).
          <div className="flex min-h-control-lg items-center gap-3 rounded-lg border border-line px-4 text-small">
            <Icon icon={icons.invite} size="sm" className="shrink-0 text-fg-tertiary" />
            <span className="min-w-0 flex-1 truncate text-start text-fg">
              {inviter.name ? <WithName message={(name) => t("signup.invitedBy", { name })} name={inviter.name} /> : t("signup.invited")}
            </span>
          </div>
        ) : null}
        <TextField
          ref={early(setEmail)}
          id="signup-email"
          label={t("fields.email")}
          hideLabel
          placeholder={t("fields.email")}
          variant="filled"
          size="xl"
          ltr
          type="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setErrors((current) => ({ ...current, email: undefined }));
          }}
          autoComplete="email"
          inputMode="email"
          required
          error={errors.email ? t(`errors.${errors.email}`) : undefined}
        />
        <Button type="submit" variant="primary" size="cta" block loading={busy || leaving}>
          {t(connecting ? "code.submit" : "signup.submit")}
        </Button>
        {/* The terms and the privacy policy as links in the sentence (<terms>…</terms>, <privacy>…</privacy> in the message). */}
        <p className="text-caption text-pretty text-fg-secondary">
          {t.rich("signup.terms", {
            terms: (chunks) => (
              <LegalWord href="/agb" locale={locale}>
                {chunks}
              </LegalWord>
            ),
            privacy: (chunks) => (
              <LegalWord href="/datenschutz" locale={locale}>
                {chunks}
              </LegalWord>
            ),
          })}
        </p>
        {inviter ? (
          // What the inviter will see of them: the page name, never the email (GDPR, ADR 0064).
          <p className="text-caption text-pretty text-fg-secondary">
            {inviter.name ? <WithName message={(name) => t("signup.invitedNote", { name })} name={inviter.name} /> : t("signup.invitedNoteAnon")}
          </p>
        ) : null}
      </form>
      <p className="text-center text-small text-fg-secondary">
        {t("signup.haveAccount")}{" "}
        <IntentLink href={withNext("/login", next)} className="-mx-2 inline-flex min-h-touch-target items-center rounded-full px-2 font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring active:bg-pressed">
          {t("signup.login")}
        </IntentLink>
      </p>
    </>
  );
}
