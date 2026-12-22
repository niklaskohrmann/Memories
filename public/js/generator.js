/**
 * Random memory and date-idea generator module for the "Momente" panel.
 * Pure helper functions are exported so filtering, formatting, and non-repeating
 * selection logic remain unit-testable in Node.js without a DOM runtime.
 */

import { APP_CONFIG, GENERATOR_CONFIG } from "../config/settings.js";
import {
  isSafeAssetPath,
  loadJsonCollection,
  validateMemory,
} from "./dataLoader.js";

const LOG_PREFIX = "[Generator]";
const COLLECTION_NAME = "memories";
const DEFAULT_LOCALE = "de-DE";
const UTC_TIME_ZONE = "UTC";
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const LAZY_LOADING_VALUE = "lazy";
const BUTTON_TYPE = "button";
const ATTR_PRESSED = "aria-pressed";
const ATTR_DATA_MODE = "data-mode";
const DATA_TYPE_MEMORY = "memory";
const DATA_TYPE_DATE = "date";
const DEFAULT_RANDOM_FALLBACK = 0;

export const GENERATOR_MODES = Object.freeze({
  all: "all",
  memory: DATA_TYPE_MEMORY,
  date: DATA_TYPE_DATE,
});

const VALID_MODES = Object.freeze(new Set(Object.values(GENERATOR_MODES)));
const ALLOWED_ENTRY_TYPES = Object.freeze(
  new Set([DATA_TYPE_MEMORY, DATA_TYPE_DATE])
);

const FILTER_ORDER = Object.freeze([
  Object.freeze({ mode: GENERATOR_MODES.all, labelKey: "filterAll" }),
  Object.freeze({ mode: GENERATOR_MODES.memory, labelKey: "filterMemory" }),
  Object.freeze({ mode: GENERATOR_MODES.date, labelKey: "filterDate" }),
]);

const DEFAULT_DOM_IDS = Object.freeze({
  status: "generator-status",
  filters: "generator-filters",
  drawButton: "generator-draw-btn",
  card: "generator-card",
});

const CSS_CLASSES = Object.freeze({
  isError: "is-error",
  filterButton: "generator-filter-btn",
  cardInner: "generator-card-inner",
  mediaWrap: "generator-media",
  image: "generator-image",
  imageError: "generator-image-error",
  meta: "generator-meta",
  badge: "generator-badge",
  badgePrefix: "generator-badge--",
  date: "generator-date",
  text: "generator-text",
});

const DOM_EVENTS = Object.freeze({
  click: "click",
  error: "error",
});

const FALLBACK_LABELS = Object.freeze({
  imageAlt: "Foto zur Erinnerung",
});

/**
 * Checks whether a value is a non-null, non-array plain object.
 * @param {unknown} value - Candidate value.
 * @returns {boolean} True when value is a plain object.
 */
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Trims a string value or returns an empty string for non-strings.
 * @param {unknown} value - Candidate text value.
 * @returns {string} Trimmed text or empty string.
 */
function toCleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Resolves a normalized entry type ("memory" or "date"), or empty string if invalid.
 * @param {unknown} rawType - Candidate type field.
 * @returns {string} Lowercase allowed entry type or "".
 */
function normalizeEntryType(rawType) {
  const normalized = toCleanString(rawType).toLowerCase();
  return ALLOWED_ENTRY_TYPES.has(normalized) ? normalized : "";
}

/**
 * Parses an exact ISO calendar date ("YYYY-MM-DD") into a UTC Date object.
 * Returns null for free-form text or impossible dates like "2023-02-31".
 * @param {string} trimmedDate - Already trimmed candidate date string.
 * @returns {Date | null} Valid UTC Date instance or null.
 */
function parseIsoDateUtc(trimmedDate) {
  const match = ISO_DATE_PATTERN.exec(trimmedDate);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcDate = new Date(Date.UTC(year, month - 1, day));

  const isExactCalendarDate =
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day;

  return isExactCalendarDate ? utcDate : null;
}

/**
 * Merges an optional config override with GENERATOR_CONFIG safely.
 * @param {unknown} candidateConfig - Optional config override.
 * @returns {import("../config/settings.js").GeneratorConfig} Normalized config object.
 */
