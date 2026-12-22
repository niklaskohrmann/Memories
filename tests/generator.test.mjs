/**
 * Unit tests for public/js/generator.js.
 * Covers mode resolution, filtering, counting, label/date formatting,
 * non-repeating random selection, and missing-DOM guards in Node.js.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GENERATOR_CONFIG } from "../public/config/settings.js";
import {
  GENERATOR_MODES,
  countEntriesByType,
  filterEntriesByMode,
  formatEntryDate,
  formatFilterLabel,
  getEntryBadgeLabel,
  initGenerator,
  pickRandomEntry,
  resolveInitialMode,
} from "../public/js/generator.js";

const SAMPLE_ENTRIES = Object.freeze([
  Object.freeze({
    id: "mem-1",
    type: "memory",
    text: "Erster Kaffee im Regen.",
    date: "2023-06-03",
    image: "",
  }),
  Object.freeze({
    id: "mem-2",
    type: "MEMORY",
    text: "Sonntagsfrühstück in der Küche.",
    date: "2024-02-18",
    image: "",
  }),
  Object.freeze({
    id: "date-1",
    type: "date",
    text: "Gemeinsam ein neues Gericht kochen.",
    date: "",
    image: "",
  }),
  Object.freeze({
    id: "broken-type",
    type: "quote",
    text: "Sollte ignoriert werden.",
    date: "",
    image: "",
  }),
]);

/**
 * Builds a silent logger spy that records log calls for assertions.
 * @returns {{infos: string[], warns: string[], errors: string[], info: Function, warn: Function, error: Function}} Spy logger.
 */
function createSpyLogger() {
  const infos = [];
  const warns = [];
  const errors = [];
  return {
    infos,
    warns,
    errors,
    info(message) {
      infos.push(String(message));
    },
    warn(message) {
      warns.push(String(message));
    },
    error(message) {
      errors.push(String(message));
    },
  };
}

describe("resolveInitialMode", () => {
  it("normalizes valid modes case-insensitively", () => {
    assert.equal(resolveInitialMode(" memory "), GENERATOR_MODES.memory);
    assert.equal(resolveInitialMode("DATE"), GENERATOR_MODES.date);
    assert.equal(resolveInitialMode("all"), GENERATOR_MODES.all);
  });

  it("falls back safely when candidate or fallback mode is invalid", () => {
    assert.equal(resolveInitialMode("unknown", "date"), GENERATOR_MODES.date);
    assert.equal(resolveInitialMode(null, "invalid"), GENERATOR_MODES.all);
    assert.equal(resolveInitialMode(42), GENERATOR_MODES.all);
  });
});

describe("filterEntriesByMode", () => {
  it("filters entries by all, memory, or date and drops invalid types", () => {
    const all = filterEntriesByMode(SAMPLE_ENTRIES, "all");
    assert.deepEqual(
      all.map((entry) => entry.id),
      ["mem-1", "mem-2", "date-1"]
    );

    const memories = filterEntriesByMode(SAMPLE_ENTRIES, "MEMORY");
    assert.deepEqual(
      memories.map((entry) => entry.id),
      ["mem-1", "mem-2"]
    );

    const dates = filterEntriesByMode(SAMPLE_ENTRIES, "date");
    assert.deepEqual(
      dates.map((entry) => entry.id),
      ["date-1"]
    );
  });

  it("returns empty array for invalid modes, non-arrays, or broken items", () => {
    assert.deepEqual(filterEntriesByMode(SAMPLE_ENTRIES, "unknown"), []);
    assert.deepEqual(filterEntriesByMode(null, "all"), []);
    assert.deepEqual(filterEntriesByMode([null, "x", { id: "a" }], "all"), []);
  });
});

describe("countEntriesByType", () => {
  it("counts valid entries across all, memory, and date categories", () => {
    assert.deepEqual(countEntriesByType(SAMPLE_ENTRIES), {
      all: 3,
      memory: 2,
      date: 1,
    });
  });

  it("returns zeroes for empty or non-array inputs", () => {
    assert.deepEqual(countEntriesByType([]), { all: 0, memory: 0, date: 0 });
    assert.deepEqual(countEntriesByType(null), { all: 0, memory: 0, date: 0 });
  });
});

