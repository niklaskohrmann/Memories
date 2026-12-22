/**
 * Interactive map and photo gallery (lightbox) module built on top of Leaflet.
 * Pure helper functions are exported so viewport, gallery, and navigation logic
 * remain unit-testable in Node.js without a DOM or Leaflet runtime.
 */

import { APP_CONFIG, MAP_CONFIG } from "../config/settings.js";
import {
  isSafeAssetPath,
  loadJsonCollection,
  validatePlace,
} from "./dataLoader.js";

const LOG_PREFIX = "[Map]";
const COLLECTION_NAME = "places";
const INVALID_INDEX = -1;
const MIN_LATITUDE = -90;
const MAX_LATITUDE = 90;
const MIN_LONGITUDE = -180;
const MAX_LONGITUDE = 180;
const HTTPS_PREFIX = "https://";
const HTTP_PREFIX = "http://";
const ATTRIBUTION_SEPARATOR = " | ";
const DEFAULT_LINK_TARGET = "_blank";
const DEFAULT_LINK_REL = "noopener noreferrer";
const LAZY_LOADING_VALUE = "lazy";
const CLOSE_SYMBOL = "\u00d7";
const PREV_SYMBOL = "\u2039";
const NEXT_SYMBOL = "\u203a";
const POPUP_MAX_WIDTH_PX = 280;
const GALLERY_INDEX_START = 0;

const VIEWPORT_MODES = Object.freeze({
  center: "center",
  bounds: "bounds",
});

const DEFAULT_DOM_IDS = Object.freeze({
  status: "map-status",
  canvas: "map-canvas",
  lightbox: "photo-lightbox",
});

const CSS_CLASSES = Object.freeze({
  isError: "is-error",
  bodyLightboxOpen: "lightbox-open",
  attributionControl: "leaflet-control-attribution",
  popup: "map-popup",
  popupMediaBtn: "map-popup-media-btn",
  popupImage: "map-popup-image",
  popupBadge: "map-popup-badge",
  popupImageError: "map-popup-image-error",
  popupBody: "map-popup-body",
  popupTitle: "map-popup-title",
  popupDate: "map-popup-date",
  popupDescription: "map-popup-description",
  popupHint: "map-popup-hint",
  lightboxDialog: "lightbox-dialog",
  lightboxClose: "lightbox-close",
  lightboxMedia: "lightbox-media",
  lightboxNav: "lightbox-nav",
  lightboxPrev: "lightbox-prev",
  lightboxNext: "lightbox-next",
  lightboxImage: "lightbox-image",
  lightboxError: "lightbox-error",
  lightboxMeta: "lightbox-meta",
  lightboxTitle: "lightbox-title",
  lightboxCounter: "lightbox-counter",
});

const DOM_EVENTS = Object.freeze({
  click: "click",
  keydown: "keydown",
  error: "error",
});

const KEY_CODES = Object.freeze({
  escape: "Escape",
  arrowLeft: "ArrowLeft",
  arrowRight: "ArrowRight",
});

const ARIA_ATTRS = Object.freeze({
  label: "aria-label",
  role: "role",
  modal: "aria-modal",
  dialogRole: "dialog",
  trueValue: "true",
});

const BUTTON_TYPE = "button";

