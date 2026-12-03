import { readFileSync } from "node:fs";
import path from "node:path";

import type { Block, BlockOf } from "@linkyo/blocks";
import { MAX_GALLERY_IMAGES } from "@linkyo/blocks/rules";
import { TooltipProvider } from "@linkyo/ui";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

vi.mock("@/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({ push: () => undefined }), usePathname: () => "/" }));
// The editor saves through the site's dispatch; the form reads the page it is edited on. Neither matters below
// beyond counting what was saved.
const site = vi.hoisted(() => ({ dispatch: vi.fn(), setDraft: vi.fn() }));
vi.mock("./site-context", () => ({ useSite: () => ({ doc: { blocks: [] }, site: {}, dispatch: site.dispatch, setDraft: site.setDraft }) }));

import { useBlockEditor, type BlockEditor } from "./block-editor";
import { BlockForm } from "./block-form";
import { useShowRules } from "./edit-sheet";
import { appendGalleryPhoto, GalleryOutcome, galleryRoom, runGalleryBatch, type GalleryBatch } from "./gallery-fields";
import { ImageError, type PreparedImage } from "./images";
import { replaceItem } from "./latest-draft";
import type { FieldErrors } from "./validate";

// ADR 0096: a gallery takes up to 50 photos, many at once. Only the photos that fit are prepared, three at a time;
// each lands on the latest draft in the order they were picked, so what the creator changes meanwhile stays; and a
// closed form stops the batch. While it runs, Save waits.

type Gallery = BlockOf<"gallery">;
type Photo = Gallery["images"][number];

const base = { visible: true, highlight: false } as const;
const photo = (name: string, alt = ""): Photo => ({ src: `https://media.example.com/m/${name}.jpg`, alt, w: 1080, h: 720 });
const gallery = (count: number, alt: (index: number) => string = () => ""): Gallery => ({
  ...base,
  id: "shoot",
  type: "gallery",
  images: Array.from({ length: count }, (_, index) => photo(`old-${String(index)}`, alt(index))),
});
const file = (name: string) => new File(["x"], `${name}.jpg`, { type: "image/jpeg" });
const files = (count: number, prefix = "new") => Array.from({ length: count }, (_, index) => file(`${prefix}-${String(index)}`));
const prepared = (name: string): PreparedImage => ({ src: `https://media.example.com/m/${name}`, tone: "light", width: 1080, height: 1350 });
const names = (block: Gallery) => block.images.map((image) => image.src.replace("https://media.example.com/m/", "").replace(/\.jpg$/, ""));

/** A promise the test settles by hand, so photos can be ready in any order. */
function later<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
/** Lets every settled promise's handlers run (the pool's workers pick up the next file). */
const flush = () => new Promise<void>((done) => setTimeout(done, 0));

/**
 * A fake "prepare and store" whose photos are ready when the test says, and a store that plays the editor's
 * latest draft: `apply` puts a photo on whatever the draft is now.
 */
function harness(start: Gallery) {
  const gates = new Map<string, ReturnType<typeof later<PreparedImage>>>();
  const started: string[] = [];
  const store = { block: start };
  const prepare = (picked: File) => {
    const name = picked.name.replace(/\.jpg$/, "");
    started.push(name);
    const gate = later<PreparedImage>();
    gates.set(name, gate);
    return gate.promise;
  };
  const applied: string[] = [];
  const apply = (image: PreparedImage) => {
    const { block, added } = appendGalleryPhoto(store.block, image);
    store.block = block;
    if (added) applied.push(image.src);
    return added;
  };
  const ready = async (name: string) => {
    gates.get(name)?.resolve(prepared(name));
    await flush();
  };
  const fails = async (name: string, error: unknown = new Error("upload")) => {
    gates.get(name)?.reject(error);
    await flush();
  };
  return { store, prepare, apply, started, applied, ready, fails };
}

describe("galleryRoom", () => {
  it("is what is left of the 50", () => {
    expect(MAX_GALLERY_IMAGES).toBe(50);
    expect(galleryRoom(gallery(45))).toBe(5);
    expect(galleryRoom(gallery(50))).toBe(0);
    expect(galleryRoom(gallery(0))).toBe(50);
    // An imported page over the cap has no room, never a negative one.
    expect(galleryRoom(gallery(51))).toBe(0);
  });
});

describe("appendGalleryPhoto", () => {
  it("adds a new photo at the end, without a description and with its measured size", () => {
    const { block, added } = appendGalleryPhoto(gallery(2), prepared("fresh"));
    expect(added).toBe(true);
    expect(block.images).toHaveLength(3);
    expect(block.images[2]).toEqual({ src: "https://media.example.com/m/fresh", alt: "", tone: "light", w: 1080, h: 1350 });
  });

  it("adds nothing to a full gallery", () => {
    const full = gallery(50);
    const result = appendGalleryPhoto(full, prepared("one-too-many"));
    expect(result.added).toBe(false);
    expect(result.block).toBe(full);
  });
});

describe("runGalleryBatch", () => {
  it("prepares only the photos that fit, and puts them at the end in the order they were picked", async () => {
    const run = harness(gallery(45));
    const picked = files(8);
    const batch = runGalleryBatch({ files: picked, room: galleryRoom(run.store.block), prepare: run.prepare, apply: run.apply });
    await flush();
    // Three at a time.
    expect(run.started).toEqual(["new-0", "new-1", "new-2"]);
    // Ready out of order: the third, then the second, the fifth, the fourth and the first.
    await run.ready("new-2");
    await run.ready("new-1");
    expect(run.applied).toEqual([]);
    await run.ready("new-4");
    await run.ready("new-3");
    await run.ready("new-0");
    const result = await batch;
    expect(result).toEqual({ added: 5, skipped: 3, failed: 0, aborted: false, problem: null });
    // The three that did not fit were never decoded.
    expect(run.started.sort()).toEqual(["new-0", "new-1", "new-2", "new-3", "new-4"]);
    expect(run.store.block.images).toHaveLength(50);
    expect(names(run.store.block).slice(45)).toEqual(["new-0", "new-1", "new-2", "new-3", "new-4"]);
  });

  it("prepares nothing for a full gallery and counts the photo as skipped", async () => {
    const run = harness(gallery(50));
    const result = await runGalleryBatch({ files: files(1), room: galleryRoom(run.store.block), prepare: run.prepare, apply: run.apply });
    expect(result).toEqual({ added: 0, skipped: 1, failed: 0, aborted: false, problem: null });
    expect(run.started).toEqual([]);
    expect(run.store.block.images).toHaveLength(50);
  });

  it("keeps a photo the creator removed between two photos, and still adds the rest", async () => {
    const run = harness(gallery(10));
    const batch = runGalleryBatch({ files: files(3), room: galleryRoom(run.store.block), prepare: run.prepare, apply: run.apply });
    await flush();
    await run.ready("new-0");
    expect(run.store.block.images).toHaveLength(11);
    // The creator removes the first photo while the others are still on their way.
    run.store.block = { ...run.store.block, images: run.store.block.images.filter((image) => !image.src.endsWith("/old-0.jpg")) };
    await run.ready("new-1");
    await run.ready("new-2");
    expect((await batch).added).toBe(3);
    expect(names(run.store.block)).not.toContain("old-0");
    expect(names(run.store.block)).toEqual([...Array.from({ length: 9 }, (_, index) => `old-${String(index + 1)}`), "new-0", "new-1", "new-2"]);
  });

  it("counts a photo that no longer fits as skipped, so the gallery never holds more than 50", async () => {
    const run = harness(gallery(45));
    const batch = runGalleryBatch({ files: files(5), room: galleryRoom(run.store.block), prepare: run.prepare, apply: run.apply });
    await flush();
    await run.ready("new-0");
    // Meanwhile four photos came in another way (a second batch in another tab of the form, an undo).
    run.store.block = { ...run.store.block, images: [...run.store.block.images, ...Array.from({ length: 4 }, (_, index) => photo(`other-${String(index)}`))] };
    for (const name of ["new-1", "new-2", "new-3", "new-4"]) await run.ready(name);
    expect(await batch).toEqual({ added: 1, skipped: 4, failed: 0, aborted: false, problem: null });
    expect(run.store.block.images).toHaveLength(50);
  });

  it("counts photos that failed and keeps the ones that worked", async () => {
    const run = harness(gallery(0));
    const progress: [number, number][] = [];
    const batch = runGalleryBatch({ files: files(4), room: 50, prepare: run.prepare, apply: run.apply, onProgress: (done, total) => progress.push([done, total]) });
    await flush();
    await run.fails("new-1");
    await run.ready("new-0");
    await run.ready("new-2");
    await run.ready("new-3");
    expect(await batch).toEqual({ added: 3, skipped: 0, failed: 1, aborted: false, problem: { failed: 1 } });
    expect(names(run.store.block)).toEqual(["new-0", "new-2", "new-3"]);
    // The progress line counts every photo that is through, failed ones too.
    expect(progress).toEqual([
      [1, 4],
      [2, 4],
      [3, 4],
      [4, 4],
    ]);
  });

  it("says why when none of the photos could be added (a PDF picked by mistake)", async () => {
    const run = harness(gallery(2));
    const batch = runGalleryBatch({ files: files(1, "brochure"), room: 48, prepare: run.prepare, apply: run.apply });
    await flush();
    await run.fails("brochure-0", new ImageError("type"));
    expect(await batch).toEqual({ added: 0, skipped: 0, failed: 1, aborted: false, problem: { reason: "type" } });
    // Two that could not be read: the words for one that could not be read.
    const two = harness(gallery(0));
    const both = runGalleryBatch({ files: files(2), room: 50, prepare: two.prepare, apply: two.apply });
    await flush();
    await two.fails("new-0", new ImageError("decode"));
    await two.fails("new-1", new ImageError("decode"));
    expect((await both).problem).toEqual({ reason: "decode" });
  });

  it("keeps every photo of the batch when a photo is replaced while they land (its upload took seconds)", async () => {
    const run = harness(gallery(4));
    // The row of photo 3 was drawn before the batch; its new picture uploads while the batch runs.
    const shown = run.store.block;
    const third = shown.images[2];
    if (!third) throw new Error("no third photo");
    const batch = runGalleryBatch({ files: files(3), room: galleryRoom(shown), prepare: run.prepare, apply: run.apply });
    await flush();
    await run.ready("new-0");
    // Photo 3's replacement is in: the gallery form puts it on the latest draft (Repeater's `edit`).
    run.store.block = { ...run.store.block, images: replaceItem(run.store.block.images, third, 2, photo("replaced")) };
    await run.ready("new-1");
    await run.ready("new-2");
    expect((await batch).added).toBe(3);
    expect(names(run.store.block)).toEqual(["old-0", "old-1", "replaced", "old-3", "new-0", "new-1", "new-2"]);
  });

  it("stops once the form is gone: no further photo is prepared and none is applied", async () => {
    const run = harness(gallery(0));
    const controller = new AbortController();
    // The form closes right after the first photo landed.
    const apply = (image: PreparedImage) => {
      const added = run.apply(image);
      controller.abort();
      return added;
    };
    const batch = runGalleryBatch({ files: files(8), room: 50, prepare: run.prepare, apply, signal: controller.signal });
    await flush();
    expect(run.started).toEqual(["new-0", "new-1", "new-2"]);
    await run.ready("new-0");
    expect(run.applied).toHaveLength(1);
    // The two still in flight finish their upload, but are not applied, and nothing new starts.
    await run.ready("new-1");
    await run.ready("new-2");
    const result = await batch;
    expect(run.started).toEqual(["new-0", "new-1", "new-2"]);
    expect(run.applied).toEqual(["https://media.example.com/m/new-0"]);
    expect(result.aborted).toBe(true);
    expect(result.added).toBe(1);
    expect(names(run.store.block)).toEqual(["new-0"]);
  });

  it("prepares nothing when the form was already gone", async () => {
    const run = harness(gallery(0));
    const controller = new AbortController();
    controller.abort();
    const result = await runGalleryBatch({ files: files(3), room: 50, prepare: run.prepare, apply: run.apply, signal: controller.signal });
    expect(run.started).toEqual([]);
    expect(result.aborted).toBe(true);
    expect(result.added).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------
// The form

const FILES = { de, en, ar } as const;
const fail = (error: Error) => {
  throw error;
};
const markup = (block: Block, errors: FieldErrors = {}, locale: keyof typeof FILES = "de") =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages: FILES[locale],
      timeZone: "Europe/Berlin",
      onError: fail,
      children: createElement(TooltipProvider, { children: createElement(BlockForm, { block, onChange: () => undefined, errors }) }),
    }),
  );
/** The button that opens the file picker: its own attributes, as drawn. */
/** The rows of the photo list. */
const rowsOf = (html: string) => (html.split(/<ol\b/)[1] ?? "").split("</ol>")[0]?.split(/<li\b/).slice(1) ?? [];
const addButton = (html: string) => /<button[^>]*>(?:(?!<\/button>).)*Fotos hinzufügen/.exec(html)?.[0] ?? "";

describe("the gallery form", () => {
  it("adds photos with one button that picks many, and counts them against the 50", () => {
    const html = markup(gallery(3, (index) => `Bühne ${String(index + 1)}`));
    expect(html.match(/Fotos hinzufügen/g)).toHaveLength(1);
    expect(html).toContain("3 von 50 Fotos");
    expect(html).toContain("Bis zu 50 Fotos. Deine Vorlage zeigt sie als Reihe oder Raster.");
    // The rights line of the project pictures, in the same words.
    expect(html).toContain("Zeig nur Arbeiten, die du zeigen darfst.");
    expect(addButton(html)).not.toContain('aria-disabled="');
    expect(addButton(html)).not.toContain("aria-describedby");
    expect(html).not.toContain("Die Galerie ist voll.");
    // The status that says how a batch ended is on the page before it has anything to say; no progress line yet.
    expect(html).toContain('<p role="status" class="text-small empty:sr-only"></p>');
    expect(html).not.toContain("bereit. Speichern geht");
    // Below six photos every photo shows its fields, as before (a picture with Replace and its description).
    expect(html).not.toContain("aria-expanded");
    expect(html).toContain("Foto 3");
    expect(html).toContain('value="Bühne 3"');
    // The list has no Add button of its own (max 0) and the one-slot "Add photo" is gone.
    expect(html).not.toContain("Foto hinzufügen");
    expect(html).not.toContain("lucide-plus");
  });

  it("keeps Add photos focusable at 50, says why it does nothing, and points to the note", () => {
    const html = markup(gallery(50, (index) => `Bühne ${String(index + 1)}`));
    const button = addButton(html);
    expect(button).toContain('aria-disabled="true"');
    expect(button).not.toMatch(/\sdisabled=""/);
    const id = /aria-describedby="([^"]+)"/.exec(button)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`<p id="${id ?? ""}" class="text-small font-regular text-fg-secondary">Die Galerie ist voll. Für mehr Fotos leg eine zweite Galerie an.</p>`);
    expect(html).toContain("50 von 50 Fotos");
  });

  it("folds the photos from six into rows with a thumbnail, the photo's number and its description", () => {
    const html = markup(gallery(12, (index) => (index % 4 === 0 ? "" : `Bühne ${String(index + 1)}`)));
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(12);
    const rows = rowsOf(html);
    // No field is mounted while a row is folded.
    for (const row of rows) expect(row).not.toContain("<input");
    expect(rows).toHaveLength(12);
    expect(rows[1]).toContain("Foto 2");
    // The description keeps its own direction inside the row.
    expect(rows[1]).toContain("<bdi>Bühne 2</bdi>");
    expect(rows[1]).toContain("size-control-md");
    expect(rows[1]).toContain("<img");
    expect(rows[1]).toContain('alt=""');
    // A photo without a description says so in its row.
    expect(rows[4]).toContain("Foto 5");
    expect(rows[4]).toContain("Ohne Beschreibung");
  });

  it("counts the photos without a description and offers to add them", () => {
    const html = markup(gallery(12, (index) => (index % 4 === 0 ? "" : `Bühne ${String(index + 1)}`)));
    expect(html).toContain("3 Fotos fehlt noch die Beschreibung: Screenreader überspringen sie.");
    expect(html).toContain("Beschreibungen ergänzen");
    expect(html).toContain("border border-line-strong bg-surface p-3");
    const described = markup(gallery(3, () => "Bühne"));
    expect(described).not.toContain("Beschreibungen ergänzen");
    expect(markup(gallery(2, (index) => (index === 0 ? "" : "Bühne")))).toContain("Einem Foto fehlt noch die Beschreibung: Screenreader überspringen es.");
  });

  it("says in a folded row that its picture is missing", () => {
    const html = markup({ ...gallery(8, () => "Bühne"), images: gallery(8, () => "Bühne").images.map((image, index) => (index === 6 ? { src: "none:", alt: "" } : image)) }, { "images.6.src": "required" });
    const rows = rowsOf(html);
    expect(rows[6]).toContain("lucide-circle-alert");
    expect(rows[6]).toContain("text-danger-strong");
    expect(rows[5]).not.toContain("lucide-circle-alert");
  });

  it("speaks English and Arabic, with the Arabic count noun", () => {
    const english = markup(gallery(12), {}, "en");
    expect(english).toContain("Add photos");
    expect(english).toContain("12 of 50 photos");
    expect(english).toContain("No description");
    expect(english).toContain("12 photos have no description yet: screen readers skip them.");
    const arabic = markup(gallery(50), {}, "ar");
    expect(arabic).toContain("إضافة صور");
    expect(arabic).toContain("50 من 50 صورة");
    expect(arabic).toContain("اكتمل هذا المعرض. لإضافة صور أخرى أنشئ معرضًا ثانيًا.");
    expect(arabic).toContain("بلا وصف");
  });

  it("uses only the console's semantic classes (black and grey), no shadow and no underline", () => {
    const html = markup(gallery(12));
    expect(html).not.toMatch(/\b(?:teal|gray|tint|white|ink)-/);
    expect(html).not.toMatch(/shadow|underline/);
  });
});

