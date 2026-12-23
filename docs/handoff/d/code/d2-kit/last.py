# D2's last kit commit, once every area is in: both rules become errors, the longer ban list holds, ExternalLink leaves the
# kit's DIRECTIONAL set.   REPO=<checkout> python3 last.py
import os, shutil
HERE = os.path.dirname(os.path.abspath(__file__)); R = os.environ["REPO"] + "/"
def edit(path, pairs):
    s = open(R + path, encoding="utf8").read()
    for a, b in pairs:
        assert s.count(a) == 1, (path, s.count(a), a[:80]); s = s.replace(a, b)
    open(R + path, "w", encoding="utf8").write(s); print("edited", path)
shutil.copy(HERE + "/config/eslint/lucide-aliases.final.js", R + "packages/config/eslint/lucide-aliases.js")
edit("packages/config/eslint/kit-exceptions.js", [
    ('/** "warn" while the areas are converted one after the other, "error" from D2\'s last commit on. */\nexport const KIT_SEVERITY = "warn";', '/** "error" since every area was converted (D2.3, D2.4). */\nexport const KIT_SEVERITY = "error";')])
edit("packages/ui/src/icons.ts", [
    ("  Ellipsis,\n  ExternalLink,\n", "  Ellipsis,\n"),
    ("  // Until D2's last commit: no screen draws it after the icons codemod.\n  ExternalLink,\n", "")])
