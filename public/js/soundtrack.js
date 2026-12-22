/**
 * Spotify playlist embed module for the "Soundtrack" panel.
 * Pure helper functions are exported so URL validation, embed URL generation,
 * and state resolution remain unit-testable in Node.js without a DOM runtime.
 */

import { APP_CONFIG, SOUNDTRACK_CONFIG } from "../config/settings.js";

const LOG_PREFIX = "[Soundtrack]";
const SPOTIFY_HOST = "open.spotify.com";
const SPOTIFY_PROTOCOL = "https:";
const SPOTIFY_EMBED_BASE = "https://open.spotify.com/embed/playlist/";
const SPOTIFY_OPEN_BASE = "https://open.spotify.com/playlist/";
const SPOTIFY_URI_PREFIX = "spotify:playlist:";
const SPOTIFY_UTM_SOURCE = "generator";
const PLAYLIST_SEGMENT = "playlist";
const EMBED_SEGMENT = "embed";
const INTL_SEGMENT_PATTERN = /^intl-[a-z]{2}(?:-[a-z]{2})?$/i;
const PLAYLIST_ID_PATTERN = /^[A-Za-z0-9]{10,40}$/;
const VALID_THEMES = Object.freeze(new Set([0, 1]));
const DEFAULT_EMBED_HEIGHT_PX = 352;
const MIN_EMBED_HEIGHT_PX = 152;
const MAX_EMBED_HEIGHT_PX = 1000;
const LAZY_LOADING_VALUE = "lazy";
const REFERRER_POLICY_VALUE = "strict-origin-when-cross-origin";
const LINK_TARGET_BLANK = "_blank";
const LINK_REL_SAFE = "noopener noreferrer";
const FALLBACK_IFRAME_TITLE = "Spotify-Playlist";
const EMPTY_STRING = "";

export const SOUNDTRACK_STATES = Object.freeze({
  missing: "missing",
  invalid: "invalid",
  ready: "ready",
});

const DEFAULT_DOM_IDS = Object.freeze({
  heading: "soundtrack-heading",
  description: "soundtrack-description",
  status: "soundtrack-status",
  player: "soundtrack-player",
  hint: "soundtrack-hint",
  actions: "soundtrack-actions",
});

const CSS_CLASSES = Object.freeze({
  isError: "is-error",
  iframe: "soundtrack-iframe",
  openLink: "soundtrack-open-link",
});

const ELEMENT_TAGS = Object.freeze({
  iframe: "iframe",
  anchor: "a",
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
  return typeof value === "string" ? value.trim() : EMPTY_STRING;
}

/**
 * Validates and clamps the configured iframe height to a safe pixel range.
 * @param {unknown} value - Candidate pixel height.
 * @returns {number} Safe iframe height in pixels.
 */
function resolveEmbedHeight(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_EMBED_HEIGHT_PX;
  }
  return Math.min(
    MAX_EMBED_HEIGHT_PX,
    Math.max(MIN_EMBED_HEIGHT_PX, Math.round(value))
  );
}

/**
 * Merges an optional config override with SOUNDTRACK_CONFIG safely.
 * @param {unknown} candidateConfig - Optional config override.
 * @returns {import("../config/settings.js").SoundtrackConfig} Normalized config.
 */