describe("the gallery's words", () => {
  const SRC = path.resolve(import.meta.dirname, "../..");
  const fields = (messages: Record<string, unknown>) => (messages.app as { fields: Record<string, unknown> }).fields;

  it("drop the one-slot Add photo, and no form reads it any more", () => {
    for (const messages of [de, en, ar]) expect(fields(messages)).not.toHaveProperty("addPhoto");
    for (const file of ["features/app/block-form.tsx", "features/app/gallery-fields.tsx"]) expect(readFileSync(path.join(SRC, file), "utf8")).not.toContain('"addPhoto"');
  });

  it("have the same new keys in every language", () => {
    const keys = ["addPhotos", "photoCount", "photosProgress", "photosAdded", "photosSkipped", "photosFailed", "photosFull", "photosNoAlt", "describePhotos", "photoNoAlt"];
    for (const messages of [de, en, ar]) for (const key of keys) expect(typeof fields(messages)[key], key).toBe("string");
  });
});

describe("how an Add photos ended", () => {
  const outcome = (patch: Partial<GalleryBatch>, locale: keyof typeof FILES = "de") =>
    renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        locale,
        messages: FILES[locale],
        timeZone: "Europe/Berlin",
        onError: fail,
        children: createElement(GalleryOutcome, { outcome: { added: 0, skipped: 0, failed: 0, aborted: false, problem: null, ...patch } }),
      }),
    );
  const alerts = (html: string) => [...html.matchAll(/<p role="alert"[^>]*>([^<]*)<\/p>/g)].map((match) => match[1]);

  it("says why when not one photo came through, in the words one picture gets", () => {
    expect(alerts(outcome({ failed: 1, problem: { reason: "type" } }))).toEqual(["Das ist kein Bild. Wähle ein JPG, PNG oder WebP."]);
    expect(alerts(outcome({ failed: 2, problem: { reason: "size" } }, "en"))).toEqual([en.app.form.imageErrors.size]);
    expect(alerts(outcome({ failed: 1, problem: { reason: "type" } }, "ar"))).toEqual([ar.app.form.imageErrors.type]);
    // Not "try again", which cannot help a PDF.
    expect(outcome({ failed: 1, problem: { reason: "type" } })).not.toContain("Versuch es noch einmal");
  });

  it("counts the failed ones when others came through, and says what did not fit", () => {
    const html = outcome({ added: 3, failed: 1, skipped: 2, problem: { failed: 1 } });
    expect(html).toContain('<p role="status" class="text-small empty:sr-only">3 Fotos hinzugefügt</p>');
    expect(alerts(html)).toEqual(["2 Fotos passten nicht mehr in die Galerie (höchstens 50).", "Ein Foto ließ sich nicht hinzufügen. Versuch es noch einmal."]);
  });

  it("keeps the status on the page, empty, before anything was added (so the words that arrive are read out)", () => {
    const empty = renderToStaticMarkup(createElement(NextIntlClientProvider, { locale: "de", messages: de, timeZone: "Europe/Berlin", onError: fail, children: createElement(GalleryOutcome, { outcome: null }) }));
    expect(empty).toBe('<p role="status" class="text-small empty:sr-only"></p>');
  });
});

