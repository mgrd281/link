import { PROJECT_SLUG_MAX, USERNAME_MAX } from "@linkyo/blocks/rules";
import { describe, expect, it } from "vitest";

import { QR_BORDER, qrModules } from "./qr";

/**
 * The QR code's modules as one SVG path of horizontal runs (ADR 0101): the runs draw exactly uqr's matrix, keep the
 * quiet zone, and the codes stay as coarse as §2.1 of the spec measured them. Strings only, no network.
 */

/** uqr itself, the reference the runs are read against (app code reaches it only through lib/qr.ts and share-qr.tsx). */
const { encode } = await import("uqr");

const RUN = /^M(\d+) (\d+)h(\d+)v1h-(\d+)z/;

interface Run {
  x: number;
  y: number;
  length: number;
}

/** The path read back as runs; fails on anything that is not a run. */
function runsOf(path: string): Run[] {
  const runs: Run[] = [];
  let rest = path;
  while (rest !== "") {
    const match = RUN.exec(rest);
    expect(match, rest.slice(0, 40)).not.toBeNull();
    if (!match) break;
    const [whole, x, y, length, back] = match;
    expect(back).toBe(length);
    runs.push({ x: Number(x), y: Number(y), length: Number(length) });
    rest = rest.slice(whole.length);
  }
  return runs;
}

/** The runs painted onto a light matrix of `size` × `size` modules. */
function paint(size: number, runs: readonly Run[]): boolean[][] {
  const matrix = Array.from({ length: size }, () => Array.from({ length: size }, () => false));
  for (const { x, y, length } of runs) {
    for (let column = x; column < x + length; column += 1) {
      const row = matrix[y];
      expect(row?.[column], `module ${String(column)},${String(y)} painted twice`).toBe(false);
      if (row) row[column] = true;
    }
  }
  return matrix;
}

const name = "m".repeat(USERNAME_MAX);
const slug = "p".repeat(PROJECT_SLUG_MAX);
const SERVED = "https://link-web-one.vercel.app";
const CANONICAL = "https://linkyo.app";

const SAMPLES = [
  `${CANONICAL}/mila?src=qr`,
  `${SERVED}/${name}/${slug}?src=qr`,
  `${SERVED}/de/p/sevag-ghazarian-2131af`,
  "https://linkyo.app/mila",
];

describe("the QR code's modules as runs", () => {
  it("draws exactly uqr's matrix (error correction M, the same quiet zone)", () => {
    for (const value of SAMPLES) {
      const { size, path } = qrModules(value);
      const { size: expected, data } = encode(value, { ecc: "M", border: QR_BORDER });
      expect(size, value).toBe(expected);
      expect(paint(size, runsOf(path)), value).toEqual(data);
    }
  });

  it("writes one rectangle per run of dark modules, never two that touch in a row", () => {
    for (const value of SAMPLES) {
      const runs = runsOf(qrModules(value).path);
      const ends = new Set(runs.map(({ x, y, length }) => `${String(x + length)},${String(y)}`));
      for (const { x, y, length } of runs) {
        expect(length).toBeGreaterThan(0);
        expect(ends.has(`${String(x)},${String(y)}`), `${value}: a run ends where ${String(x)},${String(y)} starts`).toBe(false);
      }
    }
  });

  it("keeps the quiet zone of four modules around the code (ISO/IEC 18004)", () => {
    expect(QR_BORDER).toBe(4);
    for (const value of SAMPLES) {
      const { size, path } = qrModules(value);
      const runs = runsOf(path);
      expect(runs.length).toBeGreaterThan(0);
      for (const { x, y, length } of runs) {
        expect(x).toBeGreaterThanOrEqual(QR_BORDER);
        expect(y).toBeGreaterThanOrEqual(QR_BORDER);
        expect(x + length).toBeLessThanOrEqual(size - QR_BORDER);
        expect(y + 1).toBeLessThanOrEqual(size - QR_BORDER);
      }
    }
  });

  it("is far shorter than one square per module", () => {
    const value = `${SERVED}/${name}/${slug}?src=qr`;
    const { data } = encode(value, { ecc: "M", border: QR_BORDER });
    const squares = data.flat().filter(Boolean).length;
    expect(runsOf(qrModules(value).path).length).toBeLessThan(squares * 0.7);
  });
});

describe("how many modules a desktop code has (spec §2.1; the quiet zone included)", () => {
  it.each([
    ["a short name on linkyo.app", `${CANONICAL}/mila?src=qr`, 37],
    ["a 30-character name on linkyo.app", `${CANONICAL}/${name}?src=qr`, 41],
    ["a 48-character project of a 30-character name on linkyo.app", `${CANONICAL}/${name}/${slug}?src=qr`, 49],
    ["a short name on the served origin", `${SERVED}/mila?src=qr`, 41],
    ["a 30-character name on the served origin", `${SERVED}/${name}?src=qr`, 45],
    ["the worst case: a 48-character project of a 30-character name on the served origin", `${SERVED}/${name}/${slug}?src=qr`, 53],
    ["an example page (/p, never marked)", `${SERVED}/de/p/sevag-ghazarian-2131af`, 41],
  ])("%s: %s", (_what, value, modules) => {
    expect(qrModules(value).size).toBe(modules);
  });

  it("measures the longest names the rules allow", () => {
    expect(name).toHaveLength(30);
    expect(slug).toHaveLength(48);
  });
});
