/**
 * Unit tests for public/js/dataLoader.js.
 * Covers path safety, schema validation for places/memories/quiz, duplicate
 * handling, HTTP/JSON/network failures, and request timeouts via mocked fetch.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isSafeAssetPath,
  loadJsonCollection,
  validateCollection,
  validateMemory,
  validatePlace,
  validateQuizQuestion,
} from "../public/js/dataLoader.js";

const SAMPLE_URL = "./data/places.json";
const SHORT_TIMEOUT_MS = 25;
const HTTP_NOT_FOUND = 404;

const VALID_PLACE = Object.freeze({
  id: " leipzig-park ",
  title: " Unser erster Spaziergang ",
  lat: 51.3397,
  lng: 12.3731,
  description: " Herbstsonne und Kaffee to go. ",
  date: " 2022-10-14 ",
  image: "./assets/images/park-2022.webp",
});

const VALID_MEMORY = Object.freeze({
  id: "first-date",
  type: "MEMORY",
  text: " Wir haben komplett die Zeit vergessen. ",
  date: "2022-10-01",
  image: "assets/images/cafe.jpg",
});

const VALID_QUESTION = Object.freeze({
  id: "q-1",
  question: " Wo gab es unseren besten Espresso? ",
  options: [" Rom ", " Leipzig ", " Wien "],
  correctIndex: 1,
  explanation: " Klein, laut und perfekt geröstet. ",
});

/**
 * Builds a silent logger spy that records warnings and errors for assertions.
 * @returns {{warnings: string[], errors: string[], warn: Function, error: Function}} Spy logger.
 */
function createSpyLogger() {
  const warnings = [];
  const errors = [];
  return {
    warnings,
    errors,
    warn(message) {
      warnings.push(String(message));
    },
    error(message) {
      errors.push(String(message));
    },
  };
}

describe("isSafeAssetPath", () => {
  it("accepts clean relative paths including dots in filenames and umlauts", () => {
    assert.equal(isSafeAssetPath("./assets/images/paris-2025.webp"), true);
    assert.equal(isSafeAssetPath("assets/images/café.v1..final.jpg"), true);
    assert.equal(isSafeAssetPath("  ./assets/img.png  "), true);
  });

  it("rejects traversal, leading slashes, schemes, backslashes, and control chars", () => {
    assert.equal(isSafeAssetPath(""), false);
    assert.equal(isSafeAssetPath("   "), false);
    assert.equal(isSafeAssetPath(null), false);
    assert.equal(isSafeAssetPath("."), false);
    assert.equal(isSafeAssetPath("./"), false);
    assert.equal(isSafeAssetPath("../secret.png"), false);
    assert.equal(isSafeAssetPath("assets/../secret.png"), false);
    assert.equal(isSafeAssetPath("assets/./img.png"), false);
    assert.equal(isSafeAssetPath("assets//img.png"), false);
    assert.equal(isSafeAssetPath("/assets/img.png"), false);
    assert.equal(isSafeAssetPath("//evil.example/img.png"), false);
    assert.equal(isSafeAssetPath("javascript:alert(1)"), false);
    assert.equal(isSafeAssetPath("https://evil.example/img.png"), false);
    assert.equal(isSafeAssetPath("assets\\img.png"), false);
    assert.equal(isSafeAssetPath("assets/img.png?x=1"), false);
    assert.equal(isSafeAssetPath("assets/img.png#frag"), false);
    assert.equal(isSafeAssetPath("assets/img.png\u0000.jpg"), false);
  });
});

