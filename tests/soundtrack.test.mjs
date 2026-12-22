/**
 * Unit tests for public/js/soundtrack.js.
 * Covers Spotify URL/URI parsing, embed and open URL generation, state
 * resolution, lazy iframe mounting, and missing-DOM guards in Node.js.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SOUNDTRACK_STATES,
  buildSpotifyEmbedUrl,
  buildSpotifyOpenUrl,
  extractSpotifyPlaylistId,
  initSoundtrack,
  resolveSoundtrackState,
} from "../public/js/soundtrack.js";

const SAMPLE_PLAYLIST_ID = "37i9dQZF1DXcBWIGoYBM5M";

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

/**
 * Creates a lightweight fake DOM element sufficient for initSoundtrack tests.
 * @param {string} tagName - Element tag name.
 * @returns {object} Minimal mock element.
 */
function createMockElement(tagName) {
  const attributes = new Map();
  const classes = new Set();
  const children = [];

  return {
    tagName,
    textContent: "",
    className: "",
    hidden: true,
    href: "",
    target: "",
    rel: "",
    src: "",
    title: "",
    height: "",
    loading: "",
    children,
    attributes,
    classList: {
      add(name) {
        classes.add(name);
      },
      remove(name) {
        classes.delete(name);
      },
      toggle(name, force) {
        if (force) {
          classes.add(name);
        } else {
          classes.delete(name);
        }
      },
      contains(name) {
        return classes.has(name);
      },
    },
    setAttribute(name, value) {
      attributes.set(name, String(value));
    },
    getAttribute(name) {
      return attributes.get(name) ?? null;
    },
    appendChild(child) {
      children.push(child);
      return child;
    },
    replaceChildren(...nextChildren) {
      children.length = 0;
      children.push(...nextChildren);
    },
  };
}

/**
 * Creates a fake Document hosting the expected soundtrack element IDs.
 * @param {string[]} [presentIds] - Element IDs to instantiate.
 * @returns {{doc: object, elements: Map<string, object>}} Mock document and map.
 */
function createMockDocument(
  presentIds = [
    "soundtrack-heading",
    "soundtrack-description",
    "soundtrack-status",
    "soundtrack-player",
    "soundtrack-hint",
    "soundtrack-actions",
  ]
) {
  const elements = new Map();
  for (const id of presentIds) {
    elements.set(id, createMockElement("div"));
  }
  const doc = {
    getElementById(id) {
      return elements.get(id) ?? null;
    },
    createElement(tagName) {
      return createMockElement(tagName);
    },
  };
  return { doc, elements };
}

describe("extractSpotifyPlaylistId", () => {
  it("accepts standard, localized, embed, trailing-slash, and whitespace URLs", () => {
    assert.equal(
      extractSpotifyPlaylistId(
        `https://open.spotify.com/playlist/${SAMPLE_PLAYLIST_ID}`
      ),
      SAMPLE_PLAYLIST_ID
    );
    assert.equal(
      extractSpotifyPlaylistId(
        `  https://open.spotify.com/playlist/${SAMPLE_PLAYLIST_ID}?si=abc123def  `
      ),
      SAMPLE_PLAYLIST_ID
    );
    assert.equal(
      extractSpotifyPlaylistId(
        `https://open.spotify.com/intl-de/playlist/${SAMPLE_PLAYLIST_ID}/?si=xyz`
      ),
      SAMPLE_PLAYLIST_ID
    );
    assert.equal(
      extractSpotifyPlaylistId(
        `https://open.spotify.com/embed/playlist/${SAMPLE_PLAYLIST_ID}?utm_source=generator`
      ),
      SAMPLE_PLAYLIST_ID
    );
    assert.equal(
      extractSpotifyPlaylistId(
        `https://open.spotify.com/embed/intl-en/playlist/${SAMPLE_PLAYLIST_ID}`
      ),
      SAMPLE_PLAYLIST_ID
    );
  });

  it("accepts spotify:playlist URIs", () => {
    assert.equal(
      extractSpotifyPlaylistId(`spotify:playlist:${SAMPLE_PLAYLIST_ID}`),
      SAMPLE_PLAYLIST_ID
    );
    assert.equal(
      extractSpotifyPlaylistId(`  SPOTIFY:PLAYLIST:${SAMPLE_PLAYLIST_ID} `),
      SAMPLE_PLAYLIST_ID
    );
  });

  it("rejects unsafe schemes, foreign hosts, non-playlist resources, and malformed IDs", () => {
    const invalidInputs = [
      "",
      "   ",
      null,
      42,
      `http://open.spotify.com/playlist/${SAMPLE_PLAYLIST_ID}`,
      `https://open.spotify.com.evil.com/playlist/${SAMPLE_PLAYLIST_ID}`,
      `https://open.spotify.com:8443/playlist/${SAMPLE_PLAYLIST_ID}`,
      `https://user:pass@open.spotify.com/playlist/${SAMPLE_PLAYLIST_ID}`,
      `https://open.spotify.com/track/${SAMPLE_PLAYLIST_ID}`,
      `https://open.spotify.com/album/${SAMPLE_PLAYLIST_ID}`,
      `https://open.spotify.com/playlist/${SAMPLE_PLAYLIST_ID}/extra`,
      "https://open.spotify.com/playlist/short",
      "https://open.spotify.com/playlist/bad_id_with_underscore",
      "javascript:alert(1)",
      "spotify:track:37i9dQZF1DXcBWIGoYBM5M",
    ];
    for (const input of invalidInputs) {
      assert.equal(
        extractSpotifyPlaylistId(input),
        "",
        `Expected invalid input to be rejected: ${String(input)}`
      );
    }
  });
});

