"use client";

import {
  APP_PRICING,
  APP_STORES,
  CONTACT_KINDS,
  detectLink,
  LINK_CODE_MAX,
  LINK_ICONS,
  NO_IMAGE,
  normalizeUrl,
  PLATFORMS,
  SECTION_ACTION_LABEL_MAX,
  VIDEO_PLAYBACK,
  type AppPricing,
  type AppStore,
  type Block,
  type BlockOf,
  type ContactKind,
  type CreatorKind,
  type LinkIcon,
  type Page,
  type Platform,
  type VideoPlayback,
} from "@linkyo/blocks";
import { eventEnded } from "@linkyo/blocks/events";
import { releaseDaysLeft } from "@linkyo/blocks/release";
import { MAX_EVENT_DATES, MAX_GALLERY_IMAGES } from "@linkyo/blocks/rules";
import { Badge, Button, Icon, icons, Select } from "@linkyo/ui";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

import { isShowDate } from "@/features/directions/editor/state";
import { platformName } from "@/features/directions/shared/platforms";
import { STORE_NAMES } from "@/features/directions/shared/stores";

import { BookingFields } from "./bookings/booking-fields";
import { ChipsInput } from "./chips-input";
import { SignUpNote } from "./fans/sign-up-note";
import { feedLabel } from "./event-feeds/feed-messages";
import { SiteFeedPanel } from "./event-feeds/site-feed-panel";
import { FormSection, ImageInput, Repeater, TextAreaInput, TextInput, UrlInput } from "./form";
import { GalleryFields } from "./gallery-fields";
import { fetchLinkMetadata, installCommand } from "./metadata";
import { MusicLookupLazy } from "./music-lookup/lookup-lazy";
import { inPage, type FieldErrors } from "./page-rules";
import { imageWithPicture, shortWithPoster } from "./picture-clip";
import { ProjectForm } from "./project-form";
import { ReachInput } from "./reach-input";
import { isReachWay, reachFrom, shapeWay } from "./reach";
import { FOLD_FROM } from "./repeater-fold";
import { byDate, showMissing, ticketLabel } from "./show-order";
import { canCopyShow, pastShowsRemoval, showDateHint, showsState, withShowCopy } from "./shows";
import { useSite } from "./site-context";
import { SwitchRow } from "./switch-row";
import { yearOf } from "./year";

const noImage = { src: NO_IMAGE, alt: "" };

/**
 * Values for the error messages that name a number: the caps of the list blocks (ADR 0096), from rules.ts, so the
 * words follow the code.
 */
const ERROR_VALUES: Record<string, Record<string, number>> = {
  "limits.galleryTooMany": { max: MAX_GALLERY_IMAGES },
  "limits.eventsTooMany": { max: MAX_EVENT_DATES },
};
const platformOptions = PLATFORMS.map((value) => ({ value, label: platformName(value) }));

/** The platform a pasted URL belongs to, when we recognise it. */
const platformOf = (url: string): Platform | null => {
  const found = detectLink(url)?.platform;
  return found && (PLATFORMS as readonly string[]).includes(found) ? (found as Platform) : null;
};

/** Store names are the stores' own (the same in every language), except "Web". */

/** The store a pasted address belongs to: Apple's, Google's, or the web. */
const storeOf = (url: string): AppStore => {
  const platform = detectLink(url)?.platform;
  return platform === "appstore" || platform === "googleplay" ? platform : "web";
};

/** A GitHub link → owner, repository and (for a skill) its folder; null for anything else. */
const repoOf = (url: string): { owner: string; repo: string; path: string } | null => {
  const found = detectLink(url);
  if (found?.type !== "repo" || !found.id) return null;
  const [owner = "", repo = "", ...folders] = found.id.split("/");
  return { owner, repo, path: folders.join("/") };
};

const toLocalInput = (iso: string | undefined) => {
  if (!iso) return "";
  const date = new Date(iso);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};
const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : undefined);

const LIVE_PLATFORMS = ["tiktok", "instagram", "youtube", "twitch", "kick"] as const;

/** How long the address has to stay unchanged before it names the link (typing is not finished before). */
const TITLE_DELAY = 600;

/**
 * A new link names itself: once its address has stayed put for a moment and the title is still empty,
 * the title becomes the site's name ("milaaurel.com"), and then the page's real title when our server
 * knows it (songs, videos, apps). A title the creator typed is never replaced; one we filled in follows
 * a corrected address.
 */
