import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { edgeColumns, lumaBlocks, NEAR_BLACK } from "./jpeg-luma";
import { MOTION_LIBRARY } from "./motion-library";

/**
 * The library's stills and clips are shown edge to edge, so none may have a band of pure black at a side
 * (./jpeg-luma.ts reads a JPEG's brightness per 8 × 8 block for that).
 */

// 32 × 16 px, the left half black, the right half grey 200 (4:2:0): baseline with a restart marker
// after each MCU, and progressive as every motion still is saved.
const FIXTURES = {
  baseline: [
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQ",
    "ERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQU",
    "FBQUFBQUFBQUFBQUFBT/wAARCAAQACADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAgJ/8QAFBABAAAAAAAAAAAA",
    "AAAAAAAAAP/EABQBAQAAAAAAAAAAAAAAAAAAAAD/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/90ABAAB/9oADAMBAAIRAxEAPwDK",
    "oAH/0LAAB//Z",
  ],
  progressive: [
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQ",
    "ERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQU",
    "FBQUFBQUFBQUFBQUFBT/wgARCAAQACADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAgJ/8QAFAEBAAAAAAAAAAAA",
    "AAAAAAAAAP/aAAwDAQACEAMQAAABlQGhYP/EABQQAQAAAAAAAAAAAAAAAAAAADD/2gAIAQEAAQUCD//EABQRAQAAAAAAAAAA",
    "AAAAAAAAABD/2gAIAQMBAT8BP//EABQRAQAAAAAAAAAAAAAAAAAAABD/2gAIAQIBAT8BP//EABQQAQAAAAAAAAAAAAAAAAAA",
    "ADD/2gAIAQEABj8CD//EABQQAQAAAAAAAAAAAAAAAAAAADD/2gAIAQEAAT8hD//aAAwDAQACAAMAAAAQ8A//xAAUEQEAAAAA",
    "AAAAAAAAAAAAAAAQ/9oACAEDAQE/ED//xAAUEQEAAAAAAAAAAAAAAAAAAAAQ/9oACAECAQE/ED//xAAUEAEAAAAAAAAAAAAA",
    "AAAAAAAw/9oACAEBAAE/EA//2Q==",
  ],
};

describe("the motion library's stills", () => {
  it("are read block by block from a JPEG, baseline or progressive", () => {
    for (const [kind, parts] of Object.entries(FIXTURES)) {
      const blocks = lumaBlocks(Buffer.from(parts.join(""), "base64"));
      expect([blocks.width, blocks.height], kind).toEqual([32, 16]);
      for (const luma of edgeColumns(blocks, "left", 0.5)) expect(Math.abs(luma), kind).toBeLessThan(2);
      for (const luma of edgeColumns(blocks, "right", 0.5)) expect(Math.abs(luma - 200), kind).toBeLessThan(3);
    }
  });

  it("run to both edges: no band of pure black in the outer 2 % on either side", () => {
    for (const clip of MOTION_LIBRARY) {
      const file = readFileSync(join(process.cwd(), "src", "assets", "examples", `${clip.poster.replace("sample:", "")}.jpg`));
      const blocks = lumaBlocks(file);
      expect([blocks.width, blocks.height], clip.key).toEqual([clip.w, clip.h]);
      for (const side of ["left", "right"] as const) {
        const columns = edgeColumns(blocks, side, 0.02);
        expect(columns.length, `${clip.key} ${side}`).toBeGreaterThan(0);
        for (const luma of columns) expect(luma, `${clip.key}, ${side} edge`).toBeGreaterThan(NEAR_BLACK);
      }
    }
  });
});