describe("buildSpotifyEmbedUrl", () => {
  it("builds embed URL with optional theme 0 or 1 and ignores invalid themes", () => {
    assert.equal(
      buildSpotifyEmbedUrl(SAMPLE_PLAYLIST_ID),
      `https://open.spotify.com/embed/playlist/${SAMPLE_PLAYLIST_ID}?utm_source=generator`
    );
    assert.equal(
      buildSpotifyEmbedUrl(SAMPLE_PLAYLIST_ID, 0),
      `https://open.spotify.com/embed/playlist/${SAMPLE_PLAYLIST_ID}?utm_source=generator&theme=0`
    );
    assert.equal(
      buildSpotifyEmbedUrl(SAMPLE_PLAYLIST_ID, 1),
      `https://open.spotify.com/embed/playlist/${SAMPLE_PLAYLIST_ID}?utm_source=generator&theme=1`
    );
    assert.equal(
      buildSpotifyEmbedUrl(SAMPLE_PLAYLIST_ID, 2),
      `https://open.spotify.com/embed/playlist/${SAMPLE_PLAYLIST_ID}?utm_source=generator`
    );
    assert.equal(
      buildSpotifyEmbedUrl(SAMPLE_PLAYLIST_ID, "0"),
      `https://open.spotify.com/embed/playlist/${SAMPLE_PLAYLIST_ID}?utm_source=generator`
    );
  });

  it("returns empty string for invalid playlist IDs", () => {
    assert.equal(buildSpotifyEmbedUrl("short"), "");
    assert.equal(buildSpotifyEmbedUrl(null), "");
  });
});

describe("buildSpotifyOpenUrl", () => {
  it("builds canonical HTTPS Spotify playlist URL", () => {
    assert.equal(
      buildSpotifyOpenUrl(` ${SAMPLE_PLAYLIST_ID} `),
      `https://open.spotify.com/playlist/${SAMPLE_PLAYLIST_ID}`
    );
  });

  it("returns empty string for invalid playlist IDs", () => {
    assert.equal(buildSpotifyOpenUrl("../evil"), "");
    assert.equal(buildSpotifyOpenUrl(undefined), "");
  });
});

describe("resolveSoundtrackState", () => {
  it("returns missing for blank or non-string inputs", () => {
    assert.equal(resolveSoundtrackState("").status, SOUNDTRACK_STATES.missing);
    assert.equal(
      resolveSoundtrackState("   ").status,
      SOUNDTRACK_STATES.missing
    );
    assert.equal(
      resolveSoundtrackState(null).status,
      SOUNDTRACK_STATES.missing
    );
  });

  it("returns invalid for malformed or non-playlist URLs", () => {
    const state = resolveSoundtrackState("https://example.com/playlist/123456");
    assert.equal(state.status, SOUNDTRACK_STATES.invalid);
    assert.equal(state.playlistId, "");
    assert.equal(state.embedUrl, "");
    assert.equal(state.openUrl, "");
  });

  it("returns ready state with embed and open URLs", () => {
    const state = resolveSoundtrackState(
      `https://open.spotify.com/playlist/${SAMPLE_PLAYLIST_ID}?si=abc`,
      0
    );
    assert.equal(state.status, SOUNDTRACK_STATES.ready);
    assert.equal(state.playlistId, SAMPLE_PLAYLIST_ID);
    assert.equal(
      state.embedUrl,
      `https://open.spotify.com/embed/playlist/${SAMPLE_PLAYLIST_ID}?utm_source=generator&theme=0`
    );
    assert.equal(
      state.openUrl,
      `https://open.spotify.com/playlist/${SAMPLE_PLAYLIST_ID}`
    );
    assert.equal(Object.isFrozen(state), true);
  });
});

