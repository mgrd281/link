# What the written rules and the Arabic-arrows e2e say after D2.3 and D2.4: part of the last commit, when all of it is true.
import os
R = os.environ["REPO"] + "/"
def edit(path, pairs):
    s = open(R + path).read()
    for a, b in pairs:
        assert s.count(a) == 1, (path, s.count(a), a[:90]); s = s.replace(a, b)
    open(R + path, "w").write(s)
edit(".claude/skills/linkyo-design-tokens/SKILL.md", [
    ("""  (`packages/ui/src/icons.ts`) maps about 80 meanings (actions, ways through the product, states,
  areas, content, playback); /design#icons shows them all. Need a new meaning? Add it there (and to
  `ICON_GROUPS`), never a second glyph for an existing one. Lucide stays the only icon library; brand
  logos come from Simple Icons through `PlatformIcon`.
""", """  (`packages/ui/src/icons.ts`) maps about 80 meanings (actions, ways through the product, states,
  areas, content, playback); /design#icons shows them all. It is one object, loaded whole by every page
  that draws an icon, so it holds the shared vocabulary only. A meaning of one or two screens is a single
  name in `packages/ui/src/glyphs.ts` (`import { upIcon, printIcon } from "@linkyo/ui"`). Need a new
  meaning? Look in both files first, then add it to the one it belongs to (`icons` also needs
  `ICON_GROUPS`), never a second glyph for an existing one. Lucide stays the only icon library; brand
  logos come from Simple Icons through `PlatformIcon`.
- **No direct `lucide-react` import** outside `packages/ui` (`linkyo/icons-from-kit`). The one exception is a
  table of pictograms for content (a page kind, a block type, a link's icon): a file of its own whose name
  ends in `-icons.ts`. The type `LucideIcon` is free everywhere. A new glyph that points along the line of
  text goes into `DIRECTIONAL`, or `packages/ui/test/directional.test.ts` fails.
"""),
    ("`Briefcase` → `icons.work`.", "`Briefcase` → `workIcon`."),
    ("""`Card` (`size` sm/md/lg, `tone` surface/muted/creator, `interactive`), `RadioCard`""", """`Card` (`size` none/sm/md/lg, `tone` surface/elevated/muted/empty/creator, `as`, `asChild`, `interactive`; a
surface built from `rounded-lg border bg-surface` by hand is a lint error, `linkyo/no-hand-built-card`, and what is
no card is listed with its reason in `packages/config/eslint/kit-exceptions.js`), `RadioCard`"""),
])
edit(".claude/skills/linkyo-creator-dashboard/SKILL.md", [
    ("`SelectField` takes an `error` like a text field;", "The kit's `Select` takes an `error` like a text field;"),
    ("- `SwitchListRow` has its own module, `settings/switch-list-row.tsx` (import it from there, never through a screen);", "- `SwitchRow` has its own module, `features/app/switch-row.tsx` (with an `icon` it is a grouped list's row; import it from there, never through a screen);"),
])
edit(".claude/skills/linkyo-team-console/SKILL.md", [
    ("an icon in `activity-screen.tsx` (`ICONS`)", "an icon in `activity-icons.ts` (`ACTIVITY_ICONS`)"),
    ("""  that belong together are segments (Security: Alle, Fehlgeschlagen, Auffällig, Gesperrt).
""", """  that belong together are segments (Security: Alle, Fehlgeschlagen, Auffällig, Gesperrt).
- **What switches the whole content below it is the kit's `Tabs`** (one customer, orders, reports, referrals, a prepared
  page), so a screen reader hears tabs with their panels; what filters a list stays a `Segmented`. `scroll` where the
  words may not fit 320 px in shares of one width.
"""),
])
edit("apps/web/e2e/icons-rtl-app.spec.ts", [
    ("""  const source = readFileSync(path.resolve(import.meta.dirname, "../../../packages/ui/src/icons.ts"), "utf8");
  const start = source.indexOf("export const DIRECTIONAL");
  const names = [...source.slice(start, source.indexOf("]);", start)).matchAll(/^\\s+([A-Z][A-Za-z0-9]+),$/gm)].map((match) => match[1] ?? "");
""", ""),
    ("  return names.map((name) => {", "  return LUCIDE_DIRECTIONAL.map((name) => {"),
    ("/** lucide's own class name (`lucide-<name>`) of every glyph in DIRECTIONAL. */", "/** lucide's own class name (`lucide-<name>`) of every glyph that points along the line of text, in `DIRECTIONAL` or not. */"),
    ("""import ar from "../src/messages/ar.json" with { type: "json" };
""", """import { LUCIDE_DIRECTIONAL } from "../../../packages/ui/test/directional";
import ar from "../src/messages/ar.json" with { type: "json" };
"""),
    ('import { appendFileSync, mkdirSync, readFileSync } from "node:fs";', 'import { appendFileSync, mkdirSync } from "node:fs";'),
])
print("rules text and icons-rtl e2e written")