// ---------------------------------------------------------------------------------------------
// Save waits

/** Draws a new block's editor once, with photos on their way (busy) or not, and hands it to the test. */
function editorFor<S extends Block>(source: S, busy: boolean, wrap: (editor: BlockEditor<S>) => BlockEditor<S> = (editor) => editor): BlockEditor<S> {
  const seen: { editor: BlockEditor<S> | null } = { editor: null };
  function Probe() {
    const editor = wrap(useBlockEditor({ source, creating: true }));
    // Said while drawing: React draws again at once, now busy (as after GalleryFields' onBusy(true)).
    if (busy && !editor.busy) editor.setBusy(true);
    else seen.editor = editor;
    return null;
  }
  // The show rules word their notice from app.fields, so the editor is drawn inside the app's words.
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale: "de", messages: de, timeZone: "Europe/Berlin", onError: fail, children: createElement(Probe) }));
  if (!seen.editor) throw new Error("the editor was not drawn");
  return seen.editor;
}

describe("Save while photos are on their way", () => {
  it("does nothing: save() answers false and nothing is added", () => {
    site.dispatch.mockClear();
    const editor = editorFor(gallery(3), true);
    expect(editor.busy).toBe(true);
    expect(editor.save()).toBe(false);
    expect(site.dispatch).not.toHaveBeenCalled();
    // Not a failed save either: no field is marked to fix.
    expect(editor.failedSaves).toBe(0);
    expect(editor.errors).toBeNull();
  });

  it("saves as before once they are in", () => {
    site.dispatch.mockClear();
    const editor = editorFor(gallery(3), false);
    expect(editor.busy).toBe(false);
    expect(editor.save()).toBe(true);
    expect(site.dispatch).toHaveBeenCalledWith({ type: "add", block: gallery(3) });
  });

  it("does nothing through the show rules either", () => {
    site.dispatch.mockClear();
    const tour: BlockOf<"events"> = { ...base, id: "tour", type: "events", items: [{ date: "2027-07-03", city: "Leipzig", venue: "Werk 2", url: "https://tickets.example.com/leipzig", status: "onsale" }] };
    expect(editorFor(tour, true, (current) => useShowRules(current)).save()).toBe(false);
    expect(site.dispatch).not.toHaveBeenCalled();
    expect(editorFor(tour, false, (current) => useShowRules(current)).save()).toBe(true);
    expect(site.dispatch).toHaveBeenCalledTimes(1);
  });
});
