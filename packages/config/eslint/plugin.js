import iconsFromKit from "./rules/icons-from-kit.js";
import noHandBuiltCard from "./rules/no-hand-built-card.js";
import noRawDesignValues from "./rules/no-raw-design-values.js";

/** Linkyo's own ESLint rules. */
const plugin = {
  meta: { name: "eslint-plugin-linkyo", version: "0.0.0" },
  rules: {
    "icons-from-kit": iconsFromKit,
    "no-hand-built-card": noHandBuiltCard,
    "no-raw-design-values": noRawDesignValues,
  },
};

export default plugin;
