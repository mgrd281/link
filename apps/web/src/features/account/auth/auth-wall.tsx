import { PictureMarkup } from "@/features/marketing/picture-markup";
import { TiltedWall } from "@/features/marketing/tilted-wall";

/**
 * Beside the sign-up and sign-in forms: the tilted wall of example pages made with Linkyo, its
 * columns drifting past each other once, then resting (see TiltedWall). Wide screens only. Drawn on the
 * server, pictures too, so it brings no code to the browser (ADR 0137): they all load lazily, and a phone
 * never asks for one.
 */
export function AuthWall() {
  return <TiltedWall picture={PictureMarkup} moving className="hidden lg:block" />;
}
