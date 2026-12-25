"use client";

import { detectLink, detectMany, normalizeUrl, slugWord, type Block, type BlockOf, type BlockType, type CreatorKind, type Detection, type Platform } from "@linkyo/blocks";
import { ticketmasterArtist } from "@linkyo/blocks/event-feeds";
import { MAX_EVENT_DATES, MAX_GALLERY_IMAGES } from "@linkyo/blocks/rules";
import {
  addImageIcon,
  Badge,
  Button,
  Card,
  clientsIcon,
  cn,
  ConfirmDialog,
  galleryIcon,
  Icon,
  icons,
  pasteIcon,
  Sheet,
  toast,
} from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { showsFromTickets } from "@/features/directions/editor/state";
import { blockIcon } from "@/features/directions/shared/block-icons";
import { canReadClipboard, readText } from "@/lib/clipboard";
import { bookingsEnabled } from "@/lib/flags";
import { linkOnlyPlatform } from "@/lib/link-metadata";
import { supabaseEnabled } from "@/lib/supabase/config";
import { haptic } from "@/lib/haptics";

import { BlockEditorFields, useBlockEditor } from "./block-editor";
import { addMenu, entryKey, filterMenu, type AddEntry } from "./add-search";
import { blankBlock, blockFromLink, insertAt, newBlockId, presetBlock, type AddPreset } from "./blocks";
import { useShowRules } from "./edit-sheet";
import { setFeedHint, type FeedHint } from "./event-feeds/feed-hint";
import { readSharedOffer, subscribeSharedOffer, takeSharedOffer } from "./install/intents";
import {
  batchProblem,
  galleryImageKind,
  pickFiles,
  prepareAll,
  projectPictureLimit,
  storedImage,
  workImageKind,
  type ImageError,
  type ImageKind,
  type PrepareAllResult,
  type PreparedImage,
} from "./images";
import { isPortfolioKind, titleKeys } from "./kinds";
import { useMediaOwner } from "./media-owner";
import { useFanListAvailable } from "./fans/availability";
import { fetchLinkMetadata } from "./metadata";
import { inPage } from "./page-rules";
import { PreviewButton } from "./preview";
import { projectFromLink, projectFromPictures, projectFromRepository, startedBlock } from "./project-form";
import { useShellChrome } from "./screen";
import { useSite } from "./site-context";

// Whether the clipboard can be read never changes while the page is open; the server can't know it.
const never = () => () => undefined;
/** The form's changes while the sheet slides away: none are taken (a photo that arrives late is not applied). */
const closedForm = () => undefined;

/**
 * Add anything from one sheet: paste a link (we recognise the platform and make the right block),
 * upload photos, or pick a type from a few short groups, the first one fitted to the kind of page.
 * A picked type opens its form right in this sheet (a second step with "‹ Back", as on iOS), so there
 * is one sheet the whole time. Pasted links and picked types land in the same place. Reachable from
 * every screen (sidebar, tab bar, the editor's buttons and its "Add below").
 */
/** The icon of a preset entry (a block of an existing type, started for one purpose). */
const PRESET_ICONS: Record<AddPreset, typeof clientsIcon> = { clients: clientsIcon };

/**
 * A type's card. Two across on a phone, the glyph above its name: beside it, a card is 170 px wide and
 * the name has 92 px, so "Kundenstimmen" (109 px) was cut in two ("Kundenstim-men"). Stacked, the name
 * has the card's whole 144 px. From `sm` the glyph stands beside the name again (three across).
 */
const CARD =
  "flex flex-col items-start gap-2 rounded-lg border border-line bg-surface p-3 text-start transition-[background-color,border-color,scale] duration-micro hover:border-line-input focus-visible:focus-ring active:scale-pressed active:bg-pressed motion-reduce:active:scale-none sm:flex-row sm:items-center sm:gap-3";
/** The name on a card: whole words only. Hyphenation off (it broke "Kundenstimmen" mid-word); `break-words` only as the last resort for a word wider than the card. */
const CARD_NAME = "text-small font-semibold break-words";

export { addEntries } from "./add-search";

/** Platforms whose profile address belongs in the page's Social icons row. */
const SOCIAL_PLATFORMS: ReadonlySet<string> = new Set<Platform>(["instagram", "tiktok", "x", "threads", "bluesky", "discord", "whatsapp", "telegram", "facebook", "linkedin", "github", "youtube", "twitch"]);
/** Paths on those platforms that are one post, not a profile. */
const POST_PATHS: ReadonlySet<string> = new Set(["status", "post", "posts", "feed", "pulse", "p", "reel", "video"]);
/** The Social icons row holds at most this many (the socials block's schema). */
export const SOCIALS_MAX = 12;

