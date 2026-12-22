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
]);

/** @type {Readonly<AppConfig>} */
export const APP_CONFIG = Object.freeze({
  title: "Für uns zwei",
  subtitle: "Unsere liebsten Orte, Momente und Songs an einem Ort.",
  footerText: "Frohe Weihnachten — nur für dich und mich.",
  defaultTab: "map",
  enableDebugLogging: true,
});

/**
 * @typedef {Object} MapLabels
 * @property {string} loading - Status text shown while places.json loads.
 * @property {string} empty - Message displayed when no places are configured yet.
 * @property {string} unavailable - Message shown if Leaflet failed to load.
 * @property {string} imageError - Fallback message if a photo cannot be loaded.
 * @property {string} openGalleryHint - Hint label shown on clickable preview photos.
 * @property {string} singlePhotoLabel - Label for places with exactly one photo.
 * @property {string} photoCountSuffix - Suffix appended to multi-photo counts.
 * @property {string} photoCountSeparator - Separator between current index and total.
 * @property {string} closeGallery - Accessible label for the lightbox close button.
 * @property {string} previousPhoto - Accessible label for the previous-photo button.
 * @property {string} nextPhoto - Accessible label for the next-photo button.
 */

/**
 * @typedef {Object} MapConfig
 * @property {string} placesDataUrl - Relative URL to the places JSON dataset.
 * @property {string} tileUrl - OpenStreetMap tile URL template.
 * @property {string} attributionText - Visible map attribution label.
 * @property {string} attributionUrl - Attribution link target URL.
 * @property {readonly [number, number]} defaultCenter - Fallback [lat, lng] center.
 * @property {number} defaultZoom - Initial zoom level when no places exist.
 * @property {number} singlePlaceZoom - Zoom level when exactly one place exists.
 * @property {number} maxFitZoom - Maximum auto-zoom applied by fitBounds.
 * @property {number} fitBoundsPaddingPx - Viewport padding in pixels around pins.
 * @property {number} minZoom - Minimum allowed map zoom level.
 * @property {number} maxZoom - Maximum allowed map zoom level.
 * @property {number} loadingTimeoutMs - Fetch timeout for places.json in ms.
 * @property {Readonly<MapLabels>} labels - Localized German UI strings.
 */

/** @type {Readonly<MapConfig>} */
export const MAP_CONFIG = Object.freeze({
  placesDataUrl: "./data/places.json",
  tileUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  attributionText: "© OpenStreetMap-Mitwirkende",
  attributionUrl: "https://www.openstreetmap.org/copyright",
  defaultCenter: Object.freeze([51.1657, 10.4515]),
  defaultZoom: 5,
  singlePlaceZoom: 13,
  maxFitZoom: 14,
  fitBoundsPaddingPx: 40,
  minZoom: 2,
  maxZoom: 18,
  loadingTimeoutMs: 8000,
  labels: Object.freeze({
    loading: "Karte wird geladen...",
    empty:
      "Noch keine Orte eingetragen. Sobald du places.json befüllst, erscheinen hier eure Pins.",
    unavailable:
      "Die Kartenbibliothek konnte nicht geladen werden. Bitte prüfe deine Internetverbindung und lade die Seite neu.",
    imageError: "Foto konnte nicht geladen werden.",
    openGalleryHint: "Klicken für alle Fotos",
    singlePhotoLabel: "1 Foto",
    photoCountSuffix: " Fotos",
    photoCountSeparator: " / ",
    closeGallery: "Galerie schließen",
    previousPhoto: "Vorheriges Foto",
    nextPhoto: "Nächstes Foto",
  }),
});

/**
 * @typedef {Object} GeneratorLabels
 * @property {string} loading - Status text shown while memories.json loads.
 * @property {string} empty - Message displayed when no entries exist yet.
 * @property {string} emptyCategory - Message shown when a selected category is empty.
 * @property {string} loadError - Fallback message when loading fails.
 * @property {string} imageError - Fallback message if an entry photo cannot be loaded.
 * @property {string} filterAll - Filter label for all entries.
 * @property {string} filterMemory - Filter label for memory entries.
 * @property {string} filterDate - Filter label for date-idea entries.
 * @property {string} drawButton - Label of the random draw button.
 * @property {string} memoryBadge - Badge label for memory entries.
 * @property {string} dateBadge - Badge label for date-idea entries.
 */

