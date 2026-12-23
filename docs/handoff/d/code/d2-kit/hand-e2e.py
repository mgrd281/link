# The browser tests after the console's five panel switches became tabs (part of the admin commit): the role "radio" in a
# "radiogroup" is the role "tab" in a "tablist" there. Filters stay radios, so only the names of those five switches move.
#   python3 hand-e2e.py <folder with the specs>      prints every line it changes and every radio it left in the console's specs
import os, re, sys
E2E = sys.argv[1]
# The words of the five switches, as the specs write them: in the language's words or through the message files.
TAB = "|".join([
    r'"(?:Abo|Subscription|Notizen|Notes|Einladungen|Invites|Invite & approval|Page)"',
    r'[\w.]+\.customer\.tabs(?:\.\w+|\[\w+\])',
    r'(?:T|t|[a-z]{2}\.admin)(?:\.reports)?\.tabs\.(?:open|decided)',
    r'new RegExp\(t\.tabs\.open\)',
    r'locale === "ar" \? /\^للتحقق/ : /\^To check/',
])
GROUP = r'[\w.\[\]]+\.(?:customer\.tabs\.label|creator\.tabsLabel)'
RULES = [
    (re.compile(r'(\.getByRole\()"radiogroup"(, \{ name: (?:%s) \}\))' % GROUP), r'\1"tablist"\2'),
    (re.compile(r'(\.getByRole\()"radio"(, \{ name: (?:%s)(?:, exact: true)? \}\))' % TAB), r'\1"tab"\2'),
]
CONSOLE = re.compile(r"^(admin|team|reports|orders|bookings-admin|publishing).*\.ts$")
left, n = [], 0
for name in sorted(os.listdir(E2E)):
    if not CONSOLE.match(name): continue
    path = os.path.join(E2E, name); out = []
    for number, line in enumerate(open(path, encoding="utf8").read().split("\n"), 1):
        new = line
        if not re.search(r"\b(sheet|dialog|decide)\b[^;]*getByRole\(\"radio\"", line):
            for rule, to in RULES: new = rule.sub(to, new)
        if new != line: n += 1; print(f"{name}:{number} {new.strip()[:170]}")
        elif re.search(r'"radio(group)?"', line): left.append(f"{name}:{number} {line.strip()[:150]}")
        out.append(new)
    open(path, "w", encoding="utf8").write("\n".join(out))
print(f"\n{n} lines changed; radios that stay (filters, choices in a sheet):"); print("\n".join("  " + l for l in left))
