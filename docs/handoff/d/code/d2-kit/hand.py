# The hand work after the codemods, written once as edits so it could be tried on the copy; each area's result is exported as a patch.
import re, os
R = os.environ["REPO"] + "/apps/web/src/"
def sub(path, pairs, imports=()):
    p = R + path; s = open(p).read()
    for a, b in pairs:
        assert s.count(a) >= 1, (path, a[:80])
        s = s.replace(a, b)
    for f in imports: s = f(s)
    open(p, "w").write(s)
def kit(*names, drop=()):
    def f(s):
        m = re.search(r'import \{([^}]*)\} from "@linkyo/ui";', s)
        have = [x.strip() for x in m.group(1).split(",") if x.strip()] if m else []
        have = [h for h in have if h not in drop]
        for n in names:
            if n not in have: have.append(n)
        have.sort(key=lambda n: n.replace("type ", "").lower())
        one = "import { " + ", ".join(have) + ' } from "@linkyo/ui";'
        if len(one) > (100 if m and "\n" in m.group(1) else 160): one = "import {\n" + "".join(f"  {h},\n" for h in have) + '} from "@linkyo/ui";'
        return s[: m.start()] + one + s[m.end():]
    return f
def drop_line(rx): return lambda s: re.sub(rx, "", s, count=1, flags=re.M)

# ai
sub("features/ai/pro-sheet.tsx", [('<Sparkles aria-hidden className="size-icon-lg" />', '<Icon icon={icons.ai} size="lg" />')], [kit("Icon", "icons"), drop_line(r'^import \{ Sparkles \} from "lucide-react";\n')])

# marketing
open(R + "features/marketing/status-bar-icons.ts", "w").write('/** The three marks of a phone\'s status bar, drawn on the website\'s phones: pictures of a phone, no meanings of ours. */\nexport { BatteryFull, SignalHigh, Wifi } from "lucide-react";\n')
sub("features/marketing/try-phone.tsx", [], [lambda s: s.replace('import { BatteryFull, SignalHigh, Wifi } from "lucide-react";\n', "")])
p = R + "features/marketing/try-phone.tsx"; s = open(p).read()
locals_ = [m for m in re.finditer(r'^import [^\n]* from "\./[^"]*";\n', s, flags=re.M)]
target = next((m for m in locals_ if m.group(0).split('"')[1] > "./status-bar-icons"), None)
at = target.start() if target else locals_[-1].end()
s = s[:at] + 'import { BatteryFull, SignalHigh, Wifi } from "./status-bar-icons";\n' + s[at:]; open(p, "w").write(s)

# One glyph for "where the data lies" and one for "languages": the server and the letters, as the home page's trust cards have them.
sub("features/marketing/hero.tsx", [("[icons.invite, icons.security, icons.place]", "[icons.invite, icons.security, hostingIcon]")], [kit("hostingIcon")])
sub("features/marketing/pages/about-page.tsx", [('key: "languages", icon: icons.website', 'key: "languages", icon: languageIcon'), ('key: "hosting", icon: icons.place', 'key: "hosting", icon: hostingIcon')], [kit("hostingIcon", "languageIcon")])
sub("features/marketing/pages/security-page.tsx", [('id: "daten", icon: icons.place', 'id: "daten", icon: hostingIcon')], [kit("hostingIcon")])

sub("features/marketing/pages/contact-page.tsx", [
    ("function Card({ icon, title, children, className }: { icon: LucideIcon; title: string; children: ReactNode; className?: string }) {\n  return (\n    <article className={cn(\"grid content-start justify-items-start gap-3 rounded-xl bg-canvas-muted p-6 md:p-8\", className)}>",
     "function ContactCard({ icon, title, children, className }: { icon: LucideIcon; title: string; children: ReactNode; className?: string }) {\n  return (\n    <Card as=\"article\" tone=\"muted\" size=\"lg\" className={cn(\"grid content-start justify-items-start gap-3 md:p-8\", className)}>"),
    ("      {children}\n    </article>\n  );\n}", "      {children}\n    </Card>\n  );\n}"),
    ('<article className="grid content-start justify-items-start gap-3 rounded-xl border border-line bg-surface-elevated p-6 md:col-span-2 md:p-10">', '<Card as="article" tone="elevated" size="lg" className="grid content-start justify-items-start gap-3 md:col-span-2 md:p-10">'),
])
p = R + "features/marketing/pages/contact-page.tsx"; s = open(p).read()
s = re.sub(r"<Card (icon=)", r"<ContactCard \1", s)
# closing tags: walk and pair
out, stack, i = [], [], 0
for m in re.finditer(r"<(/?)(ContactCard|Card|article)\b[^>]*?(/?)>", s):
    out.append(s[i:m.start()]); i = m.end(); t = m.group(0)
    if m.group(1): t = f"</{stack.pop()}>"
    elif not m.group(3): stack.append(m.group(2))
    out.append(t)