describe("formatFilterLabel", () => {
  it("appends valid non-negative integer counts", () => {
    assert.equal(formatFilterLabel("Alle", 6), "Alle (6)");
    assert.equal(formatFilterLabel("  Date-Ideen ", 0), "Date-Ideen (0)");
  });

  it("omits invalid counts and returns empty string for blank labels", () => {
    assert.equal(formatFilterLabel("Erinnerungen", -1), "Erinnerungen");
    assert.equal(formatFilterLabel("Erinnerungen", 1.5), "Erinnerungen");
    assert.equal(formatFilterLabel("Erinnerungen", "3"), "Erinnerungen");
    assert.equal(formatFilterLabel("   ", 2), "");
  });
});

describe("getEntryBadgeLabel", () => {
  it("maps memory and date types case-insensitively", () => {
    assert.equal(
      getEntryBadgeLabel("memory", GENERATOR_CONFIG.labels),
      "Erinnerung"
    );
    assert.equal(
      getEntryBadgeLabel(" DATE ", GENERATOR_CONFIG.labels),
      "Date-Idee"
    );
  });

  it("returns empty string for unknown or non-string types", () => {
    assert.equal(getEntryBadgeLabel("other"), "");
    assert.equal(getEntryBadgeLabel(null), "");
  });
});

describe("formatEntryDate", () => {
  it("formats valid ISO dates in German UTC without timezone shift", () => {
    assert.equal(formatEntryDate("2023-06-03"), "3. Juni 2023");
    assert.equal(formatEntryDate("  2024-02-18  "), "18. Februar 2024");
  });

  it("preserves free-form text and invalid calendar dates untouched", () => {
    assert.equal(formatEntryDate("Sommer 2024"), "Sommer 2024");
    assert.equal(formatEntryDate("2023-02-31"), "2023-02-31");
  });

  it("returns empty string for absent or non-string dates", () => {
    assert.equal(formatEntryDate(""), "");
    assert.equal(formatEntryDate("   "), "");
    assert.equal(formatEntryDate(null), "");
    assert.equal(formatEntryDate(20240218), "");
  });
});

describe("pickRandomEntry", () => {
  const validItems = SAMPLE_ENTRIES.slice(0, 3);

  it("selects deterministically using the injected RNG", () => {
    assert.equal(pickRandomEntry(validItems, "", () => 0)?.id, "mem-1");
    assert.equal(pickRandomEntry(validItems, "", () => 0.5)?.id, "mem-2");
    assert.equal(pickRandomEntry(validItems, "", () => 0.99)?.id, "date-1");
  });

  it("excludes the previous entry ID when alternatives exist", () => {
    assert.equal(pickRandomEntry(validItems, "mem-1", () => 0)?.id, "mem-2");
    assert.equal(pickRandomEntry(validItems, "mem-1", () => 0.99)?.id, "date-1");
  });

  it("returns the sole item even when excludeId matches", () => {
    const single = [validItems[0]];
    assert.equal(pickRandomEntry(single, "mem-1", () => 0.5)?.id, "mem-1");
  });

  it("clamps out-of-range or NaN RNG outputs safely", () => {
    assert.equal(pickRandomEntry(validItems, "", () => -5)?.id, "mem-1");
    assert.equal(pickRandomEntry(validItems, "", () => 2)?.id, "date-1");
    assert.equal(pickRandomEntry(validItems, "", () => NaN)?.id, "mem-1");
  });

  it("returns null for empty or invalid arrays", () => {
    assert.equal(pickRandomEntry([]), null);
    assert.equal(pickRandomEntry(null), null);
    assert.equal(pickRandomEntry([null, "invalid"]), null);
  });
});

describe("initGenerator", () => {
  it("fails gracefully without throwing when document is unavailable", async () => {
    const logger = createSpyLogger();
    const controller = await initGenerator({ document: null, logger });
    assert.equal(controller.getCurrentEntry(), null);
    assert.equal(controller.getActiveMode(), GENERATOR_MODES.all);
    assert.equal(controller.drawNext(), null);
    assert.equal(logger.errors.length, 1);
  });

  it("fails gracefully when the required card element is missing", async () => {
    const logger = createSpyLogger();
    const fakeDocument = {
      getElementById() {
        return null;
      },
    };
    const controller = await initGenerator({ document: fakeDocument, logger });
    assert.equal(controller.getCurrentEntry(), null);
    assert.equal(logger.errors.length, 1);
  });
});