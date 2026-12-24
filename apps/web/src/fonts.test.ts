import { readFileSync } from "node:fs";
import path from "node:path";
import { brotliDecompressSync } from "node:zlib";

import { creatorTokens, tokens } from "@linkyo/tokens";
import { arabicFacesOf, PAIRING_IDS, TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

/**
 * The self-hosted Arabic faces (fonts.ts) against the files they serve: what each face's
 * `unicode-range` lets it draw, and whether every Arabic stack of a creator page has a face for the
 * common Arabic letters before its Latin face. fonts.ts runs only inside the Next compiler
 * (`next/font/local`), so the test reads its calls as text.
 */

const SRC = import.meta.dirname;
const source = readFileSync(path.join(SRC, "fonts.ts"), "utf8");

interface Face {
  name: string;
  id: string;
  files: string[];
  weights: string[];
  range: [number, number][] | null;
  /** next/font generates a local Arial metric fallback unless `adjustFontFallback: false`. */
  metricFallback: boolean;
}

const faces: Face[] = [...source.matchAll(/export const (\w+) = localFont\(\{([\s\S]*?)\n\}\);/g)].map(([, name = "", body = ""]) => {
  const id = /variable: "--font-face-([a-z0-9-]+)"/.exec(body)?.[1] ?? "";
  const files = [...body.matchAll(/(?:src|path): "([^"]+)"/g)].map(([, file = ""]) => path.resolve(SRC, file));
  const value = /prop: "unicode-range", value: "([^"]+)"/.exec(body)?.[1];
  const range = value
    ? value.split(",").map((part): [number, number] => {
        const [start = "", end] = part.trim().replace(/^U\+/i, "").split("-");
        return [parseInt(start, 16), parseInt(end ?? start, 16)];
      })
    : null;
  const weights = [...body.matchAll(/weight: "([^"]+)"/g)].map(([, weight = ""]) => weight);
  const metricFallback = !body.includes("adjustFontFallback: false");
  return { name, id, files, weights, range, metricFallback };
});
const faceById = new Map(faces.map((face) => [face.id, face]));

/** Every character a face's `unicode-range` names. */
const claimed = (face: Face) => (face.range ?? []).flatMap(([start, end]) => span(start, end));

const inRange = (face: Face, cp: number) => face.range === null || face.range.some(([start, end]) => cp >= start && cp <= end);
const isArabicFace = (face: Face | undefined) => Boolean(face?.range && inRange(face, 0x0628));

/** WOFF2 table tags by their 6-bit index (the WOFF2 spec's "known table tags"). */
// prettier-ignore
const KNOWN_TAGS = [
  "cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep", "CFF ", "VORG", "EBDT",
  "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS", "GSUB", "EBSC", "JSTF", "MATH",
  "CBDT", "CBLC", "COLR", "CPAL", "SVG ", "sbix", "acnt", "avar", "bdat", "bloc", "bsln", "cvar", "fdsc", "feat", "fmtx", "fvar",
  "gvar", "hsty", "just", "lcar", "mort", "morx", "opbd", "prop", "trak", "Zapf", "Silf", "Glat", "Gloc", "Feat", "Sill",
];

