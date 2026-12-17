/**
 * NYX Game Creation Studio — broad, adaptable production architecture.
 *
 * This module defines the studio's project language, creative domains,
 * production requirements, player documentation and publishing handoff.
 * It does not pretend that a browser prototype is a native 3D/console build:
 * unsupported targets are explicitly identified for a compatible engine adapter.
 */

export const GAME_GENRES = Object.freeze([
  "action", "adventure", "open-world", "role-playing", "shooter", "tactical-combat",
  "survival", "horror", "stealth", "battle-arena", "racing", "sports", "simulation",
  "strategy", "city-builder", "sandbox", "platformer", "puzzle", "rhythm", "music",
  "interactive-drama", "episodic-series", "visual-novel", "educational", "party",
  "multiplayer-social", "cooperative", "mystery", "detective", "life-simulation",
  "farming", "management", "flight", "space", "fighting", "tower-defense"
]);

export const SUPPORTED_BROWSER_2D_MODES = Object.freeze(["collect", "runner", "topdown", "platformer", "shooter", "survival"]);
export const GAME_GENRE_TO_BROWSER_MODE = Object.freeze({
  "casual": "collect",
  "runner": "runner",
  "platformer": "platformer",
  "shooter": "shooter",
  "survival": "survival",
  "horror": "survival",
  "adventure": "topdown",
  "mystery": "topdown",
  "detective": "topdown"
});

export const GAME_EXPERIENCE_TYPES = Object.freeze([
  "traditional-game", "cinematic-interactive-world", "fictional-universe-adaptation",
  "interactive-movie", "interactive-series", "song-driven-experience",
  "persistent-online-world", "simulation-experience", "sandbox-creation",
  "experimental-interactive-experience"
]);

export const GAME_CREATIVE_DOMAINS = Object.freeze([
  "worlds-and-levels", "characters-and-creatures", "fictional-weapons-and-equipment",
  "vehicles-and-transport", "props-and-interactables", "architecture-and-interiors",
  "story-and-lore", "missions-and-quests", "dialogue-and-branching-choice",
  "combat-and-abilities", "movement-and-traversal", "physics-and-destruction",
  "npc-ai-and-behaviour", "ecosystems-and-world-simulation", "animation-and-rigging",
  "3d-models-and-materials", "2d-art-and-ui", "lighting-and-visual-effects",
  "music-and-sound", "multiplayer-and-networking", "progression-and-economy",
  "accessibility-and-localization", "save-systems-and-player-profiles",
  "testing-and-optimization", "storefront-and-marketing"
]);

export const GAME_PLATFORM_CATALOG = Object.freeze({
  browser: { label: "Web browser", channel: "web", build: "html5", currentStarter: true },
  android: { label: "Android", channel: "mobile", build: "android-package", currentStarter: false },
  ios: { label: "iPhone and iPad", channel: "mobile", build: "ios-package", currentStarter: false },
  windows: { label: "Windows PC", channel: "desktop", build: "desktop-package", currentStarter: false },
  macos: { label: "macOS", channel: "desktop", build: "desktop-package", currentStarter: false },
  linux: { label: "Linux PC", channel: "desktop", build: "desktop-package", currentStarter: false },
  console: { label: "Supported game consoles", channel: "console", build: "console-package", currentStarter: false },
  cloud: { label: "Cloud streaming", channel: "cloud", build: "cloud-deployment", currentStarter: false }
});

const MARKETPLACES = Object.freeze({
  browser: ["Game website / creator-owned web hosting", "itch.io (browser games)"],
  android: ["Google Play"],
  ios: ["Apple App Store"],
  windows: ["Steam", "Epic Games Store", "itch.io"],
  macos: ["Steam", "itch.io", "Mac App Store"],
  linux: ["Steam", "itch.io"],
  console: ["Platform-holder developer program (approval required)"],
  cloud: ["Cloud gaming provider (commercial agreement required)"]
});

