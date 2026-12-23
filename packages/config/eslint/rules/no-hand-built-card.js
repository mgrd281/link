/**
 * linkyo/no-hand-built-card (D2.3): a surface of the product is the kit's `Card`, not a list of classes, so a card's
 * radius, frame and fill change in one place.
 *
 * Flags a plain element (div, section, li, ul, form, …) whose classes hold a card's radius and
 * - a hairline frame on a surface (`border border-line bg-surface`, also `border-line-strong`, `bg-surface-elevated`), or
 * - a padded step in the fill (`bg-canvas-muted p-6`), with a frame or without, or
 * - a dashed frame (`border border-dashed border-line-strong`).
 *
 * Not a card, and never flagged: a control (a link, a button, a label around a radio, a field's frame), a frame without
 * a fill, a drawn phone (`bg-ink`), paper (`bg-white`), a picture's frame (no padding), a band in the brand colour, a
 * creator page's surface (`bg-creator-*`).
 *
 * The classes are read wherever this file writes them: in the attribute, in a `cn()` call, in joined strings, in a
 * template and its expressions, in a `const` of the same file. A name imported from elsewhere cannot be followed.
 */
/** What the kit's `Card` draws by itself (`as`, packages/ui/src/card.tsx); the others become its child (`asChild`). */
const CARD_ELEMENTS = new Set(["div", "section", "article", "aside", "figure", "header", "footer", "ul", "ol", "li", "dl", "p"]);
const ELEMENTS = new Set([...CARD_ELEMENTS, "form", "details", "nav", "main", "fieldset", "span", "table", "blockquote"]);
const RADIUS = /^rounded-(lg|xl|card|panel)$/;

/** What kind of card these classes draw by hand, or null. Only unprefixed classes count. */
export function handBuiltCard(classes) {
  const has = (name) => classes.includes(name);
  if (!classes.some((name) => RADIUS.test(name))) return null;
  const framed = has("border");
  if (framed && has("border-dashed") && has("border-line-strong")) return "empty";
  const line = has("border-line") || has("border-line-strong");
  if (framed && line && has("bg-surface")) return "surface";
  if (framed && line && has("bg-surface-elevated")) return "elevated";
  if ((line || !framed) && has("bg-canvas-muted") && classes.some((name) => /^p[xy]?-\d/.test(name))) return "muted";
  return null;
}

/** Every string a class expression can hold. `constant(name)` gives the value of a `const` of this file, once. */
const literals = (node, constant) => {
  const read = (child) => literals(child, constant);
  switch (node?.type) {
    case "Literal": return typeof node.value === "string" ? [node.value] : [];
    case "TemplateLiteral": return [...node.quasis.map((part) => part.value.cooked ?? ""), ...node.expressions.flatMap(read)];
    case "BinaryExpression": return [...read(node.left), ...read(node.right)];
    case "JSXExpressionContainer": case "TSAsExpression": case "TSSatisfiesExpression": return read(node.expression);
    case "CallExpression": return node.arguments.flatMap(read);
    case "LogicalExpression": return read(node.right);
    case "ConditionalExpression": return [...read(node.consequent), ...read(node.alternate)];
    case "ArrayExpression": return node.elements.flatMap(read);
    // A class map: `cn({ grid: true, "p-4": open })`.
    case "ObjectExpression": return node.properties.flatMap(({ key, computed }) => (key?.type === "Identifier" && !computed ? [key.name] : read(key)));
    case "Identifier": return read(constant(node));
    default: return [];
  }
};

export default {
  meta: {
    type: "problem",
    docs: { description: "Surfaces are the kit's Card, not hand-written radius, frame and fill classes." },
    schema: [],
    messages: { card: 'Use <Card{{as}} tone="{{tone}}"> from @linkyo/ui instead of building a card from classes (ADR 0127). A surface that is not a card is listed with its reason in packages/config/eslint/kit-exceptions.js.' },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        const name = node.name.type === "JSXIdentifier" ? node.name.name : "";
        if (!ELEMENTS.has(name)) return;
        const attribute = node.attributes.find((item) => item.type === "JSXAttribute" && item.name.name === "className");
        if (!attribute) return;
        const seen = new Set();
        const constant = (identifier) => {
          let scope = context.sourceCode.getScope(identifier);
          while (scope && !scope.set.has(identifier.name)) scope = scope.upper;
          const definition = scope?.set.get(identifier.name)?.defs[0];
          if (definition?.type !== "Variable" || definition.parent.kind !== "const" || definition.node.id.type !== "Identifier" || seen.has(definition)) return null;
          seen.add(definition);
          return definition.node.init;
        };
        const tone = handBuiltCard(literals(attribute.value, constant).flatMap((text) => text.split(/\s+/)).filter(Boolean));
        if (tone) context.report({ node: attribute, messageId: "card", data: { tone, as: name === "div" ? "" : CARD_ELEMENTS.has(name) ? ` as="${name}"` : " asChild" } });
      },
    };
  },
};
