/**
 * Structural tests for public/index.html.
 * Verifies required DOM anchors, privacy/meta tags, Leaflet CDN loading order,
 * map/generator/soundtrack/lightbox hooks, duplicate IDs, and alignment with settings.js.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { APP_CONFIG, TAB_ITEMS } from "../public/config/settings.js";

const INDEX_HTML_PATH = fileURLToPath(
  new URL("../public/index.html", import.meta.url)
);

const REQUIRED_ELEMENT_IDS = Object.freeze([
  "app-title",
  "app-subtitle",
  "error-banner",
  "tab-nav",
  "map-status",
  "map-canvas",
  "generator-filters",
  "generator-status",
  "generator-card",
  "generator-draw-btn",
  "soundtrack-heading",
  "soundtrack-description",
  "soundtrack-status",
  "soundtrack-player",
  "soundtrack-hint",
  "soundtrack-actions",
  "photo-lightbox",
  "app-footer",
]);

const EXPECTED_PANEL_ID_PREFIX = "panel-";
const EXPECTED_LABEL_ID_PREFIX = "tab-";
const LEAFLET_SCRIPT_SUBSTRING = "leaflet.js";
const APP_SCRIPT_SUBSTRING = "./js/app.js";

const LANG_ATTR_PATTERN = /<html\s+lang="de">/i;
const CHARSET_META_PATTERN = /<meta\s+charset="UTF-8"\s*\/?>/i;
const VIEWPORT_META_PATTERN =
  /<meta\s+name="viewport"\s+content="width=device-width,\s*initial-scale=1\.0"\s*\/?>/i;
const ROBOTS_META_PATTERN =
  /<meta\s+name="robots"\s+content="noindex,\s*nofollow"\s*\/?>/i;
const STYLESHEET_TAG_PATTERN =
  /<link\s+rel="stylesheet"\s+href="\.\/css\/style\.css"\s*\/?>/i;
const SCRIPT_TAG_PATTERN =
  /<script\s+type="module"\s+src="\.\/js\/app\.js"\s*><\/script>/i;
const LEAFLET_CSS_PATTERN =
  /<link\b[^>]*rel="stylesheet"[^>]*href="https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.css"[^>]*integrity="sha256-[^"]+"[^>]*crossorigin=""[^>]*\/?>/i;
const LEAFLET_JS_PATTERN =
  /<script\b[^>]*src="https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.js"[^>]*integrity="sha256-[^"]+"[^>]*crossorigin=""[^>]*\bdefer\b[^>]*><\/script>/i;
const NOSCRIPT_PATTERN = /<noscript>[\s\S]*?<\/noscript>/i;
const TAB_NAV_PATTERN =
  /<nav\b[^>]*id="tab-nav"[^>]*role="tablist"[^>]*>/i;
const ERROR_BANNER_PATTERN =
  /<div\b[^>]*id="error-banner"[^>]*role="alert"[^>]*\bhidden\b[^>]*>/i;
const MAP_PANEL_BLOCK_PATTERN =
  /<section\b[^>]*id="panel-map"[^>]*>([\s\S]*?)<\/section>/i;
const MAP_STATUS_PATTERN =
  /<p\b[^>]*id="map-status"[^>]*role="status"[^>]*\bhidden\b[^>]*>/i;
const MAP_CANVAS_PATTERN =
  /<div\b[^>]*id="map-canvas"[^>]*class="map-canvas"[^>]*>/i;
const GENERATOR_PANEL_BLOCK_PATTERN =
  /<section\b[^>]*id="panel-generator"[^>]*>([\s\S]*?)<\/section>/i;
const GENERATOR_FILTERS_PATTERN =
  /<div\b[^>]*id="generator-filters"[^>]*role="group"[^>]*>/i;
const GENERATOR_STATUS_PATTERN =
  /<p\b[^>]*id="generator-status"[^>]*role="status"[^>]*\bhidden\b[^>]*>/i;
const GENERATOR_CARD_PATTERN =
  /<div\b[^>]*id="generator-card"[^>]*\bhidden\b[^>]*>/i;
const GENERATOR_DRAW_BTN_PATTERN =
  /<button\b[^>]*id="generator-draw-btn"[^>]*type="button"[^>]*\bdisabled\b[^>]*>/i;
const SOUNDTRACK_PANEL_BLOCK_PATTERN =
  /<section\b[^>]*id="panel-soundtrack"[^>]*>([\s\S]*?)<\/section>/i;
const SOUNDTRACK_HEADING_PATTERN =
  /<h2\b[^>]*id="soundtrack-heading"[^>]*>/i;
const SOUNDTRACK_DESCRIPTION_PATTERN =
  /<p\b[^>]*id="soundtrack-description"[^>]*>/i;
const SOUNDTRACK_STATUS_PATTERN =
  /<p\b[^>]*id="soundtrack-status"[^>]*role="status"[^>]*\bhidden\b[^>]*>/i;
const SOUNDTRACK_PLAYER_PATTERN =
  /<div\b[^>]*id="soundtrack-player"[^>]*\bhidden\b[^>]*>/i;
const SOUNDTRACK_HINT_PATTERN =
  /<p\b[^>]*id="soundtrack-hint"[^>]*\bhidden\b[^>]*>/i;
const SOUNDTRACK_ACTIONS_PATTERN =
  /<div\b[^>]*id="soundtrack-actions"[^>]*\bhidden\b[^>]*>/i;
const LIGHTBOX_PATTERN =
  /<div\b[^>]*id="photo-lightbox"[^>]*class="photo-lightbox"[^>]*\bhidden\b[^>]*>/i;
const PANEL_TAG_PATTERN = /<section\b[^>]*\brole="tabpanel"[^>]*>/gi;
const ID_ATTR_PATTERN = /(?:^|\s)id="([^"]+)"/gi;
const DATA_PANEL_PATTERN = /(?:^|\s)data-panel="([^"]+)"/i;
const ARIA_LABELLEDBY_PATTERN = /(?:^|\s)aria-labelledby="([^"]+)"/i;
const SINGLE_ID_PATTERN = /(?:^|\s)id="([^"]+)"/i;
const HIDDEN_ATTR_PATTERN = /(?:^|\s)hidden(?=\s|\/?>|=)/i;

/**
 * Loads public/index.html safely and validates that it exists and is non-empty.
 * @param {string} filePath - Absolute path to the HTML file.
 * @returns {string} Raw UTF-8 HTML content.
 */