function resolveConfig(candidateConfig) {
  if (!isPlainObject(candidateConfig)) {
    return GENERATOR_CONFIG;
  }
  const mergedLabels = isPlainObject(candidateConfig.labels)
    ? { ...GENERATOR_CONFIG.labels, ...candidateConfig.labels }
    : GENERATOR_CONFIG.labels;

  return {
    memoriesDataUrl:
      toCleanString(candidateConfig.memoriesDataUrl) ||
      GENERATOR_CONFIG.memoriesDataUrl,
    loadingTimeoutMs:
      typeof candidateConfig.loadingTimeoutMs === "number" &&
      Number.isFinite(candidateConfig.loadingTimeoutMs) &&
      candidateConfig.loadingTimeoutMs > 0
        ? candidateConfig.loadingTimeoutMs
        : GENERATOR_CONFIG.loadingTimeoutMs,
    defaultMode: resolveInitialMode(
      candidateConfig.defaultMode,
      GENERATOR_CONFIG.defaultMode
    ),
    locale:
      toCleanString(candidateConfig.locale) || GENERATOR_CONFIG.locale,
    labels: mergedLabels,
  };
}

/**
 * Resolves a logger honoring APP_CONFIG.enableDebugLogging and supporting test spies.
 * @param {unknown} candidateLogger - Optional injected logger.
 * @returns {{info: Function, warn: Function, error: Function}} Safe logger interface.
 */
function resolveLogger(candidateLogger) {
  if (isPlainObject(candidateLogger)) {
    return {
      info:
        typeof candidateLogger.info === "function"
          ? candidateLogger.info.bind(candidateLogger)
          : () => {},
      warn:
        typeof candidateLogger.warn === "function"
          ? candidateLogger.warn.bind(candidateLogger)
          : () => {},
      error:
        typeof candidateLogger.error === "function"
          ? candidateLogger.error.bind(candidateLogger)
          : () => {},
    };
  }
  return {
    info: (...args) => {
      if (APP_CONFIG?.enableDebugLogging) {
        console.info(LOG_PREFIX, ...args);
      }
    },
    warn: (...args) => {
      console.warn(LOG_PREFIX, ...args);
    },
    error: (...args) => {
      console.error(LOG_PREFIX, ...args);
    },
  };
}

/**
 * Returns a safe no-op controller when initialization cannot proceed.
 * @returns {{drawNext: () => null, setMode: () => null, getCurrentEntry: () => null, getActiveMode: () => string, destroy: () => void}} Empty controller.
 */
function createNoopController() {
  return {
    drawNext() {
      return null;
    },
    setMode() {
      return null;
    },
    getCurrentEntry() {
      return null;
    },
    getActiveMode() {
      return GENERATOR_MODES.all;
    },
    destroy() {},
  };
}

/**
 * Resolves a valid generator mode string, falling back cleanly if invalid.
 * @param {unknown} candidateMode - Requested mode.
 * @param {string} [fallbackMode=GENERATOR_MODES.all] - Preferred fallback mode.
 * @returns {string} One of "all", "memory", or "date".
 */
export function resolveInitialMode(
  candidateMode,
  fallbackMode = GENERATOR_MODES.all
) {
  const normalizedCandidate = toCleanString(candidateMode).toLowerCase();
  if (VALID_MODES.has(normalizedCandidate)) {
    return normalizedCandidate;
  }
  const normalizedFallback = toCleanString(fallbackMode).toLowerCase();
  if (VALID_MODES.has(normalizedFallback)) {
    return normalizedFallback;
  }
  return GENERATOR_MODES.all;
}

/**
 * Filters validated memory/date entries matching the requested generator mode.
 * @param {unknown} items - Array of memory/date records.
 * @param {unknown} mode - One of "all", "memory", or "date".
 * @returns {Array<object>} Filtered entries preserving input order.
 */