/**
 * A pasted address that is a profile on a social platform (instagram.com/mila, a YouTube or Twitch
 * channel, a GitHub account) as an item of the Social icons row; null for anything else: a post, a
 * song, a shop, a platform's front page.
 */
export function socialProfile(detection: Detection | null): { platform: Platform; url: string } | null {
  if (!detection?.platform || !SOCIAL_PLATFORMS.has(detection.platform)) return null;
  const kind = detection.type === "link" || (detection.platform === "youtube" && detection.type === "shorts") || (detection.platform === "twitch" && detection.type === "live");
  const segments = new URL(detection.url).pathname.split("/").filter(Boolean);
  if (!kind || segments.length === 0 || segments.some((segment) => POST_PATHS.has(segment.toLowerCase()))) return null;
  return { platform: detection.platform as Platform, url: detection.url };
}

/** A profile address without what does not tell profiles apart: "www.", a trailing slash, letter case. */
const profileKey = (address: string) => {
  try {
    const url = new URL(address);
    return `${url.hostname.replace(/^(www|m)\./, "")}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return address.toLowerCase();
  }
};

/** Two addresses of the same profile ("https://www.instagram.com/Mila/" and "https://instagram.com/mila"). */
export const sameProfile = (a: string, b: string) => profileKey(a) === profileKey(b);

/**
 * What uploaded photos become (ADR 0096): one picked photo an image; several, what the creator chose for them
 * ("As gallery", "As project").
 */
export type PhotosAs = "image" | "gallery" | "project";

/**
 * How many of the picked photos are prepared and stored: an image one, a gallery as many as it holds, a project its
 * cover and as many pictures as it holds. The rest are never decoded (a file uploaded and then dropped would wait in
 * Storage with nothing pointing to it).
 */
export const photosTaken = (as: PhotosAs, real: boolean): number => (as === "image" ? 1 : as === "gallery" ? MAX_GALLERY_IMAGES : projectPictureLimit(real) + 1);

/** The size they are prepared at: a gallery's (smaller in the demo), a project's work size, an image's photo size. */
export const photosKind = (as: PhotosAs, real: boolean): ImageKind => (as === "gallery" ? galleryImageKind(real) : as === "project" ? workImageKind(real) : "photo");

/**
 * The block the prepared photos make: an image for "image"; for "gallery" a gallery of every photo that made it,
 * even a single one (the creator chose a gallery); null when none did.
 */
export function photosBlock(images: readonly PreparedImage[], as: "image" | "gallery", id: (type: "image" | "gallery") => string = newBlockId): Block | null {
  const [first] = images;
  if (!first) return null;
  const base = { visible: true, highlight: false };
  if (as === "image") return { ...base, id: id("image"), type: "image", image: storedImage(first) };
  return { ...base, id: id("gallery"), type: "gallery", images: images.slice(0, MAX_GALLERY_IMAGES).map((image) => storedImage(image)) };
}

/** What one upload came to, said once it is through (ADR 0096). */
export interface PhotosOutcome {
  /** The photos prepared, in the order they were picked. */
  images: PreparedImage[];
  /** More photos picked than a gallery holds: how many it has, of how many picked, and its cap (a neutral toast). */
  capped: { kept: number; picked: number; max: number } | null;
  /** Photos that failed while others made it (a danger toast, `app.fields.photosFailed`); the others are kept. */
  failed: number;
  /** None could be prepared: why the first one failed (its `imageErrors.*` toast), and nothing is added. */
  error: ImageError["reason"] | null;
}

/** The outcome of `picked` photos uploaded as `as`, from what `prepareAll` made of the ones taken. */
export function photosOutcome(as: PhotosAs, picked: number, result: PrepareAllResult): PhotosOutcome {
  const problem = batchProblem(result);
  if (result.images.length === 0) return { images: [], capped: null, failed: 0, error: problem && "reason" in problem ? problem.reason : "decode" };
  return {
    images: result.images,
    capped: as === "gallery" && picked > MAX_GALLERY_IMAGES ? { kept: Math.min(result.images.length, MAX_GALLERY_IMAGES), picked, max: MAX_GALLERY_IMAGES } : null,
    failed: problem && "failed" in problem ? problem.failed : 0,
    error: null,
  };
}

/**
 * The line the Events form opens with after pasted ticket links: what a ticket link does not say and, beyond the
 * dates one block holds (ADR 0096), that only the first ones are in.
 */
export function ticketLine(count: number, t: (key: "ticketNotice" | "ticketsCapped", values: Record<string, number>) => string): string {
  const line = t("ticketNotice", { count });
  return count > MAX_EVENT_DATES ? `${line} ${t("ticketsCapped", { max: MAX_EVENT_DATES })}` : line;
}

/**
 * The Events form a paste of ticket links opens (ADR 0104, spec §3.3): one row per link, exactly as before
 * (`showsFromTickets`), and, when the paste held exactly one Ticketmaster artist link, a hint kept beside the block
 * (`setFeedHint`): the form's tour-dates panel then offers to connect that artist. Two artist links name no one artist,
 * so they give no hint. The block is the same with or without one.
 */
export function ticketDoor(tickets: readonly Detection[]): { block: BlockOf<"events">; hint: FeedHint | null } {
  const block = showsFromTickets(tickets);
  const artists = tickets.flatMap((ticket) => {
    const artist = ticketmasterArtist(ticket.url);
    return artist ? [{ ...artist, url: ticket.url }] : [];
  });
  const hint = artists.length === 1 ? (artists[0] ?? null) : null;
  return { block: setFeedHint(block, hint), hint };
}

/**
 * The door the sheet was opened at. "all": everything (the rail, the tab bar, a row's "Add below").
 * "workLink": straight at a project from a link (Arbeiten's "From a link"): only the link field,
 * and what is pasted there becomes a project, never a plain block. `{ pick }`: straight at one entry's
 * form, as if it had been picked in the sheet (the ⌘K palette's "Hinzufügen").
 */
export type AddDoor = "all" | "workLink" | { pick: AddEntry };

export function AddSheet({ entry = "all" }: { entry?: AddDoor } = {}) {
  const t = useTranslations("app.add");
  const tEdit = useTranslations("app.edit");
  const tTypes = useTranslations("dashboard.types");
  const tFields = useTranslations("app.fields");
  const tPortfolio = useTranslations("app.portfolio");
  const tShare = useTranslations("app.share");
  const tApp = useTranslations("app");
  const { addOpen, setAddOpen, addIndex, addBlocks, edit, editing, doc, site, dispatch, latest } = useSite();
  const kind = site.kind as CreatorKind | undefined;
  // While the sheet slides away it keeps showing the door it was opened at.
  const [shownEntry, setShownEntry] = useState(entry);
  if (addOpen && shownEntry !== entry) setShownEntry(entry);
  const workLink = (addOpen ? entry : shownEntry) === "workLink";
  // Pages that show work: a pasted link can become a project, so pasting waits for the choice.
  const portfolio = isPortfolioKind(kind);
  // Photos picked for a choice ("as a gallery" or "as a project"), and the line a new project opens with.
  const [photos, setPhotos] = useState<File[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const inShell = useShellChrome();
  const inputId = useId();
  const [value, setValue] = useState("");
  const [error, setError] = useState(false);
  // A link shared into Linkyo (the installed app's share target) waits in the field as if pasted;
  // when nothing usable was shared, the hint says so instead (install/intents.ts).
  const sharedOffer = useSyncExternalStore(subscribeSharedOffer, readSharedOffer, () => null);
  const [takenOffer, setTakenOffer] = useState(0);
  const [sharedNone, setSharedNone] = useState(false);
  if (addOpen && sharedOffer && sharedOffer.id !== takenOffer) {
    setTakenOffer(sharedOffer.id);
    setValue(sharedOffer.link ?? "");
    setError(false);
    setSharedNone(sharedOffer.link === null);
  }
  if (!addOpen && sharedNone) setSharedNone(false);
  useEffect(() => {
    if (takenOffer) takeSharedOffer(takenOffer);
  }, [takenOffer]);
  // Photos being prepared (ADR 0096): what they were picked as, how far they are, and the batch itself. Each close
  // starts a new session, so a batch that ends after the sheet closed (and maybe opened again) leaves it be.
  const [uploading, setUploading] = useState<PhotosAs | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const batch = useRef<{ as: PhotosAs; controller: AbortController } | null>(null);
  const sessions = useRef(0);
  const canPaste = useSyncExternalStore(never, canReadClipboard, () => false);
  const detection = useMemo(() => (value.trim() ? detectLink(value.trim()) : null), [value]);
  // One profile on a social platform in the field: it can go to the Social icons row instead (D-16).
  const social = useMemo(() => (detectMany(value).length === 1 ? socialProfile(detection) : null), [value, detection]);
  const labels = useMemo(() => ({ video: tTypes("video"), music: tTypes("music"), event: tTypes("events") }), [tTypes]);
  // The sign-up block only where it can take sign-ups (ADR 0122): the demo, and real accounts once the fan list is on
  // (public pages drop it otherwise). A group's presets (Portfolio: "Clients") stand right after its quotes, else at
  // its end.
  const signUps = useFanListAvailable() === true;
  const menu = useMemo(() => addMenu(site.kind, signUps, bookingsEnabled), [site.kind, signUps]);
  // The search over the entries (D-15): by name, by what the card says and by search words, in the
  // language of the dashboard (Arabic folded as people type it, `searchText`).
  const [query, setQuery] = useState("");
  const entryName = (entry: AddEntry) => (entry.type ? tTypes(entry.type) : t(`presets.${entry.preset}`));
  const groups = filterMenu(menu, query, (entry) => [entryName(entry), t(`desc.${entryKey(entry)}`), t(`keywords.${entryKey(entry)}`)]);
  const found = groups.reduce((sum, group) => sum + group.entries.length, 0);

  // The second step: the block picked here, filled in right in this sheet.
  const current = editing?.mode === "create" && editing.inAddSheet ? editing : null;
  // While the sheet slides away it keeps showing the step it was closed on.
  const [shown, setShown] = useState(current);
  if (addOpen && shown !== current) setShown(current);
  const step = addOpen ? current : shown;
  // A show is added only with its date and city (see `useShowRules`); every save here adds a block.
  const editor = useShowRules(useBlockEditor({ source: step?.block ?? null, creating: true, index: step?.index }), true);
  const [discard, setDiscard] = useState<"back" | "close" | null>(null);
  // The sheet can close without asking (Back to another screen closes it): its question goes with it.
  if (!addOpen && discard !== null) setDiscard(null);

  const close = () => {
    // A project's pictures stop with the sheet: its form was this sheet (the at most three in flight are dropped).
    // A gallery or an image goes on and is added when ready: the choice was made.
    if (batch.current?.as === "project") batch.current.controller.abort();
    sessions.current += 1;
    // Also forgets the place chosen with "Add below".
    setAddOpen(false);
    setQuery("");
    setValue("");
    setError(false);
    setPhotos(null);
    setNotice(null);
    if (current) edit(null);
  };
  // Leaving a form with changes asks first (closing, and going back to the types).
  const requestClose = () => {
    if (step && editor.dirty) setDiscard("close");
    else close();
  };
  // Back to the types: what was pasted is still in the field.
  const back = () => {
    if (editor.dirty) setDiscard("back");
    else {
      setNotice(null);
      edit(null);
    }
  };
  const save = () => {
    if (editor.save()) close();
  };

  const addText = (text: string) => {
    const found = detectMany(text);
    if (found.length === 0) {
      setValue(text);
      setError(true);
      document.getElementById(inputId)?.focus();
      return;
    }
    // A ticket link knows no date and no city, so it never becomes a show by itself: it opens the
    // Events form with its address filled in and the rest for the owner (one show per ticket link).
    // Every other link is added right away, as before.
    const tickets = found.filter((detection) => detection.type === "events");
    const rest = found.filter((detection) => detection.type !== "events");
    if (rest.length > 0) {
      addBlocks(
        rest.map((d) => blockFromLink(d, labels, doc.profile.displayName)),
        // While the Events form stays open, the toast offers no "Edit": it would drop that form.
        { index: addIndex, ...(tickets.length > 0 ? { open: false } : {}) },
      );
    }
    if (tickets.length === 0) {
      close();
      return;
    }
    setValue("");
    setError(false);
    // One block holds 100 dates: beyond that the line says only the first ones are in (showsFromTickets takes them).
    // A pasted Ticketmaster artist link also offers to connect that artist (the hint goes with the block).
    create(ticketDoor(tickets).block, ticketLine(tickets.length, (key, values) => t(key, values)));
  };

  // A single pasted link that has a second home waits in the field for the owner's choice: on a page
  // that shows work it can become a project, and a social profile can go to the Social icons row.
  const waits = (text: string) => {
    const found = detectMany(text);
    return found.length === 1 && (portfolio || socialProfile(found[0] ?? null) !== null);
  };

  // One tap instead of long-press and Paste. iOS asks once with its own Paste button; when reading is
  // refused or the clipboard is empty, the field takes focus so the usual paste still works.
  const paste = async () => {
    const text = await readText();
    if (text && (workLink || waits(text))) setValue(text.trim());
    else if (text) addText(text);
    else document.getElementById(inputId)?.focus();
  };

  // The same place as a pasted link. A new section, and the contact block that closes the page, go to the end.
  const placeFor = (type: BlockType) => addIndex ?? (type === "header" || type === "contact" ? undefined : insertAt(doc.blocks));
  const create = (block: Block, line: string | null = null) => {
    setNotice(line);
    edit({ mode: "create", block: inPage(block, doc.blocks), index: placeFor(block.type), inAddSheet: true });
  };

  // A profile into the Social icons row: the row there is grows by one (one step to undo), or a new
  // row starts with it. A profile already in the row, or a full row, is said, never added twice.
  const addToSocials = () => {
    if (!social) return;
    const row = doc.blocks.find((block): block is BlockOf<"socials"> => block.type === "socials");
    if (!row) {
      addBlocks([{ id: newBlockId("socials"), type: "socials", visible: true, highlight: false, items: [social] }], { index: placeFor("socials") });
      close();
      return;
    }
    if (row.items.some((item) => sameProfile(item.url, social.url))) {
      toast({ title: tShare("socialsHas") });
      close();
      return;
    }
    if (row.items.length >= SOCIALS_MAX) {
      toast({ title: tShare("socialsFull", { count: SOCIALS_MAX }), tone: "danger" });
      return;
    }
    const before = latest();
    dispatch({ type: "update", id: row.id, patch: { items: [...row.items, social] } });
    toast({
      title: tShare("addedToSocials"),
      tone: "success",
      undoable: { before, latestOnly: true },
      action: { label: tApp("undo"), onAction: () => dispatch({ type: "undo" }) },
    });
    close();
  };

  const pick = (type: BlockType) => {
    // A page has one contact block and one booking block: their entries open the one there is.
    const contact = type === "contact" || type === "booking" ? doc.blocks.find((block) => block.type === type) : undefined;
    if (contact) {
      close();
      edit({ mode: "edit", id: contact.id });
      return;
    }
    // A new portfolio section starts with the kind's title and, for quotes, one quote to fill in.
    const blank = blankBlock(type, { artist: doc.profile.displayName, newsletter: tFields("newsletterDefault") });
    // A new show starts without a date (blankBlock), like one from a ticket link.
    create(startedBlock(blank, kind, (key) => tPortfolio(key as "sentence")));
  };

  const pickPreset = (preset: AddPreset) => create(presetBlock(preset, { clients: tPortfolio(titleKeys(kind).clients) }));

  // Opened at one entry (the palette): its form, once for each opening.
  const door = useRef<{ pick: AddEntry } | null>(null);
  const picking = useRef({ pick, pickPreset });
  useEffect(() => {
    picking.current = { pick, pickPreset };
  });
  useEffect(() => {
    if (!addOpen || typeof entry !== "object" || door.current === entry) return;
    door.current = entry;
    if (entry.pick.type) picking.current.pick(entry.pick.type);
    else picking.current.pickPreset(entry.pick.preset);
  }, [addOpen, entry]);

  // A link as a project. Details arrive only where a platform gives them (GitHub's API for a
  // repository); any other address is kept as the project's link, and the title is the owner's.
  const linkAsProject = async () => {
    const address = normalizeUrl(value.trim());
    if (!address || !/^https?:$/.test(address.protocol)) {
      setError(true);
      document.getElementById(inputId)?.focus();
      return;
    }
    const url = address.toString();
    const id = newBlockId("project");
    const word = slugWord(doc.profile.locale);
    const found = detectLink(url);
    const platform = linkOnlyPlatform(url);
    setLinking(true);
    try {
      if (found?.type === "repo" && found.id) {
        const [owner = "", repo = ""] = found.id.split("/");
        const meta = await fetchLinkMetadata(`https://github.com/${owner}/${repo}`);
        create(projectFromRepository(id, { url, owner, repo }, meta, doc.blocks, word, new Date().toISOString().slice(0, 10)));
      } else if (platform) {
        create(projectFromLink(id, url, undefined, doc.blocks, word), tPortfolio("linkOnly", { platform }));
      } else {
        // Our server only knows titles for platforms it recognises (it answers nothing for other sites).
        const meta = found?.platform ? await fetchLinkMetadata(url) : null;
        create(projectFromLink(id, url, meta?.title, doc.blocks, word), meta?.title ? null : tPortfolio("linkKept"));
      }
      setValue("");
    } finally {
      setLinking(false);
    }
  };

  // The project's title takes the focus when the sheet says what to add (a link was kept).
  useEffect(() => {
    if (!notice || !step) return;
    document.querySelector<HTMLInputElement>("[role=dialog] [data-project-title]")?.focus();
  }, [notice, step]);
  // That line is read out: its live region is on the page first and the words arrive a frame later
  // (a region inserted already filled is not reliably announced).
  const [spoken, setSpoken] = useState<string | null>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setSpoken(step ? notice : null));
    return () => cancelAnimationFrame(frame);
  }, [notice, step]);

  const owner = useMediaOwner();
  // One picture becomes an image; several ask first whether they are a gallery or a project.
  const upload = async () => {
    // While photos are being prepared the button says so (loading or aria-disabled) and does nothing.
    if (batch.current) return;
    const files = await pickFiles({ multiple: true });
    if (files.length === 0) return;
    if (files.length > 1) setPhotos(files);
    else await store(files, "image");
  };
  // Prepared three at a time (prepareAll, ADR 0096): 50 photos decoded at once would end the tab on a phone. A photo
  // that fails is counted and the others are kept; only when none could be prepared is nothing added.
  const store = async (files: File[], as: PhotosAs) => {
    if (batch.current) return;
    const real = supabaseEnabled;
    const taken = files.slice(0, photosTaken(as, real));
    const controller = new AbortController();
    const session = sessions.current;
    batch.current = { as, controller };
    setUploading(as);
    if (as !== "image") setProgress({ done: 0, total: taken.length });
    try {
      const result = await prepareAll(taken, photosKind(as, real), owner, {
        signal: controller.signal,
        ...(as === "image" ? {} : { onProgress: (done: number, total: number) => setProgress({ done, total }) }),
      });
      // The sheet closed on a project's pictures: no project is made of them.
      if (result.aborted) return;
      const outcome = photosOutcome(as, files.length, result);
      if (outcome.error) {
        toast({ title: t(`imageErrors.${outcome.error}`), tone: "danger" });
        return;
      }
      if (as === "project") {
        setPhotos(null);
        // The demo says why some were left out; a real account sees "20 of 20" on the Pictures row.
        create(projectFromPictures(newBlockId("project"), outcome.images, real), files.length > taken.length && !real ? tPortfolio("demoPictures") : null);
      } else {
        const block = photosBlock(outcome.images, as);
        if (block) addBlocks([block], { index: addIndex });
        // Closed meanwhile (and maybe opened again for something else): the sheet stays as the creator left it.
        if (session === sessions.current) close();
      }
      // Said once the sheet has closed (a gallery), or over the project's form.
      if (outcome.capped) toast({ title: t("photosCapped", outcome.capped) });
      if (outcome.failed > 0) toast({ title: tFields("photosFailed", { count: outcome.failed }), tone: "danger" });
    } finally {
      batch.current = null;
      setUploading(null);
      setProgress(null);
    }
  };

  const type = step ? tTypes(step.block.type) : "";
  return (
    <>
      <Sheet onDragClose={haptic}
        open={addOpen}
        onOpenChange={(open) => (open ? setAddOpen(true, addIndex) : requestClose())}
        step={step ? "form" : "pick"}
        detent="large"
        title={step ? tEdit("addTitle", { type }) : workLink ? t("work.title") : t("title")}
        description={step ? tEdit(`hints.${step.block.type}`) : workLink ? t("work.lead") : t("lead")}
        closeLabel={t("close")}
        besidePreview
        back={step ? { label: tEdit("back"), onBack: back } : undefined}
        // Hidden where the page shows beside the sheet: from desk in the dashboard, from xl in the team area.
        headerAction={step ? <PreviewButton className={inShell ? "desk:hidden" : "xl:hidden"} /> : undefined}
        // The navigation row has room for one short word; the button's name stays "Add to page". While photos are
        // still being prepared, Add says it waits and does nothing (ADR 0096).
        confirm={step ? { label: tEdit("addShort"), ariaLabel: tEdit("add"), onConfirm: save, busy: editor.busy } : undefined}
        footer={
          step ? (
            <>
              <Button variant="ghost" onClick={requestClose}>
                {tEdit("cancel")}
              </Button>
              <Button variant="primary" loading={editor.busy} aria-disabled={editor.busy || undefined} onClick={save}>
                {tEdit("add")}
              </Button>
            </>
          ) : undefined
        }
      >
        {step && editor.draft ? (
          <div className="grid grid-cols-1 gap-4">
            <p role="status" className="rounded-md border border-line-strong bg-surface p-3 text-small empty:hidden">
              {spoken}
            </p>
            {/* While the sheet slides away the form is still shown but takes no change: a gallery's photos that arrive
                then would put the block back into the preview (the sheet's closing stops their batch once it is gone). */}
            <BlockEditorFields editor={{ ...editor, draft: editor.draft, ...(addOpen ? {} : { change: closedForm }) }} creating onSave={save} />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6">
            <form
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                if (!value.trim()) return;
                // From Arbeiten the link becomes a project; anywhere else, the block it is.
                if (workLink) void linkAsProject();
                else addText(value);
              }}
              className="grid grid-cols-1 gap-3"
            >
              <label htmlFor={inputId} className="text-small font-semibold">
                {workLink ? t("work.label") : t("pasteLabel")}
              </label>
              <div
                className={cn(
                  "flex items-center gap-2 rounded-md border ps-4 pe-2 transition-[border-color,background-color] duration-micro ease-standard has-[input:focus-visible]:focus-field",
                  error
                    ? "border-danger-strong bg-danger-subtle [--color-focus:var(--color-danger-strong)]"
                    : "border-line-input bg-surface-elevated hover:border-fg-tertiary has-[input:focus-visible]:border-focus",
                )}
              >
                <Icon icon={icons.link} size="md" className="shrink-0 text-fg-tertiary" />
                <input
                  id={inputId}
                  value={value}
                  onChange={(event) => {
                    setValue(event.target.value);
                    setError(false);
                    setSharedNone(false);
                  }}
                  onPaste={(event) => {
                    const text = event.clipboardData.getData("text");
                    // One link on a page that shows work, or one social profile, waits in the field: it
                    // may become a project or a social icon. At Arbeiten's door every link waits: it
                    // becomes a project when sent.
                    if (workLink || waits(text)) return;
                    if (!value && detectMany(text).length > 0) {
                      event.preventDefault();
                      addText(text);
                    }
                  }}
                  dir="ltr"
                  inputMode="url"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={workLink ? t("work.placeholder") : t("pastePlaceholder")}
                  aria-invalid={error || undefined}
                  aria-describedby={`${inputId}-hint`}
                  className="h-control-xl min-w-0 flex-1 bg-transparent text-body-lg outline-none placeholder:text-fg-tertiary"
                />
                {/* Empty field: paste in one tap. With text: add it. Without clipboard access: Add waits for text. */}
                {!value.trim() && canPaste ? (
                  <Button type="button" variant="tinted" size="sm" icon={pasteIcon} onClick={() => void paste()}>
                    {t("paste")}
                  </Button>
                ) : (
                  <Button type="submit" variant="primary" size="sm" disabled={!value.trim()} loading={workLink && linking}>
                    {workLink ? t("work.submit") : t("addButton")}
                  </Button>
                )}
              </div>
              {/* Read out when a platform is recognised; the error interrupts. */}
              <p id={`${inputId}-hint`} aria-live="polite" className={error ? "text-small text-danger-strong" : "min-h-control-sm text-small text-fg-secondary"}>
                {error ? (
                  <span role="alert" className="flex items-start gap-2">
                    <Icon icon={icons.error} size="sm" className="mt-0.5 shrink-0" />
                    {t("invalid")}
                  </span>
                ) : workLink ? null : detection ? (
                  <Badge tone="primary">{t("detected", { type: tTypes(detection.type === "shorts" ? "link" : detection.type) })}</Badge>
                ) : sharedNone ? (
                  tShare("sharedNone")
                ) : (
                  t("pasteHint")
                )}
              </p>
              {/* Under the detected block: a social profile into the Social icons row, any other link as a piece of work. */}
              {detection && value.trim() && !workLink ? (
                social ? (
                  <Button type="button" variant="ghost" icon={blockIcon.socials} className="justify-self-start" onClick={addToSocials}>
                    {tShare("addToSocials")}
                  </Button>
                ) : (
                  <Button type="button" variant="ghost" icon={icons.portfolio} loading={linking} className="justify-self-start" onClick={() => void linkAsProject()}>
                    {t("asProject")}
                  </Button>
                )
              ) : null}
            </form>

            {workLink ? null : (
            <div className="grid grid-cols-1 gap-2">
              <Button
                variant="tinted"
                size="lg"
                block
                icon={addImageIcon}
                loading={uploading !== null && photos === null}
                aria-disabled={(uploading !== null && photos !== null) || undefined}
                onClick={() => void upload()}
              >
                {t("photos")}
              </Button>
              {photos ? (
                // Several pictures: a gallery, or the pictures of one piece of work (the first is its cover). While they
                // are prepared the chosen button shows it and the other one does nothing (it keeps its place in the
                // focus order).
                <div role="group" aria-label={t("photos")} className="grid grid-cols-2 gap-2">
                  <Button
                    size="lg"
                    icon={galleryIcon}
                    loading={uploading === "gallery"}
                    aria-disabled={uploading === "project" || undefined}
                    onClick={() => void store(photos, "gallery")}
                  >
                    {t("photosAsGallery")}
                  </Button>
                  <Button
                    size="lg"
                    variant="primary"
                    icon={icons.portfolio}
                    loading={uploading === "project"}
                    aria-disabled={uploading === "gallery" || undefined}
                    onClick={() => void store(photos, "project")}
                  >
                    {t("photosAsProject")}
                  </Button>
                </div>
              ) : progress ? null : (
                <p className="text-caption text-fg-secondary">{t("photosHint")}</p>
              )}
              {/* How far the photos are (not read out after each one: the toasts say how it ended). */}
              {progress ? <p className="text-small text-fg-secondary">{t("photosProgress", progress)}</p> : null}
            </div>
            )}

            {workLink ? null : (
              // Filters the cards below as you type; the count is read out, and nothing found says so.
              <div role="search" className="grid grid-cols-1 gap-2">
                <label htmlFor={`${inputId}-search`} className="text-small font-semibold">
                  {t("searchLabel")}
                </label>
                <div className="flex items-center gap-2 rounded-md border border-line-input bg-surface-elevated ps-4 pe-2 transition-[border-color] duration-micro hover:border-fg-tertiary has-[input:focus-visible]:border-focus has-[input:focus-visible]:focus-field">
                  <Icon icon={icons.search} size="md" className="shrink-0 text-fg-tertiary" />
                  <input
                    id={`${inputId}-search`}
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    enterKeyHint="search"
                    placeholder={t("searchPlaceholder")}
                    aria-describedby={`${inputId}-found`}
                    className="h-control-lg min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-fg-tertiary lg:pointer-fine:h-control-md"
                  />
                </div>
                <p id={`${inputId}-found`} aria-live="polite" className="sr-only">
                  {query.trim() ? t("searchResults", { count: found }) : ""}
                </p>
                {query.trim() && found === 0 ? (
                  <Card size="sm" data-add-empty className="grid gap-1 text-center">
                    <p className="text-small font-semibold">
                      {t.rich("searchEmpty", { query: query.trim(), bdi: (chunks) => <bdi>{chunks}</bdi> })}
                    </p>
                    <p className="text-small text-fg-secondary">{t("searchEmptyHint")}</p>
                  </Card>
                ) : null}
              </div>
            )}

            {(workLink ? [] : groups).map((group) => (
              <section key={group.key} aria-labelledby={`${inputId}-${group.key}`} className="grid grid-cols-1 gap-2">
                <h3 id={`${inputId}-${group.key}`} className="text-small font-semibold text-fg-secondary">
                  {t(`groups.${group.key}`)}
                </h3>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {group.entries.map((entry) =>
                    entry.type ? (
                    <li key={entry.type} className="grid min-w-0">
                      {/* The name starts with the type ("Link Any website …"), then what it is for. */}
                      <button
                        type="button"
                        data-type={entry.type}
                        onClick={() => pick(entry.type)}
                        className={CARD}
                      >
                        <span className="grid size-control-md shrink-0 place-items-center rounded-sm bg-tinted text-tinted-fg">
                          <Icon icon={blockIcon[entry.type]} size="md" />
                        </span>
                        <span className="grid min-w-0">
                          <span className={CARD_NAME}>{tTypes(entry.type)}</span>
                          <span className="text-caption text-fg-secondary">{t(`desc.${entry.type}`)}</span>
                        </span>
                      </button>
                    </li>
                    ) : (
                    <li key={entry.preset} className="grid min-w-0">
                      <button
                        type="button"
                        data-preset={entry.preset}
                        onClick={() => pickPreset(entry.preset)}
                        className={CARD}
                      >
                        <span className="grid size-control-md shrink-0 place-items-center rounded-sm bg-tinted text-tinted-fg">
                          <Icon icon={PRESET_ICONS[entry.preset]} size="md" />
                        </span>
                        <span className="grid min-w-0">
                          <span className={CARD_NAME}>{t(`presets.${entry.preset}`)}</span>
                          <span className="text-caption text-fg-secondary">{t(`desc.${entry.preset}`)}</span>
                        </span>
                      </button>
                    </li>
                    ),
                  )}
                </ul>
              </section>
            ))}
          </div>
        )}
      </Sheet>
      <ConfirmDialog
        open={discard !== null}
        onOpenChange={(open) => {
          if (!open) setDiscard(null);
        }}
        title={tEdit("discardTitle")}
        description={tEdit("discardBody")}
        confirmLabel={tEdit("discard")}
        cancelLabel={tEdit("keepEditing")}
        onConfirm={() => {
          const leaving = discard;
          setDiscard(null);
          if (leaving === "back") {
            setNotice(null);
            edit(null);
          } else close();
        }}
      />
    </>
  );
}
