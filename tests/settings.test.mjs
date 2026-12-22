/**
 * Unit tests for public/config/settings.js.
 * Validates schema, uniqueness, referential integrity, and immutability.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { APP_CONFIG, TAB_ITEMS } from "../public/config/settings.js";

const EXPECTED_TAB_COUNT = 4;
const EXPECTED_TAB_IDS = Object.freeze([
  "map",
  "generator",
  "soundtrack",
  "quiz",
]);
const VALID_ID_PATTERN = /^[a-z0-9-]+$/i;
const MUTATED_TITLE = "Changed title";
const EXTRA_TAB = Object.freeze({ id: "extra", label: "Extra" });

describe("TAB_ITEMS", () => {
  it("is a frozen array containing the four expected tab IDs in order", () => {
    assert.equal(Array.isArray(TAB_ITEMS), true);
    assert.equal(Object.isFrozen(TAB_ITEMS), true);
    assert.equal(TAB_ITEMS.length, EXPECTED_TAB_COUNT);
    assert.deepEqual(
      TAB_ITEMS.map((item) => item.id),
      [...EXPECTED_TAB_IDS]
    );
  });

  it("contains only frozen entries with valid IDs and non-empty labels", () => {
    for (const item of TAB_ITEMS) {
      assert.equal(typeof item, "object");
      assert.notEqual(item, null);
      assert.equal(Object.isFrozen(item), true);
      assert.equal(typeof item.id, "string");
      assert.match(item.id, VALID_ID_PATTERN);
      assert.equal(typeof item.label, "string");
      assert.ok(item.label.trim().length > 0);
    }
  });

  it("has unique tab IDs", () => {
    const uniqueIds = new Set(TAB_ITEMS.map((item) => item.id));
    assert.equal(uniqueIds.size, TAB_ITEMS.length);
  });
});

describe("APP_CONFIG", () => {
  it("is frozen and provides valid text and boolean fields", () => {
    assert.equal(typeof APP_CONFIG, "object");
    assert.notEqual(APP_CONFIG, null);
    assert.equal(Object.isFrozen(APP_CONFIG), true);
    assert.equal(typeof APP_CONFIG.title, "string");
    assert.ok(APP_CONFIG.title.trim().length > 0);
    assert.equal(typeof APP_CONFIG.subtitle, "string");
    assert.equal(typeof APP_CONFIG.footerText, "string");
    assert.equal(typeof APP_CONFIG.enableDebugLogging, "boolean");
  });

  it("uses a defaultTab that exists in TAB_ITEMS", () => {
    const validIds = new Set(TAB_ITEMS.map((item) => item.id));
    assert.equal(typeof APP_CONFIG.defaultTab, "string");
    assert.equal(validIds.has(APP_CONFIG.defaultTab), true);
  });

  it("rejects accidental mutation at runtime", () => {
    assert.throws(() => {
      APP_CONFIG.title = MUTATED_TITLE;
    }, TypeError);

    assert.throws(() => {
      TAB_ITEMS.push(EXTRA_TAB);
    }, TypeError);
  });
});