s = "".join(out) + s[i:]
s = kit("Card")(s); open(p, "w").write(s)

sub("features/marketing/playground.tsx", [
    ("const root = useRef<HTMLDivElement>(null);", "const root = useRef<HTMLElement>(null);"),
    ('className="relative mx-auto grid w-full max-w-prose grid-cols-1 overflow-hidden rounded-xl border border-line bg-surface lg:mk-play', 'size="none"\n      className="relative mx-auto grid w-full max-w-prose grid-cols-1 overflow-hidden rounded-panel lg:mk-play'),
    ("    <div\n      ref={root}\n", "    <Card\n      ref={root}\n"),
], [kit("Card")])
p = R + "features/marketing/playground.tsx"; s = open(p).read()
at = s.index("    <Card\n      ref={root}\n"); end = s.index("\n    </div>\n  );\n", at); s = s[:end] + "\n    </Card>\n  );\n" + s[end + len("\n    </div>\n  );\n"):]; open(p, "w").write(s)

sub("features/marketing/sections.tsx", [
    ("""    <article
      aria-labelledby={titleId}
      data-plan={plan.id}
      data-when={plan.when}
      className={cn(
        "mk-reveal grid content-start gap-6 rounded-xl p-6 md:p-8",
        free ? "border border-line bg-surface-elevated md:col-span-2 lg:col-span-1" : "bg-canvas-muted",
      )}
    >""", """    <Card
      as="article"
      tone={free ? "elevated" : "muted"}
      size="lg"
      aria-labelledby={titleId}
      data-plan={plan.id}
      data-when={plan.when}
      className={cn("mk-reveal grid content-start gap-6 md:p-8", free && "md:col-span-2 lg:col-span-1")}
    >"""),
    ("""function SectionHeader({ id, title, lead, center = false }: { id: string; title: string; lead?: string; center?: boolean }) {
  return (
    <header className={cn("mk-reveal grid gap-4", center ? "max-w-prose md:mx-auto md:justify-items-center md:text-center" : "max-w-prose")}>
      <h2 id={id} className={SECTION_TITLE}>
        {title}
      </h2>
      {lead ? <p className="text-body-lg text-pretty text-fg-secondary">{lead}</p> : null}
    </header>
  );
}

""", ""),
    ('import { source } from "./picture-source";\n', 'import { source } from "./picture-source";\n'),
    ('from "./pricing";\n', 'from "./pricing";\nimport { SectionHeader } from "./section-header";\n'),
], [kit("Card")])
p = R + "features/marketing/sections.tsx"; s = open(p).read()
at = s.index("data-plan={plan.id}"); end = s.index("    </article>\n", at); s = s[:end] + "    </Card>\n" + s[end + len("    </article>\n"):]; open(p, "w").write(s)