export function filterEntriesByMode(items, mode) {
  if (!Array.isArray(items)) {
    return [];
  }
  const normalizedMode = toCleanString(mode).toLowerCase();
  if (!VALID_MODES.has(normalizedMode)) {
    return [];
  }

  return items.filter((item) => {
    if (!isPlainObject(item)) {
      return false;
    }
    const entryType = normalizeEntryType(item.type);
    if (!entryType) {
      return false;
    }
    if (normalizedMode === GENERATOR_MODES.all) {
      return true;
    }
    return entryType === normalizedMode;
  });
}

/**
 * Counts valid memory and date entries across a collection.
 * @param {unknown} items - Array of candidate entries.
 * @returns {{all: number, memory: number, date: number}} Counts keyed by mode.
 */
export function countEntriesByType(items) {
  const counts = {
    [GENERATOR_MODES.all]: 0,
    [GENERATOR_MODES.memory]: 0,
    [GENERATOR_MODES.date]: 0,
  };
  if (!Array.isArray(items)) {
    return counts;
  }

  for (const item of items) {
    if (!isPlainObject(item)) {
      continue;
    }
    const entryType = normalizeEntryType(item.type);
    if (!entryType) {
      continue;
    }
    counts[GENERATOR_MODES.all] += 1;
    counts[entryType] += 1;
  }
  return counts;
}

/**
 * Formats a filter button label including its item count (e.g. "Alle (6)").
 * @param {unknown} baseLabel - Base localized label text.
 * @param {unknown} count - Non-negative integer count.
 * @returns {string} Formatted button label.
 */
export function formatFilterLabel(baseLabel, count) {
  const cleanLabel = toCleanString(baseLabel);
  if (!cleanLabel) {
    return "";
  }
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
    return cleanLabel;
  }
  return `${cleanLabel} (${count})`;
}

/**
 * Returns the localized badge label for an entry type.
 * @param {unknown} entryType - "memory" or "date".
 * @param {import("../config/settings.js").GeneratorLabels} [labels=GENERATOR_CONFIG.labels] - Label map.
 * @returns {string} Localized badge text or empty string for unknown types.
 */
export function getEntryBadgeLabel(
  entryType,
  labels = GENERATOR_CONFIG.labels
) {
  const normalizedType = normalizeEntryType(entryType);
  if (!normalizedType) {
    return "";
  }
  const safeLabels = isPlainObject(labels) ? labels : GENERATOR_CONFIG.labels;

  if (normalizedType === DATA_TYPE_MEMORY) {
    return toCleanString(safeLabels.memoryBadge);
  }
  return toCleanString(safeLabels.dateBadge);
}

/**
 * Formats an ISO date ("YYYY-MM-DD") for display in UTC without timezone drift.
 * Free-form non-ISO date strings (e.g. "Sommer 2024") are returned unchanged.
 * @param {unknown} rawDate - Candidate date string.
 * @param {string} [locale=DEFAULT_LOCALE] - BCP 47 locale tag.
 * @returns {string} Formatted date string or empty string when absent.
 */
export function formatEntryDate(rawDate, locale = DEFAULT_LOCALE) {
  const trimmed = toCleanString(rawDate);
  if (!trimmed) {
    return "";
  }
  const utcDate = parseIsoDateUtc(trimmed);
  if (!utcDate) {
    return trimmed;
  }

  const effectiveLocale = toCleanString(locale) || DEFAULT_LOCALE;
  try {
    return new Intl.DateTimeFormat(effectiveLocale, {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: UTC_TIME_ZONE,
    }).format(utcDate);
  } catch {
    try {
      return new Intl.DateTimeFormat(DEFAULT_LOCALE, {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: UTC_TIME_ZONE,
      }).format(utcDate);
    } catch {
      return trimmed;
    }
  }
}

/**
 * Picks a random entry while avoiding immediate repetition when alternatives exist.
 * @param {unknown} items - Array of candidate entries.
 * @param {unknown} [excludeId=""] - Optional ID of the currently shown entry.
 * @param {() => number} [randomFn=Math.random] - Injectable RNG returning [0, 1).
 * @returns {object | null} Selected entry or null when no valid entries exist.
 */