/**
 * @typedef {Object} GeneratorConfig
 * @property {string} memoriesDataUrl - Relative URL to the memories JSON dataset.
 * @property {number} loadingTimeoutMs - Fetch timeout for memories.json in ms.
 * @property {string} defaultMode - Initial filter mode ("all", "memory", or "date").
 * @property {string} locale - BCP 47 locale tag used to format ISO dates.
 * @property {Readonly<GeneratorLabels>} labels - Localized German UI strings.
 */

/** @type {Readonly<GeneratorConfig>} */
export const GENERATOR_CONFIG = Object.freeze({
  memoriesDataUrl: "./data/memories.json",
  loadingTimeoutMs: 8000,
  defaultMode: "all",
  locale: "de-DE",
  labels: Object.freeze({
    loading: "Momente werden geladen...",
    empty:
      "Noch keine Erinnerungen oder Date-Ideen eingetragen. Sobald du memories.json befüllst, erscheinen sie hier.",
    emptyCategory: "In dieser Kategorie ist noch nichts eingetragen.",
    loadError: "Die Momente konnten gerade nicht geladen werden.",
    imageError: "Foto konnte nicht geladen werden.",
    filterAll: "Alle",
    filterMemory: "Erinnerungen",
    filterDate: "Date-Ideen",
    drawButton: "Noch einen Moment",
    memoryBadge: "Erinnerung",
    dateBadge: "Date-Idee",
  }),
});

/**
 * @typedef {Object} SoundtrackLabels
 * @property {string} heading - Visible heading above the Spotify player.
 * @property {string} description - Short subtitle below the soundtrack heading.
 * @property {string} iframeTitle - Accessible title attribute for the iframe.
 * @property {string} openLinkLabel - Label of the direct Spotify fallback link.
 * @property {string} missingPlaylist - Message shown while playlistUrl is empty.
 * @property {string} invalidPlaylist - Error shown if playlistUrl cannot be parsed.
 * @property {string} playbackHint - Short note about browser login and previews.
 * @property {string} unavailable - Error shown if required DOM elements are missing.
 */

/**
 * @typedef {Object} SoundtrackConfig
 * @property {string} playlistUrl - Spotify playlist URL, embed URL, or URI.
 * @property {number} embedHeightPx - Height of the embedded Spotify player in px.
 * @property {0 | 1 | null} theme - Optional Spotify theme (0 = dark, 1 = light, null = auto).
 * @property {string} allowPermissions - iframe allow attribute permissions.
 * @property {Readonly<SoundtrackLabels>} labels - Localized German UI strings.
 */

/** @type {Readonly<SoundtrackConfig>} */
export const SOUNDTRACK_CONFIG = Object.freeze({
  playlistUrl: "https://open.spotify.com/playlist/2cngFp0xEKvbEl0zP4gr3S?si=1f6b9dafc5a043e4",
  embedHeightPx: 352,
  theme: null,
  allowPermissions:
    "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture",
  labels: Object.freeze({
    heading: "Unser Soundtrack",
    description: "Alle Songs, die mich an uns erinnern.",
    iframeTitle: "Spotify-Playlist: Unser Soundtrack",
    openLinkLabel: "In Spotify öffnen",
    missingPlaylist:
      "Hier erscheint bald unsere Spotify-Playlist. Trage die Playlist-URL in public/config/settings.js unter SOUNDTRACK_CONFIG.playlistUrl ein.",
    invalidPlaylist:
      "Die eingetragene Spotify-Playlist-URL konnte nicht erkannt werden. Bitte prüfe SOUNDTRACK_CONFIG.playlistUrl.",
    playbackHint:
      "Tipp: Ohne Spotify-Anmeldung im Browser werden Titel unter Umständen nur als Hörprobe abgespielt.",
    unavailable: "Der Player konnte gerade nicht angezeigt werden.",
  }),
});