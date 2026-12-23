# After hand.py: the console's five panel switches on the kit's Tabs, and the nine "nothing here" boxes on EmptyState.
import re, os, sys
sys.argv = ["x"]
R = os.environ["REPO"] + "/apps/web/src/features/"
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "hand.py")).read()
exec(src[src.index("def kit("):src.index("# ai\n")])
def edit(path, pairs, *fs):
    p = R + path; s = open(p).read()
    for a, b in pairs:
        assert s.count(a) == 1, (path, s.count(a), a[:90]); s = s.replace(a, b)
    for f in fs: s = f(s)
    open(p, "w").write(s)
def prune(*names):
    """Drops named imports nothing uses any more; the blank lines between the groups stay."""
    def f(s):
        for n in names:
            body = re.sub(r"^import (?:type )?\{[^}]*\} from[^\n]*\n", "", s, flags=re.M)
            if re.search(r"\b%s\b" % n, body): continue
            def one(m):
                have = [x.strip() for x in m.group(1).split(",") if x.strip()]
                if n not in have: return m.group(0)
                have.remove(n)
                if not have: return ""
                if "\n" in m.group(1): return "import {\n" + "".join(f"  {h},\n" for h in have) + "} from" + m.group(2)
                return "import { " + ", ".join(have) + " } from" + m.group(2)
            s = re.sub(r"^import \{([^}]*)\} from([^\n]*\n)", one, s, flags=re.M)
        return s
    return f
def shift(start, end, by):
    """Indents the lines between two lines (each given as it stands, without its line end)."""
    def f(s):
        lines = s.split("\n"); i = lines.index(start); j = lines.index(end, i + 1)
        for k in range(i + 1, j):
            if lines[k].strip(): lines[k] = " " * by + lines[k]
        return "\n".join(lines)
    return f
MARK = 'className="grid justify-items-center gap-3 p-8 text-center"'

# --- Tabs
edit("admin/customer-detail-screen.tsx", [
    ("""      {/* The tabs are wider than a phone: the strip scrolls sideways from edge to edge (the page never
          does), with room around it for the focus ring. 44 px segments to a finger (touchSegmented). */}
      <div className="-mx-4 -my-1 overflow-x-auto px-4 py-1 md:mx-0 md:px-0">
        <Segmented
          label={t("tabs.label")}
          value={tab}
          onValueChange={setTab}
          className={cn("whitespace-nowrap", touchSegmented)}
          options={""", """      {/* The tabs are wider than a phone: the strip scrolls sideways inside itself, the page never does. */}
      <TabsRoot value={tab} onValueChange={setTab} className="grid min-w-0 grid-cols-1 gap-6">
        <TabStrip
          label={t("tabs.label")}
          onValueChange={setTab}
          scroll
          tabs={"""),
    ("""            .map((value) => ({ value, label: t(`tabs.${value}`) }))}
        />
      </div>

      {tab === "overview" ? (""", """            .map((value) => ({ value, label: t(`tabs.${value}`) }))}
        />
        <TabPanel key={tab} value={tab}>
      {tab === "overview" ? ("""),
    ("""<AccountBookings key={customer.status} customer={customer} now={now} /> : null}
""", """<AccountBookings key={customer.status} customer={customer} now={now} /> : null}
        </TabPanel>
      </TabsRoot>
"""),
], prune("touchSegmented", "cn"), kit("TabPanel", "TabsRoot", "TabStrip", drop=("Segmented",)), shift("        <TabPanel key={tab} value={tab}>", "        </TabPanel>", 4))
edit("admin/orders/orders-screen.tsx", [
    ("""      {contracts ? (
        <Segmented
          label={t("title")}
          value={tab}
          onValueChange={(next) => router.replace(next === "contracts" ? `${pathname}?tab=contracts` : pathname)}
          options={[
            { value: "orders", label: t("tabs.orders") },
            { value: "contracts", label: t("tabs.contracts") },
          ]}
        />
      ) : null}
      {tab === "orders" ? (
""", """      {/* Who may not see contracts has one list, so no tabs. */}
      {contracts ? (
        <Tabs
          label={t("title")}
          value={tab}
          onValueChange={(next) => router.replace(next === "contracts" ? `${pathname}?tab=contracts` : pathname)}
          tabs={[
            { value: "orders", label: t("tabs.orders") },
            { value: "contracts", label: t("tabs.contracts") },
          ]}
          scroll
          className="gap-6"
        >
          {(shown) => (shown === "orders" ? orders : <ContractsPanel now={now} />)}
        </Tabs>
      ) : (
        orders
      )}
    </Screen>
  );
}
@@CUT@@"""),
], )
p = R + "admin/orders/orders-screen.tsx"; s = open(p).read()
head, rest = s.split("@@CUT@@")
block = rest[: rest.index("      ) : (\n        <ContractsPanel")]
block = "".join(l[4:] if l.startswith("        ") else l for l in block.splitlines(True))
tail = rest[rest.index("    </Screen>\n  );\n}\n") + len("    </Screen>\n  );\n}\n"):]
at = head.rindex('  return (\n    <Screen title={t("title")} lead={t("lead")} wide>')
s = head[:at] + "  const orders = (\n" + block + "  );\n\n" + head[at:].rstrip("\n") + "\n" + tail
s = kit("Tabs")(s); open(p, "w").write(s)
edit("admin/creator-screen.tsx", [
    ("""      <div className="layer-sticky sticky top-16 border-b border-line bg-canvas lg:top-0">
        {/* Phones: who""", """      {/* No box of its own: the bar stays stuck to the page, and its strip and the panels below are one set of tabs. */}
      <TabsRoot value={tab} onValueChange={setTab} className="contents">
      <div className="layer-sticky sticky top-16 border-b border-line bg-canvas lg:top-0">
        {/* Phones: who"""),
    ("""<Segmented label={t("tabsLabel")} value={tab} onValueChange={setTab} options={tabs} className={cn("max-md:flex-1 max-md:[&>*]:flex-1", touchSegmented)} />""",
     """<TabStrip label={t("tabsLabel")} onValueChange={setTab} tabs={tabs} scroll className="max-md:flex-1 max-md:[&>*]:flex-1" />"""),
    ("""      {tab === "page" && editable ? <EditorScreen""", """      <TabPanel key={tab} value={tab}>
      {tab === "page" && editable ? <EditorScreen"""),
    ("""onLanguage={setChosen} /> : null}
""", """onLanguage={setChosen} /> : null}
      </TabPanel>
      </TabsRoot>
"""),
], kit("TabPanel", "TabsRoot", "TabStrip"), shift('      <TabPanel key={tab} value={tab}>', "      </TabPanel>", 2),
    shift('      <TabsRoot value={tab} onValueChange={setTab} className="contents">', "      </TabsRoot>", 2))
