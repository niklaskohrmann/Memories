/**
 * Application entry point: applies global configuration, validates DOM structure,
 * builds accessible tab navigation, syncs active tabs with the URL hash, and
 * boots feature modules (map, random memory generator, and Spotify soundtrack).
 * Pure helper functions are exported so core logic is unit-testable in Node.js.
 */

import { APP_CONFIG, TAB_ITEMS } from "../config/settings.js";
import { initGenerator } from "./generator.js";
import { initMap } from "./map.js";
import { initSoundtrack } from "./soundtrack.js";

const LOG_PREFIX = "[App]";
const TAB_BUTTON_ID_PREFIX = "tab-";
const HASH_PREFIX = "#";
const MAP_TAB_ID = "map";
const GENERATOR_TAB_ID = "generator";
const SOUNDTRACK_TAB_ID = "soundtrack";
const READY_STATE_LOADING = "loading";
const VALID_TAB_ID_PATTERN = /^[a-z0-9-]+$/i;
const INVALID_INDEX = -1;

const DOM_IDS = Object.freeze({
  title: "app-title",
  subtitle: "app-subtitle",
  footer: "app-footer",
  tabNav: "tab-nav",
  errorBanner: "error-banner",
});

const SELECTORS = Object.freeze({
  panelAttribute: "data-panel",
});

const CSS_CLASSES = Object.freeze({
  tabButton: "tab-btn",
});

const ARIA_CONFIG = Object.freeze({
  roleAttr: "role",
  tabRole: "tab",
  selectedAttr: "aria-selected",
  controlsAttr: "aria-controls",
  buttonType: "button",
  boolFalse: "false",
});

const KEY_CODES = Object.freeze({
  arrowLeft: "ArrowLeft",
  arrowRight: "ArrowRight",
  home: "Home",
  end: "End",
});

const DOM_EVENTS = Object.freeze({
  click: "click",
  keydown: "keydown",
  hashchange: "hashchange",
  domContentLoaded: "DOMContentLoaded",
});

const TEXT_FALLBACKS = Object.freeze({
  title: "Für uns zwei",
  subtitle: "",
  footerText: "",
  errorBanner: "Etwas ist beim Laden schiefgelaufen. Bitte lade die Seite neu.",
});

/**
 * Writes an informational log message when debug logging is enabled.
 * @param {string} message - Human-readable message.
 * @param {unknown} [context] - Optional extra metadata for inspection.
 */
function logInfo(message, context) {
  if (!APP_CONFIG?.enableDebugLogging) {
    return;
  }
  if (context !== undefined) {
    console.info(`${LOG_PREFIX} ${message}`, context);
    return;
  }
  console.info(`${LOG_PREFIX} ${message}`);
}

/**
 * Writes an error log entry unconditionally.
 * @param {string} message - Error summary.
 * @param {unknown} [error] - Caught error or offending value.
 */
function logError(message, error) {
  if (error !== undefined) {
    console.error(`${LOG_PREFIX} ${message}`, error);
    return;
  }
  console.error(`${LOG_PREFIX} ${message}`);
}

/**
 * Returns a trimmed string when non-empty, otherwise the supplied fallback.
 * @param {unknown} value - Candidate value from configuration or DOM.
 * @param {string} fallback - Fallback string.
 * @returns {string} Validated display text.
 */