open(R + "features/marketing/section-header.tsx", "w").write('''import { cn } from "@linkyo/ui";
import type { ReactNode } from "react";

import { SECTION_TITLE } from "./headings";

/**
 * The head of a section of the website: its title (h2) at the one section size (`SECTION_TITLE`), a sentence under it and,
 * above it, a short mark where a section has one. Home, /portfolio and the site pages share it. A card that carries an icon
 * tile above its title (Sicherheit, Funktionen) and a head that stays beside its list (the questions) lay out their own.
 */
export function SectionHeader({
  id,
  title,
  lead,
  above,
  center = false,
  still = false,
}: {
  id: string;
  title: ReactNode;
  lead?: ReactNode;
  above?: ReactNode;
  /** Centred from tablets on; phones always read from the start edge. */
  center?: boolean;
  /** Without the reveal while scrolling (the site pages, which are read, not toured). */
  still?: boolean;
}) {
  return (
    <header className={cn("grid max-w-prose gap-4", !still && "mk-reveal", center && "md:mx-auto md:justify-items-center md:text-center")}>
      {above}
      <h2 id={id} className={SECTION_TITLE}>
        {title}
      </h2>
      {lead ? <p className="text-body-lg text-pretty text-fg-secondary">{lead}</p> : null}
    </header>
  );
}
''')
sub("features/marketing/features.tsx", [
    ("""      <header className="mk-reveal grid max-w-prose gap-4 md:mx-auto md:justify-items-center md:text-center">
        <TryEyebrow ai={aiTab}>{aiTab ? t("try.ai.eyebrow") : t("try.eyebrow")}</TryEyebrow>
        <h2 id="try-title" className={SECTION_TITLE}>
          <span className="block">{t("try.title1")}</span>
          <span className="block text-link">{t("try.title2")}</span>
        </h2>
        <p className="text-body-lg text-pretty text-fg-secondary">{aiTab ? t("try.ai.lead") : t("try.lead")}</p>
      </header>
""", """      <SectionHeader
        id="try-title"
        center
        above={<TryEyebrow ai={aiTab}>{aiTab ? t("try.ai.eyebrow") : t("try.eyebrow")}</TryEyebrow>}
        title={
          <>
            <span className="block">{t("try.title1")}</span>
            <span className="block text-link">{t("try.title2")}</span>
          </>
        }
        lead={aiTab ? t("try.ai.lead") : t("try.lead")}
      />
"""),
    ("""      <header className="mk-reveal grid max-w-prose md:mx-auto md:justify-items-center md:text-center">
        <h2 id="features-title" className={SECTION_TITLE}>
          <span className="block text-fg-tertiary">{t("more.title1")}</span>
          <span className="block">{t("more.title2")}</span>
        </h2>
      </header>
""", """      <SectionHeader
        id="features-title"
        center
        title={
          <>
            <span className="block text-fg-tertiary">{t("more.title1")}</span>
            <span className="block">{t("more.title2")}</span>
          </>
        }
      />
"""),
])
p = R + "features/marketing/features.tsx"; s = open(p).read()
s = s.replace('import { SECTION_TITLE } from "./headings";\n', "")
loc = [m for m in re.finditer(r'^import [^\n]* from "\./([^"]*)";\n|^\} from "\./([^"]*)";\n', s, flags=re.M)]
after = next((m for m in loc if (m.group(1) or m.group(2)) > "section-header" and m.group(0).startswith("import")), None)
at = after.start() if after else loc[-1].end()
s = s[:at] + 'import { SectionHeader } from "./section-header";\n' + s[at:]; open(p, "w").write(s)

sub("features/marketing/portfolio/landing.tsx", [
    ("""function SectionHeader({ id, title, lead }: { id: string; title: string; lead: string }) {
  return (
    <header className="mk-reveal grid max-w-prose gap-4">
      <h2 id={id} className="text-h2 text-balance md:text-h1">
        {title}
      </h2>
      <p className="text-body-lg text-pretty text-fg-secondary">{lead}</p>
    </header>
  );
}

""", ""),
    ('<h2 id="portfolio-faq-title" className="mk-reveal text-h2 text-balance md:text-h1 lg:sticky lg:top-24 lg:self-start">', '<h2 id="portfolio-faq-title" className={cn(SECTION_TITLE, "mk-reveal lg:sticky lg:top-24 lg:self-start")}>'),
], [kit("cn")])
p = R + "features/marketing/portfolio/landing.tsx"; s = open(p).read()
up = [m for m in re.finditer(r'^import [^\n]* from "\.\./([^"]*)";\n', s, flags=re.M)]
def insert(s, path, line):
    up = [m for m in re.finditer(r'^import [^\n]* from "(\.\./[^"]*)";\n', s, flags=re.M)]
    nxt = next((m for m in up if m.group(1) > path), None)
    first_own = re.search(r'^import [^\n]* from "\./', s, flags=re.M)
    at = nxt.start() if nxt else (up[-1].end() if up else first_own.start())
    return s[:at] + line + s[at:]
if 'from "../headings"' in s:
    s = re.sub(r'import \{([^}]*)\} from "\.\./headings";', lambda m: "import { " + ", ".join(sorted({x.strip() for x in m.group(1).split(",") if x.strip()} | {"SECTION_TITLE"})) + ' } from "../headings";', s)
else: s = insert(s, "../headings", 'import { SECTION_TITLE } from "../headings";\n')
s = insert(s, "../section-header", 'import { SectionHeader } from "../section-header";\n'); open(p, "w").write(s)

