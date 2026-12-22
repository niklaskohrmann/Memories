/**
 * Unit tests for public/config/settings.js.
 * Validates schema, uniqueness, referential integrity, and immutability.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  APP_CONFIG,
  GENERATOR_CONFIG,
  MAP_CONFIG,
  SOUNDTRACK_CONFIG,
  TAB_ITEMS,
} from "../public/config/settings.js";
import { extractSpotifyPlaylistId } from "../public/js/soundtrack.js";

const EXPECTED_TAB_COUNT = 3;
const EXPECTED_TAB_IDS = Object.freeze(["map", "generator", "soundtrack"]);
const EXPECTED_CENTER_LENGTH = 2;
const MIN_LATITUDE = -90;
const MAX_LATITUDE = 90;
const MIN_LONGITUDE = -180;
const MAX_LONGITUDE = 180;
const MIN_ALLOWED_ZOOM = 0;
const RELATIVE_PREFIX = "./";
const JSON_SUFFIX = ".json";
const HTTPS_PREFIX = "https://";
const TILE_PLACEHOLDERS = Object.freeze(["{z}", "{x}", "{y}"]);
const MUTATED_ZOOM = 99;
const MUTATED_COORD = 0;
const MUTATED_LABEL = "Geändert";
const MUTATED_TIMEOUT = 1;
const EXPECTED_MAP_LABEL_KEYS = Object.freeze([
  "loading",
  "empty",
  "unavailable",
  "imageError",
  "openGalleryHint",
  "singlePhotoLabel",
  "photoCountSuffix",
  "photoCountSeparator",
  "closeGallery",
  "previousPhoto",
  "nextPhoto",
]);
const VALID_GENERATOR_MODES = Object.freeze(["all", "memory", "date"]);
const EXPECTED_GENERATOR_LABEL_KEYS = Object.freeze([
  "loading",
  "empty",
  "emptyCategory",
  "loadError",
  "imageError",
  "filterAll",
  "filterMemory",
  "filterDate",
  "drawButton",
  "memoryBadge",
  "dateBadge",
]);
const VALID_SOUNDTRACK_THEMES = Object.freeze([null, 0, 1]);
const MIN_EMBED_HEIGHT_PX = 152;
const MAX_EMBED_HEIGHT_PX = 1000;
const EXPECTED_SOUNDTRACK_LABEL_KEYS = Object.freeze([
  "heading",
  "description",
  "iframeTitle",
  "openLinkLabel",
  "missingPlaylist",
  "invalidPlaylist",
  "playbackHint",
  "unavailable",
]);
const VALID_ID_PATTERN = /^[a-z0-9-]+$/i;
const MUTATED_TITLE = "Changed title";
const EXTRA_TAB = Object.freeze({ id: "extra", label: "Extra" });

describe("TAB_ITEMS", () => {
  it("is a frozen array containing the three expected tab IDs in order", () => {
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

describe("MAP_CONFIG", () => {
  it("is deeply frozen and rejects mutation at runtime", () => {
    assert.equal(Object.isFrozen(MAP_CONFIG), true);
    assert.equal(Object.isFrozen(MAP_CONFIG.defaultCenter), true);
    assert.equal(Object.isFrozen(MAP_CONFIG.labels), true);

    assert.throws(() => {
      MAP_CONFIG.defaultZoom = MUTATED_ZOOM;
    }, TypeError);
    assert.throws(() => {
      MAP_CONFIG.defaultCenter[0] = MUTATED_COORD;
    }, TypeError);
    assert.throws(() => {
      MAP_CONFIG.labels.loading = MUTATED_LABEL;
    }, TypeError);
  });

  it("defines valid data, tile, and attribution URLs", () => {
    assert.equal(MAP_CONFIG.placesDataUrl.startsWith(RELATIVE_PREFIX), true);
    assert.equal(MAP_CONFIG.placesDataUrl.endsWith(JSON_SUFFIX), true);
    assert.equal(MAP_CONFIG.tileUrl.startsWith(HTTPS_PREFIX), true);
    for (const placeholder of TILE_PLACEHOLDERS) {
      assert.equal(
        MAP_CONFIG.tileUrl.includes(placeholder),
        true,
        `Missing tile URL placeholder "${placeholder}"`
      );
    }
    assert.equal(MAP_CONFIG.attributionUrl.startsWith(HTTPS_PREFIX), true);
    assert.ok(MAP_CONFIG.attributionText.trim().length > 0);
  });

  it("defines valid default coordinates, zoom bounds, and numeric settings", () => {
    assert.equal(Array.isArray(MAP_CONFIG.defaultCenter), true);
    assert.equal(MAP_CONFIG.defaultCenter.length, EXPECTED_CENTER_LENGTH);
    const [lat, lng] = MAP_CONFIG.defaultCenter;
    assert.ok(Number.isFinite(lat) && lat >= MIN_LATITUDE && lat <= MAX_LATITUDE);
    assert.ok(
      Number.isFinite(lng) && lng >= MIN_LONGITUDE && lng <= MAX_LONGITUDE
    );

    assert.ok(
      Number.isFinite(MAP_CONFIG.minZoom) &&
        MAP_CONFIG.minZoom >= MIN_ALLOWED_ZOOM
    );
    assert.ok(Number.isFinite(MAP_CONFIG.maxZoom));
    assert.ok(Number.isFinite(MAP_CONFIG.defaultZoom));
    assert.ok(Number.isFinite(MAP_CONFIG.singlePlaceZoom));
    assert.ok(Number.isFinite(MAP_CONFIG.maxFitZoom));

    assert.ok(MAP_CONFIG.minZoom <= MAP_CONFIG.defaultZoom);
    assert.ok(MAP_CONFIG.defaultZoom <= MAP_CONFIG.maxZoom);
    assert.ok(MAP_CONFIG.minZoom <= MAP_CONFIG.singlePlaceZoom);
    assert.ok(MAP_CONFIG.singlePlaceZoom <= MAP_CONFIG.maxZoom);
    assert.ok(MAP_CONFIG.minZoom <= MAP_CONFIG.maxFitZoom);
    assert.ok(MAP_CONFIG.maxFitZoom <= MAP_CONFIG.maxZoom);
    assert.ok(
      Number.isFinite(MAP_CONFIG.fitBoundsPaddingPx) &&
        MAP_CONFIG.fitBoundsPaddingPx > 0
    );
    assert.ok(
      Number.isFinite(MAP_CONFIG.loadingTimeoutMs) &&
        MAP_CONFIG.loadingTimeoutMs > 0
    );
  });

  it("provides non-empty German UI labels for all expected map and gallery controls", () => {
    for (const key of EXPECTED_MAP_LABEL_KEYS) {
      assert.equal(
        Object.hasOwn(MAP_CONFIG.labels, key),
        true,
        `Missing MAP_CONFIG.labels key "${key}"`
      );
    }

    for (const [key, value] of Object.entries(MAP_CONFIG.labels)) {
      assert.equal(typeof value, "string", `Label "${key}" must be a string`);
      assert.ok(value.trim().length > 0, `Label "${key}" must not be empty`);
    }
  });
});

describe("GENERATOR_CONFIG", () => {
  it("is deeply frozen and rejects mutation at runtime", () => {
    assert.equal(Object.isFrozen(GENERATOR_CONFIG), true);
    assert.equal(Object.isFrozen(GENERATOR_CONFIG.labels), true);

    assert.throws(() => {
      GENERATOR_CONFIG.loadingTimeoutMs = MUTATED_TIMEOUT;
    }, TypeError);
    assert.throws(() => {
      GENERATOR_CONFIG.labels.loading = MUTATED_LABEL;
    }, TypeError);
  });

  it("defines valid data URL, timeout, defaultMode, and locale", () => {
    assert.equal(
      GENERATOR_CONFIG.memoriesDataUrl.startsWith(RELATIVE_PREFIX),
      true
    );
    assert.equal(
      GENERATOR_CONFIG.memoriesDataUrl.endsWith(JSON_SUFFIX),
      true
    );
    assert.ok(
      Number.isFinite(GENERATOR_CONFIG.loadingTimeoutMs) &&
        GENERATOR_CONFIG.loadingTimeoutMs > 0
    );
    assert.equal(
      VALID_GENERATOR_MODES.includes(GENERATOR_CONFIG.defaultMode),
      true
    );
    assert.equal(typeof GENERATOR_CONFIG.locale, "string");
    assert.ok(GENERATOR_CONFIG.locale.trim().length > 0);
  });

  it("provides non-empty German UI labels for all expected generator controls", () => {
    for (const key of EXPECTED_GENERATOR_LABEL_KEYS) {
      assert.equal(
        Object.hasOwn(GENERATOR_CONFIG.labels, key),
        true,
        `Missing GENERATOR_CONFIG.labels key "${key}"`
      );
    }

    for (const [key, value] of Object.entries(GENERATOR_CONFIG.labels)) {
      assert.equal(typeof value, "string", `Label "${key}" must be a string`);
      assert.ok(value.trim().length > 0, `Label "${key}" must not be empty`);
    }
  });
});

describe("SOUNDTRACK_CONFIG", () => {
  it("is deeply frozen and rejects mutation at runtime", () => {
    assert.equal(Object.isFrozen(SOUNDTRACK_CONFIG), true);
    assert.equal(Object.isFrozen(SOUNDTRACK_CONFIG.labels), true);

    assert.throws(() => {
      SOUNDTRACK_CONFIG.embedHeightPx = MUTATED_TIMEOUT;
    }, TypeError);
    assert.throws(() => {
      SOUNDTRACK_CONFIG.labels.heading = MUTATED_LABEL;
    }, TypeError);
  });

  it("defines valid playlistUrl, embedHeightPx, theme, and allowPermissions", () => {
    assert.equal(typeof SOUNDTRACK_CONFIG.playlistUrl, "string");
    const trimmedUrl = SOUNDTRACK_CONFIG.playlistUrl.trim();
    if (trimmedUrl.length > 0) {
      assert.ok(
        extractSpotifyPlaylistId(trimmedUrl).length > 0,
        "SOUNDTRACK_CONFIG.playlistUrl must be a valid Spotify playlist URL or URI"
      );
    }
    assert.ok(
      Number.isInteger(SOUNDTRACK_CONFIG.embedHeightPx) &&
        SOUNDTRACK_CONFIG.embedHeightPx >= MIN_EMBED_HEIGHT_PX &&
        SOUNDTRACK_CONFIG.embedHeightPx <= MAX_EMBED_HEIGHT_PX
    );
    assert.equal(
      VALID_SOUNDTRACK_THEMES.includes(SOUNDTRACK_CONFIG.theme),
      true
    );
    assert.equal(typeof SOUNDTRACK_CONFIG.allowPermissions, "string");
    assert.ok(SOUNDTRACK_CONFIG.allowPermissions.trim().length > 0);
  });

  it("provides non-empty German UI labels for all expected soundtrack controls", () => {
    for (const key of EXPECTED_SOUNDTRACK_LABEL_KEYS) {
      assert.equal(
        Object.hasOwn(SOUNDTRACK_CONFIG.labels, key),
        true,
        `Missing SOUNDTRACK_CONFIG.labels key "${key}"`
      );
    }

    for (const [key, value] of Object.entries(SOUNDTRACK_CONFIG.labels)) {
      assert.equal(typeof value, "string", `Label "${key}" must be a string`);
      assert.ok(value.trim().length > 0, `Label "${key}" must not be empty`);
    }
  });
});