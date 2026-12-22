/**
 * Unit tests for pure helper functions exported by public/js/map.js.
 * Covers gallery deduplication/safety, badge and counter formatting,
 * circular index navigation, and viewport computation edge cases.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAP_CONFIG } from "../public/config/settings.js";
import {
  computeMapViewport,
  computeWrappedIndex,
  formatLightboxCounter,
  formatPhotoCountBadge,
  resolvePlaceGallery,
} from "../public/js/map.js";

const INVALID_INDEX = -1;
const LEIPZIG = Object.freeze({ lat: 51.3397, lng: 12.3731 });
const PRAGUE = Object.freeze({ lat: 50.0755, lng: 14.4378 });

describe("resolvePlaceGallery", () => {
  it("places preview image first and deduplicates gallery entries", () => {
    const result = resolvePlaceGallery({
      image: " ./assets/images/cover.webp ",
      images: [
        "./assets/images/second.webp",
        "./assets/images/cover.webp",
        "./assets/images/third.webp",
        "./assets/images/second.webp",
      ],
    });
    assert.deepEqual(result, [
      "./assets/images/cover.webp",
      "./assets/images/second.webp",
      "./assets/images/third.webp",
    ]);
  });

  it("supports gallery-only, preview-only, and missing images fields", () => {
    assert.deepEqual(
      resolvePlaceGallery({
        image: "",
        images: ["./assets/images/a.webp", "./assets/images/b.webp"],
      }),
      ["./assets/images/a.webp", "./assets/images/b.webp"]
    );
    assert.deepEqual(
      resolvePlaceGallery({ image: "./assets/images/only.webp" }),
      ["./assets/images/only.webp"]
    );
    assert.deepEqual(resolvePlaceGallery({ image: "", images: [] }), []);
  });

  it("drops unsafe paths, blank strings, non-strings, and invalid place inputs", () => {
    assert.deepEqual(
      resolvePlaceGallery({
        image: "../secret.webp",
        images: [
          "javascript:alert(1)",
          "https://evil.example/a.jpg",
          "   ",
          42,
          "./assets/images/safe.webp",
        ],
      }),
      ["./assets/images/safe.webp"]
    );
    assert.deepEqual(resolvePlaceGallery(null), []);
    assert.deepEqual(resolvePlaceGallery([]), []);
    assert.deepEqual(resolvePlaceGallery("place"), []);
  });
});

describe("formatPhotoCountBadge", () => {
  it("formats singular and plural photo counts using configured labels", () => {
    assert.equal(formatPhotoCountBadge(1, MAP_CONFIG.labels), "1 Foto");
    assert.equal(formatPhotoCountBadge(4, MAP_CONFIG.labels), "4 Fotos");
  });

  it("returns empty string for zero, negative, fractional, or non-numeric counts", () => {
    assert.equal(formatPhotoCountBadge(0, MAP_CONFIG.labels), "");
    assert.equal(formatPhotoCountBadge(-2, MAP_CONFIG.labels), "");
    assert.equal(formatPhotoCountBadge(1.5, MAP_CONFIG.labels), "");
    assert.equal(formatPhotoCountBadge(NaN, MAP_CONFIG.labels), "");
    assert.equal(formatPhotoCountBadge("3", MAP_CONFIG.labels), "");
  });
});

describe("formatLightboxCounter", () => {
  it("formats one-based position counters", () => {
    assert.equal(formatLightboxCounter(0, 4, MAP_CONFIG.labels), "1 / 4");
    assert.equal(formatLightboxCounter(3, 4, MAP_CONFIG.labels), "4 / 4");
  });

  it("returns empty string for out-of-range or invalid arguments", () => {
    assert.equal(formatLightboxCounter(-1, 4, MAP_CONFIG.labels), "");
    assert.equal(formatLightboxCounter(4, 4, MAP_CONFIG.labels), "");
    assert.equal(formatLightboxCounter(0, 0, MAP_CONFIG.labels), "");
    assert.equal(formatLightboxCounter(0.5, 4, MAP_CONFIG.labels), "");
    assert.equal(formatLightboxCounter("0", 4, MAP_CONFIG.labels), "");
  });
});

describe("computeWrappedIndex", () => {
  it("wraps forward, backward, and across multiple negative steps", () => {
    assert.equal(computeWrappedIndex(0, 1, 4), 1);
    assert.equal(computeWrappedIndex(3, 1, 4), 0);
    assert.equal(computeWrappedIndex(0, -1, 4), 3);
    assert.equal(computeWrappedIndex(2, -1, 4), 1);
    assert.equal(computeWrappedIndex(0, -5, 3), 1);
  });

  it("returns -1 for invalid indices, deltas, or counts", () => {
    assert.equal(computeWrappedIndex(-1, 1, 4), INVALID_INDEX);
    assert.equal(computeWrappedIndex(4, 1, 4), INVALID_INDEX);
    assert.equal(computeWrappedIndex(0, 1, 0), INVALID_INDEX);
    assert.equal(computeWrappedIndex(0, 1.5, 4), INVALID_INDEX);
    assert.equal(computeWrappedIndex("0", 1, 4), INVALID_INDEX);
  });
});

describe("computeMapViewport", () => {
  it("falls back to default center and zoom when places are empty or invalid", () => {
    assert.deepEqual(computeMapViewport([], MAP_CONFIG), {
      mode: "center",
      center: [...MAP_CONFIG.defaultCenter],
      zoom: MAP_CONFIG.defaultZoom,
    });
    assert.deepEqual(computeMapViewport(null, MAP_CONFIG), {
      mode: "center",
      center: [...MAP_CONFIG.defaultCenter],
      zoom: MAP_CONFIG.defaultZoom,
    });
  });

  it("centers on a single valid place and ignores invalid entries", () => {
    const viewport = computeMapViewport(
      [null, { lat: 99, lng: 10 }, LEIPZIG],
      MAP_CONFIG
    );
    assert.deepEqual(viewport, {
      mode: "center",
      center: [LEIPZIG.lat, LEIPZIG.lng],
      zoom: MAP_CONFIG.singlePlaceZoom,
    });
  });

  it("uses singlePlaceZoom when multiple places share identical coordinates", () => {
    const viewport = computeMapViewport([LEIPZIG, { ...LEIPZIG }], MAP_CONFIG);
    assert.deepEqual(viewport, {
      mode: "center",
      center: [LEIPZIG.lat, LEIPZIG.lng],
      zoom: MAP_CONFIG.singlePlaceZoom,
    });
  });

  it("returns bounding box with configured padding and maxFitZoom for distinct places", () => {
    const viewport = computeMapViewport([LEIPZIG, PRAGUE], MAP_CONFIG);
    assert.deepEqual(viewport, {
      mode: "bounds",
      bounds: [
        [PRAGUE.lat, LEIPZIG.lng],
        [LEIPZIG.lat, PRAGUE.lng],
      ],
      padding: [MAP_CONFIG.fitBoundsPaddingPx, MAP_CONFIG.fitBoundsPaddingPx],
      maxZoom: MAP_CONFIG.maxFitZoom,
    });
  });
});