function clean(value, max = 1200) {
  return String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
}
function stringList(value) {
  const values = Array.isArray(value) ? value : value == null ? [] : [value];
  return [...new Set(values.map(item => clean(item, 120)).filter(Boolean))];
}
function slug(value) {
  return clean(value, 90).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function createGameProjectSpec(input = {}) {
  const brief = clean(input.brief || input.prompt || input.description || input.idea, 12000);
  const rawGenres = stringList(input.genres || input.genre);
  const genres = rawGenres.map(slug).filter(Boolean);
  const targetPlatforms = stringList(input.targetPlatforms || input.platforms || "browser")
    .map(slug).filter(value => Object.hasOwn(GAME_PLATFORM_CATALOG, value));
  const experienceType = slug(input.experienceType || input.experience || "traditional-game");
  const requestedMode = slug(input.gameMode || input.mode || "");
  const inferredMode = requestedMode || genres.map(genre => GAME_GENRE_TO_BROWSER_MODE[genre]).find(Boolean) || "collect";
  const worldScale = slug(input.worldScale || input.scale || "project-defined");
  const multiplayer = Boolean(input.multiplayer || /multiplayer|co-op|cooperative|online world/i.test(brief));
  const sourceUniverse = clean(input.sourceUniverse || input.adaptationSource, 300);
  const rightsStatus = slug(input.rightsStatus || (sourceUniverse ? "needs-rights-review" : "original-or-user-owned"));
  return {
    schemaVersion: 1,
    title: clean(input.title || "Untitled NYX Game", 140),
    brief,
    genres: genres.length ? genres : ["adventure"],
    experienceType: GAME_EXPERIENCE_TYPES.includes(experienceType) ? experienceType : "traditional-game",
    gameMode: inferredMode,
    worldScale,
    camera: clean(input.camera || "choose-best-fit", 80),
    artDirection: clean(input.artDirection || input.artStyle || "derive from creator brief", 300),
    audience: clean(input.audience || input.targetAudience || "creator-defined", 160),
    playerMode: slug(input.playerMode || (multiplayer ? "multiplayer" : "single-player")),
    multiplayer,
    targetPlatforms: targetPlatforms.length ? targetPlatforms : ["browser"],
    coreMechanics: stringList(input.coreMechanics || input.mechanics),
    creativeDomains: [...GAME_CREATIVE_DOMAINS],
    sourceUniverse: sourceUniverse || null,
    rightsStatus,
    monetization: stringList(input.monetization || input.businessModel || ["premium", "free-to-play", "downloadable-content"]),
    accessibility: stringList(input.accessibility || ["remappable controls", "subtitles", "readable interface"]),
    successCriteria: stringList(input.successCriteria || ["playable build", "tested core loop", "player instructions", "export and publishing handoff"])
  };
}

export function assessGameBuildRequirements(spec = {}) {
  const targets = Array.isArray(spec.targetPlatforms) ? spec.targetPlatforms : ["browser"];
  const genres = Array.isArray(spec.genres) ? spec.genres : [];
  const requires3D = Boolean(spec.requires3D || /3d|first-person|third-person|open-world|large-world/i.test(
    [spec.brief, spec.worldScale, spec.camera, ...genres].join(" ")
  ));
  const requiresMultiplayer = Boolean(spec.multiplayer || spec.playerMode === "multiplayer" || spec.playerMode === "cooperative");
  const nativeTargets = targets.filter(target => target !== "browser");
  const unsupportedGenres = genres.filter(genre => !Object.hasOwn(GAME_GENRE_TO_BROWSER_MODE, genre));
  const modeSupported = SUPPORTED_BROWSER_2D_MODES.includes(spec.gameMode || "collect") && unsupportedGenres.length === 0;
  const needsEngineAdapter = requires3D || requiresMultiplayer || nativeTargets.length > 0 || !modeSupported ||
    ["persistent-online-world", "fictional-universe-adaptation"].includes(spec.experienceType) || Boolean(spec.sourceUniverse);
  const blockers = [];
  if (requires3D) blockers.push("3D engine, rendering, asset import and scene pipeline");
  if (requiresMultiplayer) blockers.push("authoritative server, networking, accounts and synchronization");
  if (nativeTargets.length) blockers.push("platform SDK, packaging, signing and device acceptance tests");
  if (!modeSupported) blockers.push("specialized gameplay engine for requested genres: " + (unsupportedGenres.join(", ") || spec.gameMode || "custom mechanics"));
  if (spec.worldScale === "massive" || spec.worldScale === "planetary" || spec.worldScale === "persistent") {
    blockers.push("streaming world architecture, performance budgets and persistent data services");
  }
  if (spec.sourceUniverse && !["licensed", "creator-owned", "public-domain", "permission-granted"].includes(spec.rightsStatus)) {
    blockers.push("documented adaptation rights before commercial distribution");
  }
  return {
    browser2DStarterAvailable: targets.includes("browser") && !requires3D && !requiresMultiplayer && modeSupported,
    requiresEngineAdapter: needsEngineAdapter,
    adapterRequirements: [...new Set(blockers)],
    unsupportedTargets: nativeTargets,
    status: needsEngineAdapter ? "adapter-required-before-final-build" : "browser-prototype-path-available",
    note: needsEngineAdapter
      ? "The project can be designed and prepared now; a compatible engine, provider and platform pipeline must be connected and verified before claiming a finished build."
      : "The current built-in engine can produce a standalone browser prototype. Higher-fidelity features still require their corresponding production systems."
  };
}

export function buildGamePlayerGuide(spec = {}, options = {}) {
  const platforms = Array.isArray(spec.targetPlatforms) ? spec.targetPlatforms : ["browser"];
  const controls = options.controls || {};
  const keyboard = controls.keyboard || [
    "Move: WASD or arrow keys",
    ...(spec.gameMode === "shooter" ? ["Fire: Space"] : []),
    ...(spec.gameMode === "runner" || spec.gameMode === "platformer" ? ["Jump: W, Up Arrow or Space"] : []),
    "Restart: select the Restart control below the game"
  ];
  const touch = controls.touch || [
    "Tap the on-screen directional controls to move",
    ...(spec.gameMode === "shooter" ? ["Tap Fire / Action to shoot"] : []),
    "Tap Restart to begin again"
  ];
  const gameTitle = clean(spec.title || "Your game", 140);
  const defaultObjectives = spec.gameMode === "shooter"
    ? ["Stop incoming enemies by firing; avoid collisions and missed enemies.", "Keep health above zero and survive each enemy wave."]
    : spec.gameMode === "survival"
      ? ["Collect supplies to increase your score.", "Avoid pursuing creatures; collisions reduce health."]
      : [];
  const objectives = stringList(options.objectives?.length ? options.objectives : spec.coreMechanics?.length ? spec.coreMechanics : defaultObjectives);
  return [
    "# How to play: " + gameTitle,
    "",
    "## Where to play",
    ...platforms.map(platform => "- " + (GAME_PLATFORM_CATALOG[platform]?.label || platform) +
      (platform === "browser" ? ": open the supplied game link or standalone HTML file in a modern browser." :
        ": use the platform build and installation instructions supplied with the verified release.")),
    "",
    "## Getting started",
    "1. Open the game using the supplied player or installation package.",
    "2. Choose a new game or load a saved game if that feature is included.",
    "3. Review the objective, controls and accessibility settings before starting.",
    "",
    "## Controls",
    "### Keyboard",
    ...keyboard.map(item => "- " + item),
    "### Touch",
    ...touch.map(item => "- " + item),
    "### Controller",
    "- Controller support is included only when the delivered build explicitly lists tested controller mappings.",
    "",
    "## Objectives and rules",
    ...(objectives.length ? objectives.map(item => "- " + item) : ["- Follow the objectives and on-screen prompts in the game."]),
    "",
    "## Save, pause and accessibility",
    "- Save, pause, subtitles, remappable controls and accessibility features depend on the features confirmed in the delivered build.",
    "- Do not assume online, cloud-save or cross-platform progression unless the release notes confirm they were tested.",
    "",
    "## Troubleshooting",
    "- If controls do not respond, tap or click the game once to focus it, then retry.",
    "- For a browser build, use an up-to-date browser and reload the supplied game page if it stops responding.",
    "- Use the release notes for the exact tested device and platform requirements."
  ].join("\n");
}

export function buildGamePublishingPlan(spec = {}) {
  const targets = Array.isArray(spec.targetPlatforms) && spec.targetPlatforms.length ? spec.targetPlatforms : ["browser"];
  const destinations = [...new Set(targets.flatMap(target => MARKETPLACES[target] || []))];
  const rightsRequired = Boolean(spec.sourceUniverse) &&
    !["licensed", "creator-owned", "public-domain", "permission-granted"].includes(spec.rightsStatus);
  return [
    "# Publishing and earning plan: " + clean(spec.title || "Untitled NYX Game", 140),
    "",
    "## Suggested distribution destinations",
    ...destinations.map(item => "- " + item),
    "",
    "## Release preparation",
    "- Confirm the final target platform and its current technical and store requirements.",
    "- Produce and reopen the release build; test installation, startup, controls, save behaviour and performance on target devices.",
    "- Prepare the store capsule, screenshots, gameplay trailer, short description, full description, tags and accessibility notes.",
    "- Set an age rating and disclose online interaction, user-generated content, purchases and data collection accurately.",
    "- Prepare privacy policy, support contact, refund information and required legal notices.",
    "- Confirm ownership or permission for every character, story, song, image, font, voice, sound and other third-party asset.",
    "- Creator's requested monetization direction: " + (stringList(spec.monetization).join(", ") || "choose after audience and cost research") + ".",
    "- Choose a pricing model: premium purchase, free-to-play, optional purchases, expansion/DLC or subscription only where appropriate.",
    "- Calculate platform fees, taxes, refunds, payment processing, hosting, customer support and marketing costs before estimating net revenue.",
    "",
    "## Rights and commercial release",
    rightsRequired
      ? "- HOLD: adaptation rights are not confirmed. Do not commercially publish protected source-universe material until the required license or permission is documented."
      : "- Keep dated records of original work, licenses, asset sources and permissions in the project.",
    "",
    "## Launch and growth",
    "- Prepare a launch page, announcement trailer, press/creator kit and community guidelines.",
    "- Use wishlists, demo feedback, playtests and opt-in community updates to improve the launch.",
    "- Track store visits, conversion, refunds, retention and net revenue where platform analytics are connected.",
    "- Never describe projected sales as guaranteed income; report actual revenue only from verified marketplace or payment data."
  ].join("\n");
}
