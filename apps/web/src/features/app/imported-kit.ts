import type { MediaKit } from "@linkyo/blocks";
import { storedKit } from "@linkyo/blocks/media-kit";

/**
 * The media kit an applied import leaves (ADR 0095): the file's kit content (the page's own kit when the file
 * has none), with the page's current switch. An import never publishes a kit, and never takes one down.
 */
export function importedKit(incoming: MediaKit | undefined, current: MediaKit | undefined): MediaKit | undefined {
  if (incoming === undefined) return current;
  const { on: _brought, ...content } = incoming;
  return storedKit(current?.on === true ? { ...content, on: true } : content);
}
