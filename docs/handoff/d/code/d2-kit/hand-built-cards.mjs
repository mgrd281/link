// Surfaces that stay as they are, each with its reason (the codemod and the lint rule's list say the same).
const file = (re) => (path) => re.test(path);
export const KEEP = [
  { why: "creator pages and the direction boards: the creator's own surfaces, or a design archive", match: file(/^features\/(directions|creator|media-kit|event-feeds|documents)\/|^app\/\[locale\]\/directions\//) },
  { why: "previews for one customer (Chili Massage): not touched", match: file(/^features\/previews\//) },
  { why: "features/legal: the legal pages' frame, not touched", match: file(/^features\/legal\//) },
  { why: "the dashboard's grouped surface: Panel, ListGroup and FieldGroup are one component each already, change their fill with the shell (group-data-[grouped]) and are in /app's first load", match: file(/^features\/app\/(screen|list)\.tsx$/) },
  { why: "in /app's first load, which has a few hundred bytes left: one card there would bring the kit's Card with it", match: file(/^features\/app\/home\/proposal-card\.tsx$/) },
  { why: "the visitor's manage page draws the kit's look without the kit's code: its island is at most 12 KB (view.tsx says so)", match: file(/^features\/bookings\/manage\/view\.tsx$/) },
  { why: "a field's frame, not a surface", match: (path, tag, c) => c.some((x) => /^(has-\[input|focus-within:)/.test(x)) },
  { why: "a choice: a label around a radio (RadioCard's place, D6 and D3 work)", match: (path, tag) => tag === "label" },
  { why: "a picture's frame", match: (path, tag) => tag === "canvas" || tag === "img" },
];
