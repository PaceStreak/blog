// Shiki's highlighting as classes instead of style="" attributes, so the CSP
// can be `style-src 'self'` with no 'unsafe-inline'.
//
// Shiki colours every token with a style attribute, and Astro's own Shiki
// transformer adds more (wrapping on <pre>, `user-select: none` on a diff
// block's +/- marker). Under `style-src 'self'` the browser drops every one of
// them silently. This transformer runs last (Astro puts user transformers
// after its own) and turns each declaration into a class whose name says what
// it does, e.g. `color:#FF7B72` becomes `sh-c-ff7b72`. Because the names carry
// their values, the stylesheet is rebuilt from the rendered posts alone (see
// src/pages/code.css.ts), whatever the theme and however the content cache
// was warmed. A declaration with no mapping fails the build rather than
// shipping uncoloured code.
//
// Plain .mjs so astro.config.mjs can import it directly.

/** Declarations whose value is fixed, and the class that applies each one. */
const FIXED = {
  "font-style:italic": "sh-i",
  "font-weight:bold": "sh-b",
  "text-decoration:underline": "sh-u",
  "text-decoration:line-through": "sh-s",
  "user-select:none": "sh-nosel",
  "overflow-x:auto": "sh-ox",
  "white-space:pre-wrap": "sh-pw",
  "word-wrap:break-word": "sh-bw",
};

const FIXED_CSS = {
  "sh-i": "font-style:italic",
  "sh-b": "font-weight:bold",
  "sh-u": "text-decoration:underline",
  "sh-s": "text-decoration:line-through",
  "sh-nosel": "user-select:none;-webkit-user-select:none",
  "sh-ox": "overflow-x:auto",
  "sh-pw": "white-space:pre-wrap",
  "sh-bw": "overflow-wrap:break-word;word-wrap:break-word",
};

/** Colour properties, keyed by the class prefix that carries their value. */
const COLOUR = { color: "c", "background-color": "bg" };
const PROP_FOR = { c: "color", bg: "background-color" };
const HEX = /^#([0-9a-f]{3,8})$/i;

/** @param {string} declaration */
function classFor(declaration) {
  const d = declaration.replace(/\s+/g, "").toLowerCase();
  if (d in FIXED) return FIXED[d];
  const [prop, value] = d.split(":");
  const hex = HEX.exec(value ?? "");
  if (prop in COLOUR && hex) return `sh-${COLOUR[prop]}-${hex[1]}`;
  throw new Error(
    `shiki-classes: no class for the Shiki style "${declaration.trim()}". ` +
      "Add one to src/lib/shiki-classes.mjs; the CSP would drop it as an inline style.",
  );
}

/** @param {any} node */
function visit(node) {
  if (node.type === "element" && typeof node.properties?.style === "string") {
    const added = node.properties.style
      .split(";")
      .filter((d) => d.trim())
      .map(classFor);
    const current = node.properties.class ?? node.properties.className ?? [];
    const classes = Array.isArray(current) ? current : String(current).split(/\s+/);
    node.properties.class = [...new Set([...classes.filter(Boolean), ...added])].join(
      " ",
    );
    delete node.properties.className;
    delete node.properties.style;
  }
  for (const child of node.children ?? []) visit(child);
}

/** @type {import("shiki").ShikiTransformer} */
export const styleToClass = {
  name: "pacestreak:style-to-class",
  root(root) {
    visit(root);
  },
};

/**
 * The stylesheet for every class the transformer produced in `html`.
 * Scoped under .astro-code, which also lifts each rule above the page's own
 * element rules, as the inline style it replaces was.
 * @param {string} html
 */
export function codeCss(html) {
  const rules = new Set();
  for (const [, kind, hex] of html.matchAll(/\bsh-(c|bg)-([0-9a-f]{3,8})\b/g)) {
    const decl = `${PROP_FOR[kind]}:#${hex}`;
    rules.add(`.astro-code.sh-${kind}-${hex},.astro-code .sh-${kind}-${hex}{${decl}}`);
  }
  for (const [cls, decl] of Object.entries(FIXED_CSS)) {
    rules.add(`.astro-code.${cls},.astro-code .${cls}{${decl}}`);
  }
  return `/* Generated from the rendered posts by src/lib/shiki-classes.mjs. */\n${[...rules].sort().join("\n")}\n`;
}
