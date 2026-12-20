import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * No translated words in the monospace face. Geist Mono has no Arabic letters, so Arabic set in `font-mono` falls to
 * whatever monospace face the system has, which on many systems draws each letter alone in its own cell instead of
 * joining them ("letter by letter", seen on /design in the creator-tone captions). `font-mono` is for what reads the
 * same in every language: code, hex values, token names, addresses, IDs and figures.
 *
 * The check reads every component in apps/web/src and packages/ui/src: an element whose class list names `font-mono`
 * may not hold a translator's call (`t("…")`, `tEdit(`…`)`) among its own words. Words that arrive through a prop are
 * not visible here; the /design captions, the Specimen label and the stage dashboard's delta were moved off the face by
 * hand for that reason.
 */

const WEB = path.resolve(import.meta.dirname, "..");
const UI = path.resolve(WEB, "../../../packages/ui/src");

/** Elements that hold a translated fallback but take the face only for their code (with the reason). */
const ALLOWED = new Map<string, string>([
  // The file name of a code sample in mono; the translated "Code sample" in its place takes the page's face.
  ["features/directions/poster/code-box.tsx", 'code.file && "font-mono"'],
]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return name.endsWith(".tsx") && !name.includes(".test.") ? [full] : [];
  });
}

/** The end of the opening tag that holds `at` (its `>`), skipping `{…}` expressions and arrows (`=>`). */
function tagEnd(source: string, at: number): number {
  let depth = 0;
  for (let i = at; i < source.length; i++) {
    const c = source[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth <= 0 && source[i - 1] !== "=") return i;
  }
  return -1;
}

const TRANSLATED = /(?<![\w.])t[A-Z]?\w*\(\s*["'`]/;

/** An element's own words: its content with the nested tags (and their props, an icon's label say) left out. */
function ownWords(content: string): string {
  let out = "";
  for (let i = 0; i < content.length; i++) {
    if (content[i] === "<" && /[A-Za-z/]/.test(content[i + 1] ?? "")) {
      const end = tagEnd(content, i);
      if (end < 0) break;
      i = end;
    } else out += content.charAt(i);
  }
  return out;
}

function offenders(file: string, base: string): string[] {
  const source = readFileSync(file, "utf8");
  const relative = path.relative(base, file);
  const out: string[] = [];
  for (const match of source.matchAll(/font-mono/g)) {
    const end = tagEnd(source, match.index);
    if (end < 0 || source[end - 1] === "/") continue;
    const close = source.indexOf("</", end);
    const words = ownWords(source.slice(end + 1, close < 0 ? undefined : close));
    if (!TRANSLATED.test(words)) continue;
    const allowed = ALLOWED.get(relative);
    if (allowed && source.slice(source.lastIndexOf("<", match.index), end).includes(allowed)) continue;
    const line = source.slice(0, match.index).split("\n").length;
    out.push(`${relative}:${String(line)}`);
  }
  return out;
}

describe("the monospace face holds no translated words", () => {
  it("in apps/web and packages/ui", () => {
    const found = [...files(WEB).flatMap((file) => offenders(file, WEB)), ...files(UI).flatMap((file) => offenders(file, UI))];
    expect(found).toEqual([]);
  });

  it("would catch one (the check itself)", () => {
    expect(ownWords('<Icon label={t("pass")} />{ratio}')).toBe("{ratio}");
    const sample = '<figcaption className="font-mono text-caption">{t(`state.${key}`)}</figcaption>';
    const end = tagEnd(sample, sample.indexOf("font-mono"));
    expect(TRANSLATED.test(sample.slice(end + 1, sample.indexOf("</", end)))).toBe(true);
    const code = '<span dir="ltr" className="font-mono">{device.ip}</span>';
    const codeEnd = tagEnd(code, code.indexOf("font-mono"));
    expect(TRANSLATED.test(code.slice(codeEnd + 1, code.indexOf("</", codeEnd)))).toBe(false);
  });
});
