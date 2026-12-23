/**
 * linkyo/icons-from-kit (D2.4): a screen takes its glyphs from @linkyo/ui by meaning (`icons.delete`, `upIcon`), so one
 * meaning shows one glyph and mirrors in Arabic by itself. The names in `lucide-react` say what is drawn, not what it means.
 *
 * Direct imports stay possible in a pictogram table: content keys (a page kind, a block type, a link's icon) mapped to
 * glyphs in a file of its own whose name ends in `-icons.ts` or `-icons.tsx`. The type `LucideIcon` is free everywhere.
 * Every way in counts: an import, a glyph passed on (`export … from`), one fetched later (`import()`), one glyph's own file
 * (`lucide-react/dist/…`).
 */
const TABLE = /-icons\.tsx?$/;
const ALL = "the glyphs";
const fromLucide = (source) => typeof source?.value === "string" && /^lucide-react(\/|$)/.test(source.value);

export default {
  meta: {
    type: "problem",
    docs: { description: "Glyphs come from @linkyo/ui by meaning, not from lucide-react by name." },
    schema: [],
    messages: {
      direct: "Take {{name}} from @linkyo/ui by its meaning: `icons.<meaning>` (packages/ui/src/icons.ts) or a single name (packages/ui/src/glyphs.ts). A table of pictograms goes into a file named *-icons.ts.",
    },
  },
  create(context) {
    if (TABLE.test(context.filename)) return {};
    const report = (node, name) => context.report({ node, messageId: "direct", data: { name } });
    const named = (item, name) => {
      if (item.importKind === "type" || item.exportKind === "type" || name === "LucideIcon") return;
      report(item, name);
    };
    return {
      ImportDeclaration(node) {
        if (!fromLucide(node.source) || node.importKind === "type") return;
        for (const item of node.specifiers) named(item, item.type === "ImportSpecifier" ? (item.imported.name ?? item.imported.value) : ALL);
      },
      ExportNamedDeclaration(node) {
        if (!fromLucide(node.source) || node.exportKind === "type") return;
        for (const item of node.specifiers) named(item, item.local.name ?? item.local.value);
      },
      ExportAllDeclaration(node) {
        if (fromLucide(node.source) && node.exportKind !== "type") report(node, ALL);
      },
      ImportExpression(node) {
        if (fromLucide(node.source)) report(node, ALL);
      },
    };
  },
};