const FALLBACK_LABELS = Object.freeze({
  popupTitle: "Ort",
  openHintSeparator: " — ",
  missingPlaceData: "Die Ortsdaten konnten nicht geladen werden.",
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
 * Checks whether a coordinate pair contains finite WGS84 bounds values.
 * @param {unknown} lat - Latitude candidate.
 * @param {unknown} lng - Longitude candidate.
 * @returns {boolean} True when both values are valid coordinates.
 */
function isValidCoordinatePair(lat, lng) {
  return (
    typeof lat === "number" &&
    Number.isFinite(lat) &&
    lat >= MIN_LATITUDE &&
    lat <= MAX_LATITUDE &&
    typeof lng === "number" &&
    Number.isFinite(lng) &&
    lng >= MIN_LONGITUDE &&
    lng <= MAX_LONGITUDE
  );
}

/**
 * Checks whether an external URL uses HTTP(S).
 * @param {unknown} rawUrl - Candidate URL string.
 * @returns {boolean} True for safe HTTP(S) URLs.
 */
function isSafeExternalUrl(rawUrl) {
  if (typeof rawUrl !== "string") {
    return false;
  }
  const trimmed = rawUrl.trim();
  return trimmed.startsWith(HTTPS_PREFIX) || trimmed.startsWith(HTTP_PREFIX);
}

/**
 * Resolves a logger honoring debug flag for info messages and supporting test spies.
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
 * Verifies that a Leaflet-like library object provides the required factory methods.
 * @param {unknown} leafletLib - Candidate Leaflet global.
 * @returns {boolean} True when map, tileLayer, and marker functions exist.
 */
function hasValidLeaflet(leafletLib) {
  return (
    leafletLib !== null &&
    typeof leafletLib === "object" &&
    typeof leafletLib.map === "function" &&
    typeof leafletLib.tileLayer === "function" &&
    typeof leafletLib.marker === "function"
  );
}

/**
 * Builds a no-op controller returned when map initialization cannot proceed.
 * @returns {{refreshSize: Function, openLightbox: Function, closeLightbox: Function, destroy: Function}} Safe empty controller.
 */
function createNoopController() {
  return {
    refreshSize() {},
    openLightbox() {},
    closeLightbox() {},
    destroy() {},
  };
}

/**
 * Builds a deduplicated array of safe relative image paths for a place entry,
 * guaranteeing that a valid preview `image` appears first.
 * @param {unknown} place - Validated or partial place record.
 * @returns {string[]} Ordered list of safe image URLs.
 */
export function resolvePlaceGallery(place) {
  if (!isPlainObject(place)) {
    return [];
  }

  /** @type {Set<string>} */
  const seenPaths = new Set();
  /** @type {string[]} */
  const gallery = [];

  const appendIfSafe = (candidate) => {
    const trimmed = toCleanString(candidate);
    if (!trimmed || !isSafeAssetPath(trimmed) || seenPaths.has(trimmed)) {
      return;
    }
    seenPaths.add(trimmed);
    gallery.push(trimmed);
  };

  appendIfSafe(place.image);
  if (Array.isArray(place.images)) {
    for (const candidate of place.images) {
      appendIfSafe(candidate);
    }
  }
  return gallery;
}

/**
 * Formats the preview photo badge label for a map popup.
 * @param {unknown} photoCount - Number of images associated with the place.
 * @param {import("../config/settings.js").MapLabels} [labels=MAP_CONFIG.labels] - Localized labels.
 * @returns {string} Badge text or empty string for invalid/zero counts.
 */
export function formatPhotoCountBadge(photoCount, labels = MAP_CONFIG.labels) {
  if (
    typeof photoCount !== "number" ||
    !Number.isInteger(photoCount) ||
    photoCount <= 0
  ) {
    return "";
  }
  const safeLabels = isPlainObject(labels) ? labels : MAP_CONFIG.labels;
  if (photoCount === 1) {
    return toCleanString(safeLabels.singlePhotoLabel);
  }
  const suffix =
    typeof safeLabels.photoCountSuffix === "string"
      ? safeLabels.photoCountSuffix
      : "";
  return `${photoCount}${suffix}`;
}

/**
 * Formats the gallery position counter (e.g. "1 / 4").
 * @param {unknown} currentIndex - Zero-based active photo index.
 * @param {unknown} totalCount - Total number of photos in the active gallery.
 * @param {import("../config/settings.js").MapLabels} [labels=MAP_CONFIG.labels] - Localized labels.
 * @returns {string} Formatted counter or empty string when arguments are out of range.
 */
export function formatLightboxCounter(
  currentIndex,
  totalCount,
  labels = MAP_CONFIG.labels
) {
  if (
    typeof currentIndex !== "number" ||
    typeof totalCount !== "number" ||
    !Number.isInteger(currentIndex) ||
    !Number.isInteger(totalCount) ||
    totalCount <= 0 ||
    currentIndex < 0 ||
    currentIndex >= totalCount
  ) {
    return "";
  }
  const safeLabels = isPlainObject(labels) ? labels : MAP_CONFIG.labels;
  const separator =
    typeof safeLabels.photoCountSeparator === "string"
      ? safeLabels.photoCountSeparator
      : MAP_CONFIG.labels.photoCountSeparator;
  return `${currentIndex + 1}${separator}${totalCount}`;
}

/**
 * Computes the next gallery index with circular wrap-around for any integer delta.
 * Returns -1 for invalid arguments.
 * @param {unknown} currentIndex - Zero-based active photo index.
 * @param {unknown} delta - Step offset (e.g. -1 or +1).
 * @param {unknown} totalCount - Total number of images.
 * @returns {number} Wrapped index, or -1 when inputs are invalid.
 */
export function computeWrappedIndex(currentIndex, delta, totalCount) {
  if (
    typeof currentIndex !== "number" ||
    typeof delta !== "number" ||
    typeof totalCount !== "number" ||
    !Number.isInteger(currentIndex) ||
    !Number.isInteger(delta) ||
    !Number.isInteger(totalCount) ||
    totalCount <= 0 ||
    currentIndex < 0 ||
    currentIndex >= totalCount
  ) {
    return INVALID_INDEX;
  }
  return (((currentIndex + delta) % totalCount) + totalCount) % totalCount;
}

/**
 * Computes the initial map viewport descriptor from places and configuration.
 * @param {unknown} places - Array of place records with lat/lng coordinates.
 * @param {import("../config/settings.js").MapConfig} [config=MAP_CONFIG] - Map configuration.
 * @returns {{mode: "center", center: [number, number], zoom: number} | {mode: "bounds", bounds: [[number, number], [number, number]], padding: [number, number], maxZoom: number}} Viewport instruction.
 */
export function computeMapViewport(places, config = MAP_CONFIG) {
  const safeConfig = isPlainObject(config) ? config : MAP_CONFIG;
  const fallbackCenter =
    Array.isArray(safeConfig.defaultCenter) &&
    isValidCoordinatePair(
      safeConfig.defaultCenter[0],
      safeConfig.defaultCenter[1]
    )
      ? [safeConfig.defaultCenter[0], safeConfig.defaultCenter[1]]
      : [...MAP_CONFIG.defaultCenter];

  const defaultZoom = Number.isFinite(safeConfig.defaultZoom)
    ? safeConfig.defaultZoom
    : MAP_CONFIG.defaultZoom;
  const singlePlaceZoom = Number.isFinite(safeConfig.singlePlaceZoom)
    ? safeConfig.singlePlaceZoom
    : MAP_CONFIG.singlePlaceZoom;
  const maxFitZoom = Number.isFinite(safeConfig.maxFitZoom)
    ? safeConfig.maxFitZoom
    : MAP_CONFIG.maxFitZoom;
  const paddingPx =
    Number.isFinite(safeConfig.fitBoundsPaddingPx) &&
    safeConfig.fitBoundsPaddingPx >= 0
      ? safeConfig.fitBoundsPaddingPx
      : MAP_CONFIG.fitBoundsPaddingPx;

  /** @type {Array<{lat: number, lng: number}>} */
  const coords = [];
  if (Array.isArray(places)) {
    for (const place of places) {
      if (isPlainObject(place) && isValidCoordinatePair(place.lat, place.lng)) {
        coords.push({ lat: place.lat, lng: place.lng });
      }
    }
  }

  if (coords.length === 0) {
    return {
      mode: VIEWPORT_MODES.center,
      center: [fallbackCenter[0], fallbackCenter[1]],
      zoom: defaultZoom,
    };
  }

  let minLat = coords[0].lat;
  let maxLat = coords[0].lat;
  let minLng = coords[0].lng;
  let maxLng = coords[0].lng;

  for (let index = 1; index < coords.length; index += 1) {
    const point = coords[index];
    if (point.lat < minLat) minLat = point.lat;
    if (point.lat > maxLat) maxLat = point.lat;
    if (point.lng < minLng) minLng = point.lng;
    if (point.lng > maxLng) maxLng = point.lng;
  }

  if (coords.length === 1 || (minLat === maxLat && minLng === maxLng)) {
    return {
      mode: VIEWPORT_MODES.center,
      center: [minLat, minLng],
      zoom: singlePlaceZoom,
    };
  }

  return {
    mode: VIEWPORT_MODES.bounds,
    bounds: [
      [minLat, minLng],
      [maxLat, maxLng],
    ],
    padding: [paddingPx, paddingPx],
    maxZoom: maxFitZoom,
  };
}

/**
 * Updates the status banner element safely using textContent.
 * @param {HTMLElement | null} statusEl - Banner element.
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
 * Appends a safe OpenStreetMap attribution anchor directly to Leaflet's control
 * without assembling raw HTML strings.
 * @param {HTMLElement} canvasEl - Map container element.
 * @param {import("../config/settings.js").MapConfig} config - Map configuration.
 */
function appendOsmAttribution(canvasEl, config) {
  const control = canvasEl.querySelector(`.${CSS_CLASSES.attributionControl}`);
  if (!control || !isSafeExternalUrl(config.attributionUrl)) {
    return;
  }
  const labelText = toCleanString(config.attributionText);
  if (!labelText) {
    return;
  }
  if (control.textContent && control.textContent.trim().length > 0) {
    control.appendChild(document.createTextNode(ATTRIBUTION_SEPARATOR));
  }
  const link = document.createElement("a");
  link.href = config.attributionUrl.trim();
  link.textContent = labelText;
  link.target = DEFAULT_LINK_TARGET;
  link.rel = DEFAULT_LINK_REL;
  control.appendChild(link);
}

/**
 * Builds the DOM content for a Leaflet place popup strictly via DOM APIs.
 * @param {{title: string, description: string, date: string, image: string, images: string[]}} place - Validated place.
 * @param {import("../config/settings.js").MapLabels} labels - Localized labels.
 * @param {(place: object, startIndex: number) => void} onOpenGallery - Lightbox callback.
 * @returns {HTMLElement} Popup root node.
 */
function buildPopupContent(place, labels, onOpenGallery) {
  const container = document.createElement("article");
  container.className = CSS_CLASSES.popup;

  const titleText = toCleanString(place.title) || FALLBACK_LABELS.popupTitle;
  const gallery = resolvePlaceGallery(place);

  if (gallery.length > 0) {
    const mediaButton = document.createElement(BUTTON_TYPE);
    mediaButton.type = BUTTON_TYPE;
    mediaButton.className = CSS_CLASSES.popupMediaBtn;
    mediaButton.setAttribute(
      ARIA_ATTRS.label,
      `${titleText}${FALLBACK_LABELS.openHintSeparator}${labels.openGalleryHint}`
    );

    const imageEl = document.createElement("img");
    imageEl.className = CSS_CLASSES.popupImage;
    imageEl.alt = titleText;
    imageEl.loading = LAZY_LOADING_VALUE;

    const imageErrorEl = document.createElement("span");
    imageErrorEl.className = CSS_CLASSES.popupImageError;
    imageErrorEl.textContent = labels.imageError;
    imageErrorEl.hidden = true;

    imageEl.addEventListener(DOM_EVENTS.error, () => {
      imageEl.hidden = true;
      imageErrorEl.hidden = false;
    });
    imageEl.src = gallery[GALLERY_INDEX_START];

    mediaButton.appendChild(imageEl);
    mediaButton.appendChild(imageErrorEl);

    const badgeText = formatPhotoCountBadge(gallery.length, labels);
    if (badgeText) {
      const badgeEl = document.createElement("span");
      badgeEl.className = CSS_CLASSES.popupBadge;
      badgeEl.textContent = badgeText;
      mediaButton.appendChild(badgeEl);
    }

    mediaButton.addEventListener(DOM_EVENTS.click, () => {
      onOpenGallery(place, GALLERY_INDEX_START);
    });
    container.appendChild(mediaButton);
  }

  const bodyEl = document.createElement("div");
  bodyEl.className = CSS_CLASSES.popupBody;

  const titleEl = document.createElement("h3");
  titleEl.className = CSS_CLASSES.popupTitle;
  titleEl.textContent = titleText;
  bodyEl.appendChild(titleEl);

  const dateText = toCleanString(place.date);
  if (dateText) {
    const dateEl = document.createElement("p");
    dateEl.className = CSS_CLASSES.popupDate;
    dateEl.textContent = dateText;
    bodyEl.appendChild(dateEl);
  }

  const descriptionText = toCleanString(place.description);
  if (descriptionText) {
    const descEl = document.createElement("p");
    descEl.className = CSS_CLASSES.popupDescription;
    descEl.textContent = descriptionText;
    bodyEl.appendChild(descEl);
  }

  if (gallery.length > 1) {
    const hintEl = document.createElement("p");
    hintEl.className = CSS_CLASSES.popupHint;
    hintEl.textContent = labels.openGalleryHint;
    bodyEl.appendChild(hintEl);
  }

  container.appendChild(bodyEl);
  return container;
}

/**
 * Initializes the interactive photo lightbox inside the supplied overlay element.
 * @param {HTMLElement | null} lightboxEl - Dialog overlay anchor element.
 * @param {import("../config/settings.js").MapLabels} labels - Localized labels.
 * @returns {{open: (place: object, startIndex?: number) => void, close: () => void, destroy: () => void}} Lightbox controller.
 */
function createLightboxController(lightboxEl, labels) {
  if (!lightboxEl) {
    return {
      open() {},
      close() {},
      destroy() {},
    };
  }

  lightboxEl.replaceChildren();
  lightboxEl.setAttribute(ARIA_ATTRS.role, ARIA_ATTRS.dialogRole);
  lightboxEl.setAttribute(ARIA_ATTRS.modal, ARIA_ATTRS.trueValue);
  lightboxEl.setAttribute(ARIA_ATTRS.label, FALLBACK_LABELS.popupTitle);
  lightboxEl.hidden = true;

  const dialog = document.createElement("div");
  dialog.className = CSS_CLASSES.lightboxDialog;

  const closeBtn = document.createElement(BUTTON_TYPE);
  closeBtn.type = BUTTON_TYPE;
  closeBtn.className = CSS_CLASSES.lightboxClose;
  closeBtn.setAttribute(ARIA_ATTRS.label, labels.closeGallery);
  closeBtn.textContent = CLOSE_SYMBOL;

  const mediaWrap = document.createElement("div");
  mediaWrap.className = CSS_CLASSES.lightboxMedia;

  const prevBtn = document.createElement(BUTTON_TYPE);
  prevBtn.type = BUTTON_TYPE;
  prevBtn.className = `${CSS_CLASSES.lightboxNav} ${CSS_CLASSES.lightboxPrev}`;
  prevBtn.setAttribute(ARIA_ATTRS.label, labels.previousPhoto);
  prevBtn.textContent = PREV_SYMBOL;

  const imageEl = document.createElement("img");
  imageEl.className = CSS_CLASSES.lightboxImage;

  const errorEl = document.createElement("p");
  errorEl.className = CSS_CLASSES.lightboxError;
  errorEl.textContent = labels.imageError;
  errorEl.hidden = true;

  const nextBtn = document.createElement(BUTTON_TYPE);
  nextBtn.type = BUTTON_TYPE;
  nextBtn.className = `${CSS_CLASSES.lightboxNav} ${CSS_CLASSES.lightboxNext}`;
  nextBtn.setAttribute(ARIA_ATTRS.label, labels.nextPhoto);
  nextBtn.textContent = NEXT_SYMBOL;

  mediaWrap.appendChild(prevBtn);
  mediaWrap.appendChild(imageEl);
  mediaWrap.appendChild(errorEl);
  mediaWrap.appendChild(nextBtn);

  const metaWrap = document.createElement("div");
  metaWrap.className = CSS_CLASSES.lightboxMeta;

  const titleEl = document.createElement("p");
  titleEl.className = CSS_CLASSES.lightboxTitle;

  const counterEl = document.createElement("p");
  counterEl.className = CSS_CLASSES.lightboxCounter;

  metaWrap.appendChild(titleEl);
  metaWrap.appendChild(counterEl);

  dialog.appendChild(closeBtn);
  dialog.appendChild(mediaWrap);
  dialog.appendChild(metaWrap);
  lightboxEl.appendChild(dialog);

  /** @type {string[]} */
  let activeImages = [];
  let activeIndex = GALLERY_INDEX_START;
  let activeTitle = "";
  let activeImageUrl = "";
  let isOpen = false;
  /** @type {Element | null} */
  let lastFocusedElement = null;

  const renderSlide = () => {
    const targetUrl = activeImages[activeIndex];
    const counterText = formatLightboxCounter(
      activeIndex,
      activeImages.length,
      labels
    );
    const hasMultiple = activeImages.length > 1;

    activeImageUrl = targetUrl;
    prevBtn.hidden = !hasMultiple;
    nextBtn.hidden = !hasMultiple;
    titleEl.textContent = activeTitle;
    counterEl.textContent = counterText;
    errorEl.hidden = true;
    imageEl.hidden = false;
    imageEl.alt = counterText ? `${activeTitle} (${counterText})` : activeTitle;
    imageEl.src = targetUrl;
  };

  const navigateBy = (delta) => {
    if (!isOpen || activeImages.length <= 1) {
      return;
    }
    const nextIndex = computeWrappedIndex(
      activeIndex,
      delta,
      activeImages.length
    );
    if (nextIndex === INVALID_INDEX) {
      return;
    }
    activeIndex = nextIndex;
    renderSlide();
  };

  const close = () => {
    if (!isOpen) {
      return;
    }
    isOpen = false;
    activeImages = [];
    activeIndex = GALLERY_INDEX_START;
    activeImageUrl = "";
    lightboxEl.hidden = true;
    document.body.classList.remove(CSS_CLASSES.bodyLightboxOpen);
    imageEl.removeAttribute("src");

    if (
      lastFocusedElement instanceof HTMLElement &&
      lastFocusedElement.isConnected
    ) {
      lastFocusedElement.focus();
    }
    lastFocusedElement = null;
  };

  const open = (place, startIndex = GALLERY_INDEX_START) => {
    const gallery = resolvePlaceGallery(place);
    if (gallery.length === 0) {
      return;
    }
    lastFocusedElement = document.activeElement;
    activeImages = gallery;
    activeTitle =
      toCleanString(isPlainObject(place) ? place.title : "") ||
      FALLBACK_LABELS.popupTitle;
    activeIndex =
      typeof startIndex === "number" &&
      Number.isInteger(startIndex) &&
      startIndex >= 0 &&
      startIndex < gallery.length
        ? startIndex
        : GALLERY_INDEX_START;
    isOpen = true;

    lightboxEl.setAttribute(ARIA_ATTRS.label, activeTitle);
    document.body.classList.add(CSS_CLASSES.bodyLightboxOpen);
    lightboxEl.hidden = false;
    renderSlide();
    closeBtn.focus();
  };

  const handleImageError = () => {
    if (!isOpen || activeImages[activeIndex] !== activeImageUrl) {
      return;
    }
    imageEl.hidden = true;
    errorEl.hidden = false;
  };

  const handleBackdropClick = (event) => {
    if (event.target === lightboxEl) {
      close();
    }
  };

  const handleKeydown = (event) => {
    if (!isOpen) {
      return;
    }
    if (event.key === KEY_CODES.escape) {
      event.preventDefault();
      close();
    } else if (event.key === KEY_CODES.arrowLeft && activeImages.length > 1) {
      event.preventDefault();
      navigateBy(-1);
    } else if (event.key === KEY_CODES.arrowRight && activeImages.length > 1) {
      event.preventDefault();
      navigateBy(1);
    }
  };

  imageEl.addEventListener(DOM_EVENTS.error, handleImageError);
  closeBtn.addEventListener(DOM_EVENTS.click, close);
  prevBtn.addEventListener(DOM_EVENTS.click, () => navigateBy(-1));
  nextBtn.addEventListener(DOM_EVENTS.click, () => navigateBy(1));
  lightboxEl.addEventListener(DOM_EVENTS.click, handleBackdropClick);
  document.addEventListener(DOM_EVENTS.keydown, handleKeydown);

  const destroy = () => {
    close();
    imageEl.removeEventListener(DOM_EVENTS.error, handleImageError);
    closeBtn.removeEventListener(DOM_EVENTS.click, close);
    lightboxEl.removeEventListener(DOM_EVENTS.click, handleBackdropClick);
    document.removeEventListener(DOM_EVENTS.keydown, handleKeydown);
  };

  return { open, close, destroy };
}

/**
 * Applies the computed viewport descriptor to a Leaflet map instance.
 * @param {any} mapInstance - Active Leaflet map.
 * @param {ReturnType<typeof computeMapViewport>} viewport - Viewport instruction.
 */
function applyViewport(mapInstance, viewport) {
  if (viewport.mode === VIEWPORT_MODES.bounds) {
    mapInstance.fitBounds(viewport.bounds, {
      padding: viewport.padding,
      maxZoom: viewport.maxZoom,
    });
    return;
  }
  mapInstance.setView(viewport.center, viewport.zoom);
}

/**
 * Bootstraps the interactive Leaflet map, loads places.json safely, binds popups,
 * and wires the shared photo lightbox. Never throws on missing data or Leaflet.
 * @param {{config?: import("../config/settings.js").MapConfig, statusId?: string, canvasId?: string, lightboxId?: string, leafletLib?: any, fetchImpl?: typeof fetch, logger?: any}} [options] - Optional overrides.
 * @returns {Promise<{refreshSize: () => void, openLightbox: (place: object, startIndex?: number) => void, closeLightbox: () => void, destroy: () => void}>} Map controller.
 */
export async function initMap(options = {}) {
  const safeOptions = isPlainObject(options) ? options : {};
  const config = isPlainObject(safeOptions.config)
    ? safeOptions.config
    : MAP_CONFIG;
  const labels = isPlainObject(config.labels)
    ? config.labels
    : MAP_CONFIG.labels;
  const logger = resolveLogger(safeOptions.logger);

  const statusEl = document.getElementById(
    toCleanString(safeOptions.statusId) || DEFAULT_DOM_IDS.status
  );
  const canvasEl = document.getElementById(
    toCleanString(safeOptions.canvasId) || DEFAULT_DOM_IDS.canvas
  );
  const lightboxEl = document.getElementById(
    toCleanString(safeOptions.lightboxId) || DEFAULT_DOM_IDS.lightbox
  );

  if (!canvasEl) {
    logger.error("Missing required map canvas DOM element.");
    setStatusMessage(statusEl, labels.unavailable, true);
    return createNoopController();
  }

  const leafletLib =
    safeOptions.leafletLib !== undefined
      ? safeOptions.leafletLib
      : globalThis.L;

  if (!hasValidLeaflet(leafletLib)) {
    logger.error("Leaflet library (window.L) is unavailable.");
    canvasEl.hidden = true;
    setStatusMessage(statusEl, labels.unavailable, true);
    return createNoopController();
  }

  setStatusMessage(statusEl, labels.loading, false);
  const loadResult = await loadJsonCollection(
    config.placesDataUrl,
    validatePlace,
    {
      fetchImpl: safeOptions.fetchImpl,
      timeoutMs: config.loadingTimeoutMs,
      collectionName: COLLECTION_NAME,
      logger,
    }
  );

  if (!loadResult.ok) {
    canvasEl.hidden = true;
    setStatusMessage(
      statusEl,
      loadResult.error || FALLBACK_LABELS.missingPlaceData,
      true
    );
    return createNoopController();
  }

  if (loadResult.skippedCount > 0) {
    logger.warn(
      `Skipped ${loadResult.skippedCount} invalid place entries while loading ${COLLECTION_NAME}.`
    );
  }

  const places = loadResult.items;
  const lightbox = createLightboxController(lightboxEl, labels);
  canvasEl.hidden = false;

  let mapInstance;
  try {
    mapInstance = leafletLib.map(canvasEl, {
      minZoom: config.minZoom,
      maxZoom: config.maxZoom,
    });
    leafletLib
      .tileLayer(config.tileUrl, {
        attribution: "",
        minZoom: config.minZoom,
        maxZoom: config.maxZoom,
      })
      .addTo(mapInstance);
    appendOsmAttribution(canvasEl, config);

    const viewport = computeMapViewport(places, config);
    applyViewport(mapInstance, viewport);

    for (const place of places) {
      const popupNode = buildPopupContent(place, labels, lightbox.open);
      leafletLib
        .marker([place.lat, place.lng])
        .bindPopup(popupNode, { maxWidth: POPUP_MAX_WIDTH_PX })
        .addTo(mapInstance);
    }
  } catch (error) {
    logger.error("Failed to initialize Leaflet map instance.", error);
    lightbox.destroy();
    if (mapInstance && typeof mapInstance.remove === "function") {
      mapInstance.remove();
    }
    canvasEl.hidden = true;
    setStatusMessage(statusEl, labels.unavailable, true);
    return createNoopController();
  }

  if (places.length === 0) {
    setStatusMessage(statusEl, labels.empty, false);
  } else {
    setStatusMessage(statusEl, "", false);
  }

  logger.info(`Map initialized with ${places.length} place(s).`);

  const refreshSize = () => {
    if (mapInstance && typeof mapInstance.invalidateSize === "function") {
      mapInstance.invalidateSize();
    }
  };

  const destroy = () => {
    lightbox.destroy();
    if (mapInstance && typeof mapInstance.remove === "function") {
      mapInstance.remove();
    }
  };

  return {
    refreshSize,
    openLightbox: lightbox.open,
    closeLightbox: lightbox.close,
    destroy,
  };
}