edit("admin/reports-screen.tsx", [
    ("""      <Segmented
        label={t("title")}
        value={tab}
        onValueChange={setTab}
        className={cn("justify-self-start", touchSegmented)}
        formatCount={(value) => count(value, locale)}
        options={[
          { value: "open", label: t("tabs.open"), ...(open.status === "ready" ? { count: open.reports.length } : {}) },
          { value: "decided", label: t("tabs.decided") },
        ]}
      />
      {shown.status""", """      <Tabs
        label={t("title")}
        value={tab}
        onValueChange={setTab}
        formatCount={(value) => count(value, locale)}
        tabs={[
          { value: "open", label: t("tabs.open"), ...(open.status === "ready" ? { count: open.reports.length } : {}) },
          { value: "decided", label: t("tabs.decided") },
        ]}
        className="gap-6"
      >
        {() =>
      shown.status"""),
    ("""          ))}
        </div>
      )}
      <YearPanel />""", """          ))}
        </div>
      )
        }
      </Tabs>
      <YearPanel />"""),
    # nothing here / could not load
    (f"""    <Card tone="empty" size="lg" {MARK}>
      <Icon icon={{icons.reports}} size="lg" className="text-fg-tertiary" />
      <p className="text-body text-fg-secondary">{{text}}</p>
    </Card>
  );""", """    <EmptyState framed icon={icons.reports} title={text} />
  );"""),
    (f"""        <Card tone="empty" size="lg" {MARK}>
          <p className="text-body text-fg-secondary">{{t("loadFailed")}}</p>
          <Button variant="secondary" icon={{icons.refresh}} onClick={{() => shown.reload()}}>
            {{t("retry")}}
          </Button>
        </Card>""", """        <EmptyState
          framed
          title={t("loadFailed")}
          action={
            <Button variant="secondary" icon={icons.refresh} onClick={() => shown.reload()}>
              {t("retry")}
            </Button>
          }
        />"""),
], prune("touchSegmented", "Card"), kit("Tabs", "EmptyState", drop=("Segmented",)), shift("        {() =>", "        }", 4))
edit("admin/referrals-screen.tsx", [
    ("""      <Segmented
        label={t("title")}
        value={pane}
        onValueChange={setPane}
        className={cn("justify-self-start", touchSegmented)}
        options={[
          { value: "verifications", label: t("tabs.verifications", { count: open.length }) },
          { value: "held", label: t("tabs.held", { count: held.length }) },
        ]}
      />

      {status""", """      <Tabs
        label={t("title")}
        value={pane}
        onValueChange={setPane}
        tabs={[
          { value: "verifications", label: t("tabs.verifications", { count: open.length }) },
          { value: "held", label: t("tabs.held", { count: held.length }) },
        ]}
        className="gap-6"
      >
        {() =>
      status"""),
    (f"""    <Card tone="empty" size="lg" {MARK}>
      <Icon icon={{icon}} size="lg" className="text-fg-tertiary" />
      <p className="text-body text-fg-secondary">{{text}}</p>
    </Card>
  );""", """    <EmptyState framed icon={icon} title={text} />
  );"""),
], prune("touchSegmented"), kit("Tabs", "EmptyState", drop=("Segmented",)))
p = R + "admin/referrals-screen.tsx"; s = open(p).read()
a = s.index('<HeldRow key={invite.id}'); b = s.index("      )}\n", a); s = s[:b] + "      )\n        }\n      </Tabs>\n" + s[b + len("      )}\n"):]
s = shift("        {() =>", "        }", 4)(s)
# two siblings of the verifications panel stay a fragment with the screen's own step between them
for x, y in ((""") : pane === "verifications" ? (
            <>
""", """) : pane === "verifications" ? (
            <div className="grid grid-cols-1 gap-6">
"""), ("""<DecidedList requests={decided} /> : null}
            </>
""", """<DecidedList requests={decided} /> : null}
            </div>
""")):
    assert s.count(x) == 1, x; s = s.replace(x, y)