function loadHtmlFile(filePath) {
  if (!existsSync(filePath)) {
    throw new Error(`Required HTML file not found at "${filePath}".`);
  }
  const content = readFileSync(filePath, "utf8");
  if (content.trim().length === 0) {
    throw new Error(`HTML file at "${filePath}" is empty.`);
  }
  return content;
}

/**
 * Extracts all id attribute values from an HTML document.
 * @param {string} html - Raw HTML content.
 * @returns {string[]} List of found element IDs in document order.
 */
function extractAllIds(html) {
  const matches = html.matchAll(ID_ATTR_PATTERN);
  return Array.from(matches, (match) => match[1]);
}

/**
 * Parses tabpanel section opening tags into structured descriptors.
 * @param {string} html - Raw HTML content.
 * @returns {Array<{id: string, dataPanel: string, labelledBy: string, isHidden: boolean}>} Parsed panels.
 */
function parseTabPanels(html) {
  const tags = html.match(PANEL_TAG_PATTERN) ?? [];
  return tags.map((tag) => ({
    id: tag.match(SINGLE_ID_PATTERN)?.[1] ?? "",
    dataPanel: tag.match(DATA_PANEL_PATTERN)?.[1] ?? "",
    labelledBy: tag.match(ARIA_LABELLEDBY_PATTERN)?.[1] ?? "",
    isHidden: HIDDEN_ATTR_PATTERN.test(tag),
  }));
}

