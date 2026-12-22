/**
 * Data loading and validation module for JSON collections (places, memories, quiz).
 * Separates network I/O, schema validation, and safety checks from UI modules.
 * Every public helper is pure or accepts injected dependencies for unit testing.
 */

const VALID_ID_PATTERN = /^[a-z0-9-]+$/i;
const FORBIDDEN_ASSET_PATH_CHARS = /[:\\?#<>"']/;
const MIN_PRINTABLE_ASCII = 32;
const DEL_CHAR_CODE = 127;
const CURRENT_DIR = ".";
const PARENT_DIR = "..";
const PATH_SEPARATOR = "/";

const MIN_LATITUDE = -90;
const MAX_LATITUDE = 90;
const MIN_LONGITUDE = -180;
const MAX_LONGITUDE = 180;
const MIN_QUIZ_OPTIONS = 2;

const MEMORY_TYPES = Object.freeze(new Set(["memory", "date"]));

const DEFAULT_TIMEOUT_MS = 8000;
const FETCH_CACHE_MODE = "no-cache";
const ERROR_ABORT_NAME = "AbortError";
const LOG_PREFIX = "[DataLoader]";

const ERROR_MESSAGES = Object.freeze({
  invalidUrl: "Ungültiger Datenpfad konfiguriert.",
  invalidTimeout: "Ungültiges Timeout für das Laden der Daten.",
  fetchUnavailable: "Dieser Browser unterstützt das Laden der Daten nicht.",
  invalidResponse: "Der Server hat eine unerwartete Antwort geliefert.",
  invalidJson: "Die Datendatei ist beschädigt oder kein gültiges JSON.",
  invalidContainer: "Die Datendatei muss eine Liste (JSON-Array) enthalten.",
  networkFailure: "Die Daten konnten gerade nicht geladen werden.",
  timeout: "Das Laden hat zu lange gedauert. Bitte versuche es erneut.",
  httpPrefix: "Daten konnten nicht geladen werden (HTTP ",
  httpSuffix: ").",
});

/**
 * Checks whether a value is a non-null, non-array plain object.
 * @param {unknown} value - Candidate value.
 * @returns {boolean} True when value is a plain object record.
 */
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Returns a trimmed non-empty string, or null when missing or invalid.
 * @param {unknown} value - Candidate string value.
 * @returns {string | null} Trimmed text or null.
 */
function parseRequiredString(value) {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Returns a trimmed string for optional fields, defaulting undefined/null to "".
 * Rejects non-string values such as numbers or objects.
 * @param {unknown} value - Candidate optional text value.
 * @returns {string | null} Normalized string or null when type is invalid.
 */
function parseOptionalString(value) {
  if (value === undefined || value === null) {
    return "";
  }
  if (typeof value !== "string") {
    return null;
  }
  return value.trim();
}

/**
 * Validates and trims an entry identifier matching VALID_ID_PATTERN.
 * @param {unknown} value - Candidate ID.
 * @returns {string | null} Valid ID or null.
 */
function parseValidId(value) {
  const trimmed = parseRequiredString(value);
  if (trimmed === null || !VALID_ID_PATTERN.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/**
 * Validates a finite numeric coordinate within inclusive bounds.
 * @param {unknown} value - Candidate coordinate.
 * @param {number} min - Lower inclusive bound.
 * @param {number} max - Upper inclusive bound.
 * @returns {number | null} Valid number or null.
 */
function parseCoordinate(value, min, max) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  return value >= min && value <= max ? value : null;
}

/**
 * Ensures a relative asset path stays inside the local site without traversal
 * or executable URL schemes (e.g. allows "./assets/images/paris.webp").
 * @param {unknown} rawPath - Candidate asset path.
 * @returns {boolean} True when path is non-empty and safe to use.
 */
export function isSafeAssetPath(rawPath) {
  if (typeof rawPath !== "string") {
    return false;
  }
  const trimmed = rawPath.trim();
  if (trimmed.length === 0 || trimmed === CURRENT_DIR) {
    return false;
  }
  if (trimmed.startsWith(PATH_SEPARATOR) || trimmed.endsWith(PATH_SEPARATOR)) {
    return false;
  }
  if (FORBIDDEN_ASSET_PATH_CHARS.test(trimmed)) {
    return false;
  }

  for (let index = 0; index < trimmed.length; index += 1) {
    const code = trimmed.charCodeAt(index);
    if (code < MIN_PRINTABLE_ASCII || code === DEL_CHAR_CODE) {
      return false;
    }
  }

  const segments = trimmed.split(PATH_SEPARATOR);
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    if (segment.length === 0 || segment === PARENT_DIR) {
      return false;
    }
    if (segment === CURRENT_DIR && index > 0) {
      return false;
    }
  }
  return true;
}

/**
 * Parses an optional relative image path, allowing empty values.
 * @param {unknown} value - Candidate image field.
 * @returns {string | null} Safe path, "", or null when unsafe or wrong type.
 */
function parseOptionalImagePath(value) {
  const normalized = parseOptionalString(value);
  if (normalized === null) {
    return null;
  }
  if (normalized === "") {
    return "";
  }
  return isSafeAssetPath(normalized) ? normalized : null;

}
/**
 * Parses an optional array of safe relative image paths, removing duplicates
 * while preserving order. Returns null if the value or any item is invalid.
 * @param {unknown} value - Candidate images array.
 * @returns {string[] | null} Normalized deduplicated paths or null when invalid.
 */
function parseOptionalImageList(value) {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    return null;
  }

  /** @type {Set<string>} */
  const seenPaths = new Set();
  /** @type {string[]} */
  const normalizedPaths = [];

  for (const rawPath of value) {
    const trimmed = parseRequiredString(rawPath);
    if (trimmed === null || !isSafeAssetPath(trimmed)) {
      return null;
    }
    if (!seenPaths.has(trimmed)) {
      seenPaths.add(trimmed);
      normalizedPaths.push(trimmed);
    }
  }
  return normalizedPaths;
}

/**
 * Combines preview image and optional gallery list into a canonical pair.
 * Places the preview image first when present and deduplicates entries.
 * @param {string} previewImage - Validated preview path or empty string.
 * @param {string[]} galleryImages - Validated deduplicated gallery paths.
 * @returns {{image: string, images: string[]}} Canonical preview and gallery paths.
 */
function normalizePlaceImages(previewImage, galleryImages) {
  const effectivePreview =
    previewImage !== ""
      ? previewImage
      : galleryImages.length > 0
        ? galleryImages[0]
        : "";

  if (effectivePreview === "") {
    return { image: "", images: [] };
  }

  const remainingImages = galleryImages.filter(
    (path) => path !== effectivePreview
  );
  return {
    image: effectivePreview,
    images: [effectivePreview, ...remainingImages],
  };
}

/**
 * Resolves a logger with warn/error methods, defaulting to console.
 * @param {unknown} candidateLogger - Optional injected logger object.
 * @returns {{warn: Function, error: Function}} Safe logger interface.
 */
function resolveLogger(candidateLogger) {
  if (isPlainObject(candidateLogger)) {
    return {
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
  return console;
}

/**
 * Creates a standardized failure result object for callers.
 * @param {string} errorMessage - User-facing German error description.
 * @returns {{ok: false, items: Array<never>, skippedCount: 0, error: string}} Failure result.
 */
function buildFailureResult(errorMessage) {
  return {
    ok: false,
    items: [],
    skippedCount: 0,
    error: errorMessage,
  };
}

/**
 * Validates and normalizes a single map place entry including optional gallery images.
 * @param {unknown} entry - Raw JSON object.
 * @returns {{id: string, title: string, lat: number, lng: number, description: string, date: string, image: string, images: string[]} | null} Validated place or null.
 */
export function validatePlace(entry) {
  if (!isPlainObject(entry)) {
    return null;
  }
  const id = parseValidId(entry.id);
  const title = parseRequiredString(entry.title);
  const lat = parseCoordinate(entry.lat, MIN_LATITUDE, MAX_LATITUDE);
  const lng = parseCoordinate(entry.lng, MIN_LONGITUDE, MAX_LONGITUDE);
  const description = parseRequiredString(entry.description);
  const date = parseOptionalString(entry.date);
  const rawImage = parseOptionalImagePath(entry.image);
  const rawImages = parseOptionalImageList(entry.images);

  if (
    id === null ||
    title === null ||
    lat === null ||
    lng === null ||
    description === null ||
    date === null ||
    rawImage === null ||
    rawImages === null
  ) {
    return null;
  }

  const { image, images } = normalizePlaceImages(rawImage, rawImages);
  return { id, title, lat, lng, description, date, image, images };
}

/**
 * Validates and normalizes a single random-generator memory or date idea.
 * @param {unknown} entry - Raw JSON object.
 * @returns {{id: string, type: string, text: string, date: string, image: string} | null} Validated memory or null.
 */
export function validateMemory(entry) {
  if (!isPlainObject(entry)) {
    return null;
  }
  const id = parseValidId(entry.id);
  const rawType = parseRequiredString(entry.type);
  const type = rawType ? rawType.toLowerCase() : null;
  const text = parseRequiredString(entry.text);
  const date = parseOptionalString(entry.date);
  const image = parseOptionalImagePath(entry.image);

  if (
    id === null ||
    type === null ||
    !MEMORY_TYPES.has(type) ||
    text === null ||
    date === null ||
    image === null
  ) {
    return null;
  }

  return { id, type, text, date, image };
}

/**
 * Validates and normalizes a single mini-quiz question entry.
 * @param {unknown} entry - Raw JSON object.
 * @returns {{id: string, question: string, options: string[], correctIndex: number, explanation: string} | null} Validated question or null.
 */
export function validateQuizQuestion(entry) {
  if (!isPlainObject(entry)) {
    return null;
  }
  const id = parseValidId(entry.id);
  const question = parseRequiredString(entry.question);
  const explanation = parseOptionalString(entry.explanation);

  if (
    id === null ||
    question === null ||
    explanation === null ||
    !Array.isArray(entry.options) ||
    entry.options.length < MIN_QUIZ_OPTIONS
  ) {
    return null;
  }

  /** @type {string[]} */
  const options = [];
  for (const rawOption of entry.options) {
    const normalizedOption = parseRequiredString(rawOption);
    if (normalizedOption === null) {
      return null;
    }
    options.push(normalizedOption);
  }

  const isValidIndex =
    typeof entry.correctIndex === "number" &&
    Number.isInteger(entry.correctIndex) &&
    entry.correctIndex >= 0 &&
    entry.correctIndex < options.length;

  if (!isValidIndex) {
    return null;
  }

  return {
    id,
    question,
    options,
    correctIndex: entry.correctIndex,
    explanation,
  };
}

/**
 * Validates a parsed JSON array, filtering out invalid items and duplicate IDs.
 * @template T
 * @param {unknown} rawData - Parsed JSON value.
 * @param {(item: unknown) => (T & {id: string}) | null} itemValidator - Item schema validator.
 * @param {string} [collectionName="collection"] - Label for warning logs.
 * @param {{warn?: Function, error?: Function}} [customLogger] - Optional injected logger.
 * @returns {{ok: boolean, items: Array<T & {id: string}>, skippedCount: number, error: string | null}} Validation outcome.
 */
export function validateCollection(
  rawData,
  itemValidator,
  collectionName = "collection",
  customLogger
) {
  if (typeof itemValidator !== "function") {
    throw new TypeError("itemValidator must be a function.");
  }

  const logger = resolveLogger(customLogger);
  if (!Array.isArray(rawData)) {
    logger.error(`${LOG_PREFIX} Collection "${collectionName}" is not an array.`);
    return buildFailureResult(ERROR_MESSAGES.invalidContainer);
  }

  /** @type {Set<string>} */
  const seenIds = new Set();
  /** @type {Array<T & {id: string}>} */
  const items = [];
  let skippedCount = 0;

  rawData.forEach((rawItem, index) => {
    const validated = itemValidator(rawItem);
    if (validated === null) {
      skippedCount += 1;
      logger.warn(
        `${LOG_PREFIX} Skipping invalid entry at index ${index} in "${collectionName}".`
      );
      return;
    }

    if (seenIds.has(validated.id)) {
      skippedCount += 1;
      logger.warn(
        `${LOG_PREFIX} Skipping duplicate id "${validated.id}" at index ${index} in "${collectionName}".`
      );
      return;
    }

    seenIds.add(validated.id);
    items.push(validated);
  });

  return {
    ok: true,
    items,
    skippedCount,
    error: null,
  };
}

/**
 * Fetches and validates a JSON collection safely with timeout and error handling.
 * Never throws on network, HTTP, JSON, or schema errors; returns a structured result.
 * @template T
 * @param {string} url - Relative URL of the JSON file.
 * @param {(item: unknown) => (T & {id: string}) | null} itemValidator - Item schema validator.
 * @param {{fetchImpl?: typeof fetch, timeoutMs?: number, collectionName?: string, logger?: {warn?: Function, error?: Function}}} [options] - Optional overrides.
 * @returns {Promise<{ok: boolean, items: Array<T & {id: string}>, skippedCount: number, error: string | null}>} Structured load result.
 */
export async function loadJsonCollection(url, itemValidator, options = {}) {
  if (typeof itemValidator !== "function") {
    throw new TypeError("itemValidator must be a function.");
  }

  const safeOptions = isPlainObject(options) ? options : {};
  const logger = resolveLogger(safeOptions.logger);
  const trimmedUrl = parseRequiredString(url);

  if (trimmedUrl === null) {
    logger.error(`${LOG_PREFIX} Refusing to fetch empty or invalid URL.`, url);
    return buildFailureResult(ERROR_MESSAGES.invalidUrl);
  }

  const collectionName =
    parseRequiredString(safeOptions.collectionName) ?? trimmedUrl;
  const fetchImpl =
    safeOptions.fetchImpl !== undefined ? safeOptions.fetchImpl : globalThis.fetch;

  if (typeof fetchImpl !== "function") {
    logger.error(`${LOG_PREFIX} Fetch implementation is unavailable.`);
    return buildFailureResult(ERROR_MESSAGES.fetchUnavailable);
  }

  const timeoutMs =
    safeOptions.timeoutMs !== undefined
      ? safeOptions.timeoutMs
      : DEFAULT_TIMEOUT_MS;

  if (
    typeof timeoutMs !== "number" ||
    !Number.isFinite(timeoutMs) ||
    timeoutMs <= 0
  ) {
    logger.error(`${LOG_PREFIX} Invalid timeoutMs value.`, timeoutMs);
    return buildFailureResult(ERROR_MESSAGES.invalidTimeout);
  }

  const controller =
    typeof AbortController === "function" ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;

  try {
    /** @type {RequestInit} */
    const fetchOptions = { cache: FETCH_CACHE_MODE };
    if (controller) {
      fetchOptions.signal = controller.signal;
    }

    const response = await fetchImpl(trimmedUrl, fetchOptions);
    if (
      !response ||
      typeof response.ok !== "boolean" ||
      typeof response.json !== "function"
    ) {
      logger.error(
        `${LOG_PREFIX} Malformed response object for "${collectionName}".`
      );
      return buildFailureResult(ERROR_MESSAGES.invalidResponse);
    }

    if (!response.ok) {
      logger.error(
        `${LOG_PREFIX} HTTP error ${response.status} while loading "${collectionName}".`
      );
      return buildFailureResult(
        `${ERROR_MESSAGES.httpPrefix}${response.status}${ERROR_MESSAGES.httpSuffix}`
      );
    }

    let rawData;
    try {
      rawData = await response.json();
    } catch (jsonError) {
      logger.error(
        `${LOG_PREFIX} Failed to parse JSON for "${collectionName}".`,
        jsonError
      );
      return buildFailureResult(ERROR_MESSAGES.invalidJson);
    }

    return validateCollection(rawData, itemValidator, collectionName, logger);
  } catch (error) {
    if (error && typeof error === "object" && error.name === ERROR_ABORT_NAME) {
      logger.error(
        `${LOG_PREFIX} Request timed out after ${timeoutMs}ms for "${collectionName}".`
      );
      return buildFailureResult(ERROR_MESSAGES.timeout);
    }

    logger.error(
      `${LOG_PREFIX} Network error while loading "${collectionName}".`,
      error
    );
    return buildFailureResult(ERROR_MESSAGES.networkFailure);
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}