sub("features/marketing/pages/site-page.tsx", [("""      <header className="grid max-w-prose gap-3">
        <h2 id={`${id}-title`} className={SECTION_TITLE}>
          {title}
        </h2>
        {lead ? <p className="text-body-lg text-pretty text-fg-secondary">{lead}</p> : null}
      </header>
""", """      <SectionHeader id={`${id}-title`} title={title} lead={lead} still />
"""), ('import { PAGE_TITLE, SECTION_TITLE } from "../headings";\n', 'import { PAGE_TITLE } from "../headings";\n')])
p = R + "features/marketing/pages/site-page.tsx"; s = open(p).read(); s = insert(s, "../section-header", 'import { SectionHeader } from "../section-header";\n'); open(p, "w").write(s)

p = R + "features/help/help-center.tsx"; s = open(p).read()
m = re.search(r'<details\n(.*?)\n(\s*)className="group border-line bg-surface scroll-mt-24 rounded-xl border"\n\s*>', s, flags=re.S); assert m
ind = m.group(2)
block_end = s.index("</details>", m.end())
new_open = f'<Card asChild size="none" className="group scroll-mt-24 rounded-panel">\n{ind}<details\n{m.group(1)}\n{ind}>'
s = s[: m.start()] + new_open + s[m.end(): block_end] + "</details>\n" + ind[:-2] + "</Card>" + s[block_end + len("</details>"):]
s = kit("Card")(s); open(p, "w").write(s)

# admin
p = R + "features/admin/security-screen.tsx"; s = open(p).read()
a = s.index('                  <form\n                    aria-label={t("blockTitle")}'); b = s.index("                  </form>\n", a) + len("                  </form>\n")
f = s[a:b].replace('                    className="grid gap-3 rounded-lg border border-line bg-surface p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"\n', "")
f = '                  <Card asChild size="sm" className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">\n' + "".join("  " + l if l.strip() else l for l in f.splitlines(True)) + "                  </Card>\n"
s = s[:a] + f + s[b:]; s = kit("Card")(s); open(p, "w").write(s)

# app
sub("features/app/form.tsx", [
    ('    <li className={folded ? cn("grid grid-cols-1 rounded-lg border border-line bg-surface px-4 py-2", open && "gap-4 pb-4") : "grid grid-cols-1 gap-4 rounded-lg border border-line bg-surface p-4"}>',
     '    <Card as="li" size={folded ? "none" : "sm"} className={cn("grid grid-cols-1", folded ? ["px-4 py-2", open && "gap-4 pb-4"] : "gap-4")}>'),
], [kit("Card")])
p = R + "features/app/form.tsx"; s = open(p).read(); a = s.index('<Card as="li" size={folded'); b = s.index("\n    </li>\n  );\n", a); s = s[:b] + "\n    </Card>\n  );\n" + s[b + len("\n    </li>\n  );\n"):]; open(p, "w").write(s)
sub("features/app/editor-screen.tsx", [
    ("""      data-row={block.id}
      className={cn(
        "group relative flex min-w-0 items-center gap-3 transition-[opacity,scale,background-color]""", """      data-row={block.id}
      // eslint-disable-next-line linkyo/no-hand-built-card -- a sortable row: its frame and fill are states (dragged, new, grouped)
      className={cn(
        "group relative flex min-w-0 items-center gap-3 transition-[opacity,scale,background-color]"""),
])

# design system
open(R + "features/design-system/specimen-icons.ts", "w").write('/** Glyphs /design shows on its sample controls: a text editor\'s bold and italic, a die. The product has none of these controls. */\nexport { Bold, Italic, Shuffle } from "lucide-react";\n')
sub("features/design-system/components-showcase.tsx", [], [drop_line(r'^import \{ Bold, Italic \} from "lucide-react";\n')])
sub("features/design-system/creator-playground.tsx", [], [drop_line(r'^import \{ Shuffle \} from "lucide-react";\n')])
for path, names in (("components-showcase.tsx", "Bold, Italic"), ("creator-playground.tsx", "Shuffle")):
    p = R + "features/design-system/" + path; s = open(p).read()
    loc = [m for m in re.finditer(r'^import [^\n]* from "(\./[^"]*)";\n', s, flags=re.M)]
    nxt = next((m for m in loc if m.group(1) > "./specimen-icons"), None)
    allimp = [m for m in re.finditer(r'^(?:import [^\n]*|\}) from "[^"]*";\n', s, flags=re.M)]
    at = nxt.start() if nxt else (loc[-1].end() if loc else allimp[-1].end())
    s = s[:at] + ("" if loc else "\n") + f'import {{ {names} }} from "./specimen-icons";\n' + s[at:]; open(p, "w").write(s)
print("hand edits done")
