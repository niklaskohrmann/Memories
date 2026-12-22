/**
 * Integration tests for the real JSON data files in public/data/.
 * Ensures syntax validity, schema compliance via dataLoader.js with zero
 * skipped entries, both generator categories, and existing local image paths.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  validateCollection,
  validateMemory,
  validatePlace,
  validateQuizQuestion,
} from "../public/js/dataLoader.js";

const PUBLIC_DIR = fileURLToPath(new URL("../public", import.meta.url));
const DATA_DIR = fileURLToPath(new URL("../public/data", import.meta.url));
const FILE_ENCODING = "utf8";
const PARENT_DIR = "..";
const PARENT_DIR_PREFIX = `${PARENT_DIR}${path.sep}`;
const MEMORIES_SPEC_NAME = "memories";
const MEMORY_TYPE_MEMORY = "memory";
const MEMORY_TYPE_DATE = "date";

const DATA_SPECS = Object.freeze([
  Object.freeze({
    name: "places",
    fileName: "places.json",
    validator: validatePlace,
    hasImages: true,
  }),
  Object.freeze({
    name: "memories",
    fileName: "memories.json",
    validator: validateMemory,
    hasImages: true,
  }),
  Object.freeze({
    name: "quiz",
    fileName: "quiz.json",
    validator: validateQuizQuestion,
    hasImages: false,
  }),
]);

/**
 * Creates a silent logger spy that records warnings and errors for assertions.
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

/**
 * Reads and parses a JSON file, failing with an explicit filename on syntax errors.
 * @param {string} filePath - Absolute path to the JSON file.
 * @returns {unknown} Parsed JSON value.
 */
function loadRawJson(filePath) {
  assert.equal(existsSync(filePath), true, `Missing data file: ${filePath}`);
  const content = readFileSync(filePath, FILE_ENCODING);
  assert.ok(content.trim().length > 0, `Data file is empty: ${filePath}`);
  try {
    return JSON.parse(content);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    assert.fail(`Invalid JSON syntax in "${filePath}": ${detail}`);
  }
}

/**
 * Loads a JSON data file and validates it against its configured schema validator.
 * @param {{name: string, fileName: string, validator: Function}} spec - Dataset specification.
 * @returns {{result: {ok: boolean, items: Array<any>, skippedCount: number, error: string | null}, logger: {warnings: string[], errors: string[]}}} Validation outcome and logs.
 */
function loadValidatedCollection(spec) {
  const filePath = path.join(DATA_DIR, spec.fileName);
  const rawData = loadRawJson(filePath);
  const logger = createSpyLogger();
  const result = validateCollection(rawData, spec.validator, spec.name, logger);
  return { result, logger };
}

/**
 * Resolves an asset path relative to public/ and checks it does not escape.
 * @param {string} relativePath - Normalized safe path from a validated entry.
 * @returns {{absolutePath: string, staysInsidePublic: boolean}} Resolution result.
 */
function resolvePublicAsset(relativePath) {
  const absolutePath = path.resolve(PUBLIC_DIR, relativePath);
  const relativeToPublic = path.relative(PUBLIC_DIR, absolutePath);
  const staysInsidePublic =
    relativeToPublic.length > 0 &&
    relativeToPublic !== PARENT_DIR &&
    !relativeToPublic.startsWith(PARENT_DIR_PREFIX) &&
    !path.isAbsolute(relativeToPublic);

  return { absolutePath, staysInsidePublic };
}

describe("public/data/*.json", () => {
  for (const spec of DATA_SPECS) {
    it(`${spec.fileName} is valid JSON with zero skipped entries`, () => {
      const { result, logger } = loadValidatedCollection(spec);
      assert.equal(result.ok, true, result.error ?? "Validation failed.");
      assert.equal(result.skippedCount, 0);
      assert.ok(result.items.length > 0, `${spec.fileName} should not be empty.`);
      assert.equal(logger.warnings.length, 0);
      assert.equal(logger.errors.length, 0);
    });

    if (spec.hasImages) {
      it(`${spec.fileName} references only existing image files inside public/`, () => {
        const { result } = loadValidatedCollection(spec);
        assert.equal(result.ok, true, result.error ?? "Validation failed.");

        for (const item of result.items) {
          /** @type {Set<string>} */
          const imagePaths = new Set();
          if (item.image) {
            imagePaths.add(item.image);
          }
          if (Array.isArray(item.images)) {
            for (const galleryPath of item.images) {
              if (galleryPath) {
                imagePaths.add(galleryPath);
              }
            }
          }

          for (const imagePath of imagePaths) {
            const { absolutePath, staysInsidePublic } =
              resolvePublicAsset(imagePath);
            assert.equal(
              staysInsidePublic,
              true,
              `Image path escapes public/: ${imagePath}`
            );
            assert.equal(
              existsSync(absolutePath),
              true,
              `Missing image file for "${item.id}": ${imagePath}`
            );
          }
        }
      });
    }
  }

  it("memories.json includes at least one memory and one date idea", () => {
    const memoriesSpec = DATA_SPECS.find(
      (entry) => entry.name === MEMORIES_SPEC_NAME
    );
    assert.ok(memoriesSpec, "Missing memories spec configuration.");

    const { result } = loadValidatedCollection(memoriesSpec);
    assert.equal(result.ok, true, result.error ?? "Validation failed.");

    const hasMemory = result.items.some(
      (item) => item.type === MEMORY_TYPE_MEMORY
    );
    const hasDate = result.items.some((item) => item.type === MEMORY_TYPE_DATE);

    assert.equal(hasMemory, true, "Expected at least one 'memory' entry.");
    assert.equal(hasDate, true, "Expected at least one 'date' entry.");
  });
});