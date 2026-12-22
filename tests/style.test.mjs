/**
 * Structural tests for public/css/style.css.
 * Verifies balanced syntax, custom property integrity, selector coverage against
 * public/index.html, accessibility rules, and absence of external asset imports.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const STYLE_CSS_PATH = fileURLToPath(
  new URL("../public/css/style.css", import.meta.url)
);
const INDEX_HTML_PATH = fileURLToPath(
  new URL("../public/index.html", import.meta.url)
);

const REQUIRED_TOKENS = Object.freeze([
  "--color-bg",
  "--color-surface",
  "--color-text",
  "--color-accent",
  "--color-error-bg",
  "--color-error-text",
  "--font-sans",
  "--font-serif",
]);

const COMMENT_PATTERN = /\/\*[\s\S]*?\*\//g;
const QUOTED_STRING_PATTERN = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g;
const ROOT_BLOCK_PATTERN = /:root\s*\{([^}]*)\}/g;
const CUSTOM_PROP_DEF_PATTERN = /(--[a-z0-9-]+)\s*:/gi;
const CUSTOM_PROP_REF_PATTERN = /var\(\s*(--[a-z0-9-]+)\s*(?:,|\))/gi;
const CLASS_ATTR_PATTERN = /(?:^|\s)class="([^"]+)"/gi;
const HIDDEN_RULE_PATTERN =
  /\[hidden\]\s*\{[^}]*display\s*:\s*none\s*!important\s*;?[^}]*\}/i;
const RESPONSIVE_MEDIA_PATTERN = /@media\s*\(\s*min-width\s*:\s*480px\s*\)/i;
const REDUCED_MOTION_PATTERN =
  /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/i;
const EXTERNAL_IMPORT_PATTERN = /@import\b/i;
const EXTERNAL_URL_PATTERN = /url\(\s*['"]?https?:/i;
const TAB_BUTTON_SELECTOR_PATTERN = /\.tab-btn(?![a-z0-9_-])/;
const ACTIVE_TAB_PATTERN = /\.tab-btn\[aria-selected="true"\]/i;
const FOCUS_TAB_PATTERN = /\.tab-btn:focus-visible/i;
const WHITESPACE_SPLIT_PATTERN = /\s+/;
const CLASS_BOUNDARY_SUFFIX = "(?![a-z0-9_-])";

/**
 * Loads a UTF-8 text file after verifying it exists and is non-empty.
 * @param {string} filePath - Absolute file path.
 * @returns {string} Raw file content.
 */
function loadTextFile(filePath) {
  if (!existsSync(filePath)) {
    throw new Error(`Required file not found at "${filePath}".`);
  }
  const content = readFileSync(filePath, "utf8");
  if (content.trim().length === 0) {
    throw new Error(`File at "${filePath}" is empty.`);
  }
  return content;
}

/**
 * Removes CSS comments and quoted strings so syntax checks avoid false matches.
 * @param {string} css - Raw stylesheet text.
 * @returns {string} Sanitized CSS text.
 */
function stripCommentsAndStrings(css) {
  return css.replace(COMMENT_PATTERN, "").replace(QUOTED_STRING_PATTERN, "");
}

/**
 * Verifies that curly braces open and close cleanly without underflow.
 * @param {string} css - Raw stylesheet text.
 * @returns {boolean} True when braces are balanced.
 */
function hasBalancedBraces(css) {
  const sanitized = stripCommentsAndStrings(css);
  let depth = 0;

  for (const char of sanitized) {
    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth < 0) {
        return false;
      }
    }
  }
  return depth === 0;
}

/**
 * Extracts all CSS custom property names declared inside :root blocks.
 * @param {string} cssWithoutComments - CSS with comments removed.
 * @returns {Set<string>} Set of declared custom property names.
 */
