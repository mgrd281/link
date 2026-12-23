"use client";

import type { BlockOf, MediaKit } from "@linkyo/blocks";
import { kitChecklist, kitReadiness, kitStale, storedKit } from "@linkyo/blocks/media-kit";
import { Badge, Button, cn, footerIcon, Icon, icons, legalIcon, mediaKitIcon, onHoldIcon, riskIcon, toast, todoIcon } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

import { accountStore } from "@/features/account/store";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { kitDate } from "@/features/media-kit/format";
import { kitAddress, kitUrl } from "@/lib/page-url";

import { newBlockId } from "../blocks";
import { legalStatus } from "../legal";
import { ListGroup, ListRow } from "../list";
import { NAV_ANCHORS } from "../routes";
import { Tile } from "../tile";
import { CopyLinkButton, QrButton, ShareToolRow, useShareLink } from "../share-tools";
import { useSite } from "../site-context";

import { SwitchRow } from "../switch-row";
import { kitButtons, kitLive } from "./kit-live";
import { OWNER_KIT_HREF, PageWords } from "./kit-preview";
import { pagePart } from "./kit-words";

/** Where the fix buttons lead: the business e-mail field, and the first account still without its number (or "Add account"). */
export const KIT_EMAIL_FIELD = "kit-email";
export const kitReachTarget = (kit: MediaKit | undefined): string => {
  const waiting = kit?.reach?.find((account) => account.value === undefined);
  return waiting ? kitRowId(waiting.id) : KIT_REACH_ADD;
};
export const kitRowId = (id: string): string => `kit-row-${id}`;
export const KIT_REACH_ADD = "kit-reach-add";
/** The footer link's switch: where focus goes when a row of "On your page" goes away under it. */
export const KIT_FOOTER_SWITCH = "kit-footer-link";

/** Brings a field or row into view and gives it focus, as the section panel does. */
function lead(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
  target.focus({ preventScroll: true });
}

/**
 * What the kit's status says, as a badge: the switch's state, and whether brands can open the kit (`hidden`: not
 * while the team hides it). Green where it does what the switch says (the demo too), amber while switched on but
 * closed to brands, outlined while off; the words carry it, the colour only repeats them. Beside the status group's
 * title, and as the overview's first value on phones (`data` marks the group's own).
 */
export function KitStateBadge({ hidden, ...data }: { hidden: boolean; [data: `data-${string}`]: string }) {
  const t = useTranslations("app.mediaKit.status");
  const { doc } = useSite();
  const real = !accountStore.demo;
  const live = kitLive(doc.profile, hidden);
  const on = doc.profile.mediaKit?.on === true;
  return (
    <Badge {...data} tone={!on ? "outline" : live || !real ? "success" : "warning"} dot>
      {t(!on ? "off" : real && live ? "public" : "on")}
    </Badge>
  );
}

/** Stores a change of the kit as one step of the page's history (one undo), only what differs from the defaults. */
export function useKitChange(): { kit: MediaKit; change: (patch: Partial<MediaKit>) => void } {
  const { doc, dispatch } = useSite();
  const kit = doc.profile.mediaKit ?? {};
  return {
    kit,
    change: (patch) => {
      // Only what differs from the defaults is stored (`storedKit`): switching off removes `on`.
      const next = storedKit({ ...kit, ...patch });
      if (JSON.stringify(next) === JSON.stringify(doc.profile.mediaKit)) return;
      dispatch({ type: "profile", patch: { mediaKit: next } });
    },
  };
}

/** A fix button inside a message: its words wrap when the line is too short for them. */
const FIX_BUTTON = "h-auto min-h-control-sm max-w-full whitespace-normal py-1 text-start";

/**
 * A message under the switch: what stands in the way, and a button to each fix. `role="alert"`: it follows a tap, or
 * says that a kit already switched on has lost what brands need. A tap on a switch that cannot turn on yet is a step
 * still to take (amber); a kit switched on without an address or a number is broken (red).
 */