describe("validatePlace", () => {
    it("normalizes valid entries with optional fields omitted or supplied", () => {
        assert.deepEqual(validatePlace(VALID_PLACE), {
        id: "leipzig-park",
        title: "Unser erster Spaziergang",
        lat: 51.3397,
        lng: 12.3731,
        description: "Herbstsonne und Kaffee to go.",
        date: "2022-10-14",
        image: "./assets/images/park-2022.webp",
        images: ["./assets/images/park-2022.webp"],
        });

        const minimal = validatePlace({
        id: "home",
        title: "Zuhause",
        lat: 0,
        lng: -180,
        description: "Lieblingsort.",
        });
        assert.equal(minimal?.date, "");
        assert.equal(minimal?.image, "");
        assert.deepEqual(minimal?.images, []);
    });

  it("rejects non-objects, invalid IDs, blank text, and out-of-range coordinates", () => {
    assert.equal(validatePlace(null), null);
    assert.equal(validatePlace([]), null);
    assert.equal(validatePlace({ ...VALID_PLACE, id: "bad id!" }), null);
    assert.equal(validatePlace({ ...VALID_PLACE, title: "   " }), null);
    assert.equal(validatePlace({ ...VALID_PLACE, description: "" }), null);
    assert.equal(validatePlace({ ...VALID_PLACE, lat: 90.1 }), null);
    assert.equal(validatePlace({ ...VALID_PLACE, lat: NaN }), null);
    assert.equal(validatePlace({ ...VALID_PLACE, lng: -180.5 }), null);
    assert.equal(validatePlace({ ...VALID_PLACE, lng: "12.3" }), null);
  });

  it("rejects unsafe image paths and non-string optional fields", () => {
    assert.equal(
      validatePlace({ ...VALID_PLACE, image: "javascript:alert(1)" }),
      null
    );
    assert.equal(validatePlace({ ...VALID_PLACE, image: "../x.jpg" }), null);
    assert.equal(validatePlace({ ...VALID_PLACE, date: 2024 }), null);
    assert.equal(validatePlace({ ...VALID_PLACE, image: 123 }), null);
  });
  it("normalizes image preview and gallery lists, placing preview first and deduplicating", () => {
    const withCluster = validatePlace({
      ...VALID_PLACE,
      image: "./assets/images/cover.webp",
      images: [
        "./assets/images/second.webp",
        " ./assets/images/cover.webp ",
        "./assets/images/third.webp",
        "./assets/images/second.webp",
      ],
    });
    assert.equal(withCluster?.image, "./assets/images/cover.webp");
    assert.deepEqual(withCluster?.images, [
      "./assets/images/cover.webp",
      "./assets/images/second.webp",
      "./assets/images/third.webp",
    ]);

    const fromGalleryOnly = validatePlace({
      ...VALID_PLACE,
      image: "",
      images: ["./assets/images/first.webp", "./assets/images/second.webp"],
    });
    assert.equal(fromGalleryOnly?.image, "./assets/images/first.webp");
    assert.deepEqual(fromGalleryOnly?.images, [
      "./assets/images/first.webp",
      "./assets/images/second.webp",
    ]);

    const emptyGallery = validatePlace({
      ...VALID_PLACE,
      images: [],
    });
    assert.equal(emptyGallery?.image, "./assets/images/park-2022.webp");
    assert.deepEqual(emptyGallery?.images, ["./assets/images/park-2022.webp"]);
  });

  it("rejects invalid or unsafe images arrays", () => {
    assert.equal(
      validatePlace({ ...VALID_PLACE, images: "./assets/images/a.webp" }),
      null
    );
    assert.equal(
      validatePlace({ ...VALID_PLACE, images: ["./assets/images/a.webp", "   "] }),
      null
    );
    assert.equal(validatePlace({ ...VALID_PLACE, images: [123] }), null);
    assert.equal(
      validatePlace({ ...VALID_PLACE, images: ["../secret.webp"] }),
      null
    );
    assert.equal(
      validatePlace({ ...VALID_PLACE, images: ["https://evil.example/a.jpg"] }),
      null
    );
  });
});

describe("validateMemory", () => {
  it("normalizes memory and date entries case-insensitively", () => {
    assert.deepEqual(validateMemory(VALID_MEMORY), {
      id: "first-date",
      type: "memory",
      text: "Wir haben komplett die Zeit vergessen.",
      date: "2022-10-01",
      image: "assets/images/cafe.jpg",
    });

    const dateIdea = validateMemory({
      id: "idea-1",
      type: "date",
      text: "Gemeinsam Ramen kochen.",
    });
    assert.equal(dateIdea?.type, "date");
    assert.equal(dateIdea?.date, "");
    assert.equal(dateIdea?.image, "");
  });

  it("rejects invalid types, blank text, invalid IDs, and unsafe image paths", () => {
    assert.equal(validateMemory(null), null);
    assert.equal(validateMemory({ ...VALID_MEMORY, type: "quote" }), null);
    assert.equal(validateMemory({ ...VALID_MEMORY, text: "  " }), null);
    assert.equal(validateMemory({ ...VALID_MEMORY, id: "no spaces" }), null);
    assert.equal(
      validateMemory({ ...VALID_MEMORY, image: "https://example.com/a.jpg" }),
      null
    );
  });
});

describe("validateQuizQuestion", () => {
  it("normalizes valid quiz questions with optional explanation", () => {
    assert.deepEqual(validateQuizQuestion(VALID_QUESTION), {
      id: "q-1",
      question: "Wo gab es unseren besten Espresso?",
      options: ["Rom", "Leipzig", "Wien"],
      correctIndex: 1,
      explanation: "Klein, laut und perfekt geröstet.",
    });

    const withoutExplanation = validateQuizQuestion({
      id: "q-2",
      question: "Sommer oder Winter?",
      options: ["Sommer", "Winter"],
      correctIndex: 0,
    });
    assert.equal(withoutExplanation?.explanation, "");
  });

  it("rejects fewer than two options or invalid/empty option entries", () => {
    assert.equal(
      validateQuizQuestion({ ...VALID_QUESTION, options: ["Nur eins"] }),
      null
    );
    assert.equal(
      validateQuizQuestion({ ...VALID_QUESTION, options: ["A", "  "] }),
      null
    );
    assert.equal(
      validateQuizQuestion({ ...VALID_QUESTION, options: ["A", 42] }),
      null
    );
    assert.equal(
      validateQuizQuestion({ ...VALID_QUESTION, options: "not-an-array" }),
      null
    );
  });

  it("rejects out-of-range correctIndex, non-integers, and non-string explanation", () => {
    assert.equal(
      validateQuizQuestion({ ...VALID_QUESTION, correctIndex: -1 }),
      null
    );
    assert.equal(
      validateQuizQuestion({ ...VALID_QUESTION, correctIndex: 3 }),
      null
    );
    assert.equal(
      validateQuizQuestion({ ...VALID_QUESTION, correctIndex: 1.5 }),
      null
    );
    assert.equal(
      validateQuizQuestion({ ...VALID_QUESTION, correctIndex: "1" }),
      null
    );
    assert.equal(
      validateQuizQuestion({ ...VALID_QUESTION, explanation: 99 }),
      null
    );
  });
});