open(p, "w").write(s)

# --- EmptyState
for path, glyph, word in (("admin/activity-screen.tsx", "icons.activity", 't("empty")'), ("admin/customers-list-screen.tsx", "icons.team", 't("empty")')):
    edit(path, [(f"""        <Card tone="empty" size="lg" {MARK}>
          <Icon icon={{{glyph}}} size="lg" className="text-fg-tertiary" />
          <p className="text-body text-fg-secondary">{{{word}}}</p>
        </Card>""", f"""        <EmptyState framed icon={{{glyph}}} title={{{word}}} />""")], kit("EmptyState"))
edit("admin/creators-screen.tsx", [("""        <Card tone="empty" size="lg" className="grid justify-items-center gap-4 p-8 text-center">
          <span className="grid size-control-xl place-items-center rounded-full bg-selected text-selected-fg">
            <Icon icon={icons.creators} size="lg" />
          </span>
          <div className="grid grid-cols-1 gap-1">
            <p className="text-body-lg font-semibold">{rows.length === 0 ? t("emptyTitle") : t("noMatch")}</p>
            {rows.length === 0 ? <p className="max-w-prose text-small text-fg-secondary">{t("emptyBody")}</p> : null}
          </div>
          {rows.length === 0 && can("pages.create") ? (
            <Button variant="primary" size="lg" icon={icons.add} onClick={() => setCreating(true)}>
              {t("new")}
            </Button>
          ) : null}
        </Card>""", """        <EmptyState
          framed
          size="lg"
          icon={icons.creators}
          title={rows.length === 0 ? t("emptyTitle") : t("noMatch")}
          description={rows.length === 0 ? t("emptyBody") : undefined}
          action={
            rows.length === 0 && can("pages.create") ? (
              <Button variant="primary" size="lg" icon={icons.add} onClick={() => setCreating(true)}>
                {t("new")}
              </Button>
            ) : undefined
          }
        />""")], kit("EmptyState"))
edit("app/work-screen.tsx", [("""        <Card as="section" tone="empty" size="none" aria-labelledby="work-empty-title" className="grid justify-items-center gap-2 p-8 text-center">
          <h2 id="work-empty-title" className="text-title">
            {t("empty.title")}
          </h2>
          <p className="max-w-prose text-small text-fg-secondary">{t("empty.body")}</p>
        </Card>""", """        <EmptyState framed size="lg" headingLevel={2} title={t("empty.title")} description={t("empty.body")} />""")], kit("EmptyState"))
edit("app/editor-screen.tsx", [("""            <Card tone="empty" size="none" className="grid justify-items-center gap-1 p-8 text-center">
              <p className="text-title">{tWork("empty.title")}</p>
              <p className="max-w-prose text-small text-fg-secondary">{tWork("empty.body")}</p>
            </Card>""", """            <EmptyState framed size="lg" title={tWork("empty.title")} description={tWork("empty.body")} />"""),
    ("""          <Card tone="empty" size="none" className="grid justify-items-center gap-4 p-8 text-center">
            <span className="grid size-control-xl place-items-center rounded-full bg-selected text-selected-fg">
              <Icon icon={icons.page} size="lg" />
            </span>
            <div className="grid grid-cols-1 gap-1">
              {/* Its one button adds a link, so the words ask for one (a portfolio outside the dashboard too). */}
              <p className="text-title">{t("emptyTitle")}</p>
              <p className="max-w-prose text-small text-fg-secondary">{t("emptyBody")}</p>
            </div>
            {/* In a card, so rounded like every in-card button; the pill is for flow footers only. */}
            <Button variant="primary" size="lg" icon={icons.add} onClick={() => setAddOpen(true)}>
              {t("addFirst")}
            </Button>
          </Card>""", """          // Its one button adds a link, so the words ask for one (a portfolio outside the dashboard too). In a card, so
          // rounded like every in-card button; the pill is for flow footers only.
          <EmptyState
            framed
            size="lg"
            icon={icons.page}
            title={t("emptyTitle")}
            description={t("emptyBody")}
            action={
              <Button variant="primary" size="lg" icon={icons.add} onClick={() => setAddOpen(true)}>
                {t("addFirst")}
              </Button>
            }
          />""")], kit("EmptyState"))
print("panels and empty states done")