function extractRootTokens(cssWithoutComments) {
  /** @type {Set<string>} */
  const tokens = new Set();

  for (const blockMatch of cssWithoutComments.matchAll(ROOT_BLOCK_PATTERN)) {
    const declarations = blockMatch[1];
    for (const propMatch of declarations.matchAll(CUSTOM_PROP_DEF_PATTERN)) {
      tokens.add(propMatch[1]);
    }
  }
  return tokens;
}

/**
 * Extracts all CSS custom property names referenced via var(...).
 * @param {string} cssWithoutComments - CSS with comments removed.
 * @returns {Set<string>} Set of referenced custom property names.
 */
function extractReferencedTokens(cssWithoutComments) {
  /** @type {Set<string>} */
  const references = new Set();

  for (const refMatch of cssWithoutComments.matchAll(CUSTOM_PROP_REF_PATTERN)) {
    references.add(refMatch[1]);
  }
  return references;
}

/**
 * Extracts all unique class names appearing in HTML class attributes.
 * @param {string} html - Raw HTML content.
 * @returns {Set<string>} Set of class names.
 */
function extractHtmlClasses(html) {
  /** @type {Set<string>} */
  const classes = new Set();

  for (const match of html.matchAll(CLASS_ATTR_PATTERN)) {
    const names = match[1].trim().split(WHITESPACE_SPLIT_PATTERN);
    for (const name of names) {
      if (name.length > 0) {
        classes.add(name);
      }
    }
  }
  return classes;
}

/**
 * Checks whether a CSS class selector exists with an exact identifier boundary.
 * @param {string} cssWithoutComments - CSS with comments removed.
 * @param {string} className - Target class name without leading dot.
 * @returns {boolean} True when the selector is present.
 */
function hasClassSelector(cssWithoutComments, className) {
  const escaped = className.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`\\.${escaped}${CLASS_BOUNDARY_SUFFIX}`);
  return pattern.test(cssWithoutComments);
}

describe("public/css/style.css", () => {
  let rawCss = "";
  let cleanCss = "";
  let indexHtml = "";

  before(() => {
    rawCss = loadTextFile(STYLE_CSS_PATH);
    cleanCss = rawCss.replace(COMMENT_PATTERN, "");
    indexHtml = loadTextFile(INDEX_HTML_PATH);
  });

  it("has non-empty content and balanced curly braces", () => {
    assert.equal(hasBalancedBraces(rawCss), true);
  });

  it("defines all core design tokens and resolves every var() reference", () => {
    const defined = extractRootTokens(cleanCss);
    const referenced = extractReferencedTokens(cleanCss);

    for (const token of REQUIRED_TOKENS) {
      assert.equal(defined.has(token), true, `Missing :root token "${token}"`);
    }
    for (const ref of referenced) {
      assert.equal(
        defined.has(ref),
        true,
        `Referenced token "${ref}" is not defined in :root`
      );
    }
  });

  it("styles every class referenced in public/index.html", () => {
    const htmlClasses = extractHtmlClasses(indexHtml);
    assert.ok(htmlClasses.size > 0);

    for (const className of htmlClasses) {
      assert.equal(
        hasClassSelector(cleanCss, className),
        true,
        `Missing CSS selector for class ".${className}"`
      );
    }
  });

  it("styles dynamic tab buttons including active and focus states", () => {
    assert.match(cleanCss, TAB_BUTTON_SELECTOR_PATTERN);
    assert.match(cleanCss, ACTIVE_TAB_PATTERN);
    assert.match(cleanCss, FOCUS_TAB_PATTERN);
  });

  it("enforces hidden elements, responsive layout, and reduced motion", () => {
    assert.match(cleanCss, HIDDEN_RULE_PATTERN);
    assert.match(cleanCss, RESPONSIVE_MEDIA_PATTERN);
    assert.match(cleanCss, REDUCED_MOTION_PATTERN);
  });

  it("contains no external @import or http(s) url() requests", () => {
    assert.doesNotMatch(cleanCss, EXTERNAL_IMPORT_PATTERN);
    assert.doesNotMatch(cleanCss, EXTERNAL_URL_PATTERN);
  });
});