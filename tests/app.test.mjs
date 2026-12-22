/**
 * Unit tests for pure helper functions exported by public/js/app.js.
 * Covers normal inputs, type mismatches, whitespace handling, malformed URIs,
 * fallback resolution, and keyboard navigation boundaries.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeNextTabIndex,
  normalizeText,
  parseHashTabId,
  resolveTabId,
  validateTabEntry,
} from "../public/js/app.js";

const FALLBACK_TEXT = "Fallback";
const SAMPLE_TABS = Object.freeze([
  Object.freeze({ id: "map" }),
  Object.freeze({ id: "generator" }),
  Object.freeze({ id: "soundtrack" }),
  Object.freeze({ id: "quiz" }),
]);
const EXPECTED_INVALID_INDEX = -1;
const DEFAULT_TAB_ID = "map";
const UNKNOWN_TAB_ID = "unknown-tab";
const MALFORMED_HASH = "#%E0%A4%A";

describe("normalizeText", () => {
  it("trims valid non-empty strings", () => {
    assert.equal(normalizeText("  Hallo Welt  ", FALLBACK_TEXT), "Hallo Welt");
  });

  it("returns fallback for empty, whitespace-only, or non-string values", () => {
    assert.equal(normalizeText("", FALLBACK_TEXT), FALLBACK_TEXT);
    assert.equal(normalizeText("   ", FALLBACK_TEXT), FALLBACK_TEXT);
    assert.equal(normalizeText(null, FALLBACK_TEXT), FALLBACK_TEXT);
    assert.equal(normalizeText(undefined, FALLBACK_TEXT), FALLBACK_TEXT);
    assert.equal(normalizeText(42, FALLBACK_TEXT), FALLBACK_TEXT);
  });
});

describe("parseHashTabId", () => {
  it("extracts, decodes, and trims valid URL hashes", () => {
    assert.equal(parseHashTabId("#map"), "map");
    assert.equal(parseHashTabId("#  quiz  "), "quiz");
    assert.equal(parseHashTabId("#%6dap"), "map");
    assert.equal(parseHashTabId("#%20soundtrack%20"), "soundtrack");
  });

  it("returns empty string for absent, empty, non-hash, or malformed inputs", () => {
    assert.equal(parseHashTabId(""), "");
    assert.equal(parseHashTabId("#"), "");
    assert.equal(parseHashTabId("#   "), "");
    assert.equal(parseHashTabId("map"), "");
    assert.equal(parseHashTabId(null), "");
    assert.equal(parseHashTabId(MALFORMED_HASH), "");
  });
});

describe("validateTabEntry", () => {
  it("normalizes valid tab objects", () => {
    assert.deepEqual(validateTabEntry({ id: " map ", label: " Karte " }), {
      id: "map",
      label: "Karte",
    });
  });

  it("rejects non-objects, arrays, invalid IDs, and blank labels", () => {
    assert.equal(validateTabEntry(null), null);
    assert.equal(validateTabEntry("map"), null);
    assert.equal(validateTabEntry([]), null);
    assert.equal(validateTabEntry({ id: "", label: "Karte" }), null);
    assert.equal(validateTabEntry({ id: "bad id!", label: "Karte" }), null);
    assert.equal(validateTabEntry({ id: "map", label: "   " }), null);
    assert.equal(validateTabEntry({ id: 123, label: "Karte" }), null);
  });
});

describe("resolveTabId", () => {
  it("prefers a valid hash over the configured default tab", () => {
    assert.equal(resolveTabId("#quiz", SAMPLE_TABS, DEFAULT_TAB_ID), "quiz");
  });

  it("falls back to defaultTabId when the hash is empty or unknown", () => {
    assert.equal(resolveTabId("", SAMPLE_TABS, "soundtrack"), "soundtrack");
    assert.equal(
      resolveTabId("#quatsch", SAMPLE_TABS, DEFAULT_TAB_ID),
      DEFAULT_TAB_ID
    );
  });

  it("falls back to the first available tab when both hash and default are invalid", () => {
    assert.equal(
      resolveTabId("#quatsch", SAMPLE_TABS, UNKNOWN_TAB_ID),
      SAMPLE_TABS[0].id
    );
  });

  it("returns empty string when the tabs list is empty or invalid", () => {
    assert.equal(resolveTabId("#map", [], DEFAULT_TAB_ID), "");
    assert.equal(resolveTabId("#map", null, DEFAULT_TAB_ID), "");
  });
});

describe("computeNextTabIndex", () => {
  it("moves right and left with circular wrap-around", () => {
    assert.equal(computeNextTabIndex("ArrowRight", 0, 4), 1);
    assert.equal(computeNextTabIndex("ArrowRight", 3, 4), 0);
    assert.equal(computeNextTabIndex("ArrowLeft", 2, 4), 1);
    assert.equal(computeNextTabIndex("ArrowLeft", 0, 4), 3);
  });

  it("jumps directly to first or last tab on Home and End", () => {
    assert.equal(computeNextTabIndex("Home", 2, 4), 0);
    assert.equal(computeNextTabIndex("End", 1, 4), 3);
  });

  it("returns -1 for unrelated keys or invalid index/count arguments", () => {
    assert.equal(computeNextTabIndex("Enter", 0, 4), EXPECTED_INVALID_INDEX);
    assert.equal(computeNextTabIndex(null, 0, 4), EXPECTED_INVALID_INDEX);
    assert.equal(
      computeNextTabIndex("ArrowRight", -1, 4),
      EXPECTED_INVALID_INDEX
    );
    assert.equal(
      computeNextTabIndex("ArrowRight", 4, 4),
      EXPECTED_INVALID_INDEX
    );
    assert.equal(
      computeNextTabIndex("ArrowRight", 0, 0),
      EXPECTED_INVALID_INDEX
    );
    assert.equal(
      computeNextTabIndex("ArrowRight", 1.5, 4),
      EXPECTED_INVALID_INDEX
    );
  });
});