/** The code points a WOFF2 file maps to a glyph (its cmap, formats 4 and 12). */
function codePoints(file: string): Set<number> {
  const buf = readFileSync(file);
  if (buf.toString("latin1", 0, 4) !== "wOF2") throw new Error(`${file} is not WOFF2`);
  const numTables = buf.readUInt16BE(12);
  const totalCompressed = buf.readUInt32BE(20);
  let p = 48;
  const base128 = () => {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      const byte = buf[p++] ?? 0;
      value = value * 128 + (byte & 0x7f);
      if (!(byte & 0x80)) return value;
    }
    throw new Error("bad UIntBase128");
  };
  const directory: { tag: string; length: number }[] = [];
  for (let i = 0; i < numTables; i++) {
    const flags = buf[p++] ?? 0;
    let tag = KNOWN_TAGS[flags & 0x3f] ?? "";
    if ((flags & 0x3f) === 0x3f) {
      tag = buf.toString("latin1", p, p + 4);
      p += 4;
    }
    const version = (flags >> 6) & 3;
    let length = base128();
    // glyf and loca are transformed at version 0, every other table at a version other than 0.
    if (tag === "glyf" || tag === "loca" ? version === 0 : version !== 0) length = base128();
    directory.push({ tag, length });
  }
  const data = brotliDecompressSync(buf.subarray(p, p + totalCompressed));
  let offset = 0;
  let cmap: Buffer | undefined;
  for (const entry of directory) {
    if (entry.tag === "cmap") cmap = data.subarray(offset, offset + entry.length);
    offset += entry.length;
  }
  if (!cmap) throw new Error(`${file} has no cmap`);
  const points = new Set<number>();
  const subtables = cmap.readUInt16BE(2);
  for (let i = 0; i < subtables; i++) {
    const at = cmap.readUInt32BE(4 + i * 8 + 4);
    const format = cmap.readUInt16BE(at);
    if (format === 4) {
      const segments = cmap.readUInt16BE(at + 6) / 2;
      const ends = at + 14;
      const starts = ends + segments * 2 + 2;
      const deltas = starts + segments * 2;
      const rangeOffsets = deltas + segments * 2;
      for (let s = 0; s < segments; s++) {
        const start = cmap.readUInt16BE(starts + s * 2);
        const end = cmap.readUInt16BE(ends + s * 2);
        const delta = cmap.readInt16BE(deltas + s * 2);
        const rangeOffset = cmap.readUInt16BE(rangeOffsets + s * 2);
        for (let cp = start; cp <= end && cp !== 0xffff; cp++) {
          let glyph = 0;
          if (rangeOffset === 0) glyph = (cp + delta) & 0xffff;
          else {
            const raw = cmap.readUInt16BE(rangeOffsets + s * 2 + rangeOffset + (cp - start) * 2);
            glyph = raw === 0 ? 0 : (raw + delta) & 0xffff;
          }
          if (glyph !== 0) points.add(cp);
        }
      }
    } else if (format === 12) {
      const groups = cmap.readUInt32BE(at + 12);
      for (let g = 0; g < groups; g++) {
        const start = cmap.readUInt32BE(at + 16 + g * 12);
        const end = cmap.readUInt32BE(at + 20 + g * 12);
        for (let cp = start; cp <= end; cp++) points.add(cp);
      }
    }
  }
  return points;
}

/** What a face can draw: the code points of all its files that its unicode-range lets through. */
const drawable = (face: Face) => {
  const out = new Set<number>();
  for (const file of face.files) for (const cp of codePoints(file)) if (inRange(face, cp)) out.add(cp);
  return out;
};

const hex = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;
const span = (start: number, end: number) => Array.from({ length: end - start + 1 }, (_, i) => start + i);

/**
 * The Arabic every Arabic stack must draw in an Arabic face: the letters (not the rare U+063B–063F),
 * tatweel, the harakat, the Arabic-Indic digits, comma, semicolon and question mark, and the Persian
 * and Gulf letters پ چ ژ گ ک ی that Arabic-script names use.
 */
const COMMON_ARABIC = [...span(0x0621, 0x063a), ...span(0x0640, 0x0652), ...span(0x0660, 0x0669), 0x060c, 0x061b, 0x061f, 0x067e, 0x0686, 0x0698, 0x06af, 0x06a9, 0x06cc];

