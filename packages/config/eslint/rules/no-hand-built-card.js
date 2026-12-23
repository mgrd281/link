/**
 * linkyo/no-hand-built-card (D2.3): a surface of the product is the kit's `Card`, not a list of classes, so a card's
 * radius, frame and fill change in one place.
 *
 * Flags a plain element (div, section, li, ul, form, …) whose classes hold a card's radius and
 * - a hairline frame on a surface (`border border-line bg-surface`, also `border-line-strong`, `bg-surface-elevated`), or
 * - a padded step in the fill without a frame (`bg-canvas-muted p-6`), or
 * - a dashed frame (`border border-dashed border-line-strong`).
 *
 * Not a card, and never flagged: a control (a link, a button, a label around a radio, a field's frame), a frame without
 * a fill, a drawn phone (`bg-ink`), paper (`bg-white`), a picture's frame, a band in the brand colour, a creator page's
 * surface (`bg-creator-*`).
 */
const ELEMENTS = new Set(["form", "details", "div", "section", "article", "aside", "figure", "header", "footer", "ul", "ol", "li", "dl", "p"]);
const RADIUS = /^rounded-(lg|xl|card|panel)$/;

/** What kind of card these classes draw by hand, or null. Only unprefixed classes count. */
export function handBuiltCard(classes) {
  const has = (name) => classes.includes(name);
  if (!classes.some((name) => RADIUS.test(name))) return null;
  const framed = has("border");
  if (framed && has("border-dashed") && has("border-line-strong")) return "empty";
  if (framed && (has("border-line") || has("border-line-strong"))) {
    if (has("bg-surface")) return "surface";
    if (has("bg-surface-elevated")) return "elevated";
    return null;
  }
  if (!framed && has("bg-canvas-muted") && classes.some((name) => /^p[xy]?-\d/.test(name))) return "muted";
  return null;
}

const literals = (node) => {
  if (!node) return [];
  switch (node.type) {
    case "Literal": return typeof node.value === "string" ? [node.value] : [];
    case "TemplateLiteral": return node.quasis.map((part) => part.value.cooked ?? "");
    case "JSXExpressionContainer": return literals(node.expression);
    case "CallExpression": return node.arguments.flatMap(literals);
    case "LogicalExpression": return literals(node.right);
    case "ConditionalExpression": return [...literals(node.consequent), ...literals(node.alternate)];
    case "ArrayExpression": return node.elements.flatMap(literals);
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
        const tone = attribute && handBuiltCard(literals(attribute.value).flatMap((text) => text.split(/\s+/)).filter(Boolean));
        if (tone) context.report({ node: attribute, messageId: "card", data: { tone, as: name === "div" ? "" : name === "form" || name === "details" ? " asChild" : ` as="${name}"` } });
      },
    };
  },
};
