import { MOTION_LIBRARY, type MotionClip } from "@/features/creator/motion-library";

/**
 * The clips the moving header offers a page of this `kind` (D5, Settings › Profile): the ones made for it. While
 * nobody has said what the page is for, all of them. `kept`: clips the page already plays (now, or when the picker
 * opened); they stay on offer whatever their topic, so nothing chosen earlier disappears from under its owner.
 */
export function clipsFor(kind: string | undefined, ...kept: readonly (MotionClip | undefined)[]): readonly MotionClip[] {
  if (!kind) return MOTION_LIBRARY;
  return MOTION_LIBRARY.filter((clip) => clip.topic === kind || kept.includes(clip));
}