function Needs({ words, email, reach, kit, tone }: { words: string[]; email: string | null; reach: string | null; kit: MediaKit; tone: "warning" | "danger" }) {
  return (
    <li className="px-4 pb-4 first:pt-4">
      <div role="alert" className={cn("grid gap-3 rounded-md p-3 text-small", tone === "warning" ? "bg-warning-subtle text-warning-strong" : "bg-danger-subtle text-danger-strong")}>
        <p className="flex items-start gap-2">
          <Icon icon={icons.error} size="sm" className="mt-0.5 shrink-0" />
          <span className="grid gap-1">
            {words.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </span>
        </p>
        {/* Under the words, at their indent; a label longer than the line ("Geschäftliche E-Mail hinzufügen" at
            320 px) wraps inside its button instead of running past the message. */}
        <div className="flex flex-wrap gap-2 ps-6">
          {email ? (
            <Button size="sm" variant="secondary" className={FIX_BUTTON} onClick={() => lead(KIT_EMAIL_FIELD)}>
              {email}
            </Button>
          ) : null}
          {reach ? (
            <Button size="sm" variant="secondary" className={FIX_BUTTON} onClick={() => lead(kitReachTarget(kit))}>
              {reach}
            </Button>
          ) : null}
        </div>
      </div>
    </li>
  );
}

/**
 * A quiet line inside the group (the kit's freshness, the team's decision), with an optional action. Inset on every
 * side when it opens the group, so it never touches the group's edge.
 */
function NoteRow({ icon, tone, children, action, ...data }: { icon: typeof icons.error; tone: "warning" | "danger"; children: ReactNode; action?: ReactNode; [data: `data-${string}`]: string }) {
  return (
    <li className="px-4 pb-4 first:pt-4" {...data}>
      <div className={cn("grid gap-3 rounded-md p-3 text-small", tone === "warning" ? "bg-warning-subtle text-warning-strong" : "bg-danger-subtle text-danger-strong")}>
        <p className="flex items-start gap-2">
          <Icon icon={icon} size="sm" className="mt-0.5 shrink-0" />
          <span>{children}</span>
        </p>
        {action ? <div className="ps-6">{action}</div> : null}
      </div>
    </li>
  );
}

/**
 * The kit's status (ADR 0095): the switch that publishes it, gated by what brands need (an address to write to and
 * an account with its number), what stands in the way or broke since, the team's decision when it hid the kit, a
 * paused page, the freshness of the numbers, what brands look for, and the imprint brands expect. One undo step per
 * change.
 *
 * "Public" means brands can open it (`kitLive`): switched on, the page not paused, the kit not hidden by the team
 * (`hidden`, read once by the screen). Switched on without that, it says "On", and nothing hands out its address.
 */
export function KitStatusGroup({ hidden, onUpdateNumbers }: { hidden: boolean; onUpdateNumbers: () => void }) {
  const t = useTranslations("app.mediaKit");
  const tVisibility = useTranslations("app.visibility");
  const locale = useLocale() as Locale;
  const { doc, account, site } = useSite();
  const { kit, change } = useKitChange();
  const real = !accountStore.demo;
  const { copy } = useShareLink(account.username, kitUrl(account.username), kitAddress(account.username));
  const on = kit.on === true;
  const paused = doc.profile.visibility?.paused === true;
  const live = kitLive(doc.profile, hidden);
  const ready = kitReadiness(doc);
  const isReady = ready.email && ready.reach;
  // A tap on the switch while something is missing: it stays off and says what, until both are there.
  const [tried, setTried] = useState(false);
  const needs = tried && !on && !isReady;
  const broken = on && !isReady;
  const checklist = kitChecklist(doc);
  const stale = kitStale(kit);
  const staleDate = kit.reachAsOf ? kitDate(kit.reachAsOf, locale, "long") : null;
  const content = Object.keys(kit).some((key) => key !== "on" && key !== "footerLink" && key !== "headline");

  const flip = (next: boolean) => {
    if (next && !isReady) {
      setTried(true);
      return;
    }
    setTried(false);
    change({ on: next });
    if (!next) toast({ title: t("status.turnedOff") });
    // Public only where brands can open it: the demo has no public page, a paused page or a hidden kit answers "not found".
    else if (real && !paused && !hidden) toast({ title: t("status.published"), tone: "success", action: { label: t("status.copy"), onAction: () => void copy() } });
    else toast({ title: t("status.switchedOn"), ...(paused ? { description: t("status.paused") } : hidden ? { description: t("status.hiddenShort") } : {}) });
  };

  const missing = (words: (key: "email" | "reach") => string) => [...(ready.email ? [] : [words("email")]), ...(ready.reach ? [] : [words("reach")])];
  // Off and not ready yet: the line says what the switch waits for, before a tap has to (after a tap, the alert
  // under it says so, with a button to each, and the line goes back to what "off" means).
  const waiting = ready.email ? "reach" : ready.reach ? "email" : "both";
  const hint = !on ? (isReady || needs ? t("status.switchHint") : t("status.switchHintNeeds", { missing: waiting })) : !real ? t("status.switchHintDemo") : live ? t("status.switchHintOn") : t("status.switchHintBlocked");

  return (
    <ListGroup
      title={t("sections.status")}
      titleId={NAV_ANCHORS.kitStatus}
      trailing={<KitStateBadge hidden={hidden} data-kit-state="" />}
      footer={!on && content && isReady ? t("status.ready") : undefined}
    >
      {hidden ? (
        <NoteRow icon={riskIcon} tone="danger">
          {t("status.hidden")}
        </NoteRow>
      ) : null}
      {on && paused ? (
        <NoteRow
          data-kit-paused=""
          icon={onHoldIcon}
          tone="warning"
          action={
            <Button asChild size="sm" variant="secondary">
              <Link href="/app/settings/visibility">
                {tVisibility("title")}
                <Icon icon={icons.next} size="sm" />
              </Link>
            </Button>
          }
        >
          {t("status.paused")}
        </NoteRow>
      ) : null}
      <SwitchRow id="kit-switch" icon={mediaKitIcon} label={t("status.switch")} description={hint} checked={on} onChecked={flip} />
      {needs ? <Needs tone="warning" kit={kit} words={missing((key) => t(key === "email" ? "errors.needsEmail" : "errors.needsReach"))} email={ready.email ? null : t("needs.email")} reach={ready.reach ? null : t("needs.reach")} /> : null}
      {broken ? <Needs tone="danger" kit={kit} words={missing((key) => t(key === "email" ? "status.brokenEmail" : "status.brokenReach"))} email={ready.email ? null : t("needs.email")} reach={ready.reach ? null : t("needs.reach")} /> : null}
      {stale && staleDate ? (
        <NoteRow
          icon={icons.refresh}
          tone="warning"
          action={
            <Button size="sm" variant="secondary" icon={icons.refresh} onClick={onUpdateNumbers}>
              {t("reach.update")}
            </Button>
          }
        >
          {t("status.stale", { date: staleDate })}
        </NoteRow>
      ) : null}
      <Checklist items={checklist} />
      {legalStatus(site.legal) === "complete" ? null : (
        <ListRow icon={legalIcon} title={t("status.legalLink")} subtitle={t("status.legalHint")} subtitleWrap href="/app/settings/legal" />
      )}
    </ListGroup>
  );
}

/**
 * "What brands look for": each part done or still open, in words and shape (never colour alone). No score. From `lg`:
 * a phone's overview (`KitOverview`) says the same, part by part, at the top of the screen.
 */
function Checklist({ items }: { items: ReturnType<typeof kitChecklist> }) {
  const t = useTranslations("app.mediaKit");
  const parts = [
    ["reach", items.reach],
    ["collabs", items.collabs],
    ["work", items.work],
    ["offer", items.offer],
    ["audience", items.audience],
  ] as const;
  return (
    <li className="relative grid gap-2 px-4 py-3 max-lg:hidden before:absolute before:start-4 before:end-0 before:top-0 before:border-t before:border-line">
      <p className="text-small font-semibold text-fg-secondary">{t("checklist.title")}</p>
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari (VoiceOver) drops the list semantics without it */}
      <ul role="list" data-kit-checklist className="flex flex-wrap gap-x-4 gap-y-2">
        {parts.map(([key, done]) => (
          <li key={key} data-done={done ? "" : undefined} className={cn("inline-flex items-center gap-2 text-small", done ? "text-fg" : "text-fg-secondary")}>
            <Icon icon={done ? icons.success : todoIcon} size="sm" className={done ? "text-success-strong" : "text-fg-tertiary"} />
            {t(`sections.${key}`)}
            <span className="sr-only">: {t(done ? "checklist.done" : "checklist.todo")}</span>
          </li>
        ))}
      </ul>
    </li>
  );
}