export function pickRandomEntry(
  items,
  excludeId = "",
  randomFn = Math.random
) {
  if (!Array.isArray(items)) {
    return null;
  }
  const validItems = items.filter((item) => isPlainObject(item));
  if (validItems.length === 0) {
    return null;
  }
  if (validItems.length === 1) {
    return validItems[0];
  }

  const cleanExcludeId = toCleanString(excludeId);
  const candidates = cleanExcludeId
    ? validItems.filter((item) => toCleanString(item.id) !== cleanExcludeId)
    : validItems;
  const pool = candidates.length > 0 ? candidates : validItems;

  const rng = typeof randomFn === "function" ? randomFn : Math.random;
  const rawValue = rng();
  const safeValue =
    typeof rawValue === "number" && Number.isFinite(rawValue)
      ? Math.max(DEFAULT_RANDOM_FALLBACK, rawValue)
      : DEFAULT_RANDOM_FALLBACK;

  const targetIndex = Math.min(
    pool.length - 1,
    Math.floor(safeValue * pool.length)
  );
  return pool[targetIndex];
}

/**
 * Updates the status banner safely via textContent.
 * @param {HTMLElement | null} statusEl - Status element.
 * @param {string} message - Plain text message (empty hides the banner).
 * @param {boolean} [isError=false] - Whether to apply error styling.
 */
function setStatusMessage(statusEl, message, isError = false) {
  if (!statusEl) {
    return;
  }
  const cleanMessage = toCleanString(message);
  if (!cleanMessage) {
    statusEl.textContent = "";
    statusEl.classList.remove(CSS_CLASSES.isError);
    statusEl.hidden = true;
    return;
  }
  statusEl.textContent = cleanMessage;
  statusEl.classList.toggle(CSS_CLASSES.isError, isError);
  statusEl.hidden = false;
}

/**
 * Renders a single memory or date card strictly via DOM APIs.
 * @param {Document} doc - Active document instance.
 * @param {HTMLElement} cardEl - Target card container element.
 * @param {object | null} entry - Entry to display, or null to hide.
 * @param {import("../config/settings.js").GeneratorLabels} labels - Localized labels.
 * @param {string} locale - Date formatting locale.
 * @param {Array<() => void>} cleanups - Cleanup callback registry.
 */
function renderEntryCard(doc, cardEl, entry, labels, locale, cleanups) {
  cardEl.replaceChildren();
  if (!entry) {
    cardEl.hidden = true;
    return;
  }

  const wrapper = doc.createElement("article");
  wrapper.className = CSS_CLASSES.cardInner;

  const badgeText = getEntryBadgeLabel(entry.type, labels);
  const rawDateTrimmed = toCleanString(entry.date);
  const dateText = formatEntryDate(rawDateTrimmed, locale);
  const rawImage = toCleanString(entry.image);

  if (rawImage && isSafeAssetPath(rawImage)) {
    const mediaWrap = doc.createElement("div");
    mediaWrap.className = CSS_CLASSES.mediaWrap;

    const imageEl = doc.createElement("img");
    imageEl.className = CSS_CLASSES.image;
    imageEl.loading = LAZY_LOADING_VALUE;
    imageEl.alt = dateText
      ? `${badgeText} (${dateText})`
      : badgeText || FALLBACK_LABELS.imageAlt;

    const errorEl = doc.createElement("p");
    errorEl.className = CSS_CLASSES.imageError;
    errorEl.textContent = labels.imageError;
    errorEl.hidden = true;

    const handleImageError = () => {
      imageEl.hidden = true;
      errorEl.hidden = false;
    };
    imageEl.addEventListener(DOM_EVENTS.error, handleImageError);
    cleanups.push(() =>
      imageEl.removeEventListener(DOM_EVENTS.error, handleImageError)
    );

    imageEl.src = rawImage;
    mediaWrap.appendChild(imageEl);
    mediaWrap.appendChild(errorEl);
    wrapper.appendChild(mediaWrap);
  }

  const metaEl = doc.createElement("div");
  metaEl.className = CSS_CLASSES.meta;

  const normalizedType = normalizeEntryType(entry.type);
  if (badgeText && normalizedType) {
    const badgeEl = doc.createElement("span");
    badgeEl.className = `${CSS_CLASSES.badge} ${CSS_CLASSES.badgePrefix}${normalizedType}`;
    badgeEl.textContent = badgeText;
    metaEl.appendChild(badgeEl);
  }

  if (dateText) {
    const dateEl = doc.createElement("time");
    dateEl.className = CSS_CLASSES.date;
    if (parseIsoDateUtc(rawDateTrimmed)) {
      dateEl.dateTime = rawDateTrimmed;
    }
    dateEl.textContent = dateText;
    metaEl.appendChild(dateEl);
  }

  if (metaEl.childNodes.length > 0) {
    wrapper.appendChild(metaEl);
  }

  const textEl = doc.createElement("p");
  textEl.className = CSS_CLASSES.text;
  textEl.textContent = toCleanString(entry.text);
  wrapper.appendChild(textEl);

  cardEl.appendChild(wrapper);
  cardEl.hidden = false;
}