function resolveConfig(candidateConfig) {
  if (!isPlainObject(candidateConfig)) {
    return SOUNDTRACK_CONFIG;
  }
  const mergedLabels = isPlainObject(candidateConfig.labels)
    ? { ...SOUNDTRACK_CONFIG.labels, ...candidateConfig.labels }
    : SOUNDTRACK_CONFIG.labels;

  const rawTheme = candidateConfig.theme;
  const theme = VALID_THEMES.has(rawTheme) ? rawTheme : SOUNDTRACK_CONFIG.theme;

  return {
    playlistUrl:
      typeof candidateConfig.playlistUrl === "string"
        ? candidateConfig.playlistUrl
        : SOUNDTRACK_CONFIG.playlistUrl,
    embedHeightPx: resolveEmbedHeight(candidateConfig.embedHeightPx),
    theme,
    allowPermissions:
      toCleanString(candidateConfig.allowPermissions) ||
      SOUNDTRACK_CONFIG.allowPermissions,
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
 * @param {string} [status=SOUNDTRACK_STATES.missing] - State label.
 * @returns {{mount: () => boolean, isMounted: () => boolean, getState: () => object, destroy: () => void}} Empty controller.
 */
function createNoopController(status = SOUNDTRACK_STATES.missing) {
  const state = Object.freeze({
    status,
    playlistId: EMPTY_STRING,
    embedUrl: EMPTY_STRING,
    openUrl: EMPTY_STRING,
  });
  return {
    mount() {
      return false;
    },
    isMounted() {
      return false;
    },
    getState() {
      return state;
    },
    destroy() {},
  };
}

/**
 * Extracts a validated Spotify playlist ID from a Spotify URL or URI.
 * Accepts standard, localized (intl-*), embed, and spotify:playlist: inputs.
 * Rejects non-HTTPS URLs, foreign hosts, non-playlist resources, and invalid IDs.
 * @param {unknown} rawUrl - Candidate Spotify playlist URL or URI.
 * @returns {string} Valid playlist ID or empty string when invalid.
 */
export function extractSpotifyPlaylistId(rawUrl) {
  const trimmed = toCleanString(rawUrl);
  if (!trimmed) {
    return EMPTY_STRING;
  }

  if (trimmed.toLowerCase().startsWith(SPOTIFY_URI_PREFIX)) {
    const uriId = trimmed.slice(SPOTIFY_URI_PREFIX.length).trim();
    return PLAYLIST_ID_PATTERN.test(uriId) ? uriId : EMPTY_STRING;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    return EMPTY_STRING;
  }

  if (
    parsedUrl.protocol !== SPOTIFY_PROTOCOL ||
    parsedUrl.hostname.toLowerCase() !== SPOTIFY_HOST ||
    parsedUrl.port !== EMPTY_STRING ||
    parsedUrl.username !== EMPTY_STRING ||
    parsedUrl.password !== EMPTY_STRING
  ) {
    return EMPTY_STRING;
  }

  const segments = parsedUrl.pathname
    .split("/")
    .filter((segment) => segment.length > 0);

  let offset = 0;
  if (segments[offset]?.toLowerCase() === EMBED_SEGMENT) {
    offset += 1;
  }
  if (segments[offset] && INTL_SEGMENT_PATTERN.test(segments[offset])) {
    offset += 1;
  }

  const remaining = segments.slice(offset);
  if (
    remaining.length !== 2 ||
    remaining[0].toLowerCase() !== PLAYLIST_SEGMENT
  ) {
    return EMPTY_STRING;
  }

  const playlistId = remaining[1];
  return PLAYLIST_ID_PATTERN.test(playlistId) ? playlistId : EMPTY_STRING;
}

/**
 * Builds the official Spotify iframe embed URL for a validated playlist ID.
 * @param {unknown} playlistId - Validated Spotify playlist ID.
 * @param {unknown} [theme=null] - Optional Spotify embed theme (0 or 1).
 * @returns {string} Embed URL or empty string when playlistId is invalid.
 */
export function buildSpotifyEmbedUrl(playlistId, theme = null) {
  const cleanId = toCleanString(playlistId);
  if (!PLAYLIST_ID_PATTERN.test(cleanId)) {
    return EMPTY_STRING;
  }

  const url = new URL(`${SPOTIFY_EMBED_BASE}${encodeURIComponent(cleanId)}`);
  url.searchParams.set("utm_source", SPOTIFY_UTM_SOURCE);
  if (VALID_THEMES.has(theme)) {
    url.searchParams.set("theme", String(theme));
  }
  return url.toString();
}

/**
 * Builds the direct Spotify playlist link for a validated playlist ID.
 * @param {unknown} playlistId - Validated Spotify playlist ID.
 * @returns {string} HTTPS Spotify URL or empty string when playlistId is invalid.
 */
export function buildSpotifyOpenUrl(playlistId) {
  const cleanId = toCleanString(playlistId);
  if (!PLAYLIST_ID_PATTERN.test(cleanId)) {
    return EMPTY_STRING;
  }
  return `${SPOTIFY_OPEN_BASE}${encodeURIComponent(cleanId)}`;
}

/**
 * Resolves the soundtrack state from a configured playlist URL or URI.
 * @param {unknown} rawUrl - Configured Spotify playlist URL or URI.
 * @param {unknown} [theme=null] - Optional Spotify embed theme (0 or 1).
 * @returns {{status: string, playlistId: string, embedUrl: string, openUrl: string}} Resolved state.
 */
export function resolveSoundtrackState(rawUrl, theme = null) {
  const trimmed = toCleanString(rawUrl);
  if (!trimmed) {
    return Object.freeze({
      status: SOUNDTRACK_STATES.missing,
      playlistId: EMPTY_STRING,
      embedUrl: EMPTY_STRING,
      openUrl: EMPTY_STRING,
    });
  }

  const playlistId = extractSpotifyPlaylistId(trimmed);
  if (!playlistId) {
    return Object.freeze({
      status: SOUNDTRACK_STATES.invalid,
      playlistId: EMPTY_STRING,
      embedUrl: EMPTY_STRING,
      openUrl: EMPTY_STRING,
    });
  }

  return Object.freeze({
    status: SOUNDTRACK_STATES.ready,
    playlistId,
    embedUrl: buildSpotifyEmbedUrl(playlistId, theme),
    openUrl: buildSpotifyOpenUrl(playlistId),
  });
}

/**
 * Updates a status banner safely via textContent.
 * @param {HTMLElement | null} statusEl - Target status element.
 * @param {string} message - Plain text message (empty hides the banner).
 * @param {boolean} [isError=false] - Whether to apply error styling.
 */
function setStatusMessage(statusEl, message, isError = false) {
  if (!statusEl) {
    return;
  }
  const cleanMessage = toCleanString(message);
  if (!cleanMessage) {
    statusEl.textContent = EMPTY_STRING;
    statusEl.classList.remove(CSS_CLASSES.isError);
    statusEl.hidden = true;
    return;
  }
  statusEl.textContent = cleanMessage;
  statusEl.classList.toggle(CSS_CLASSES.isError, isError);
  statusEl.hidden = false;
}

/**
 * Renders the external "In Spotify öffnen" link strictly via DOM APIs.
 * @param {Document} doc - Active document instance.
 * @param {HTMLElement | null} actionsEl - Action container element.
 * @param {string} openUrl - Validated Spotify playlist URL.
 * @param {string} label - Visible German button text.
 */
function renderOpenLink(doc, actionsEl, openUrl, label) {
  if (!actionsEl) {
    return;
  }
  actionsEl.replaceChildren();
  const cleanUrl = toCleanString(openUrl);
  const cleanLabel = toCleanString(label);
  if (!cleanUrl || !cleanLabel) {
    actionsEl.hidden = true;
    return;
  }

  const anchor = doc.createElement(ELEMENT_TAGS.anchor);
  anchor.className = CSS_CLASSES.openLink;
  anchor.href = cleanUrl;
  anchor.target = LINK_TARGET_BLANK;
  anchor.rel = LINK_REL_SAFE;
  anchor.textContent = cleanLabel;

  actionsEl.appendChild(anchor);
  actionsEl.hidden = false;
}

/**
 * Initializes the Spotify soundtrack controller without creating the iframe yet.
 * Calling mount() when the tab becomes visible avoids unnecessary third-party
 * requests while the user is browsing other tabs.
 * @param {{config?: Partial<import("../config/settings.js").SoundtrackConfig>, headingId?: string, descriptionId?: string, statusId?: string, playerId?: string, hintId?: string, actionsId?: string, document?: Document, logger?: object}} [options] - Optional overrides.
 * @returns {{mount: () => boolean, isMounted: () => boolean, getState: () => object, destroy: () => void}} Soundtrack controller.
 */
export function initSoundtrack(options = {}) {
  const safeOptions = isPlainObject(options) ? options : {};
  const config = resolveConfig(safeOptions.config);
  const labels = config.labels;
  const logger = resolveLogger(safeOptions.logger);
  const doc = safeOptions.document ?? globalThis.document;

  if (!doc || typeof doc.getElementById !== "function") {
    logger.error("Document API is unavailable for soundtrack initialization.");
    return createNoopController();
  }

  const headingEl = doc.getElementById(
    toCleanString(safeOptions.headingId) || DEFAULT_DOM_IDS.heading
  );
  const descriptionEl = doc.getElementById(
    toCleanString(safeOptions.descriptionId) || DEFAULT_DOM_IDS.description
  );
  const statusEl = doc.getElementById(
    toCleanString(safeOptions.statusId) || DEFAULT_DOM_IDS.status
  );
  const playerEl = doc.getElementById(
    toCleanString(safeOptions.playerId) || DEFAULT_DOM_IDS.player
  );
  const hintEl = doc.getElementById(
    toCleanString(safeOptions.hintId) || DEFAULT_DOM_IDS.hint
  );
  const actionsEl = doc.getElementById(
    toCleanString(safeOptions.actionsId) || DEFAULT_DOM_IDS.actions
  );

  if (headingEl) {
    headingEl.textContent = toCleanString(labels.heading);
  }
  if (descriptionEl) {
    descriptionEl.textContent = toCleanString(labels.description);
  }

  if (!playerEl) {
    logger.error("Missing required soundtrack player DOM element.");
    setStatusMessage(statusEl, labels.unavailable, true);
    return createNoopController();
  }

  const state = resolveSoundtrackState(config.playlistUrl, config.theme);
  let mounted = false;
  let destroyed = false;

  if (state.status === SOUNDTRACK_STATES.missing) {
    playerEl.replaceChildren();
    playerEl.hidden = true;
    if (hintEl) {
      hintEl.textContent = EMPTY_STRING;
      hintEl.hidden = true;
    }
    if (actionsEl) {
      actionsEl.replaceChildren();
      actionsEl.hidden = true;
    }
    setStatusMessage(statusEl, labels.missingPlaylist, false);
    logger.info("Soundtrack initialized without a configured playlist URL.");
  } else if (state.status === SOUNDTRACK_STATES.invalid) {
    playerEl.replaceChildren();
    playerEl.hidden = true;
    if (hintEl) {
      hintEl.textContent = EMPTY_STRING;
      hintEl.hidden = true;
    }
    if (actionsEl) {
      actionsEl.replaceChildren();
      actionsEl.hidden = true;
    }
    setStatusMessage(statusEl, labels.invalidPlaylist, true);
    logger.warn("Configured soundtrack playlist URL is invalid.");
  } else {
    setStatusMessage(statusEl, EMPTY_STRING, false);
    if (hintEl) {
      hintEl.textContent = toCleanString(labels.playbackHint);
      hintEl.hidden = false;
    }
    renderOpenLink(doc, actionsEl, state.openUrl, labels.openLinkLabel);
    logger.info(`Soundtrack ready for playlist "${state.playlistId}".`);
  }

  const mount = () => {
    if (destroyed || mounted || state.status !== SOUNDTRACK_STATES.ready) {
      return false;
    }

    const iframe = doc.createElement(ELEMENT_TAGS.iframe);
    iframe.className = CSS_CLASSES.iframe;
    iframe.src = state.embedUrl;
    iframe.title = toCleanString(labels.iframeTitle) || FALLBACK_IFRAME_TITLE;
    iframe.height = String(config.embedHeightPx);
    iframe.loading = LAZY_LOADING_VALUE;
    iframe.setAttribute("allow", config.allowPermissions);
    iframe.setAttribute("referrerpolicy", REFERRER_POLICY_VALUE);
    iframe.setAttribute("allowfullscreen", EMPTY_STRING);

    playerEl.replaceChildren(iframe);
    playerEl.hidden = false;
    mounted = true;
    logger.info("Spotify playlist embed mounted.");
    return true;
  };

  const destroy = () => {
    if (destroyed) {
      return;
    }
    destroyed = true;
    mounted = false;
    playerEl.replaceChildren();
    playerEl.hidden = true;
  };

  return {
    mount,
    isMounted: () => mounted,
    getState: () => state,
    destroy,
  };
}