function useLinkTitle(block: Block, onChange: (block: Block) => void, creating: boolean) {
  // The latest block and callback, for the timer and the answer that arrive after this render.
  const latest = useRef({ block, onChange });
  useEffect(() => {
    latest.current = { block, onChange };
  });
  // The title this hook filled in last, so it can tell it apart from one the creator typed.
  const filled = useRef<string | null>(null);
  const url = creating && block.type === "link" ? block.url : null;
  useEffect(() => {
    if (url === null) return;
    // Replies that arrive after the sheet closed or the address changed are dropped.
    let live = true;
    const timer = window.setTimeout(() => {
      const current = latest.current.block;
      if (current.type !== "link" || (current.title.trim() && current.title !== filled.current)) return;
      const address = normalizeUrl(current.url);
      if (!address || !/^https?:$/.test(address.protocol)) return;
      const site = address.hostname.replace(/^www\./, "");
      filled.current = site;
      if (current.title !== site) latest.current.onChange({ ...current, title: site });
      // Our server only knows titles for platforms it recognises (it answers nothing for other sites).
      if (!detectLink(address.toString())?.platform) return;
      void fetchLinkMetadata(address.toString()).then((meta) => {
        if (!live) return;
        const now = latest.current.block;
        if (!meta?.title || now.type !== "link" || now.title !== site) return;
        filled.current = meta.title;
        latest.current.onChange({ ...now, title: meta.title });
      });
    }, TITLE_DELAY);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [url]);
}

/** Today (+days) at hh:00 in the creator's own time, as an ISO timestamp. */
const atHour = (days: number, hour: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
};

/**
 * The edit form for a block. One column, labels above fields, errors under the field that needs
 * attention. Every change is a draft that the live preview shows immediately.
 */
export function BlockForm({
  block,
  onChange: handOn,
  errors,
  creating = false,
  attempt = 0,
  onBusy,
}: {
  block: Block;
  onChange: (block: Block) => void;
  errors: FieldErrors;
  creating?: boolean;
  /** The editor's failed saves (`editor.failedSaves`): a long list opens its first item to fix after each one. */
  attempt?: number;
  /** Told while photos are being prepared (`editor.setBusy`), so Save waits for them (ADR 0096). */
  onBusy?: ((busy: boolean) => void) | undefined;
}) {
  const t = useTranslations("app.fields");
  const tErr = useTranslations("app.errors");
  const tPortfolio = useTranslations("app.portfolio");
  const tLimits = useTranslations("app.limits");
  const { doc, site } = useSite();
  // Every draft is checked against the page it is edited on (a taken address, a second contact block).
  const onChange = (next: Block) => handOn(inPage(next, doc.blocks));
  useLinkTitle(block, onChange, creating);
  const err = (path: string) => {
    const key = errors[path];
    if (!key) return undefined;
    if (key.startsWith("portfolio.")) return tPortfolio(key.slice("portfolio.".length) as "slugTaken");
    // A list over its block's cap (an imported file or a hand-made page): the words name the cap (ADR 0096).
    if (key.startsWith("limits.")) return tLimits(key.slice("limits.".length) as "galleryTooMany", ERROR_VALUES[key]);
    return tErr(key as "required");
  };
  const set = <B extends Block>(current: B, patch: Partial<B>) => onChange({ ...current, ...patch });
  const kind = site.kind as CreatorKind | undefined;

  const featured = (current: Block) =>
    "title" in current && current.type !== "header" && current.type !== "newsletter" ? (
      <SwitchRow label={t("highlight")} description={t("highlightHint")} checked={current.highlight} onChecked={(highlight) => onChange({ ...current, highlight })} />
    ) : null;
  const affiliate = (current: BlockOf<"link"> | BlockOf<"card"> | BlockOf<"product"> | BlockOf<"app">) => (
    <SwitchRow label={t("affiliate")} description={t("affiliateHint")} checked={current.affiliate ?? false} onChecked={(value) => set(current, { affiliate: value })} />
  );

  let fields: ReactNode;
  switch (block.type) {
    case "link":
      // People arrive with the address, not a title: the address comes first (and fills in the title),
      // and what most links never need waits behind "More options".
      fields = (
        <>
          <UrlInput label={t("url")} value={block.url} onValue={(url) => set(block, { url })} error={err("url")} />
          <TextInput label={t("title")} value={block.title} onValue={(title) => set(block, { title })} maxLength={120} error={err("title")} />
          {featured(block)}
          <Disclosure summary={t("moreOptions")}>
            <TextInput label={t("subtitle")} hint={t("subtitleHint")} value={block.subtitle ?? ""} onValue={(subtitle) => set(block, { subtitle: subtitle || undefined })} maxLength={80} />
            {/* A code visitors copy under the button (ADR 0094): kept as typed (some shops tell cases apart), trimmed. */}
            <TextInput
              label={t("linkCode")}
              hint={t("linkCodeHint")}
              value={block.code ?? ""}
              onValue={(code) => set(block, { code: code.trim() || undefined })}
              maxLength={LINK_CODE_MAX}
              error={err("code")}
              ltr
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
            />
            <Select<LinkIcon | "auto">
              size="auto"
              label={t("icon")}
              value={block.icon ?? "auto"}
              onValueChange={(icon) => onChange(icon === "auto" ? { ...block, icon: undefined } : { ...block, icon })}
              options={[{ value: "auto", label: t("iconAuto") }, ...LINK_ICONS.map((icon) => ({ value: icon, label: t(`icons.${icon}`) }))]}
            />
            <ImageInput label={t("thumbnail")} kind="thumb" image={block.thumbnail} onImage={(thumbnail) => onChange(thumbnail ? { ...block, thumbnail } : { ...block, thumbnail: undefined })} withAlt={false} />
            <TextInput label={t("badge")} hint={t("badgeHint")} value={block.badge ?? ""} onValue={(badge) => set(block, { badge: badge || undefined })} maxLength={16} />
            {affiliate(block)}
          </Disclosure>
        </>
      );
      break;
    case "card":
      fields = (
        <>
          <ImageInput label={t("image")} image={block.image} onImage={(image) => set(block, { image: image ?? noImage })} error={err("image.src")} />
          <TextInput label={t("title")} value={block.title} onValue={(title) => set(block, { title })} maxLength={120} error={err("title")} />
          <TextAreaInput label={t("description")} value={block.description ?? ""} onValue={(description) => set(block, { description: description || undefined })} max={240} />
          <UrlInput label={t("url")} value={block.url} onValue={(url) => set(block, { url })} error={err("url")} />
          {featured(block)}
          {affiliate(block)}
        </>
      );
      break;
    case "header": {
      // The section's one action (ADR 0094, audit item 25): its words and where it leads. Both empty is none; one
      // without the other waits with an error under the field that is missing.
      const action = (patch: Partial<NonNullable<BlockOf<"header">["action"]>>) => {
        const next = { label: block.action?.label ?? "", url: block.action?.url ?? "", ...patch };
        set(block, { action: next.label.trim() === "" && next.url.trim() === "" ? undefined : next });
      };
      fields = (
        <>
          <TextInput label={t("sectionTitle")} hint={t("sectionHint")} value={block.title} onValue={(title) => set(block, { title })} maxLength={80} error={err("title")} />
          <FormSection title={t("sectionAction")} description={t("sectionActionHint")}>
            <TextInput label={t("sectionActionLabel")} value={block.action?.label ?? ""} onValue={(label) => action({ label })} maxLength={SECTION_ACTION_LABEL_MAX} error={err("action.label")} />
            <UrlInput label={t("url")} value={block.action?.url ?? ""} onValue={(url) => action({ url })} error={err("action.url")} />
          </FormSection>
        </>
      );
      break;
    }
    case "text":
      fields = <TextAreaInput label={t("text")} value={block.text} onValue={(text) => set(block, { text })} max={2000} rows={6} error={err("text")} />;
      break;
    case "divider":
      fields = <p className="text-small text-fg-secondary">{t("dividerHint")}</p>;
      break;
    case "socials":
      fields = (
        <FormSection title={t("profiles")} description={t("profilesHint")}>
          <Repeater<BlockOf<"socials">["items"][number]>
            items={block.items}
            onItems={(items) => set(block, { items })}
            make={() => ({ platform: "instagram", url: "" })}
            max={12}
            itemLabel={(item) => platformName(item.platform)}
            addLabel={t("addProfile")}
            render={(item, update, index) => (
              <>
                <UrlInput
                  label={t("url")}
                  value={item.url}
                  onValue={(url) => update({ ...item, url, platform: platformOf(url) ?? item.platform })}
                  error={err(`items.${index}.url`)}
                />
                <Select size="auto" label={t("platform")} value={item.platform} onValueChange={(platform) => update({ ...item, platform })} options={platformOptions} />
              </>
            )}
          />
        </FormSection>
      );
      break;
    case "image":
      fields = (
        <>
          {/* A picture with a moving picture over it (ADR 0024): new words keep the clip, a new picture drops it
              (`imageWithPicture`); the link never touches it. */}
          <ImageInput
            label={t("image")}
            image={block.image}
            onImage={(image) => onChange(imageWithPicture(block, image ?? noImage))}
            error={err("image.src")}
            hint={block.motion ? t("clipHint") : undefined}
          />
          <UrlInput label={t("urlOptional")} value={block.url ?? ""} onValue={(url) => set(block, { url: url || undefined })} error={err("url")} />
        </>
      );
      break;
    case "gallery":
      // Many photos at once, applied one by one to the latest draft while Save waits (ADR 0096). Keyed by the block:
      // another gallery (the Add sheet's next form) starts without the last one's batch.
      fields = <GalleryFields key={block.id} block={block} onChange={onChange} err={err} onBusy={onBusy} attempt={attempt} />;
      break;
    case "video":
      fields = (
        <>
          <UrlInput
            label={t("videoUrl")}
            hint={t("videoUrlHint")}
            value={block.url}
            onValue={(url) => {
              const platform = platformOf(url);
              const provider = platform === "tiktok" || platform === "instagram" ? platform : url.includes("vimeo.com") ? "vimeo" : "youtube";
              set(block, { url, provider });
            }}
            error={err("url")}
          />
          <TextInput label={t("title")} value={block.title} onValue={(title) => set(block, { title })} maxLength={120} error={err("title")} />
          <Select<VideoPlayback>
            size="auto"
            label={t("playback")}
            value={block.playback ?? "inline"}
            onValueChange={(playback) => onChange(playback === "inline" ? { ...block, playback: undefined } : { ...block, playback })}
            options={VIDEO_PLAYBACK.map((value) => ({ value, label: t(`playbackOptions.${value}`) }))}
          />
          <ImageInput label={t("poster")} kind="photo" shape="wide" image={block.poster} onImage={(poster) => set(block, { poster: poster ?? noImage })} withAlt={false} />
          {featured(block)}
        </>
      );
      break;
    case "shorts":
      fields = (
        <>
          <TextInput label={t("titleOptional")} value={block.title ?? ""} onValue={(title) => set(block, { title: title || undefined })} maxLength={80} />
          <Repeater<BlockOf<"shorts">["items"][number]>
            items={block.items}
            onItems={(items) => set(block, { items })}
            make={() => ({ title: "", url: "", poster: noImage })}
            min={1}
            max={12}
            itemLabel={(item, index) => item.title || t("clipN", { n: index + 1 })}
            addLabel={t("addClip")}
            render={(item, update, index) => (
              <>
                <UrlInput label={t("url")} value={item.url} onValue={(url) => update({ ...item, url })} error={err(`items.${index}.url`)} />
                <TextInput label={t("title")} value={item.title} onValue={(title) => update({ ...item, title })} maxLength={120} />
                {/* A short's own clip (ADR 0094) follows an image block's rule: a new cover drops it. */}
                <ImageInput
                  label={t("poster")}
                  image={item.poster}
                  onImage={(poster) => update(shortWithPoster(item, poster ?? noImage))}
                  withAlt={false}
                  hint={item.motion ? t("clipHint") : undefined}
                />
              </>
            )}
          />
        </>
      );
      break;
    case "music": {
      // From tomorrow on, the page shows the date and counts down to it (ADR 0099), by the page's own day rule (Berlin
      // calendar days); read on each render, no timer. Once the date is today or past, a stored pre-save switch does
      // nothing, so it hides instead of being cleared: a mistyped date does not lose it.
      const upcoming = (releaseDaysLeft(block.releaseDate) ?? -1) >= 1;
      fields = (
        <>
          {/* The smart music link (ADR 0123): one release link finds the others; loads with the first music sheet. */}
          <MusicLookupLazy block={block} onChange={onChange} />
          <ImageInput label={t("cover")} image={block.cover} onImage={(cover) => set(block, { cover: cover ?? noImage })} />
          <TextInput label={t("releaseTitle")} value={block.title} onValue={(title) => set(block, { title })} maxLength={120} error={err("title")} />
          <TextInput label={t("artist")} value={block.artist} onValue={(artist) => set(block, { artist })} maxLength={120} error={err("artist")} />
          {/* One under the other at every width, so the date's hint has the sheet's full width. */}
          <Select
            size="auto"
            label={t("kind")}
            value={block.kind}
            onValueChange={(kind) => set(block, { kind })}
            options={(["single", "ep", "album", "playlist"] as const).map((value) => ({ value, label: t(`kinds.${value}`) }))}
          />
          <TextInput
            label={t("releaseDate")}
            type="date"
            hint={upcoming ? t("releaseDateUpcomingHint") : t("releaseDateHint")}
            value={block.releaseDate ?? ""}
            onValue={(releaseDate) => set(block, { releaseDate: releaseDate || undefined })}
          />
          {upcoming ? (
            <SwitchRow label={t("presave")} description={t("presaveHint")} checked={block.presave ?? false} onChecked={(on) => set(block, { presave: on || undefined })} />
          ) : null}
          <FormSection title={t("listenOn")} description={err("links") ?? t("listenOnHint")}>
            <Repeater<BlockOf<"music">["links"][number]>
              items={block.links}
              onItems={(links) => set(block, { links })}
              make={() => ({ platform: "spotify", url: "" })}
              min={1}
              max={10}
              itemLabel={(item) => platformName(item.platform)}
              addLabel={t("addPlatform")}
              render={(item, update, index) => (
                <>
                  <UrlInput label={t("url")} value={item.url} onValue={(url) => update({ ...item, url, platform: platformOf(url) ?? item.platform })} error={err(`links.${index}.url`)} />
                  <Select size="auto" label={t("platform")} value={item.platform} onValueChange={(platform) => update({ ...item, platform })} options={platformOptions} />
                </>
              )}
            />
          </FormSection>
          {featured(block)}
        </>
      );
      break;
    }
    case "events":
      // Keyed by the block: another events block (the Add sheet's next form) starts with every show folded.
      fields = <EventsFields key={block.id} block={block} onChange={onChange} errors={errors} err={err} attempt={attempt} />;
      break;
    case "product":
      fields = (
        <>
          <ImageInput label={t("image")} image={block.image} onImage={(image) => set(block, { image: image ?? noImage })} />
          <TextInput label={t("productName")} value={block.title} onValue={(title) => set(block, { title })} maxLength={120} error={err("title")} />
          <div className="grid grid-cols-2 gap-4">
            <TextInput
              label={t("price")}
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              value={String(block.price)}
              onValue={(price) => set(block, { price: Math.max(0, Number(price) || 0) })}
              error={err("price")}
            />
            <Select size="auto" label={t("currency")} value={block.currency} onValueChange={(currency) => set(block, { currency })} options={(["EUR", "USD", "GBP", "CHF"] as const).map((value) => ({ value, label: value }))} />
          </div>
          <UrlInput label={t("shopUrl")} value={block.url} onValue={(url) => set(block, { url })} error={err("url")} />
          {featured(block)}
          {affiliate(block)}
        </>
      );
      break;
    case "newsletter":
      // The sign-up block (ADR 0122): its title, a short promise, the button's own words, and where the addresses go.
      fields = (
        <>
          <TextInput label={t("title")} value={block.title} onValue={(title) => set(block, { title })} maxLength={80} error={err("title")} />
          <TextAreaInput label={t("newsletterPromise")} hint={t("newsletterPromiseHint")} value={block.description ?? ""} onValue={(description) => set(block, { description: description || undefined })} max={200} />
          <TextInput label={t("newsletterButton")} hint={t("newsletterButtonHint")} value={block.button ?? ""} onValue={(button) => set(block, { button: button || undefined })} maxLength={30} />
          <SignUpNote />
        </>
      );
      break;
    case "brands":
      fields = (
        <>
          <TextInput label={t("titleOptional")} value={block.title ?? ""} onValue={(title) => set(block, { title: title || undefined })} maxLength={80} />
          <Select
            size="auto"
            label={t("columns")}
            value={String(block.columns) as "2" | "3"}
            onValueChange={(columns) => set(block, { columns: columns === "2" ? 2 : 3 })}
            options={[
              { value: "3", label: t("columns3") },
              { value: "2", label: t("columns2") },
            ]}
          />
          <Repeater<BlockOf<"brands">["items"][number]>
            items={block.items}
            onItems={(items) => set(block, { items })}
            make={() => ({ name: "" })}
            min={1}
            max={24}
            itemLabel={(item, index) => item.name || t("partnerN", { n: index + 1 })}
            addLabel={t("addPartner")}
            render={(item, update, index) => (
              <>
                {/* A name is enough; a logo is someone's trademark and only shows with their consent. */}
                <ImageInput
                  label={t("logo")}
                  hint={tPortfolio("logoHint")}
                  kind="logo"
                  image={item.logo}
                  onImage={(logo) => {
                    const { logo: _logo, ...rest } = item;
                    update(logo ? { ...rest, logo } : rest);
                  }}
                  withAlt={false}
                />
                <TextInput label={t("name")} value={item.name} onValue={(name) => update({ ...item, name })} maxLength={80} error={err(`items.${index}.name`)} />
                <TextInput label={t("role")} value={item.role ?? ""} onValue={(role) => update({ ...item, role: role || undefined })} maxLength={80} />
                <UrlInput label={t("urlOptional")} value={item.url ?? ""} onValue={(url) => update({ ...item, url: url || undefined })} error={err(`items.${index}.url`)} />
              </>
            )}
          />
        </>
      );
      break;
    case "app":
      fields = (
        <>
          <ImageInput label={t("appIcon")} kind="thumb" image={block.icon} onImage={(icon) => set(block, { icon: icon ?? noImage })} withAlt={false} />
          <TextInput label={t("appName")} value={block.title} onValue={(title) => set(block, { title })} maxLength={80} error={err("title")} />
          <TextInput label={t("developer")} value={block.developer ?? ""} onValue={(developer) => set(block, { developer: developer || undefined })} maxLength={80} />
          <TextInput label={t("appLine")} hint={t("appLineHint")} value={block.description ?? ""} onValue={(description) => set(block, { description: description || undefined })} maxLength={140} />
          <FormSection title={t("stores")} description={err("stores") ?? t("storesHint")}>
            <Repeater<BlockOf<"app">["stores"][number]>
              items={block.stores}
              onItems={(stores) => set(block, { stores })}
              make={() => ({ store: block.stores.some((store) => store.store === "googleplay") ? "web" : "googleplay", url: "" })}
              max={APP_STORES.length}
              itemLabel={(item) => (item.store === "web" ? t("storeWeb") : STORE_NAMES[item.store])}
              addLabel={t("addStore")}
              render={(item, update, index) => (
                <>
                  <UrlInput label={t("url")} value={item.url} onValue={(url) => update({ ...item, url, store: url ? storeOf(url) : item.store })} error={err(`stores.${index}.url`)} />
                  <Select<AppStore>
                    size="auto"
                    label={t("store")}
                    value={item.store}
                    onValueChange={(store) => update({ ...item, store })}
                    options={APP_STORES.map((value) => ({ value, label: value === "web" ? t("storeWeb") : STORE_NAMES[value] }))}
                  />
                </>
              )}
            />
          </FormSection>
          <Select<AppPricing | "none">
            size="auto"
            label={t("pricing")}
            value={block.pricing ?? "none"}
            onValueChange={(pricing) => onChange(pricing === "none" ? { ...block, pricing: undefined } : { ...block, pricing })}
            options={[{ value: "none", label: t("pricingNone") }, ...APP_PRICING.map((value) => ({ value, label: t(`pricings.${value}`) }))]}
          />
          <TextInput label={t("category")} value={block.category ?? ""} onValue={(category) => set(block, { category: category || undefined })} maxLength={40} />
          <TextInput label={t("promoCode")} hint={t("promoCodeHint")} value={block.code ?? ""} onValue={(code) => set(block, { code: code.trim() ? code.toUpperCase() : undefined })} maxLength={32} />
          {featured(block)}
          {affiliate(block)}
        </>
      );
      break;
    case "repo":
      fields = (
        <>
          <UrlInput
            label={t("githubUrl")}
            hint={t("githubUrlHint")}
            value={block.url}
            onValue={(url) => {
              const found = repoOf(url);
              if (!found) {
                set(block, { url });
                return;
              }
              const skill = found.path ? found.path.split("/").at(-1) : undefined;
              // The suggested command follows the link until the creator writes their own.
              const suggested = !block.install || block.install === installCommand(block.owner, block.repo, block.path?.split("/").at(-1));
              onChange({
                ...block,
                url,
                owner: found.owner,
                repo: found.repo,
                path: found.path || undefined,
                kind: found.path ? "skill" : block.kind,
                title: block.title || (skill ?? found.repo),
                ...(suggested ? { install: installCommand(found.owner, found.repo, skill) } : {}),
              });
            }}
            error={err("url")}
          />
          <TextInput label={t("skillName")} value={block.title} onValue={(title) => set(block, { title })} maxLength={80} error={err("title")} />
          <TextAreaInput label={t("description")} value={block.description ?? ""} onValue={(description) => set(block, { description: description || undefined })} max={240} />
          <TextInput label={t("install")} hint={t("installHint")} value={block.install ?? ""} onValue={(install) => set(block, { install: install.trim() ? install : undefined })} maxLength={200} />
          <Select<"skill" | "repo">
            size="auto"
            label={t("repoKind")}
            value={block.kind}
            onValueChange={(kind) => set(block, { kind })}
            options={[
              { value: "skill", label: t("repoKinds.skill") },
              { value: "repo", label: t("repoKinds.repo") },
            ]}
          />
          {featured(block)}
        </>
      );
      break;
    case "live":
      fields = (
        <>
          <UrlInput
            label={t("channelUrl")}
            value={block.url}
            onValue={(url) => {
              const platform = platformOf(url);
              const channel = url.replace(/^https?:\/\/(?:www\.)?[^/]+\/(?:@|c\/|channel\/)?/, "").split(/[/?#]/)[0] ?? "";
              const livePlatform = LIVE_PLATFORMS.find((value) => value === platform);
              set(block, { url, channel: block.channel.length > 0 ? block.channel : channel, platform: livePlatform ?? block.platform });
            }}
            error={err("url")}
          />
          <TextInput label={t("channel")} value={block.channel} onValue={(channel) => set(block, { channel })} maxLength={80} error={err("channel")} />
          <Select
            size="auto"
            label={t("platform")}
            value={block.platform}
            onValueChange={(platform) => set(block, { platform })}
            options={LIVE_PLATFORMS.map((value) => ({ value, label: platformName(value) }))}
          />
          <TextInput label={t("streamTitle")} value={block.title ?? ""} onValue={(title) => set(block, { title: title || undefined })} maxLength={140} />
          <SwitchRow label={t("isLive")} description={t("isLiveHint")} checked={block.isLive} onChecked={(isLive) => set(block, { isLive })} />
          <div className="grid grid-cols-1 gap-3">
            <TextInput
              label={t("nextLive")}
              hint={t("nextLiveHint")}
              type="datetime-local"
              value={toLocalInput(block.startsAt)}
              onValue={(value) => set(block, { startsAt: fromLocalInput(value) })}
              error={err("startsAt")}
            />
            <div className="flex flex-wrap gap-2">
              {[
                { key: "today20", label: t("quickToday", { time: "20:00" }), at: atHour(0, 20) },
                { key: "today21", label: t("quickToday", { time: "21:00" }), at: atHour(0, 21) },
                { key: "tomorrow21", label: t("quickTomorrow", { time: "21:00" }), at: atHour(1, 21) },
              ].map((option) => (
                <button
                  key={option.key}
                  type="button"
                  onClick={() => set(block, { startsAt: option.at })}
                  className="inline-flex h-control-sm items-center rounded-full border border-line-strong px-3 text-small font-medium text-fg-secondary transition-colors duration-micro hover:border-line-input hover:text-fg focus-visible:focus-ring"
                >
                  {option.label}
                </button>
              ))}
              {block.startsAt ? (
                <button
                  type="button"
                  onClick={() => set(block, { startsAt: undefined })}
                  className="inline-flex h-control-sm items-center rounded-full px-3 text-small font-medium text-fg-secondary hover:bg-hover focus-visible:focus-ring"
                >
                  {t("clearTime")}
                </button>
              ) : null}
            </div>
          </div>
        </>
      );
      break;
    case "project":
      // The project sheet has its own overview and panels; the schedule rows close its overview. Save waits while
      // its pictures are prepared (ADR 0096); keyed by the block, so another project starts without this one's batch.
      return <ProjectForm key={block.id} block={block} onChange={onChange} errors={errors} err={err} schedule={<ScheduleRows block={block} onChange={onChange} />} onBusy={onBusy} />;
    case "about":
      fields = <AboutFields block={block} onChange={onChange} err={err} />;
      break;
    case "tools":
      fields = (
        <>
          <TextInput label={t("titleOptional")} value={block.title ?? ""} onValue={(title) => set(block, { title: title || undefined })} maxLength={80} />
          <ChipsInput
            label={tPortfolio("tools.items")}
            hint={tPortfolio("tools.hint")}
            values={block.items}
            onValues={(items) => set(block, { items })}
            max={12}
            maxLength={32}
            movable
            error={err("items")}
          />
        </>
      );
      break;
    case "timeline":
      fields = <TimelineFields block={block} onChange={onChange} err={err} />;
      break;
    case "quotes":
      fields = <QuotesFields block={block} onChange={onChange} err={err} />;
      break;
    case "booking":
      fields = <BookingFields block={block} onChange={onChange} />;
      break;
    case "contact":
      // Keyed by the block: the step fields keep their own places while one is typed in.
      fields = <ContactFields key={block.id} block={block} onChange={onChange} err={err} kind={kind} locale={doc.profile.locale} />;
      break;
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      {fields}
      <ScheduleRows block={block} onChange={onChange} />
    </div>
  );
}

/** When a block shows: always, or only in a time window. */
function ScheduleRows({ block, onChange }: { block: Block; onChange: (block: Block) => void }) {
  const t = useTranslations("app.fields");
  return (
    <Disclosure summary={t("schedule")}>
      <p className="text-small text-fg-secondary">{t("scheduleHint")}</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextInput
          label={t("showFrom")}
          type="datetime-local"
          value={toLocalInput(block.schedule?.from)}
          onValue={(value) => onChange({ ...block, schedule: { ...block.schedule, from: fromLocalInput(value) } })}
        />
        <TextInput
          label={t("showUntil")}
          type="datetime-local"
          value={toLocalInput(block.schedule?.until)}
          onValue={(value) => onChange({ ...block, schedule: { ...block.schedule, until: fromLocalInput(value) } })}
        />
      </div>
    </Disclosure>
  );
}

type Err = (path: string) => string | undefined;

/** A section's own title, or none (the section then has no title of its own). */
function SectionTitle({ value, onValue }: { value: string | undefined; onValue: (title: string | undefined) => void }) {
  const t = useTranslations("app.fields");
  return <TextInput label={t("titleOptional")} value={value ?? ""} onValue={(title) => onValue(title || undefined)} maxLength={80} />;
}

function AboutFields({ block, onChange, err }: { block: BlockOf<"about">; onChange: (block: Block) => void; err: Err }) {
  const t = useTranslations("app.portfolio");
  const tFields = useTranslations("app.fields");
  type Fact = NonNullable<BlockOf<"about">["facts"]>[number];
  return (
    <>
      <SectionTitle value={block.title} onValue={(title) => onChange(withOptional(block, "title", title))} />
      <TextAreaInput label={tFields("text")} value={block.text} onValue={(text) => onChange({ ...block, text })} max={1000} rows={6} error={err("text")} />
      <ImageInput label={t("about.portrait")} image={block.portrait} onImage={(portrait) => onChange(withOptional(block, "portrait", portrait))} />
      <FormSection title={t("about.addFact")} description={t("about.factsHint")}>
        <Repeater<Fact>
          items={block.facts ?? []}
          onItems={(facts) => onChange(withOptional(block, "facts", facts.length > 0 ? facts : undefined))}
          make={() => ({ label: "", value: "" })}
          max={4}
          itemLabel={(fact, index) => fact.label || `${t("about.factLabel")} ${String(index + 1)}`}
          addLabel={t("about.addFact")}
          render={(fact, update, index) => (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextInput label={t("about.factLabel")} value={fact.label} onValue={(label) => update({ ...fact, label })} maxLength={24} error={err(`facts.${String(index)}.label`)} />
              <TextInput label={t("about.factValue")} value={fact.value} onValue={(value) => update({ ...fact, value })} maxLength={40} error={err(`facts.${String(index)}.value`)} />
            </div>
          )}
        />
      </FormSection>
    </>
  );
}

type Show = BlockOf<"events">["items"][number];

/** A show's day in a folded row ("Sat, 3 Jul 2027"): the date as typed, on the creator's calendar, never shifted by a time zone. */
const SHOW_DAY = { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" } as const;

/**
 * The time a show leaves the page, in the browser's own zone and the dashboard's language, with Western digits
 * (ADR 0097: the dashboard renders only in the browser, so that zone is the creator's): "13:00", "1:00 PM", "1:00 م"
 * (a two-digit hour would read "01:00 PM").
 */
const leaveClock = (locale: string) => new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", numberingSystem: "latn" });

/**
 * The Events form (ADR 0096): the title, then the shows as a section with their count. From two shows "Sort by
 * date" puts them in order (one draft change, which Cancel takes back). From six the list folds: each show is a
 * row with its day, time, city and status (or, for a pasted ticket link with neither name nor city, the ticket's
 * address), and a show that still needs something says what in its row. After a failed save the first such show
 * opens, so its first field to fix takes focus. At 100 shows a note takes the place of "Add show".
 *
 * Shows that have ended (ADR 0097) stay here, marked "Past", while the page leaves them out. A note says why; "Remove
 * past shows" takes them out of the draft (only while some have not ended: a block keeps one show), says how many
 * went and hands focus to "Add show"; an ended show can be copied as a new one without its date and ticket link, which
 * opens at its date. A date field says when its show has passed or, for a day already over here but not yet
 * everywhere, at what time it leaves the page. `now` is read at every render: a show that ends while the sheet is
 * open is marked at the next change.
 */
function EventsFields({
  block,
  onChange,
  errors,
  err,
  attempt,
}: {
  block: BlockOf<"events">;
  onChange: (block: Block) => void;
  errors: FieldErrors;
  err: Err;
  attempt: number;
}) {
  const t = useTranslations("app.fields");
  const tFeeds = useTranslations("app.feeds");
  const format = useFormatter();
  const locale = useLocale();
  // "Sorted by date." is read out: its live region is on the page with the Sort button, empty, long before the words
  // arrive a frame after a sort (a region inserted together with its words, or just before them, is not reliably
  // announced). It goes quiet once the shows change again.
  const [sorted, setSorted] = useState<{ items: readonly Show[]; times: number } | null>(null);
  const [spoken, setSpoken] = useState(0);
  useEffect(() => {
    if (!sorted) return;
    const frame = requestAnimationFrame(() => setSpoken(sorted.times));
    return () => cancelAnimationFrame(frame);
  }, [sorted]);
  // "2 past shows removed." the same way: its region is on the page while the button is, and stays once the button
  // (and every past show) is gone. The button pressed is gone too, so focus goes on to "Add show".
  const addShow = useRef<HTMLButtonElement>(null);
  const [removed, setRemoved] = useState<{ items: readonly Show[]; count: number; times: number } | null>(null);
  const [removedSpoken, setRemovedSpoken] = useState(0);
  useEffect(() => {
    if (!removed) return;
    addShow.current?.focus();
    const frame = requestAnimationFrame(() => setRemovedSpoken(removed.times));
    return () => cancelAnimationFrame(frame);
  }, [removed]);
  // A copied show opens at its date (`fold.show`, which also folds the show it was copied from in a long list).
  const [reveal, setReveal] = useState<{ index: number; seq: number } | undefined>(undefined);
  const items = block.items;
  const now = new Date();
  const past = showsState(block, now);
  const removal = pastShowsRemoval(items, now);
  const canCopy = canCopyShow(items.length);

  const sortByDate = () => {
    const order = byDate(items);
    const next = order.some((from, to) => from !== to) ? order.flatMap((from) => items[from] ?? []) : items;
    if (next !== items) onChange({ ...block, items: next });
    setSorted((current) => ({ items: next, times: (current?.times ?? 0) + 1 }));
  };

  const detail = (item: Show): ReactNode => {
    const day = isShowDate(item.date) ? format.dateTime(new Date(`${item.date}T12:00:00Z`), SHOW_DAY) : t("showNoDate");
    const city = item.city.trim();
    const parts: ReactNode[] = [day];
    if (item.time) parts.push(item.time);
    // Words the creator typed keep their own direction inside the line (a Latin city on an Arabic page).
    if (city) parts.push(<bdi>{city}</bdi>);
    if (item.status !== "onsale") parts.push(t(`statuses.${item.status}`));
    const line = parts.map((part, index) => (
      <Fragment key={index}>
        {index > 0 ? " · " : null}
        {part}
      </Fragment>
    ));
    // A pasted ticket link knows neither name nor city: its address tells twenty such shows apart. Its end does
    // (".../event/x-12"), so a long address is cut at its start, in every language (a box that runs right to
    // left holds the address, which reads left to right in its <bdi>).
    const ticket = !item.name?.trim() && !city ? ticketLabel(item.url) : null;
    if (!ticket) return line;
    return (
      <span className="flex min-w-0">
        <span className="max-w-full shrink-0 truncate">
          {line}
          {" ·\u00a0"}
        </span>
        <span dir="rtl" className="min-w-0 truncate">
          <bdi dir="ltr">{ticket}</bdi>
        </span>
      </span>
    );
  };
  const problem = (index: number) => {
    const missing = showMissing(errors, index);
    return missing ? t("showProblem", { missing }) : null;
  };
  const sortedNow = sorted !== null && spoken === sorted.times && sorted.items === items;
  const removedNow = removed !== null && removedSpoken === removed.times && removed.items === items;

  const removePast = () => {
    if (!removal) return;
    onChange({ ...block, items: removal.items });
    setRemoved((current) => ({ items: removal.items, count: removal.removed, times: (current?.times ?? 0) + 1 }));
  };
  const copyShow = (item: Show) => {
    const next = withShowCopy(items, item);
    if (!next) return;
    onChange({ ...block, items: next });
    setReveal((current) => ({ index: items.length, seq: (current?.seq ?? 0) + 1 }));
  };
  const showLabel = (item: Show, index: number) => [item.name, item.city].find((text) => text?.trim()) ?? t("showN", { n: index + 1 });
  const dateHint = (item: Show, error: string | undefined): string | undefined => {
    const hint = showDateHint(item, now, error);
    if (hint?.key === "datePast") return t("datePast");
    if (hint?.key === "dateLeavesAt") return t("dateLeavesAt", { day: hint.day, time: leaveClock(locale).format(hint.end) });
    return undefined;
  };

  return (
    <>
      <TextInput label={t("titleOptional")} hint={t("eventsTitleHint")} value={block.title ?? ""} onValue={(title) => onChange({ ...block, title: title || undefined })} maxLength={80} />
      {/* Tour dates from a ticket provider (ADR 0104): the artist's panel. */}
      <SiteFeedPanel block={block} onChange={onChange} />
      {/* With an artist connected these are the creator's own dates beside the provider's, and none is needed. */}
      <FormSection
        title={block.feed ? tFeeds("ownTitle") : t("shows")}
        description={err("items") ?? (block.feed ? feedLabel(tFeeds, "ownHint", { provider: block.feed.provider }) : t("showCount", { count: items.length, max: MAX_EVENT_DATES }))}
      >
        {past ? (
          <p className="flex items-start gap-2 text-small text-fg-secondary">
            <Icon icon={icons.info} size="sm" className="mt-0.5 shrink-0" />
            {past.all ? t("allShowsPastNote") : t("pastShowsNote")}
          </p>
        ) : null}
        {items.length >= 2 ? (
          // Two sizes side by side, so when they wrap (a 320 px phone) their 48 and 44 px touch areas keep apart.
          <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
            <Button variant="tinted" size="sm" icon={icons.sort} onClick={sortByDate}>
              {t("sortByDate")}
            </Button>
            {removal ? (
              <Button variant="tinted" size="md" icon={icons.delete} onClick={removePast}>
                {t("removePastShows", { count: removal.removed })}
              </Button>
            ) : null}
          </div>
        ) : null}
        {items.length >= 2 ? (
          <p role="status" className="sr-only">
            {/* A second sort says it again: the words change by a space no one sees. */}
            {sorted && sortedNow ? `${t("showsSorted")}${sorted.times % 2 === 0 ? "\u00a0" : ""}` : null}
          </p>
        ) : null}
        {removal || removed ? (
          <p role="status" className="sr-only">
            {removed && removedNow ? `${t("pastShowsRemoved", { count: removed.count })}${removed.times % 2 === 0 ? "\u00a0" : ""}` : null}
          </p>
        ) : null}
        <Repeater<Show>
          items={items}
          onItems={(next) => onChange({ ...block, items: next })}
          // A further show starts without a date too: the form asks for it before it is shown.
          make={() => ({ date: "", city: "", venue: "", url: "", status: "onsale" as const })}
          min={block.feed ? 0 : 1}
          max={MAX_EVENT_DATES}
          limitNote={t("showsFull")}
          fold={{ from: FOLD_FROM, detail, problem, attempt, show: reveal }}
          itemLabel={showLabel}
          itemBadge={(item) =>
            eventEnded(item, now) ? (
              <Badge size="sm">{t("showPast")}</Badge>
            ) : null
          }
          addLabel={t("addShow")}
          addRef={addShow}
          render={(item, update, index) => {
            const dateError = err(`items.${index}.date`);
            const hint = dateHint(item, dateError);
            return (
              <>
                {canCopy && eventEnded(item, now) ? (
                  // Its name starts with the words on it (WCAG 2.5.3) and says which show it copies.
                  <Button
                    variant="tinted"
                    size="sm"
                    icon={icons.copy}
                    className="justify-self-start"
                    aria-label={t("reuseShowFor", { name: showLabel(item, index) })}
                    onClick={() => copyShow(item)}
                  >
                    {t("reuseShow")}
                  </Button>
                ) : null}
                <div className="grid grid-cols-2 gap-4">
                  {/* A date that says something about itself takes the row's width; the time moves below it. */}
                  <TextInput
                    label={t("date")}
                    type="date"
                    value={item.date}
                    onValue={(date) => update({ ...item, date })}
                    error={dateError}
                    hint={hint}
                    className={hint ? "col-span-2" : undefined}
                  />
                  <TextInput label={t("time")} type="time" value={item.time ?? ""} onValue={(time) => update({ ...item, time: time || undefined })} />
                </div>
                <TextInput label={t("showName")} hint={t("showNameHint")} value={item.name ?? ""} onValue={(name) => update({ ...item, name: name || undefined })} maxLength={120} />
                <div className="grid grid-cols-2 gap-4">
                  <TextInput label={t("city")} value={item.city} onValue={(city) => update({ ...item, city })} maxLength={80} error={err(`items.${index}.city`)} />
                  <TextInput label={t("venue")} value={item.venue} onValue={(venue) => update({ ...item, venue })} maxLength={120} />
                </div>
                <UrlInput label={t("tickets")} value={item.url} onValue={(url) => update({ ...item, url })} error={err(`items.${index}.url`)} />
                <Select
                  size="auto"
                  label={t("status")}
                  value={item.status}
                  onValueChange={(status) => update({ ...item, status })}
                  options={(["onsale", "few", "soldout"] as const).map((value) => ({ value, label: t(`statuses.${value}`) }))}
                />
              </>
            );
          }}
        />
      </FormSection>
    </>
  );
}

/** An object with an optional key set, or without the key when the value is empty (never `key: undefined`). */
function withOptional<T extends object, K extends keyof T>(object: T, key: K, value: T[K] | undefined | ""): T {
  const { [key]: _old, ...rest } = object;
  return (value === undefined || value === "" ? rest : { ...rest, [key]: value }) as T;
}

function TimelineFields({ block, onChange, err }: { block: BlockOf<"timeline">; onChange: (block: Block) => void; err: Err }) {
  const t = useTranslations("app.portfolio");
  const tFields = useTranslations("app.fields");
  type Entry = BlockOf<"timeline">["items"][number];
  return (
    <>
      <SectionTitle value={block.title} onValue={(title) => onChange(withOptional(block, "title", title))} />
      <Repeater<Entry>
        items={block.items}
        onItems={(items) => onChange({ ...block, items })}
        make={() => ({ role: "", years: { from: new Date().getFullYear() } })}
        min={1}
        max={6}
        itemLabel={(item, index) => item.role || t("timeline.entryN", { n: index + 1 })}
        addLabel={t("timeline.add")}
        render={(item, update, index) => {
          const path = `items.${String(index)}`;
          const to = item.years.to;
          return (
            <>
              <TextInput label={t("timeline.role")} value={item.role} onValue={(role) => update({ ...item, role })} maxLength={60} error={err(`${path}.role`)} />
              <TextInput label={t("timeline.org")} value={item.org ?? ""} onValue={(org) => update(withOptional(item, "org", org))} maxLength={60} />
              <div className="grid grid-cols-2 gap-4">
                <TextInput
                  label={t("yearFrom")}
                  type="number"
                  inputMode="numeric"
                  value={String(item.years.from)}
                  onValue={(text) => update({ ...item, years: { ...item.years, from: yearOf(text) ?? item.years.from } })}
                  error={err(`${path}.years.from`)}
                />
                <TextInput
                  label={t("yearTo")}
                  type="number"
                  inputMode="numeric"
                  value={typeof to === "number" ? String(to) : ""}
                  disabled={to === "now"}
                  onValue={(text) => {
                    const value = yearOf(text);
                    update({ ...item, years: value === undefined ? { from: item.years.from } : { from: item.years.from, to: value } });
                  }}
                  error={err(`${path}.years.to`)}
                />
              </div>
              <SwitchRow label={t("untilToday")} checked={to === "now"} onChecked={(on) => update({ ...item, years: on ? { from: item.years.from, to: "now" } : { from: item.years.from } })} />
              <TextInput label={t("timeline.note")} value={item.note ?? ""} onValue={(note) => update(withOptional(item, "note", note))} maxLength={120} />
              <UrlInput label={tFields("urlOptional")} value={item.url ?? ""} onValue={(url) => update(withOptional(item, "url", url))} error={err(`${path}.url`)} />
            </>
          );
        }}
      />
    </>
  );
}

function QuotesFields({ block, onChange, err }: { block: BlockOf<"quotes">; onChange: (block: Block) => void; err: Err }) {
  const t = useTranslations("app.portfolio.quotes");
  const { doc } = useSite();
  type Quote = BlockOf<"quotes">["items"][number];
  const projects = doc.blocks.filter((candidate): candidate is BlockOf<"project"> => candidate.type === "project");
  return (
    <>
      <SectionTitle value={block.title} onValue={(title) => onChange(withOptional(block, "title", title))} />
      {err("items") ? <p className="text-small text-danger-strong">{err("items")}</p> : null}
      <Repeater<Quote>
        items={block.items}
        onItems={(items) => onChange({ ...block, items })}
        // Not confirmed yet: the quote cannot be saved until its owner says they may publish it.
        make={() => ({ text: "", name: "", role: "", consent: false as unknown as true })}
        max={6}
        itemLabel={(item, index) => item.name || t("entryN", { n: index + 1 })}
        addLabel={t("add")}
        render={(item, update, index) => {
          const path = `items.${String(index)}`;
          const consented = item.consent as boolean;
          return (
            <>
              <TextAreaInput label={t("text")} value={item.text} onValue={(text) => update({ ...item, text })} max={280} rows={3} error={err(`${path}.text`)} />
              <TextInput label={t("name")} value={item.name} onValue={(name) => update({ ...item, name })} maxLength={60} error={err(`${path}.name`)} />
              <TextInput label={t("role")} hint={t("roleHint")} value={item.role} onValue={(role) => update({ ...item, role })} maxLength={80} error={err(`${path}.role`)} />
              <ImageInput label={t("photo")} kind="avatar" shape="round" withAlt={false} image={item.photo} onImage={(photo) => update(withOptional(item, "photo", photo))} />
              {projects.length > 0 ? (
                <Select
                  size="auto"
                  label={t("about")}
                  value={item.project ?? ""}
                  onValueChange={(project) => update(withOptional(item, "project", project))}
                  options={[{ value: "", label: t("aboutNone") }, ...projects.map((project) => ({ value: project.id, label: project.title }))]}
                />
              ) : null}
              {/* Without it the quote is not saved: the reason stands right under the switch. */}
              <SwitchRow label={t("consent")} description={consented ? undefined : t("consentMissing")} checked={consented} onChecked={(on) => update({ ...item, consent: on as true })} />
              {err(`${path}.consent`) ? (
                <p role="alert" className="text-small text-danger-strong">
                  {err(`${path}.consent`)}
                </p>
              ) : null}
            </>
          );
        }}
      />
    </>
  );
}

function ContactFields({
  block,
  onChange,
  err,
  kind,
  locale,
}: {
  block: BlockOf<"contact">;
  onChange: (block: Block) => void;
  err: Err;
  kind: CreatorKind | undefined;
  locale: Page["profile"]["locale"];
}) {
  const t = useTranslations("app.portfolio.contact");
  const tFields = useTranslations("app.fields");
  const tPlatforms = useTranslations("app.welcome.platforms");
  type Way = NonNullable<BlockOf<"contact">["links"]>[number];
  // The three step fields keep their places while the owner types (an empty first step does not pull
  // the second one up into it); the block stores only the filled ones, in order.
  const [steps, setSteps] = useState(() => [0, 1, 2].map((index) => block.steps?.[index] ?? ""));
  return (
    <>
      {err("page") ? (
        <p role="alert" className="rounded-md border border-danger-strong bg-danger-subtle p-3 text-small">
          {err("page")}
        </p>
      ) : null}
      <TextInput label={t("title")} value={block.title} onValue={(title) => onChange({ ...block, title })} maxLength={80} error={err("title")} />
      <TextInput label={t("text")} value={block.text ?? ""} onValue={(text) => onChange(withOptional(block, "text", text))} maxLength={160} />
      <FormSection title={t("primary")}>
        <ReachInput value={block.primary} onValue={(primary) => onChange({ ...block, primary })} kind={kind} locale={locale} errors={{ url: err("primary.url"), label: err("primary.label") }} />
      </FormSection>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextInput label={t("status")} hint={t("statusHint")} value={block.status ?? ""} onValue={(status) => onChange(withOptional(block, "status", status))} maxLength={40} />
        <TextInput
          label={t("statusUntil")}
          type="date"
          value={block.statusUntil ?? ""}
          disabled={!block.status}
          onValue={(until) => onChange(withOptional(block, "statusUntil", until))}
          error={err("statusUntil")}
        />
      </div>
      <FormSection title={t("other")}>
        <Repeater<Way>
          items={block.links ?? []}
          onItems={(links) => onChange(withOptional(block, "links", links.length > 0 ? links : undefined))}
          make={() => ({ kind: "email", url: "" })}
          max={3}
          itemLabel={(way) => t(`kinds.${way.kind}`)}
          addLabel={t("addWay")}
          render={(way, update, index) => (
            <>
              {/* A new kind shapes the address again: a number moves from phone to WhatsApp as a chat link. */}
              <Select<ContactKind> size="auto" label={tFields("kind")} value={way.kind} onValueChange={(next) => update(shapeWay({ ...way, kind: next }))} options={CONTACT_KINDS.map((value) => ({ value, label: t(`kinds.${value}`) }))} />
              {isReachWay(way.kind) ? (
                // Typed as the owner writes it; the address its kind builds is made when the field is left.
                <TextInput
                  label={tFields("url")}
                  hint={way.kind === "whatsapp" ? tPlatforms("whatsapp") : undefined}
                  ltr
                  type={way.kind === "email" ? "email" : way.kind === "calendar" ? "url" : "tel"}
                  inputMode={way.kind === "email" ? "email" : way.kind === "calendar" ? "url" : "tel"}
                  autoCapitalize="none"
                  spellCheck={false}
                  value={reachFrom(way.url).typed}
                  onValue={(url) => update({ ...way, url })}
                  onBlur={() => update(shapeWay(way))}
                  error={err(`links.${String(index)}.url`)}
                />
              ) : (
                <UrlInput label={tFields("url")} hint={way.kind === "cv" ? t("cvHint") : undefined} value={way.url} onValue={(url) => update({ ...way, url })} error={err(`links.${String(index)}.url`)} />
              )}
              <TextInput label={tFields("titleOptional")} value={way.label ?? ""} onValue={(label) => update(withOptional(way, "label", label))} maxLength={40} />
            </>
          )}
        />
      </FormSection>
      <FormSection title={t("steps")}>
        {steps.map((text, index) => (
          <TextInput
            key={index}
            label={t("stepN", { n: index + 1 })}
            value={text}
            maxLength={80}
            onValue={(value) => {
              const slots = steps.map((step, i) => (i === index ? value : step));
              setSteps(slots);
              const next = slots.filter((step) => step.trim() !== "");
              onChange(withOptional(block, "steps", next.length > 0 ? next : undefined));
            }}
          />
        ))}
      </FormSection>
    </>
  );
}


/** Settings most blocks never need, folded away under a one-line summary (the schedule, a link's extras). */
function Disclosure({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="group rounded-md border border-line bg-surface">
      <summary className="flex h-control-lg cursor-pointer items-center justify-between rounded-md px-3 text-small font-medium focus-visible:focus-ring">{summary}</summary>
      <div className="grid grid-cols-1 gap-4 border-t border-line p-3">{children}</div>
    </details>
  );
}