/** The leading Arabic faces of a CSS stack: the ones that come before its first Latin face. */
const arabicLead = (stack: string) => {
  const lead: Face[] = [];
  for (const [, id = ""] of stack.matchAll(/var\(--font-face-([a-z0-9-]+)/g)) {
    const face = faceById.get(id);
    if (!isArabicFace(face) || !face) break;
    lead.push(face);
  }
  return lead;
};

describe("Arabic faces in fonts.ts", () => {
  const arabic = faces.filter((face) => isArabicFace(face));

  it("finds every Arabic face and its files", () => {
    expect(arabic.map((face) => face.id).sort()).toEqual(["arabic-amiri", "arabic-amiri-full", "arabic-changa", "arabic-lalezar", "arabic-plex", "arabic-rakkas", "arabic-readex"]);
    for (const face of arabic) expect(face.files.length, face.id).toBeGreaterThan(0);
  });

  it("never claims a Latin letter or digit, so German pages load none of them", () => {
    const latin = [...span(0x30, 0x39), ...span(0x41, 0x5a), ...span(0x61, 0x7a)];
    for (const face of arabic) expect(latin.filter((cp) => inRange(face, cp)).map(hex), face.id).toEqual([]);
  });

  it("keeps the spaces between Arabic words in the Arabic face (no monospace or Arial gaps)", () => {
    for (const face of arabic) {
      const can = drawable(face);
      expect(can.has(0x20), `${face.id} U+0020`).toBe(true);
      expect(can.has(0xa0), `${face.id} U+00A0`).toBe(true);
    }
  });

  it("lets the Arabic pairing's face draw everything its file has (a page in that pairing renders as before the range)", () => {
    const plex = faceById.get("arabic-plex");
    if (!plex) throw new Error("arabic-plex missing");
    const visible = (cp: number) => cp >= 0x20 && !(cp >= 0x7f && cp <= 0x9f);
    for (const file of plex.files) {
      const missing = [...codePoints(file)].filter((cp) => visible(cp) && !inRange(plex, cp));
      expect(missing.map(hex), path.basename(file)).toEqual([]);
    }
  });

  it("gives every Arabic stack of a creator page the common Arabic letters before its Latin face", () => {
    const stacks: [string, string][] = [];
    for (const id of PAIRING_IDS) {
      const own = arabicFacesOf(id);
      if (own.display) stacks.push([`${id} display`, own.display.stack]);
      if (own.body) stacks.push([`${id} body`, own.body.stack]);
    }
    for (const id of TEMPLATE_IDS) {
      const own = (creatorTokens.templates[id] as { arabic?: { display?: { stack: string }; body?: { stack: string } } }).arabic;
      if (own?.display) stacks.push([`${id} display`, own.display.stack]);
      if (own?.body) stacks.push([`${id} body`, own.body.stack]);
    }
    stacks.push(["arabic pairing display", creatorTokens.pairings.arabic.display.stack], ["arabic pairing body", creatorTokens.pairings.arabic.body.stack]);
    expect(stacks.length).toBeGreaterThan(16);
    for (const [name, stack] of stacks) {
      const lead = arabicLead(stack);
      expect(lead.length, name).toBeGreaterThan(0);
      const covered = new Set(lead.flatMap((face) => [...drawable(face)]));
      expect(COMMON_ARABIC.filter((cp) => !covered.has(cp)).map(hex), name).toEqual([]);
    }
  });
});

/** Amiri in two parts: a small file for what Arabic pages write, the whole face behind it for every other character. */
describe("Amiri's cut faces", () => {
  const face = (id: string) => {
    const found = faceById.get(id);
    if (!found) throw new Error(`${id} missing`);
    return found;
  };
  const small = face("arabic-amiri");
  const full = face("arabic-amiri-full");

  it("say exactly the characters their files have: one too many would break a joined word, one too few would never be drawn", () => {
    for (const each of [small, full]) expect(each.files.map((file) => path.basename(file).replace(/-normal\.woff2$/, "").split("-").at(-1)), each.id).toEqual(["400", "700"]);
    for (const file of small.files) {
      const has = codePoints(file);
      expect(claimed(small).filter((cp) => !has.has(cp)).map(hex), path.basename(file)).toEqual([]);
      expect([...has].filter((cp) => !inRange(small, cp)).map(hex), path.basename(file)).toEqual([]);
    }
  });

  it("the small one is at most 60 KB in each weight and holds the letters of six ways of writing, with their vowel signs", () => {
    for (const file of small.files) expect(readFileSync(file).length, path.basename(file)).toBeLessThanOrEqual(60_000);
    const texts = {
      arabic: "أبجد هوّز حُطِّيَ كَلِمَنٌ سعفصٍ قرشتَ ثخذًا ضظغٌ آمنة ٱلله مؤمن شيء، بطء؛ لماذا؟ ٠١٢٣٤٥٦٧٨٩ ١٢٫٥٪ ﷺ",
      persian: "پژوهش گربه‌ها چیست؟ خانهٔ ما، نامۀ او، کی و یک ۰۱۲۳۴۵۶۷۸۹ ۱٬۰۰۰",
      urdu: "ٹھیک ڈھونڈو بڑے گھر میں ہوں۔ گلۂ دل، دائرۃ المعارف، آپ کےۓ ہے",
      kurdish: "ڕۆژی باش هەڤاڵ، ئێمە لە گوڵخانەین و چا دەخۆینەوە",
      uyghur: "ئۇيغۇرچە ئۆي، كۈن، ۋەتەن، ئېلان، ئىنسان، مېنىڭ گۈزەل ژۇرنىلىم، ھاۋا",
      maghrebi: "ڭادير وڤاس وڨفصة وݣلميم وپاريس وچا، ڢاس وڧسنطينة وڥيينا وڜراب",
      // A verse as people copy it: its own sukun, open tanwin (two encodings), pause and madd signs, small letters, the end of
      // a verse and the brackets around it. A sign from the whole face would leave the word joined and take its ligatures.
      quran: "﴿ٱلۡحَمۡدُ لِلَّهِ رَبِّ ٱلۡعَٰلَمِينَ ۝ لَا رَيۡبَۛ فِيهِۛ هُدٗى وَعَلَىٰٓ أَبۡصَٰرِهِمۡ غِشَٰوَةٞ مَرَضٗاۖ عَلِيمُۢ بَصِيرࣱ بِهِۦ لَهُۥ يَبۡصُۜطُ وَٱلۡكِتَٰبِ ۗ ۚ ۘ ۙ ۩ ۞﴾",
      honorifics: "محمدؐ علیؓ عیسیٰؑ غزالیؒ غالبؔ",
    };
    for (const [name, text] of Object.entries(texts)) expect([...new Set(text)].filter((char) => char !== "\n" && !inRange(small, char.codePointAt(0) ?? 0)), name).toEqual([]);
  });

  it("nothing Amiri drew before is lost: the whole face stands right behind the small one, before any other typeface", () => {
    expect(source).toMatch(/export const arabicAmiri = localFont\(\{[^}]*\}[^}]*\}[^)]*fallback: \["arabicAmiriFull"\]/);
    expect(source).toMatch(/export const arabicAmiriFull = localFont\(/);
    // The range Amiri had when it was one file, but for U+200F: no Amiri file has it, and a page must not fetch one for it.
    expect(/export const arabicAmiriFull = localFont\(\{[\s\S]*?value: "([^"]+)"/.exec(source)?.[1]).toBe(
      "U+0020, U+00A0, U+0600-06FF, U+0750-077F, U+0870-088E, U+0890-0891, U+0897-08E1, U+08E3-08FF, U+200C-200E, U+2010, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC",
    );
    for (const file of full.files) expect(codePoints(file).has(0x200f), path.basename(file)).toBe(false);
    expect(claimed(small).filter((cp) => !inRange(full, cp)).map(hex)).toEqual([]);
  });

  it("are cut by the script beside them, from the same list", () => {
    const script = readFileSync(path.join(SRC, "assets/fonts/amiri/subset.sh"), "utf8");
    expect(/^UNICODES="([^"]+)"$/m.exec(script)?.[1]).toBe(/export const arabicAmiri = localFont\(\{[\s\S]*?value: "([^"]+)"/.exec(source)?.[1]);
  });
});

