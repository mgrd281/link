# The unit tests that read source text or class strings, after the codemods.
import os, re
R = os.environ["REPO"] + "/apps/web/src/features/"
def edit(path, pairs):
    p = R + path; s = open(p).read()
    for a, b in pairs:
        assert a in s, (path, a[:90]); s = s.replace(a, b)
    open(p, "w").write(s)
edit("marketing/sparkles.test.ts", [
    ("/** The names a file imports from lucide-react. */\nfunction lucideImports(source: string): string[] {\n  return [...source.matchAll(/import\\s*(?:type\\s*)?\\{([^}]*)\\}\\s*from\\s*[\"']lucide-react[\"']/g)].flatMap((match) =>\n    (match[1] ?? \"\")\n      .split(\",\")\n      .map((name) => name.trim().replace(/^type\\s+/, \"\"))\n      .filter(Boolean),\n  );\n}\n\n", ""),
    ('  it.each(FILES)("%s does not import Sparkles", (file) => {', '  it.each(FILES)("%s does not draw the AI mark", (file) => {'),
    ("    const names = lucideImports(source);\n    expect(names.length).toBeGreaterThan(0);\n    expect(names.filter((name) => /^Sparkles(?:Icon)?(?:\\s+as\\s+\\w+)?$|^LucideSparkles/.test(name))).toEqual([]);\n    expect(source).not.toMatch(/\\bSparkles\\b/);\n",
     "    // Glyphs come from the kit by meaning (D2.4); a direct import would be a lint error, and is looked for all the same.\n    expect(source).toMatch(/\\bicons\\.\\w+/);\n    expect(source).not.toMatch(/\\bicons\\.ai\\b/);\n    expect(source).not.toMatch(/\\b(?:Lucide)?Sparkles(?:Icon)?\\b/);\n"),
])
edit("app/settings/review-texts.test.ts", [("/<Icon icon=\\{(?:ArrowLeft|ArrowRight|Send)\\}[^>]*>/g", "/<Icon icon=\\{icons\\.(?:back|forward|send)\\}[^>]*>/g")])
edit("app/form.test.ts", [("truncate text-small font-regular text-fg-secondary", "truncate text-small text-fg-secondary"), ("grid grid-cols-1 gap-4 rounded-lg border border-line bg-surface p-4", "border rounded-card border-line bg-surface text-fg p-4 grid grid-cols-1 gap-4")])
edit("app/gallery-fields.test.ts", [("text-small font-regular text-fg-secondary", "text-small text-fg-secondary")])
print("tests edited")
