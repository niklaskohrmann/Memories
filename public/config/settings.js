/**
 * Global application configuration.
 * Contains static UI texts, defaults, and tab definitions so logic modules
 * remain free of hardcoded values. Keep this file strictly free of logic.
 */

/**
 * @typedef {Object} TabItem
 * @property {string} id - Unique identifier matching a panel's data-panel attribute.
 * @property {string} label - Visible German label rendered in the navigation bar.
 */

/**
 * @typedef {Object} AppConfig
 * @property {string} title - Main title displayed in the header and browser tab.
 * @property {string} subtitle - Short subtitle displayed below the main title.
 * @property {string} footerText - Short personal note rendered in the footer.
 * @property {string} defaultTab - Tab ID opened when no valid URL hash is present.
 * @property {boolean} enableDebugLogging - Toggles informational console logs.
 */

/** @type {Readonly<TabItem[]>} */
export const TAB_ITEMS = Object.freeze([
  Object.freeze({ id: "map", label: "Karte" }),
  Object.freeze({ id: "generator", label: "Momente" }),
  Object.freeze({ id: "soundtrack", label: "Soundtrack" }),
  Object.freeze({ id: "quiz", label: "Quiz" }),
]);

/** @type {Readonly<AppConfig>} */
export const APP_CONFIG = Object.freeze({
  title: "Für uns zwei",
  subtitle: "Unsere liebsten Orte, Momente und Songs an einem Ort.",
  footerText: "Frohe Weihnachten — nur für dich und mich.",
  defaultTab: "map",
  enableDebugLogging: true,
});