describe("validateCollection", () => {
  it("keeps valid items, skips invalid or duplicate IDs, and logs warnings", () => {
    const logger = createSpyLogger();
    const raw = [
      VALID_PLACE,
      { id: "broken" },
      { ...VALID_PLACE, title: "Duplikat" },
    ];

    const result = validateCollection(raw, validatePlace, "places", logger);
    assert.equal(result.ok, true);
    assert.equal(result.items.length, 1);
    assert.equal(result.skippedCount, 2);
    assert.equal(result.error, null);
    assert.equal(logger.warnings.length, 2);
  });

  it("accepts an empty array as a valid empty collection", () => {
    const logger = createSpyLogger();
    const result = validateCollection([], validateMemory, "memories", logger);
    assert.deepEqual(result, {
      ok: true,
      items: [],
      skippedCount: 0,
      error: null,
    });
  });

  it("fails on non-array input and throws TypeError for missing validator", () => {
    const logger = createSpyLogger();
    const result = validateCollection({}, validatePlace, "places", logger);
    assert.equal(result.ok, false);
    assert.equal(result.items.length, 0);
    assert.ok(result.error);
    assert.equal(logger.errors.length, 1);

    assert.throws(() => validateCollection([], null), TypeError);
  });
});

describe("loadJsonCollection", () => {
  it("loads, parses, and filters a valid JSON array", async () => {
    const logger = createSpyLogger();
    const fetchMock = async () => ({
      ok: true,
      status: 200,
      async json() {
        return [VALID_PLACE, { invalid: true }];
      },
    });

    const result = await loadJsonCollection(SAMPLE_URL, validatePlace, {
      fetchImpl: fetchMock,
      collectionName: "places",
      logger,
    });

    assert.equal(result.ok, true);
    assert.equal(result.items.length, 1);
    assert.equal(result.skippedCount, 1);
    assert.equal(result.items[0].id, "leipzig-park");
  });

  it("fails gracefully for invalid URL or timeoutMs", async () => {
    const logger = createSpyLogger();
    const badUrl = await loadJsonCollection("   ", validatePlace, { logger });
    assert.equal(badUrl.ok, false);

    const badTimeout = await loadJsonCollection(SAMPLE_URL, validatePlace, {
      fetchImpl: async () => ({ ok: true, status: 200, async json() { return []; } }),
      timeoutMs: 0,
      logger,
    });
    assert.equal(badTimeout.ok, false);
  });

  it("fails gracefully when fetch is unavailable", async () => {
    const logger = createSpyLogger();
    const result = await loadJsonCollection(SAMPLE_URL, validatePlace, {
      fetchImpl: null,
      logger,
    });
    assert.equal(result.ok, false);
    assert.ok(result.error);
  });

  it("fails gracefully on non-OK HTTP status", async () => {
    const logger = createSpyLogger();
    const fetchMock = async () => ({
      ok: false,
      status: HTTP_NOT_FOUND,
      async json() {
        return [];
      },
    });

    const result = await loadJsonCollection(SAMPLE_URL, validatePlace, {
      fetchImpl: fetchMock,
      logger,
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /404/);
  });

  it("fails gracefully on invalid JSON syntax", async () => {
    const logger = createSpyLogger();
    const fetchMock = async () => ({
      ok: true,
      status: 200,
      async json() {
        throw new SyntaxError("Unexpected token");
      },
    });

    const result = await loadJsonCollection(SAMPLE_URL, validatePlace, {
      fetchImpl: fetchMock,
      logger,
    });
    assert.equal(result.ok, false);
    assert.ok(result.error);
  });

  it("fails gracefully on network errors and malformed responses", async () => {
    const logger = createSpyLogger();
    const networkFail = await loadJsonCollection(SAMPLE_URL, validatePlace, {
      fetchImpl: async () => {
        throw new TypeError("Failed to fetch");
      },
      logger,
    });
    assert.equal(networkFail.ok, false);

    const malformedResponse = await loadJsonCollection(
      SAMPLE_URL,
      validatePlace,
      {
        fetchImpl: async () => ({ status: 200 }),
        logger,
      }
    );
    assert.equal(malformedResponse.ok, false);
  });

  it("aborts and reports timeout when a request hangs", async () => {
    const logger = createSpyLogger();
    const hangingFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          const abortError = new Error("Request aborted");
          abortError.name = "AbortError";
          reject(abortError);
        });
      });

    const result = await loadJsonCollection(SAMPLE_URL, validatePlace, {
      fetchImpl: hangingFetch,
      timeoutMs: SHORT_TIMEOUT_MS,
      logger,
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /zu lange gedauert/i);
  });
});