/**
 * Where the kit lives and how to hand it out (real accounts): its address with Copy, Share, its QR code, and the
 * way to open it, while brands can open it (`kitLive`). A kit that is off, on a paused page or hidden by the team
 * answers "not found", so its address is shown but never handed out, and "Open" shows the owner's full view
 * instead. The address wraps at its seams, never cut off. The demo has no public address: a note, and the full view.
 */
export function KitAddressGroup({ hidden }: { hidden: boolean }) {
  const t = useTranslations("app.mediaKit");
  const { account, doc } = useSite();
  const { share } = useShareLink(account.username, kitUrl(account.username), kitAddress(account.username));
  const live = kitLive(doc.profile, hidden);
  const target = { url: kitUrl(account.username), address: kitAddress(account.username) };

  if (accountStore.demo) {
    return (
      <ListGroup title={t("status.address")} footer={t("status.demoNote")}>
        <ListRow icon={icons.preview} title={t("status.open")} href={OWNER_KIT_HREF} />
      </ListGroup>
    );
  }
  return (
    <ListGroup title={t("status.address")}>
      <li className="flex min-h-control-lg items-center gap-4 px-4 py-2 lg:pointer-fine:min-h-touch-target">
        <Tile icon={icons.link} />
        {/* An address reads left to right in every language; in Arabic it still hugs the start (right). It breaks
            after a slash where it must, and inside a long name only as a last resort. */}
        <p dir="ltr" data-kit-address className={cn("min-w-0 flex-1 wrap-anywhere text-start text-body font-semibold rtl:text-right", live ? "text-fg" : "text-fg-secondary")}>
          {target.address}
        </p>
        {live ? <CopyLinkButton username={account.username} target={target} /> : null}
      </li>
      {live ? (
        <>
          <li className="relative before:absolute before:start-16 before:end-0 before:top-0 before:border-t before:border-line">
            <ShareToolRow icon={icons.share} label={t("status.share")} onClick={share} />
          </li>
          <li className="relative before:absolute before:start-16 before:end-0 before:top-0 before:border-t before:border-line">
            <QrButton url={target.url} address={target.address} fileName={`${account.username}-media-kit`} appearance="row" />
          </li>
          {/* The public kit opens in a new tab: the arrow that leaves the dashboard, not the chevron. */}
          <ListRow icon={mediaKitIcon} title={t("status.open")} href={target.url} external accessory={<Icon icon={icons.external} size="sm" className="text-fg-tertiary" />} />
        </>
      ) : (
        <ListRow icon={icons.preview} title={t("status.open")} href={OWNER_KIT_HREF} />
      )}
    </ListGroup>
  );
}

