import { readFileSync } from "node:fs";
import path from "node:path";

import { tokens } from "@linkyo/tokens";
import { expect, it } from "vitest";

import { EXAMPLES } from "./catalog";

/**
 * A laptop shows a portrait lower than 4:5 (poster/hero.tsx, programme D4.1): 560 × 448 px, cropped around its focal
 * point, its lower part fading into the page. Close-ups measured in their files, as a part of the photo's height: where
 * the hair begins and where the lips end. The frame cuts none of the hair, and the fade leaves the mouth.
 */
const FACES = {
  "noah-sarkis": { photo: "ex7-noah-sarkis", hair: 0.034, lips: 0.537 },
  "daniel-okafor": { photo: "ex-councillor", hair: 0.092, lips: 0.537 },
  "maya-finds": { photo: "ex3-affiliate-woman", hair: 0.015, lips: 0.322 },
} as const;

const FRAME = { width: tokens.layout.creator, height: 4 * tokens.spacing["24"] + tokens.spacing["16"] };

/** A JPEG's size from its first SOF0/SOF2 marker. */
function jpegSize(file: Buffer): { width: number; height: number } {
  const at = file.findIndex((byte, i) => byte === 0xff && (file[i + 1] === 0xc0 || file[i + 1] === 0xc2));
  return { width: file.readUInt16BE(at + 7), height: file.readUInt16BE(at + 5) };
}

it.each(Object.entries(FACES))("%s: the hair is whole in a laptop's lower picture, and the mouth is not under its fade", (slug, { photo, hair, lips }) => {
  const hero = EXAMPLES[slug]?.profile.hero;
  expect(hero?.src).toBe(`sample:${photo}`);
  const size = jpegSize(readFileSync(path.join(process.cwd(), "src/assets/examples", `${photo}.jpg`)));
  const height = (size.height * FRAME.width) / size.width;
  const above = (height - FRAME.height) * (hero?.focal?.[1] ?? 0.5);
  expect(height * hair - above, "from the frame's edge down to the hair, px").toBeGreaterThanOrEqual(0);
  // The fade begins at 45 % of the frame and ends at 90 %; a short one takes only the last fifth.
  const [from, to] = hero?.fade === "short" ? [0.8, 1 - tokens.spacing["6"] / FRAME.height] : [0.45, 0.9];
  const faded = ((height * lips - above) / FRAME.height - from) / (to - from);
  expect(faded, "how far the lips are into the fade").toBeLessThan(0.4);
});
