/**
 * linkyo/icons-from-kit (D2.4): a screen takes its glyphs from @linkyo/ui by meaning (`icons.delete`, `upIcon`), so one
 * meaning shows one glyph and mirrors in Arabic by itself. The names in `lucide-react` say what is drawn, not what it means.
 *
 * Direct imports stay possible in a pictogram table: content keys (a page kind, a block type, a link's icon) mapped to
 * glyphs in a file of its own whose name ends in `-icons.ts` or `-icons.tsx`. The type `LucideIcon` is free everywhere.
 */
const TABLE = /-icons\.tsx?$/;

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
    return {
      ImportDeclaration(node) {
        if (node.source.value !== "lucide-react" || node.importKind === "type") return;
        for (const item of node.specifiers) {
          const name = item.type === "ImportSpecifier" ? (item.imported.name ?? item.imported.value) : "the glyphs";
          if (item.importKind === "type" || name === "LucideIcon") continue;
          context.report({ node: item, messageId: "direct", data: { name } });
        }
      },
    };
  },
};