/** The row that goes away under focus hands it to the footer link's switch, just before it. */
const focusFooterSwitch = () => requestAnimationFrame(() => document.getElementById(KIT_FOOTER_SWITCH)?.focus());

/**
 * The way in from the page: the small footer link (on unless switched off; it shows only while brands can open the
 * kit, so while the kit is off its switch keeps the choice, says when the link appears and does nothing) and, for real
 * accounts, a button of its own at the end of the page, offered while the kit can be opened and nothing on the page
 * leads to it yet (a button switched off on the page is switched on again, never added twice). While the kit cannot
 * be opened, a button to it that visitors still see gets a note and "Hide the button": it would lead to "not found".
 * Each is one step of the page's history, with a toast to take it back. The page's words are in the page's language,
 * marked with it.
 */
export function KitOnPageGroup({ hidden }: { hidden: boolean }) {
  const t = useTranslations("app");
  const { doc, account, dispatch, latest } = useSite();
  const { kit, change } = useKitChange();
  const url = kitUrl(account.username);
  const real = !accountStore.demo;
  // A paused page shows visitors no buttons at all: only a kit that is off or hidden leaves one leading nowhere.
  const reachable = kit.on === true && !hidden;
  const buttons = kitButtons(doc.blocks, url);
  const dead = real && !reachable ? buttons.shown[0] : undefined;
  const lang = pagePart(doc.profile.locale);

  const addButton = (title: string) => {
    const before = latest();
    const resting = buttons.hidden[0];
    let undo: () => void;
    if (resting) {
      dispatch({ type: "update", id: resting.id, patch: { visible: true } });
      undo = () => dispatch({ type: "update", id: resting.id, patch: { visible: false } });
    } else {
      const block: BlockOf<"link"> = { id: newBlockId("link"), type: "link", visible: true, highlight: false, title, url, icon: "briefcase" };
      dispatch({ type: "add", block, index: doc.blocks.length });
      undo = () => dispatch({ type: "removeIds", ids: [block.id] });
    }
    // The row goes away once the page links to the kit.
    focusFooterSwitch();
    toast({ title: t("mediaKit.status.buttonAdded"), tone: "success", undoable: { before }, action: { label: t("undo"), onAction: undo } });
  };

  const hideButton = (id: string) => {
    const before = latest();
    dispatch({ type: "update", id, patch: { visible: false } });
    // The note goes with the button.
    focusFooterSwitch();
    toast({
      title: t("mediaKit.status.buttonHidden"),
      undoable: { before },
      action: { label: t("undo"), onAction: () => dispatch({ type: "update", id, patch: { visible: true } }) },
    });
  };

  // The kit's own words come in the page's language (`PageWords`): what visitors will read on the page.
  return (
    <PageWords>
      {(words) => (
        <ListGroup title={t("mediaKit.status.onPage")}>
          <SwitchRow
            id={KIT_FOOTER_SWITCH}
            icon={footerIcon}
            label={t("mediaKit.status.footerLink")}
            description={kit.on === true ? t.rich("mediaKit.status.footerLinkHint", { label: words("footerLink"), page: lang }) : t("mediaKit.status.footerLinkOff")}
            checked={kit.footerLink !== false}
            busy={kit.on !== true}
            onChecked={(next) => change({ footerLink: next })}
          />
          {real && reachable && buttons.shown.length === 0 ? (
            <ListRow
              icon={icons.add}
              title={t("mediaKit.status.addButton")}
              subtitle={t.rich("mediaKit.status.addButtonHint", { label: words("label"), page: lang })}
              subtitleWrap
              onClick={() => addButton(words("label"))}
              accessory="none"
            />
          ) : null}
          {dead ? (
            <NoteRow
              data-kit-dead-button=""
              icon={icons.error}
              tone="warning"
              action={
                <Button size="sm" variant="secondary" icon={icons.hide} onClick={() => hideButton(dead.id)}>
                  {t("mediaKit.status.hideButton")}
                </Button>
              }
            >
              {t("mediaKit.status.buttonDead")}
            </NoteRow>
          ) : null}
        </ListGroup>
      )}
    </PageWords>
  );
}