/**
 * Updates aria-pressed and disabled state on all rendered filter buttons.
 * @param {Map<string, HTMLButtonElement>} buttonsByMode - Filter button map.
 * @param {string} activeMode - Active generator mode.
 * @param {{all: number, memory: number, date: number}} counts - Item counts per mode.
 */
function syncFilterButtons(buttonsByMode, activeMode, counts) {
  for (const [mode, button] of buttonsByMode.entries()) {
    const isActive = mode === activeMode;
    button.setAttribute(ATTR_PRESSED, String(isActive));
    button.disabled = counts[mode] === 0 && !isActive;
  }
}

/**
 * Bootstraps the random memory/date-idea generator inside its DOM anchors.
 * Never throws on missing DOM elements, network failures, or empty datasets.
 * @param {{config?: Partial<import("../config/settings.js").GeneratorConfig>, statusId?: string, filtersId?: string, drawButtonId?: string, cardId?: string, document?: Document, fetchImpl?: typeof fetch, randomFn?: () => number, logger?: object}} [options] - Optional overrides.
 * @returns {Promise<{drawNext: () => object | null, setMode: (mode: string) => object | null, getCurrentEntry: () => object | null, getActiveMode: () => string, destroy: () => void}>} Generator controller.
 */
export async function initGenerator(options = {}) {
  const safeOptions = isPlainObject(options) ? options : {};
  const config = resolveConfig(safeOptions.config);
  const labels = config.labels;
  const logger = resolveLogger(safeOptions.logger);
  const doc = safeOptions.document ?? globalThis.document;

  if (!doc || typeof doc.getElementById !== "function") {
    logger.error("Document API is unavailable for generator initialization.");
    return createNoopController();
  }

  const statusEl = doc.getElementById(
    toCleanString(safeOptions.statusId) || DEFAULT_DOM_IDS.status
  );
  const filtersEl = doc.getElementById(
    toCleanString(safeOptions.filtersId) || DEFAULT_DOM_IDS.filters
  );
  const drawButtonEl = doc.getElementById(
    toCleanString(safeOptions.drawButtonId) || DEFAULT_DOM_IDS.drawButton
  );
  const cardEl = doc.getElementById(
    toCleanString(safeOptions.cardId) || DEFAULT_DOM_IDS.card
  );

  if (!cardEl) {
    logger.error("Missing required generator card DOM element.");
    setStatusMessage(statusEl, labels.loadError, true);
    if (drawButtonEl) {
      drawButtonEl.disabled = true;
    }
    return createNoopController();
  }

  const randomFn =
    typeof safeOptions.randomFn === "function"
      ? safeOptions.randomFn
      : Math.random;

  cardEl.hidden = true;
  if (drawButtonEl) {
    drawButtonEl.disabled = true;
    drawButtonEl.textContent = labels.drawButton;
  }
  setStatusMessage(statusEl, labels.loading, false);

  const loadResult = await loadJsonCollection(
    config.memoriesDataUrl,
    validateMemory,
    {
      fetchImpl: safeOptions.fetchImpl,
      timeoutMs: config.loadingTimeoutMs,
      collectionName: COLLECTION_NAME,
      logger,
    }
  );

  if (!loadResult.ok) {
    setStatusMessage(statusEl, loadResult.error || labels.loadError, true);
    return createNoopController();
  }

  if (loadResult.skippedCount > 0) {
    logger.warn(
      `Skipped ${loadResult.skippedCount} invalid entries while loading ${COLLECTION_NAME}.`
    );
  }

  const allItems = loadResult.items;
  const counts = countEntriesByType(allItems);

  /** @type {Array<() => void>} */
  const controlCleanups = [];
  /** @type {Array<() => void>} */
  const cardCleanups = [];
  /** @type {Map<string, HTMLButtonElement>} */
  const buttonsByMode = new Map();

  let activeMode = resolveInitialMode(config.defaultMode);
  /** @type {object | null} */
  let currentEntry = null;
  let isDestroyed = false;

  const clearCardCleanups = () => {
    while (cardCleanups.length > 0) {
      const cleanup = cardCleanups.pop();
      cleanup();
    }
  };

  const renderForActiveMode = (excludeId) => {
    if (isDestroyed) {
      return null;
    }
    clearCardCleanups();
    syncFilterButtons(buttonsByMode, activeMode, counts);

    if (counts[GENERATOR_MODES.all] === 0) {
      currentEntry = null;
      cardEl.replaceChildren();
      cardEl.hidden = true;
      if (drawButtonEl) {
        drawButtonEl.disabled = true;
      }
      setStatusMessage(statusEl, labels.empty, false);
      return null;
    }

    const pool = filterEntriesByMode(allItems, activeMode);
    if (pool.length === 0) {
      currentEntry = null;
      cardEl.replaceChildren();
      cardEl.hidden = true;
      if (drawButtonEl) {
        drawButtonEl.disabled = true;
      }
      setStatusMessage(statusEl, labels.emptyCategory, false);
      return null;
    }

    currentEntry = pickRandomEntry(pool, excludeId, randomFn);
    setStatusMessage(statusEl, "", false);
    if (drawButtonEl) {
      drawButtonEl.disabled = pool.length <= 1;
    }
    renderEntryCard(
      doc,
      cardEl,
      currentEntry,
      labels,
      config.locale,
      cardCleanups
    );
    return currentEntry;
  };

  const setMode = (nextMode) => {
    if (isDestroyed) {
      return null;
    }
    activeMode = resolveInitialMode(nextMode, activeMode);
    const previousId = currentEntry ? toCleanString(currentEntry.id) : "";
    return renderForActiveMode(previousId);
  };

  const drawNext = () => {
    if (isDestroyed) {
      return null;
    }
    const previousId = currentEntry ? toCleanString(currentEntry.id) : "";
    return renderForActiveMode(previousId);
  };

  if (filtersEl) {
    filtersEl.replaceChildren();
    for (const def of FILTER_ORDER) {
      const button = doc.createElement(BUTTON_TYPE);
      button.type = BUTTON_TYPE;
      button.className = CSS_CLASSES.filterButton;
      button.setAttribute(ATTR_DATA_MODE, def.mode);
      button.setAttribute(ATTR_PRESSED, String(def.mode === activeMode));
      button.textContent = formatFilterLabel(
        labels[def.labelKey],
        counts[def.mode]
      );

      const handleClick = () => {
        if (activeMode !== def.mode) {
          setMode(def.mode);
        }
      };
      button.addEventListener(DOM_EVENTS.click, handleClick);
      controlCleanups.push(() =>
        button.removeEventListener(DOM_EVENTS.click, handleClick)
      );

      buttonsByMode.set(def.mode, button);
      filtersEl.appendChild(button);
    }
  }

  if (drawButtonEl) {
    const handleDrawClick = () => {
      drawNext();
    };
    drawButtonEl.addEventListener(DOM_EVENTS.click, handleDrawClick);
    controlCleanups.push(() =>
      drawButtonEl.removeEventListener(DOM_EVENTS.click, handleDrawClick)
    );
  }

  renderForActiveMode("");
  logger.info(`Generator initialized with ${allItems.length} entry/entries.`);

  const destroy = () => {
    if (isDestroyed) {
      return;
    }
    isDestroyed = true;
    clearCardCleanups();
    while (controlCleanups.length > 0) {
      const cleanup = controlCleanups.pop();
      cleanup();
    }
  };

  return {
    drawNext,
    setMode,
    getCurrentEntry: () => currentEntry,
    getActiveMode: () => activeMode,
    destroy,
  };
}