describe("one declaration per file (B1.6)", () => {
  it("never serves a woff2 file twice (two families of one file download it twice)", () => {
    const files = faces.flatMap((face) => face.files);
    const twice = files.filter((file, index) => files.indexOf(file) !== index).map((file) => path.basename(file));
    expect(twice).toEqual([]);
    // The old second name is an alias of the one declaration, not a call of its own.
    expect(source).toMatch(/export const plexArabic = arabicPlex;/);
  });

  it("gives the product's Arabic face the weights the UI uses: 400, 500, 600 and 700", () => {
    const plex = faceById.get("arabic-plex");
    expect(plex?.weights).toEqual(["400", "500", "600", "700"]);
    expect(plex?.files.map((file) => path.basename(file))).toEqual([
      "ibm-plex-sans-arabic-arabic-400-normal.woff2",
      "ibm-plex-sans-arabic-arabic-500-normal.woff2",
      "ibm-plex-sans-arabic-arabic-600-normal.woff2",
      "ibm-plex-sans-arabic-arabic-700-normal.woff2",
    ]);
  });

  it("starts the Arabic product stacks with Plex, with no face before it that has a local() fallback and no unicode-range", () => {
    for (const stack of [tokens.font.family.sansArabic.stack, tokens.font.family.displayArabic.stack]) {
      const ids = [...stack.matchAll(/var\(--font-face-([a-z0-9-]+)/g)].map(([, id = ""]) => id);
      expect(ids[0], stack).toBe("arabic-plex");
      const first = faceById.get(ids[0] ?? "");
      expect(first?.metricFallback, "Plex has no Arial metric fallback").toBe(false);
      expect(first?.range).not.toBeNull();
    }
    // Every Arabic face is free of the metric fallback, so none can draw Arabic in local Arial.
    for (const face of faces.filter((each) => isArabicFace(each))) expect(face.metricFallback, face.id).toBe(false);
  });
});
