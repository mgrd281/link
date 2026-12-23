/**
 * Where the kit's rules do not hold, each place with its reason (D2.3, D2.4). A new entry needs one as good; "faster this
 * way" is none.
 */
/** Surfaces that are no `Card` (linkyo/no-hand-built-card). */
export const HAND_BUILT_SURFACES = [
  // Creator pages have surfaces of their own (the creator's radius, colours and frame), and the direction boards are an archive.
  "**/features/directions/**",
  "**/features/creator/**",
  "**/features/media-kit/**",
  "**/app/[[]locale[]]/directions/**",
  // One customer's preview (Chili Massage) and the legal pages' frame.
  "**/features/previews/**",
  "**/features/legal/**",
  // The dashboard's own grouped surface (Panel, ListGroup, FieldGroup): one component each, its fill follows the shell. They
  // and Home's proposal card are in the first load of /app, which has no room for a second card.
  "**/features/app/screen.tsx",
  "**/features/app/list.tsx",
  "**/features/app/home/proposal-card.tsx",
  // The visitor's manage page draws the kit's look without the kit's code, so that its island stays under 12 KB.
  "**/features/bookings/manage/view.tsx",
];

/** Files that draw lucide's glyphs directly although they are no pictogram table (linkyo/icons-from-kit). */
export const DIRECT_GLYPHS = [
  // Laufbahn's rendering stays exactly as it is, and one customer's preview is not touched.
  "**/features/directions/poster/laufbahn*",
  "**/features/previews/chili*",
];

/** "warn" while the areas are converted one after the other, "error" from D2's last commit on. */
export const KIT_SEVERITY = "warn";