describe("initSoundtrack", () => {
  it("fails gracefully without throwing when document is unavailable", () => {
    const logger = createSpyLogger();
    const controller = initSoundtrack({ document: null, logger });
    assert.equal(controller.isMounted(), false);
    assert.equal(controller.mount(), false);
    assert.equal(logger.errors.length, 1);
  });

  it("fails gracefully when the required player element is missing", () => {
    const logger = createSpyLogger();
    const { doc, elements } = createMockDocument(["soundtrack-status"]);
    const controller = initSoundtrack({ document: doc, logger });
    assert.equal(controller.mount(), false);
    assert.equal(elements.get("soundtrack-status").hidden, false);
    assert.equal(
      elements.get("soundtrack-status").classList.contains("is-error"),
      true
    );
    assert.equal(logger.errors.length, 1);
  });

  it("shows setup notice and disables mounting when playlistUrl is empty", () => {
    const logger = createSpyLogger();
    const { doc, elements } = createMockDocument();
    const controller = initSoundtrack({
      document: doc,
      logger,
      config: { playlistUrl: "" },
    });

    assert.equal(controller.getState().status, SOUNDTRACK_STATES.missing);
    assert.equal(controller.mount(), false);
    assert.equal(elements.get("soundtrack-player").hidden, true);
    assert.equal(elements.get("soundtrack-hint").hidden, true);
    assert.equal(elements.get("soundtrack-actions").hidden, true);
    assert.equal(elements.get("soundtrack-status").hidden, false);
    assert.equal(
      elements.get("soundtrack-status").classList.contains("is-error"),
      false
    );
  });

  it("shows error notice and logs warning when playlistUrl is invalid", () => {
    const logger = createSpyLogger();
    const { doc, elements } = createMockDocument();
    const controller = initSoundtrack({
      document: doc,
      logger,
      config: { playlistUrl: "https://example.com/not-spotify" },
    });

    assert.equal(controller.getState().status, SOUNDTRACK_STATES.invalid);
    assert.equal(controller.mount(), false);
    assert.equal(elements.get("soundtrack-player").hidden, true);
    assert.equal(
      elements.get("soundtrack-status").classList.contains("is-error"),
      true
    );
    assert.equal(logger.warns.length, 1);
  });

  it("mounts iframe lazily once, renders safe open link, and cleans up on destroy", () => {
    const logger = createSpyLogger();
    const { doc, elements } = createMockDocument();
    const controller = initSoundtrack({
      document: doc,
      logger,
      config: {
        playlistUrl: `https://open.spotify.com/intl-de/playlist/${SAMPLE_PLAYLIST_ID}?si=test`,
        embedHeightPx: 400,
      },
    });

    const playerEl = elements.get("soundtrack-player");
    const actionsEl = elements.get("soundtrack-actions");
    const hintEl = elements.get("soundtrack-hint");

    assert.equal(controller.getState().status, SOUNDTRACK_STATES.ready);
    assert.equal(controller.isMounted(), false);
    assert.equal(playerEl.children.length, 0);
    assert.equal(hintEl.hidden, false);
    assert.equal(actionsEl.hidden, false);

    const openLink = actionsEl.children[0];
    assert.equal(openLink.tagName, "a");
    assert.equal(
      openLink.href,
      `https://open.spotify.com/playlist/${SAMPLE_PLAYLIST_ID}`
    );
    assert.equal(openLink.target, "_blank");
    assert.equal(openLink.rel, "noopener noreferrer");

    assert.equal(controller.mount(), true);
    assert.equal(controller.isMounted(), true);
    assert.equal(playerEl.hidden, false);
    assert.equal(playerEl.children.length, 1);

    const iframe = playerEl.children[0];
    assert.equal(iframe.tagName, "iframe");
    assert.equal(
      iframe.src,
      `https://open.spotify.com/embed/playlist/${SAMPLE_PLAYLIST_ID}?utm_source=generator`
    );
    assert.equal(iframe.height, "400");
    assert.equal(iframe.loading, "lazy");
    assert.equal(
      iframe.getAttribute("referrerpolicy"),
      "strict-origin-when-cross-origin"
    );

    assert.equal(controller.mount(), false);
    assert.equal(playerEl.children.length, 1);

    controller.destroy();
    assert.equal(controller.isMounted(), false);
    assert.equal(playerEl.hidden, true);
    assert.equal(playerEl.children.length, 0);
  });
});