export function normalizeText(value, fallback) {
  if (typeof value !== "string") {
    return fallback;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

/**
 * Extracts, decodes, and trims the tab ID from a URL hash string safely.
 * @param {unknown} rawHash - Value from window.location.hash.
 * @returns {string} Decoded tab ID or empty string when absent or malformed.
 */
export function parseHashTabId(rawHash) {
  if (typeof rawHash !== "string" || !rawHash.startsWith(HASH_PREFIX)) {
    return "";
  }
  const candidate = rawHash.slice(HASH_PREFIX.length).trim();
  if (candidate.length === 0) {
    return "";
  }
  try {
    return decodeURIComponent(candidate).trim();
  } catch (error) {
    logError("Ignoring malformed URL hash.", error);
    return "";
  }
}

/**
 * Validates a single tab definition from configuration.
 * @param {unknown} item - Candidate tab item.
 * @returns {{id: string, label: string} | null} Normalized entry or null when invalid.
 */
export function validateTabEntry(item) {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    return null;
  }
  const id = typeof item.id === "string" ? item.id.trim() : "";
  const label = typeof item.label === "string" ? item.label.trim() : "";

  if (!VALID_TAB_ID_PATTERN.test(id) || label.length === 0) {
    return null;
  }
  return { id, label };
}

/**
 * Resolves which tab ID should be active given the current URL hash and default.
 * Priority: valid URL hash, then valid defaultTabId, then first available tab.
 * @param {unknown} rawHash - Raw window.location.hash value.
 * @param {Array<{id: string}>} tabs - Available verified tabs.
 * @param {unknown} defaultTabId - Preferred fallback tab ID.
 * @returns {string} Valid tab ID, or empty string when no tabs are available.
 */
export function resolveTabId(rawHash, tabs, defaultTabId) {
  if (!Array.isArray(tabs) || tabs.length === 0) {
    return "";
  }
  const availableIds = new Set(tabs.map((tab) => tab.id));
  const hashId = parseHashTabId(rawHash);

  if (hashId && availableIds.has(hashId)) {
    return hashId;
  }
  if (typeof defaultTabId === "string" && availableIds.has(defaultTabId)) {
    return defaultTabId;
  }
  return tabs[0].id;
}

/**
 * Computes the next tab index for keyboard navigation keys.
 * Returns -1 when the key is unrelated or arguments are out of range.
 * @param {unknown} key - KeyboardEvent.key value.
 * @param {number} currentIndex - Currently focused tab index.
 * @param {number} tabCount - Total number of tabs.
 * @returns {number} Target tab index, or -1 if navigation should not change.
 */
export function computeNextTabIndex(key, currentIndex, tabCount) {
  if (
    typeof key !== "string" ||
    !Number.isInteger(currentIndex) ||
    !Number.isInteger(tabCount) ||
    tabCount <= 0 ||
    currentIndex < 0 ||
    currentIndex >= tabCount
  ) {
    return INVALID_INDEX;
  }

  if (key === KEY_CODES.arrowRight) {
    return (currentIndex + 1) % tabCount;
  }
  if (key === KEY_CODES.arrowLeft) {
    return (currentIndex - 1 + tabCount) % tabCount;
  }
  if (key === KEY_CODES.home) {
    return 0;
  }
  if (key === KEY_CODES.end) {
    return tabCount - 1;
  }
  return INVALID_INDEX;
}

/**
 * Displays a visible, user-friendly error message without throwing.
 * @param {string} message - Plain text error message.
 */
function showErrorBanner(message) {
  const banner = document.getElementById(DOM_IDS.errorBanner);
  if (!banner) {
    return;
  }
  banner.textContent = normalizeText(message, TEXT_FALLBACKS.errorBanner);
  banner.hidden = false;
}

/**
 * Retrieves a required DOM element or throws a descriptive error.
 * @param {string} elementId - Target element ID.
 * @returns {HTMLElement} Found DOM element.
 */
function getRequiredElement(elementId) {
  const element = document.getElementById(elementId);
  if (!element) {
    throw new Error(`Missing required DOM element with id "${elementId}".`);
  }
  return element;
}

/**
 * Triggers a Leaflet viewport size recalculation after the map panel is visible.
 * @param {{refreshSize?: Function} | null} mapController - Active map controller.
 */
function scheduleMapRefresh(mapController) {
  if (!mapController || typeof mapController.refreshSize !== "function") {
    return;
  }
  if (typeof window.requestAnimationFrame === "function") {
    window.requestAnimationFrame(() => mapController.refreshSize());
    return;
  }
  mapController.refreshSize();
}

/**
 * Populates document title, header, and footer strictly via textContent.
 * @param {import("../config/settings.js").AppConfig} config - Global app config.
 */
function applyAppText(config) {
  const safeConfig = config && typeof config === "object" ? config : {};
  const title = normalizeText(safeConfig.title, TEXT_FALLBACKS.title);
  const subtitle = normalizeText(safeConfig.subtitle, TEXT_FALLBACKS.subtitle);
  const footerText = normalizeText(safeConfig.footerText, TEXT_FALLBACKS.footerText);

  document.title = title;
  getRequiredElement(DOM_IDS.title).textContent = title;
  getRequiredElement(DOM_IDS.subtitle).textContent = subtitle;
  getRequiredElement(DOM_IDS.footer).textContent = footerText;
}

/**
 * Validates configured tabs and pairs each with its matching panel element.
 * Invalid entries, duplicates, and tabs without panels are skipped and logged.
 * @param {readonly import("../config/settings.js").TabItem[]} tabItems - Configured tabs.
 * @returns {Array<{id: string, label: string, panel: HTMLElement}>} Verified tab records.
 */
function collectAvailableTabs(tabItems) {
  if (!Array.isArray(tabItems)) {
    logError("TAB_ITEMS configuration must be an array.", tabItems);
    return [];
  }

  /** @type {Set<string>} */
  const seenIds = new Set();
  /** @type {Array<{id: string, label: string, panel: HTMLElement}>} */
  const verifiedTabs = [];

  for (const item of tabItems) {
    const entry = validateTabEntry(item);
    if (!entry) {
      logError("Skipping invalid tab configuration entry.", item);
      continue;
    }

    if (seenIds.has(entry.id)) {
      logError(`Skipping duplicate tab id "${entry.id}".`);
      continue;
    }

    const selector = `[${SELECTORS.panelAttribute}="${entry.id}"]`;
    const panel = document.querySelector(selector);
    if (!(panel instanceof HTMLElement)) {
      logError(
        `Skipping tab "${entry.id}" because no matching panel element exists.`
      );
      continue;
    }

    seenIds.add(entry.id);
    verifiedTabs.push({ id: entry.id, label: entry.label, panel });
  }

  return verifiedTabs;
}

/**
 * Handles keyboard navigation across tabs following the roving tabindex pattern.
 * @param {KeyboardEvent} event - Keydown event on a tab button.
 * @param {number} currentIndex - Index of the focused tab.
 * @param {Array<{id: string}>} tabs - Available tabs.
 * @param {Map<string, HTMLButtonElement>} buttonsById - Lookup map of tab buttons.
 * @param {(tabId: string, updateHash: boolean) => void} activateTab - Activation callback.
 */
function handleTabKeydown(event, currentIndex, tabs, buttonsById, activateTab) {
  const targetIndex = computeNextTabIndex(event.key, currentIndex, tabs.length);
  if (targetIndex === INVALID_INDEX) {
    return;
  }

  event.preventDefault();
  const nextTab = tabs[targetIndex];
  activateTab(nextTab.id, true);
  buttonsById.get(nextTab.id)?.focus();
}

/**
 * Renders tab buttons inside the navigation container and binds events.
 * @param {HTMLElement} navElement - Container with role="tablist".
 * @param {Array<{id: string, label: string, panel: HTMLElement}>} tabs - Verified tabs.
 * @param {(tabId: string, updateHash: boolean) => void} activateTab - Activation callback.
 * @returns {Map<string, HTMLButtonElement>} Map from tab ID to button element.
 */
function buildTabButtons(navElement, tabs, activateTab) {
  /** @type {Map<string, HTMLButtonElement>} */
  const buttonsById = new Map();
  navElement.replaceChildren();

  tabs.forEach((tab, index) => {
    const button = document.createElement(ARIA_CONFIG.buttonType);
    button.type = ARIA_CONFIG.buttonType;
    button.id = `${TAB_BUTTON_ID_PREFIX}${tab.id}`;
    button.className = CSS_CLASSES.tabButton;
    button.setAttribute(ARIA_CONFIG.roleAttr, ARIA_CONFIG.tabRole);
    button.setAttribute(ARIA_CONFIG.selectedAttr, ARIA_CONFIG.boolFalse);
    if (tab.panel.id) {
      button.setAttribute(ARIA_CONFIG.controlsAttr, tab.panel.id);
    }
    button.tabIndex = INVALID_INDEX;
    button.textContent = tab.label;

    button.addEventListener(DOM_EVENTS.click, () => {
      activateTab(tab.id, true);
    });
    button.addEventListener(DOM_EVENTS.keydown, (event) => {
      handleTabKeydown(event, index, tabs, buttonsById, activateTab);
    });

    buttonsById.set(tab.id, button);
    navElement.appendChild(button);
  });

  return buttonsById;
}

/**
 * Bootstraps the application safely, activates the initial tab, and loads features.
 */
function initApp() {
  try {
    applyAppText(APP_CONFIG);

    const tabs = collectAvailableTabs(TAB_ITEMS);
    if (tabs.length === 0) {
      throw new Error("No valid tabs could be initialized.");
    }

    const navElement = getRequiredElement(DOM_IDS.tabNav);
    /** @type {Map<string, HTMLButtonElement>} */
    let buttonsById = new Map();
    /** @type {{refreshSize?: Function} | null} */
    let mapController = null;
    /** @type {{mount?: Function} | null} */
    let soundtrackController = null;
    let activeTabId = "";

    /**
     * Switches the visible tab panel, updates ARIA state, and optionally updates the hash.
     * @param {string} tabId - Validated tab ID to display.
     * @param {boolean} updateHash - Whether to sync the change to window.location.hash.
     */
    const activateTab = (tabId, updateHash) => {
      for (const tab of tabs) {
        const isActive = tab.id === tabId;
        tab.panel.hidden = !isActive;

        const button = buttonsById.get(tab.id);
        if (button) {
          button.setAttribute(ARIA_CONFIG.selectedAttr, String(isActive));
          button.tabIndex = isActive ? 0 : INVALID_INDEX;
        }
      }

      activeTabId = tabId;

      const targetHash = `${HASH_PREFIX}${tabId}`;
      if (updateHash && window.location.hash !== targetHash) {
        window.location.hash = tabId;
      }
      if (tabId === MAP_TAB_ID) {
        scheduleMapRefresh(mapController);
      }
      if (tabId === SOUNDTRACK_TAB_ID) {
        soundtrackController?.mount();
      }
      logInfo(`Switched to tab "${tabId}".`);
    };

    buttonsById = buildTabButtons(navElement, tabs, activateTab);

    if (tabs.some((tab) => tab.id === SOUNDTRACK_TAB_ID)) {
      soundtrackController = initSoundtrack();
    }

    const initialTabId = resolveTabId(
      window.location.hash,
      tabs,
      APP_CONFIG.defaultTab
    );
    activateTab(initialTabId, false);

    window.addEventListener(DOM_EVENTS.hashchange, () => {
      const nextTabId = resolveTabId(
        window.location.hash,
        tabs,
        APP_CONFIG.defaultTab
      );
      if (nextTabId !== activeTabId) {
        activateTab(nextTabId, false);
      }
    });

    if (tabs.some((tab) => tab.id === MAP_TAB_ID)) {
      initMap()
        .then((controller) => {
          mapController = controller;
          if (activeTabId === MAP_TAB_ID) {
            scheduleMapRefresh(mapController);
          }
        })
        .catch((error) => {
          logError("Map initialization failed unexpectedly.", error);
        });
    }

    if (tabs.some((tab) => tab.id === GENERATOR_TAB_ID)) {
      initGenerator().catch((error) => {
        logError("Generator initialization failed unexpectedly.", error);
      });
    }

    logInfo("Application initialized.", {
      tabs: tabs.map((tab) => tab.id),
      initialTabId,
    });
  } catch (error) {
    logError("Application initialization failed.", error);
    showErrorBanner(TEXT_FALLBACKS.errorBanner);
  }
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  if (document.readyState === READY_STATE_LOADING) {
    document.addEventListener(DOM_EVENTS.domContentLoaded, initApp);
  } else {
    initApp();
  }
}