describe("public/index.html", () => {
  let html = "";

  before(() => {
    html = loadHtmlFile(INDEX_HTML_PATH);
  });

  it("declares HTML5 doctype, German language, meta tags, and noscript fallback", () => {
    assert.equal(html.trimStart().toLowerCase().startsWith("<!doctype html>"), true);
    assert.match(html, LANG_ATTR_PATTERN);
    assert.match(html, CHARSET_META_PATTERN);
    assert.match(html, VIEWPORT_META_PATTERN);
    assert.match(html, ROBOTS_META_PATTERN);
    assert.match(html, NOSCRIPT_PATTERN);
  });

  it("links the expected relative stylesheet and ES module script", () => {
    assert.match(html, STYLESHEET_TAG_PATTERN);
    assert.match(html, SCRIPT_TAG_PATTERN);
  });

  it("loads Leaflet 1.9.4 CDN CSS and deferred JS before app.js with SRI attributes", () => {
    assert.match(html, LEAFLET_CSS_PATTERN);
    assert.match(html, LEAFLET_JS_PATTERN);

    const leafletPos = html.indexOf(LEAFLET_SCRIPT_SUBSTRING);
    const appPos = html.indexOf(APP_SCRIPT_SUBSTRING);
    assert.ok(leafletPos > -1 && appPos > leafletPos);
  });

  it("contains all required DOM anchors and accessible container roles", () => {
    const ids = new Set(extractAllIds(html));
    for (const requiredId of REQUIRED_ELEMENT_IDS) {
      assert.equal(ids.has(requiredId), true, `Missing required id="${requiredId}"`);
    }
    assert.match(html, TAB_NAV_PATTERN);
    assert.match(html, ERROR_BANNER_PATTERN);
  });

  it("places map status and canvas inside #panel-map and keeps lightbox hidden initially", () => {
    const mapPanelMatch = html.match(MAP_PANEL_BLOCK_PATTERN);
    assert.ok(mapPanelMatch, "Missing #panel-map section");
    assert.match(mapPanelMatch[1], MAP_STATUS_PATTERN);
    assert.match(mapPanelMatch[1], MAP_CANVAS_PATTERN);
    assert.match(html, LIGHTBOX_PATTERN);
  });

  it("places generator controls and card inside #panel-generator in initial state", () => {
    const generatorPanelMatch = html.match(GENERATOR_PANEL_BLOCK_PATTERN);
    assert.ok(generatorPanelMatch, "Missing #panel-generator section");
    assert.match(generatorPanelMatch[1], GENERATOR_FILTERS_PATTERN);
    assert.match(generatorPanelMatch[1], GENERATOR_STATUS_PATTERN);
    assert.match(generatorPanelMatch[1], GENERATOR_CARD_PATTERN);
    assert.match(generatorPanelMatch[1], GENERATOR_DRAW_BTN_PATTERN);
  });

  it("places soundtrack header, status, player, hint, and actions inside #panel-soundtrack", () => {
    const soundtrackPanelMatch = html.match(SOUNDTRACK_PANEL_BLOCK_PATTERN);
    assert.ok(soundtrackPanelMatch, "Missing #panel-soundtrack section");
    assert.match(soundtrackPanelMatch[1], SOUNDTRACK_HEADING_PATTERN);
    assert.match(soundtrackPanelMatch[1], SOUNDTRACK_DESCRIPTION_PATTERN);
    assert.match(soundtrackPanelMatch[1], SOUNDTRACK_STATUS_PATTERN);
    assert.match(soundtrackPanelMatch[1], SOUNDTRACK_PLAYER_PATTERN);
    assert.match(soundtrackPanelMatch[1], SOUNDTRACK_HINT_PATTERN);
    assert.match(soundtrackPanelMatch[1], SOUNDTRACK_ACTIONS_PATTERN);
  });

  it("has no duplicate id attributes", () => {
    const ids = extractAllIds(html);
    const uniqueIds = new Set(ids);
    assert.equal(uniqueIds.size, ids.length);
  });

  it("defines one matching tabpanel per TAB_ITEMS entry with only defaultTab visible", () => {
    const panels = parseTabPanels(html);
    assert.equal(panels.length, TAB_ITEMS.length);

    for (const tab of TAB_ITEMS) {
      const panel = panels.find((entry) => entry.dataPanel === tab.id);
      assert.ok(panel, `Missing panel for tab "${tab.id}"`);
      assert.equal(panel.id, `${EXPECTED_PANEL_ID_PREFIX}${tab.id}`);
      assert.equal(panel.labelledBy, `${EXPECTED_LABEL_ID_PREFIX}${tab.id}`);

      const shouldBeHidden = tab.id !== APP_CONFIG.defaultTab;
      assert.equal(
        panel.isHidden,
        shouldBeHidden,
        `Unexpected hidden state for panel "${tab.id}"`
      );
    }
  });
});