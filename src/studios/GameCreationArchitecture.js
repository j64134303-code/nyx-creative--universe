import { normalizeGameSceneBlueprint } from "./GameSceneBuilder.js";
import { inferGameAdaptation, buildGameAdaptationPlan } from "./GameCreativeAdaptation.js";
import { inferGameRuntimeSystems, GAME_RUNTIME_SYSTEMS } from "./GameRuntimeSystems.js";
import { resolveGameGenreSystems, validateGameGenreProductionContract, GAME_GENRE_CATALOG } from "./GameGenreSystems.js";
import { SPECIALIZED_GAME_MODE_IDS } from "./GameGenrePlayableEngines.js";
import { createGameMaturityProfile } from "./GameMaturityProfile.js";
import { createGame3DProfile, createGame3DSceneGraph } from "./Game3DSystems.js";
import { createGame3DAssetManifest } from "./Game3DAssetPipeline.js";
import { createGame3DSkeleton, validateGame3DSkeleton } from "./Game3DSkeletonSystem.js";
import { normalizeGameLocalPlayerCount } from "./GameLocalMultiplayer.js";
import { describeGameGenreEngine } from "./GameGenreEngineRuntime.js";

/**
 * Resolve the creator's durable source brief before planner summaries.
 * A short execution.message can be a generated label ("Creator-directed game");
 * it must never shadow the original brief carried by the worker assignment.
 */
export function resolveCreatorGameBrief(execution = {}, parameters = {}, fallback = "") {
  // The nested worker contract carries the uncompressed creator request.
  // Treat it as authoritative: generated planner summaries can be longer than
  // the source brief, so choosing the longest candidate can silently replace
  // the creator's title, setting, or objectives.
  const authoritativeBriefs = [
    execution.workerAssignment?.assignment?.creatorIntent,
    execution.workerAssignment?.assignment?.parameters?.originalBrief,
    execution.workerAssignment?.assignment?.parameters?.creatorBrief,
    execution.workerAssignment?.originalBrief,
    execution.productionManifest?.brief,
    execution.originalBrief
  ].map(value => String(value ?? "").trim()).filter(Boolean);
  const authoritativeDurable = authoritativeBriefs.find(value =>
    value.length >= 80 &&
    /\b(create|build|make|develop)\b/i.test(value) &&
    /\b(game|playable|level|world|character|objective)\b/i.test(value)
  );
  if (authoritativeDurable) return authoritativeDurable;

  const candidates = [
    execution.workerAssignment?.assignment?.creatorIntent,
    execution.workerAssignment?.assignment?.parameters?.originalBrief,
    execution.workerAssignment?.assignment?.parameters?.creatorBrief,
    execution.workerAssignment?.originalBrief,
    execution.productionManifest?.brief,
    execution.originalBrief,
    execution.baseExecution?.originalBrief,
    execution.baseExecution?.productionManifest?.brief,
    execution.baseExecution?.message,
    execution.userMessage,
    execution.message,
    execution.request,
    parameters.brief,
    parameters.prompt,
    parameters.userPrompt,
    parameters.idea,
    parameters.request,
    parameters.userRequest,
    parameters.gameIdea,
    parameters.gameBrief,
    parameters.gameplayIdea,
    parameters.concept,
    parameters.description,
    parameters.story,
    parameters.mechanics,
    parameters.theme,
    execution.plan?.request,
    execution.plan?.brief,
    fallback
  ].map(value => String(value ?? "").trim()).filter(Boolean);
  const durableBriefs = candidates.filter(value =>
    value.length >= 80 &&
    /\b(create|build|make|develop)\b/i.test(value) &&
    /\b(game|playable|level|world|character|objective)\b/i.test(value)
  );
  return durableBriefs.sort((a, b) => b.length - a.length)[0] || candidates.sort((a, b) => b.length - a.length)[0] || "";
}

import { createGameCampaign, validateGameCampaign } from "./GameLevelSystem.js";
/**
 * NYX Game Creation Studio — broad, adaptable production architecture.
 *
 * This module defines the studio's project language, creative domains,
 * production requirements, player documentation and publishing handoff.
 * Finished-game certification is gated on real production engines and live
 * evidence; unsupported targets are explicitly identified for engine adapters.
 */

export const GAME_GENRES = Object.freeze([...new Set([
  "action", "adventure", "open-world", "role-playing", "shooter", "tactical-combat",
  "survival", "horror", "stealth", "battle-arena", "racing", "sports", "simulation",
  "strategy", "city-builder", "sandbox", "platformer", "puzzle", "rhythm", "music",
  "interactive-drama", "episodic-series", "visual-novel", "educational", "party",
  "multiplayer-social", "cooperative", "mystery", "detective", "thriller", "investigation", "life-simulation",
  "farming", "management", "flight", "space", "fighting", "tower-defense", "escape-room", "role-playing", "tank-combat", "alien-survival", "extinct-animal-world", "rescue-adventure", "villain-simulator", "police-procedural", "police-simulation", "serial-killer-thriller", "slasher-horror", "paranormal-horror", "psychological-horror", "survival-horror", "cosmic-horror", "found-footage-horror", "analog-horror", "asymmetric-horror", "escape-room", "immersive-sim", "experimental", "surreal-experimental", "time-loop", "nonlinear-narrative", "custom", "creative-adaptation-and-imagination", ...GAME_GENRE_CATALOG
])]);

export const GAME_GENRE_TO_BROWSER_MODE = Object.freeze({
  "casual": "collect",
  "escape-room": "escape-room",
  "point-and-click": "escape-room",
  "strategy": "tactical",
  "board-game": "board",
  "fighting": "fighting",
  "adventure": "topdown",
  "runner": "runner",
  "platformer": "platformer",
  "shooter": "shooter",
  "survival": "survival",
  "horror": "horror",
  "survival-horror": "horror",
  "psychological-horror": "horror",
  "slasher-horror": "horror",
  "paranormal-horror": "horror",
  "cosmic-horror": "horror",
  "found-footage-horror": "horror",
  "analog-horror": "horror",
  "asymmetric-horror": "horror",
  "adventure": "topdown",
  "mystery": "investigation",
  "detective": "investigation",
  "thriller": "investigation",
  "thriller-mystery": "investigation",
  "mystery-thriller": "investigation",
  "detective-thriller": "investigation",
  "crime-thriller": "investigation",
  "investigation": "investigation",
  "city-simulation": "management", "city-sim": "management", "city-builder": "management",
  "wilderness-survival": "survival",
  "thriller": "investigation", "thriller-mystery": "investigation", "detective-thriller": "investigation",
  "racing": "racing", "kart-racing": "racing", "arcade-racing": "racing", "street-racing": "racing", "motorcycle-racing": "racing",
  "puzzle": "puzzle", "logic-puzzle": "puzzle", "match-three": "puzzle", "tile-puzzle": "puzzle", "word-puzzle": "puzzle",
  "tower-defense": "tower-defense", "tower-offense": "tower-defense",
  "stealth": "stealth", "stealth-action": "stealth", "heist": "stealth", "immersive-sim": "stealth",
  "tactical-strategy": "tactical", "turn-based-strategy": "tactical", "wargame": "tactical", "tactics": "tactical",
  "rhythm": "rhythm", "rhythm-action": "rhythm", "dance": "rhythm", "karaoke": "rhythm",
  "management": "management", "tycoon": "management", "city-builder": "management", "business-simulation": "management", "farming": "management",
  "board-game": "board", "tabletop": "board", "dice-game": "board", "turn-based": "board",
  "fighting": "fighting", "beat-em-up": "fighting", "arena-combat": "fighting"
});
export const SUPPORTED_BROWSER_2D_MODES = Object.freeze([...new Set(["collect", "runner", "topdown", "platformer", "shooter", "survival", ...Object.values(GAME_GENRE_TO_BROWSER_MODE), ...SPECIALIZED_GAME_MODE_IDS])]);

const GENRE_HINTS = Object.freeze([
  [/\b(sliding.?tile|logic puzzle|puzzle game|puzzle)\b/i, "puzzle"],
  [/\b(board game|tabletop|dice game)\b/i, "board-game"],
  [/\b(stealth|sneak past|avoid guards|avoid detection)\b/i, "stealth"],
  [/\b(turn.?based tactical|tactical strategy|tactics game)\b/i, "tactical-strategy"],
  [/\b(fighting game|fighting duel|beat.?em.?up|brawler)\b/i, "fighting"],
  [/\b(top.?down adventure|adventure game)\b/i, "adventure"],
  [/\b(police procedural|cop game|police game|police simulator|law enforcement game|patrol officer|detective police)\b/i, "police-procedural"],
  [/\b(police department management simulation|police department management|police simulation|police management|run a police department|police department sim)\b/i, "police-simulation"],
  [/\b(serial.?killer|serial murder|killer investigation|hunt a killer)\b/i, "serial-killer-thriller"],
  [/\b(slasher horror|masked killer|stalker horror)\b/i, "slasher-horror"],
  [/\b(paranormal horror|haunted house|ghost horror|demonic horror)\b/i, "paranormal-horror"],
  [/\b(psychological horror)\b/i, "psychological-horror"],
  [/\b(survival horror)\b/i, "survival-horror"],
  [/\b(cosmic horror|eldritch horror)\b/i, "cosmic-horror"],
  [/\b(found.?footage horror)\b/i, "found-footage-horror"],
  [/\b(analog horror)\b/i, "analog-horror"],
  [/\b(asymmetric horror|one versus many horror)\b/i, "asymmetric-horror"],
  [/\b(escape room|escape-room game|trapped room|escape the facility)\b/i, "escape-room"],
  [/\b(rpg|role.?playing game|action rpg|jrpg|mmorpg|level.?up|character class|questing)\b/i, "role-playing"],
  [/\b(tank game|tank battle|tank combat|armored vehicle combat|armoured vehicle combat)\b/i, "tank-combat"],
  [/\b(missile game|missile combat|rocket combat|artillery game|grenade combat)\b/i, "tank-combat"],
  [/\b(alien invasion|alien survival|extraterrestrial survival|xenomorph)\b/i, "alien-survival"],
  [/\b(dinosaur(?:s)? survival|extinct animals?|prehistoric survival|ice age animals|prehistoric creatures)\b/i, "extinct-animal-world"],
  [/\b(rescue mission|rescue people|saving survivors|disaster rescue|rescue adventure)\b/i, "rescue-adventure"],
  [/\b(play as the villain|villain simulator|villain game|be the antagonist|evil overlord)\b/i, "villain-simulator"],
  [/\b(time loop|time-loop game|repeat the same day)\b/i, "time-loop"],
  [/\b(surreal experimental|experimental game|weird experimental game|nontraditional game)\b/i, "surreal-experimental"],
  [/\b(non.?linear narrative|branching narrative)\b/i, "nonlinear-narrative"],
  [/\b(farming game|farm management|farming management)\b/i, "management"],
  [/\b(thriller|murder mystery|murder case|crime investigation|investigative mystery|solving a case|solve a case|solving cases|forensic investigation)\b/i, "thriller"],
  [/\b(roguelike|roguelite|procedural dungeon|permadeath)\b/i, "role-playing"],
  [/\b(metroidvania)\b/i, "metroidvania"],
  [/\b(soulslike|souls-like)\b/i, "soulslike"],
  [/\b(bullet hell|bullet-hell)\b/i, "bullet-hell"],
  [/\b(beat.?em.?up|brawler)\b/i, "beat-em-up"],
  [/\b(visual novel|otome|dating sim|romance sim)\b/i, "visual-novel"],
  [/\b(point.?and.?click|hidden object|escape room)\b/i, "point-and-click"],
  [/\b(match.?three|match.?3|tile matching)\b/i, "match-three"],
  [/\b(card battler|deck.?build(?:er|ing)|collectible card)\b/i, "deck-builder"],
  [/\b(battle royale)\b/i, "battle-royale"],
  [/\b(moba|multiplayer online battle arena)\b/i, "moba"],
  [/\b(auto.?battler|auto chess)\b/i, "auto-battler"],
  [/\b(city.?builder|city building)\b/i, "city-builder"],
  [/\b(tycoon|business sim|management sim)\b/i, "management"],
  [/\b(colony sim|colony simulation)\b/i, "simulation"],
  [/\b(cooking|restaurant|chef)\b/i, "cooking"],
  [/\b(fishing)\b/i, "fishing"],
  [/\b(hunting)\b/i, "hunting"],
  [/\b(platformer|platform game|side.?scrolling|parkour|precision platform)\b/i, "platformer"],
  [/\b(idle game|incremental|clicker)\b/i, "idle"],
  [/\b(social deduction|werewolf game|among us)\b/i, "social-deduction"],
  [/\b(heist|bank robbery)\b/i, "heist"],
  [/\b(immersive sim)\b/i, "immersive-sim"],
  [/\b(cozy game|cozy)\b/i, "cozy"],
  [/\b(walking simulator)\b/i, "walking-simulator"],
  [/\b(text adventure|interactive fiction)\b/i, "interactive-fiction"],
  [/\b(4x strategy|grand strategy)\b/i, "4x-strategy"],
  [/\b(real.?time strategy)\b/i, "real-time-strategy"],
  [/\b(turn.?based strategy)\b/i, "turn-based-strategy"],
  [/\b(tactical shooter)\b/i, "tactical-shooter"],
  [/\b(first.?person shooter|fps)\b/i, "first-person-shooter"],
  [/\b(third.?person shooter|tps)\b/i, "third-person-shooter"],
  [/\b(kart racing)\b/i, "kart-racing"],
  [/\b(arcade racing)\b/i, "arcade-racing"],
  [/\b(motorcycle racing|bike racing)\b/i, "motorcycle-racing"],
  [/\b(survival horror)\b/i, "survival-horror"],
  [/\b(psychological horror)\b/i, "psychological-horror"],
  [/\b(cosmic horror)\b/i, "cosmic-horror"],
  [/\b(cyberpunk)\b/i, "cyberpunk"],
  [/\b(post.?apocalyptic)\b/i, "post-apocalyptic"],
  [/\b(superhero)\b/i, "superhero"],
  [/\b(western)\b/i, "western"],
  [/\b(mythology|mythological)\b/i, "mythology"],
  [/\b(educational|learning game|edutainment)\b/i, "educational"],
  [/\b(dance game|karaoke)\b/i, "dance"],
  [/\b(music creation|compose music)\b/i, "music-creation"],
  [/\b(sports management)\b/i, "sports-management"],
  [/\b(train simulator|railway simulation)\b/i, "train-simulation"],
  [/\b(flight simulator|flight simulation)\b/i, "flight-simulation"],
  [/\b(space flight|spaceflight simulator)\b/i, "space-flight-simulation"],

  [/\b(gta|grand theft auto|open.?world|sandbox|free.?roam|explore|exploration)\b/i, "open-world"],
  [/\b(shoot|shooter|gunfight|firefight|combat|battle|weapon)\b/i, "shooter"],
  [/\b(horror game|horror)\b/i, "horror"],
  [/\b(survival game|survive the night|zombie survival|monster survival|creature survival|last.?one standing)\b/i, "survival"],
  [/\b(rac(e|ing)|drift|cars?|motorbike|vehicles?)\b/i, "racing"],
  [/\b(role.?play|rpg|level.?up|loot|class system|quest system|questing)\b/i, "role-playing"],
  [/\b(strategy|tactics|tower defense|base building|manage an empire)\b/i, "strategy"],
  [/\b(sport|football|soccer|basketball|tennis|cricket)\b/i, "sports"],
  [/\b(flight|pilot|aircraft|space|spaceship|planet)\b/i, "simulation"],
  [/\b(mystery|detective|investigat|solve the case)\b/i, "mystery"],
  [/\b(platform|jump|side.?scroll)\b/i, "platformer"],
  [/\b(run|runner|endless)\b/i, "runner"],
  [/\b(rhythm game|rhythm-action|beat.?matching|dance game|karaoke)\b/i, "rhythm"],
  [/\b(movie|film|series|documentary|song|music video|imagination|imagined world|dream|podcast|novel|comic)\b/i, "creative-adaptation-and-imagination"]
]);

function isNegatedGenreMention(brief, pattern) {
  const matcher = new RegExp(pattern.source, pattern.flags.replace(/g/g, "") + "g");
  return [...String(brief || "").matchAll(matcher)].some(match => {
    const index = match.index ?? 0;
    const boundary = Math.max(
      brief.lastIndexOf(".", index - 1),
      brief.lastIndexOf("!", index - 1),
      brief.lastIndexOf("?", index - 1),
      brief.lastIndexOf(";", index - 1),
      brief.lastIndexOf("\n", index - 1)
    );
    const prefix = brief.slice(boundary + 1, index);
    const negation = [...prefix.matchAll(/\b(?:do not|don't|never|avoid|without)\b/gi)].pop();
    if (!negation) return false;
    const remainder = prefix.slice((negation.index ?? 0) + negation[0].length);
    // A contrast starts a new positive intent: "not a puzzle, but a horror game".
    return !/\b(?:but|however|instead|rather)\b/i.test(remainder);
  });
}

function inferGenresFromBrief(brief) {
  // Negative examples and exclusions are not creator-selected genres. For
  // example, "do not substitute a puzzle-only demo" must not add puzzle to
  // a horror/survival game's required production engines.
  const matches = GENRE_HINTS
    .filter(([pattern]) => pattern.test(brief) && !isNegatedGenreMention(brief, pattern))
    .map(([, genre]) => genre);
  return [...new Set(matches.length ? matches : ["custom"])];
}

export function inferGameCapabilities(brief = "", input = {}) {
  const source = [brief, ...(Array.isArray(input.mechanics) ? input.mechanics : [input.mechanics || ""]), ...(Array.isArray(input.features) ? input.features : [input.features || ""])].join(" ");
  const has = pattern => pattern.test(source);
  const inferred = {
    threeDimensional: Boolean(input.requires3D) || has(/\b(3d|gta|grand theft auto|first.?person|third.?person|over.?the.?shoulder|realistic.?world|open.?world|massive world|large world|big world|big and wild|huge and wild)\b/i),
    openWorld: has(/\b(gta|grand theft auto|open.?world|massive world|large world|big world|big and wild|huge and wild|free.?roam|seamless world)\b/i),
    multiplayer: Boolean(input.multiplayer) || has(/\b(multiplayer|co.?op|cooperative|online match|online game|team games?|team play|live games?|live session|playing live|players together|with friends|play together)\b/i),
    combat: has(/\b(gta|grand theft auto|combat|fight|battle|shooter|weapon|enemy|boss|gang)\b/i),
    vehicles: has(/\b(gta|grand theft auto|vehicle|cars?|trucks?|motorbikes?|aircraft|spaceships?|boats?|driving|racing)\b/i),
    narrative: has(/\b(story|series|movie|film|episode|character choice|branching|dialogue)\b/i),
    simulation: has(/\b(simulat|economy|ecosystem|management|city.?build|farming|physics)\b/i),
    rhythm: has(/\b(music|song|rhythm|dance|beat)\b/i),
    userGeneratedContent: has(/\b(player.?created|build anything|custom.?levels|user.?generated|modding)\b/i),
    persistence: has(/\b(persistent|save progress|online world|live world|shared world|live session|playing live)\b/i)
  };
  // Preserve explicit structured capabilities supplied by creators or planners.
  const declared = input.capabilities && typeof input.capabilities === "object" ? input.capabilities : {};
  return Object.fromEntries(Object.keys(inferred).map(key => [key, inferred[key] || declared[key] === true]));
}

export const GAME_ENGINE_ADAPTER_CATALOG = Object.freeze([
  { id: "nyx-gameplay-runtime", label: "NYX modular gameplay runtime", availability: "connected", productionReady: false, capabilities: ["deterministic-world-state", "player-progression", "quests", "inventory", "crafting", "conditional-dialogue", "npc-state-machines", "vehicle-kinematics", "economy", "building", "save-restore"] },
  { id: "nyx-canvas-2d", label: "NYX browser 2D engine", availability: "connected", productionReady: false, capabilities: ["2d-rendering", "keyboard-input", "touch-input", "basic-collision", "single-player", "standalone-html5"] },
  { id: "webgl-3d-engine", label: "NYX browser WebGL 3D runtime foundation", availability: "connected", productionReady: true, capabilities: ["standalone-webgl-rendering", "scene-graph-and-hierarchical-transforms", "imported-glb-and-obj-assets", "PBR-materials-and-textures", "GPU-skeletal-mesh-rendering", "camera-rigs-and-atmospheric-lighting", "spatial-chunk-streaming", "collision-and-trigger-volumes", "keyboard-and-touch-controls", "adaptive-mobile-desktop-render-budgets"], acceptanceEvidence: { unitSuites: ["src/studios/Game3DEngine.test.js", "src/studios/Game3DSystems.test.js", "src/studios/Game3DAssetPipeline.test.js", "src/studios/Game3DRuntimeAssetCompiler.test.js", "src/studios/GameWorldStreaming.test.js", "src/studios/GameWorldPopulation.test.js", "tests/game-3d-runtime-assets.test.js"], browserChecks: ["3D game starts a WebGL scene in Chromium on desktop and Android-sized screens", "GPU-skinned imported character renders in WebGL on desktop and Android-sized screens"] } },
  { id: "large-world-streaming", label: "Large-scale 3D world streaming and simulation", availability: "not-connected", productionReady: false, capabilities: ["world-partitioning", "seamless-region-streaming", "multi-biome-worlds", "interior-and-underground-worlds", "dynamic-day-night-and-weather", "crowd-and-traffic-streaming", "persistent-world-state", "world-scale-performance-budgets"] },
  { id: "physics-and-vehicles", label: "Advanced physics and vehicle simulation", availability: "not-connected", productionReady: false, capabilities: ["rigid-body-physics", "vehicle-handling", "destruction", "ragdolls"] },
  { id: "character-and-animation", label: "Procedural character, rigging and animation foundation", availability: "connected", productionReady: true, capabilities: ["procedural-human-models", "GLB-skeletal-rigging", "GPU-skinned-mesh-rendering", "animation-retargeting-and-blending", "runtime-inverse-kinematics", "idle-walk-run-crawl-and-action-clips"], acceptanceEvidence: { unitSuites: ["src/studios/Game3DSkeletonSystem.test.js", "src/studios/Game3DRuntimeAnimation.test.js", "src/studios/Game3DRuntimeIK.test.js", "src/studios/Game3DRuntimeAssetCompiler.test.js", "tests/game-3d-runtime-assets.test.js"], browserChecks: ["GPU-skinned imported character renders in WebGL on desktop and Android-sized screens", "Subway Escape animates its characters in Chromium"] } },
  { id: "npc-ai-simulation", label: "NPC pursuit, combat and state-machine foundation", availability: "connected", productionReady: true, capabilities: ["npc-state-machines", "pursuit", "attack-cooldowns", "threat-state-save-restore"], acceptanceEvidence: { unitSuites: ["tests/game-subway-production-world.test.js", "src/studios/Game3DEngine.test.js"], browserChecks: ["Subway Escape baton combat defeats the guard and guard contact reduces health", "3D Subway Escape keeps the guard dormant until the brass key is collected"] } },
  { id: "multiplayer-services", label: "Online multiplayer, live sessions and persistent services", availability: "not-connected", productionReady: false, capabilities: ["authoritative-networking", "session-hosting", "room-and-party-management", "matchmaking-and-lobbies", "real-time-state-synchronization", "server-reconciliation", "latency-compensation", "reconnect-and-session-recovery", "cross-platform-parties", "team-and-squad-roles", "spectator-and-live-events", "persistent-worlds", "server-side-validation", "anti-cheat", "moderation-and-reporting", "load-and-soak-testing"] },
  { id: "native-platform-builds", label: "Native mobile, desktop and console packaging", availability: "not-connected", productionReady: false, capabilities: ["android", "ios", "windows", "macos", "linux", "console"] },
  { id: "cinematic-audio-pipeline", label: "Procedural spatial audio and soundscape foundation", availability: "connected", productionReady: false, capabilities: ["synthesized-ambient-audio", "positional-stingers", "spatial-panning"] },
  { id: "custom-gameplay-systems", label: "Selected browser genre gameplay adapters", availability: "connected", productionReady: false, capabilities: ["specialized-2d-genre-vertical-slices", "creator-directed-2d-games", "generic-3d-horror-threats"] }
]);

export function resolveGameEnginePlan(spec = {}, assessment = assessGameBuildRequirements(spec)) {
  const caps = assessment.detectedCapabilities || spec.capabilities || {};
  const required = new Set(["nyx-gameplay-runtime", caps.threeDimensional ? "webgl-3d-engine" : "nyx-canvas-2d"]);
  if (caps.threeDimensional || caps.openWorld) required.add("webgl-3d-engine");
  if (caps.openWorld) required.add("large-world-streaming");
  if (caps.vehicles || caps.simulation) required.add("physics-and-vehicles");
  if (caps.combat || caps.narrative) required.add("character-and-animation");
  if (caps.combat || caps.simulation || caps.openWorld) required.add("npc-ai-simulation");
  // Local save/restore is handled by the connected gameplay runtime; only actual online play requires server services.
  if (caps.multiplayer) required.add("multiplayer-services");
  if ((spec.targetPlatforms || []).some(platform => platform !== "browser")) required.add("native-platform-builds");
  if (caps.narrative || caps.rhythm) required.add("cinematic-audio-pipeline");
  if (assessment.requiresEngineAdapter || (spec.gameMode && !SUPPORTED_BROWSER_2D_MODES.includes(spec.gameMode) && !assessment.modeSupported)) required.add("custom-gameplay-systems");
  return [...required].map(id => GAME_ENGINE_ADAPTER_CATALOG.find(adapter => adapter.id === id)).filter(Boolean).map(adapter => ({
    ...adapter,
    required: true,
    ready: adapter.availability === "connected",
    productionReady: adapter.productionReady === true
  }));
}

export const GAME_PRODUCTION_WORKSTREAMS = Object.freeze([
  { id: "world-environment", label: "World and environment creation", adapterIds: ["nyx-canvas-2d", "webgl-3d-engine", "large-world-streaming"], acceptanceCriteria: ["connected traversable spaces and level boundaries", "authored environment assets and consistent materials", "large, explorable multi-region worlds with meaningful landmarks and connected interiors where requested", "world partitioning, seamless region streaming and biome transitions where requested", "dynamic day-night, weather, environmental hazards and world events where requested", "traffic, crowds, wildlife and NPC population streaming where requested", "lighting, visibility and occlusion review", "mobile and desktop frame-time and memory budgets"] },
  { id: "characters-animation", label: "Characters and animation", adapterIds: ["character-and-animation"], acceptanceCriteria: ["approved character identity and asset provenance", "validated skeleton and animation clips", "locomotion, interaction and combat animation review", "facial and dialogue performance where requested"] },
  { id: "ai-physics", label: "AI, physics and simulation", adapterIds: ["physics-and-vehicles", "npc-ai-simulation"], acceptanceCriteria: ["collision and movement regression coverage", "NPC perception, navigation and state transitions", "genre-relevant physics, vehicles or destruction", "deterministic save and restore of simulation state"] },
  { id: "genre-gameplay", label: "Genre-specific gameplay systems", adapterIds: ["nyx-canvas-2d", "webgl-3d-engine", "custom-gameplay-systems"], acceptanceCriteria: ["genre-specific core loop implemented rather than reskinned", "all requested mechanics have working inputs and feedback", "difficulty, progression and win/loss conditions verified", "edge cases and exploit paths tested"] },
  { id: "audio-cinematics", label: "Audio, dialogue and cinematics", adapterIds: ["cinematic-audio-pipeline"], acceptanceCriteria: ["scene-appropriate music and sound effects", "dialogue timing, captions and accessibility checks", "spatial or adaptive audio where required", "cutscene and gameplay transitions reviewed"] },
  { id: "production-qa", label: "Production, release and quality assurance", adapterIds: [], acceptanceCriteria: ["complete beginning-to-end playthrough", "Android touch and desktop input verification", "save, resume, restart and recovery verification", "performance, accessibility and regression checks", "no unresolved critical defects or placeholder content"] },
  { id: "online-live-services", label: "Online multiplayer, team play and live operations", adapterIds: ["multiplayer-services"], acceptanceCriteria: ["server-authoritative game state with validated player commands", "party, lobby, matchmaking, invite and session lifecycle flows", "co-op objectives, team roles, team scoring and competitive rules where requested", "real-time replication, latency handling, reconnect and host/server failure recovery", "cross-platform compatibility and privacy-safe player identity", "anti-cheat, abuse reporting, moderation and secure session access", "concurrent-player load, soak, disconnect and network impairment tests", "live event scheduling, spectator flow and persistent progression where requested"] }
]);

/**
 * Translate the creator's requirements into six shared production workstreams.
 * "Connected" means an adapter can be called; it does not mean its output is
 * professional-ready. Release readiness requires implementation and evidence.
 */
export function buildGameProductionWorkstreams(spec = {}, assessment = null) {
  const evaluated = assessment || assessGameBuildRequirements(spec);
  const capabilities = evaluated.detectedCapabilities || spec.capabilities || {};
  const enginePlan = resolveGameEnginePlan(spec, evaluated);
  const required = {
    "world-environment": true,
    "characters-animation": Boolean(capabilities.threeDimensional || capabilities.combat || capabilities.narrative),
    "ai-physics": Boolean(capabilities.combat || capabilities.vehicles || capabilities.simulation || capabilities.openWorld),
    "genre-gameplay": true,
    "audio-cinematics": true,
    "production-qa": true,
    "online-live-services": Boolean(capabilities.multiplayer || capabilities.persistence)
  };
  return GAME_PRODUCTION_WORKSTREAMS.map(workstream => {
    const needed = required[workstream.id] === true;
    const adapters = enginePlan.filter(adapter => workstream.adapterIds.includes(adapter.id));
    const missingAdapters = adapters.filter(adapter => adapter.ready !== true).map(adapter => adapter.label);
    const adaptersRequiringUpgrade = adapters.filter(adapter => adapter.productionReady !== true).map(adapter => adapter.label);
    const genreAdapterNeeds = stringList(spec.genreSystems?.specialistAdapters);
    const implementationGap = needed && (
      (workstream.id === "genre-gameplay" && (evaluated.requiresEngineAdapter || genreAdapterNeeds.length > 0)) ||
      (workstream.id === "audio-cinematics") ||
      (workstream.id === "production-qa") ||
      (workstream.id === "online-live-services" && (capabilities.multiplayer || capabilities.persistence))
    );
    const status = !needed ? "not-required" :
      (missingAdapters.length || adaptersRequiringUpgrade.length || implementationGap ? "implementation-required" : "awaiting-verification");
    return {
      id: workstream.id,
      label: workstream.label,
      required: needed,
      status,
      adapters: adapters.map(adapter => ({ id: adapter.id, ready: adapter.ready, productionReady: adapter.productionReady === true })),
      missingAdapters,
      adaptersRequiringUpgrade,
      acceptanceCriteria: [
        ...workstream.acceptanceCriteria,
        ...(workstream.id === "genre-gameplay"
          ? [
              ...stringList(spec.genreSystems?.requiredMechanics).map(mechanic => "Live-play verify required mechanic: " + mechanic),
              ...stringList(spec.genreSystems?.inputActions).map(action => "Verify player input action: " + action),
              ...stringList(spec.genreSystems?.combinedLoop).map((step, index) => "Verify gameplay loop stage " + (index + 1) + ": " + step)
            ]
          : [])
      ],
      genreRequirements: workstream.id === "genre-gameplay" ? {
        genres: stringList(spec.genreSystems?.genres || spec.genres),
        mechanics: stringList(spec.genreSystems?.requiredMechanics),
        inputActions: stringList(spec.genreSystems?.inputActions),
        gameplayLoop: stringList(spec.genreSystems?.combinedLoop),
        stateModel: stringList(spec.genreSystems?.stateModel),
        specialistAdapters: genreAdapterNeeds
      } : null
    };
  });
}

export const GAME_EXPERIENCE_TYPES = Object.freeze([
  "traditional-game", "cinematic-interactive-world", "fictional-universe-adaptation",
  "interactive-movie", "interactive-series", "song-driven-experience",
  "persistent-online-world", "simulation-experience", "sandbox-creation",
  "experimental-interactive-experience", "creative-adaptation-and-imagination"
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

const MARKETPLACE_PORTALS = Object.freeze({
  "itch.io (browser games)": "https://itch.io/developers",
  "Steam": "https://partner.steamgames.com/",
  "Epic Games Store": "https://dev.epicgames.com/portal",
  "Google Play": "https://play.google.com/console/about/",
  "Apple App Store": "https://developer.apple.com/programs/",
  "Mac App Store": "https://developer.apple.com/programs/",
  "Platform-holder developer program (approval required)": "https://www.xbox.com/developers",
  "Cloud gaming provider (commercial agreement required)": "https://developer.nvidia.com/"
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
  const sourceUniverse = clean(input.sourceUniverse || input.adaptationSource, 300);
  const rightsStatus = slug(input.rightsStatus || (sourceUniverse ? "needs-rights-review" : "original-or-user-owned"));
  const adaptation = inferGameAdaptation({ ...input, brief, sourceUniverse, rightsStatus });
  const rawGenres = stringList(input.genres || input.genre).flatMap(item => item.split(/[,;]|\s+and\s+/i));
  const genres = rawGenres.map(slug).filter(Boolean);
  const inferredGenres = genres.length ? genres : inferGenresFromBrief(brief);
  if (adaptation.sourceType !== "original-world" && !inferredGenres.includes("creative-adaptation-and-imagination")) inferredGenres.push("creative-adaptation-and-imagination");
  const capabilities = inferGameCapabilities(brief, input);
  const runtimeSystems = inferGameRuntimeSystems({ brief, title: input.title, coreMechanics: stringList(input.coreMechanics || input.mechanics), features: stringList(input.features), genres: inferredGenres, capabilities, multiplayer: input.multiplayer });
  const genreSystems = resolveGameGenreSystems({ genres: inferredGenres, brief, mechanics: stringList(input.coreMechanics || input.mechanics), features: stringList(input.features), gameMode: input.gameMode || input.mode });
  if (input.gameEngineContractVersion != null && Number(input.gameEngineContractVersion) !== genreSystems.version) {
    throw new Error("NYX CORE and Game Creation engine contract versions do not match. Refusing to build with a stale planner/executor contract.");
  }
  const targetPlatforms = stringList(input.targetPlatforms || input.platforms || "browser").flatMap(item => item.split(/[,;]|\s+and\s+/i))
    .map(slug).filter(value => Object.hasOwn(GAME_PLATFORM_CATALOG, value));
  const experienceType = slug(input.experienceType || input.experience || (adaptation.sourceType !== "original-world" ? "creative-adaptation-and-imagination" : "traditional-game"));
  const requestedMode = slug(input.gameMode || input.mode || "");
  const mappedModes = [...new Set(inferredGenres.map(genre => GAME_GENRE_TO_BROWSER_MODE[genre]).filter(Boolean))];
  const allGenresHaveBuiltInMode = inferredGenres.every(genre => Object.hasOwn(GAME_GENRE_TO_BROWSER_MODE, genre));
  const inferredMode = requestedMode || (allGenresHaveBuiltInMode && mappedModes.length === 1 ? mappedModes[0] : "custom");
  const inferredScale = /\b(planetary|entire planet|multiple planets|galaxy.?scale)\b/i.test(brief)
    ? "planetary"
    : /\b(massive|vast|huge|big and wild|huge and wild|seamless open world|large world|big world)\b/i.test(brief)
      ? "massive"
      : /\b(persistent|always.?on world|permanent online world)\b/i.test(brief)
        ? "persistent"
        : "project-defined";
  const worldScale = slug(input.worldScale || input.scale || inferredScale);
  const multiplayer = capabilities.multiplayer;
  const requestedLocalPlayerCount = normalizeGameLocalPlayerCount(input.localPlayerCount ?? input.localPlayers ?? 1);
  const localPlayerCount = inferredMode === "board" ? Math.min(2, requestedLocalPlayerCount) : requestedLocalPlayerCount;
  const realismRequested = /\b(realistic|photorealistic|photo.?real|lifelike|true.?to.?life|cinematic realism)\b/i.test([brief, input.artDirection, input.artStyle].filter(Boolean).join(" "));
  const visualFidelity = {
    target: realismRequested ? "realistic" : "creator-directed",
    characterRequirements: realismRequested ? ["consistent character proportions", "detailed faces and expressions", "anatomically coherent movement", "skeletal animation and retargeting"] : ["consistent character identity", "readable silhouettes", "genre-appropriate animation"],
    worldRequirements: realismRequested ? ["physically based materials", "believable lighting and shadows", "detailed environments and terrain", "weather and atmospheric effects", "scale-consistent props"] : ["coherent environment art", "consistent materials and lighting", "clear interactive landmarks"],
    creatureRequirements: /\b(extinct animal|prehistoric|dinosaur|creature|alien|wildlife)\b/i.test(brief) ? ["species-specific anatomy and proportions", "distinct locomotion and behavior", "habitat-appropriate animation", "reference-checked visual design"] : [],
    qualityTarget: realismRequested ? "high" : "adaptive",
    verificationRequired: ["asset consistency", "animation review", "lighting review", "mobile performance budget"]
  };
  const maturity = createGameMaturityProfile(input);
  const threeDProfile = createGame3DProfile({ ...input.threeDProfile, quality: input.threeDProfile?.quality || (realismRequested ? "high" : undefined), camera: input.threeDProfile?.camera || input.camera, worldType: input.threeDProfile?.worldType || (["massive","planetary","persistent"].includes(worldScale) ? "open-world" : undefined), features: input.threeDProfile?.features || input.features });
  const graphNodes = input.sceneGraph?.nodes || (input.sceneBlueprint?.objects || []).map(object => ({
    id: object.id, name: object.name, type: ["water","foliage","particle","light","terrain","trigger","portal","vehicle","character","spawn"].includes(object.type) ? object.type : "mesh",
    transform: { position: { x: object.x, y: object.y, z: object.z }, scale: { x: object.scaleX, y: object.scaleY, z: object.scaleZ } },
    components: { mesh: ["light","trigger","spawn","water","foliage","particle"].includes(object.type) ? null : { primitive: "box" }, material: { baseColor: object.color }, collider: object.solid ? { shape: "box" } : null }
  }));
  const threeDSceneGraph = createGame3DSceneGraph({ name: input.title || "NYX 3D Scene", nodes: graphNodes });
  const skeletons = (Array.isArray(input.skeletons) ? input.skeletons : []).slice(0,128).map(raw => createGame3DSkeleton(raw));
  const skeletonValidation = skeletons.map(skeleton => ({ skeletonId: skeleton.id, ...validateGame3DSkeleton(skeleton) }));
  const levelCampaign = createGameCampaign({ ...(input.levelCampaign || {}), title: input.title || input.levelCampaign?.title || "Untitled NYX Game" });
  const levelCampaignValidation = validateGameCampaign(levelCampaign);
  if (!levelCampaignValidation.valid) throw new Error("Invalid level campaign: " + levelCampaignValidation.errors.join(", "));
  return {
    schemaVersion: 1,
    gameEngineContractVersion: genreSystems.version,
    title: clean(input.title || "Untitled NYX Game", 140),
    brief,
    genres: inferredGenres,
    experienceType: GAME_EXPERIENCE_TYPES.includes(experienceType) ? experienceType : "traditional-game",
    gameMode: inferredMode,
    levelCampaign,
    levelCampaignValidation,
    worldScale,
    camera: clean(input.camera || "choose-best-fit", 80),
    sceneBlueprint: input.sceneBlueprint ? normalizeGameSceneBlueprint(input.sceneBlueprint) : null,
    threeDProfile,
    threeDSceneGraph,
    skeletons,
    skeletonValidation,
    assetManifest: createGame3DAssetManifest(input.assetManifest?.assets || input.assets || []),
    artDirection: clean(input.artDirection || input.artStyle || "derive from creator brief", 300),
    visualFidelity,
    audience: clean(input.audience || input.targetAudience || "creator-defined", 160),
    playerMode: slug(input.playerMode || (localPlayerCount > 1 && input.multiplayer !== true ? "local-cooperative" : multiplayer ? "multiplayer" : "single-player")),
    localPlayerCount,
    localPlayMode: localPlayerCount > 1 ? "same-device-local-co-op" : "single-player",
    multiplayer,
    capabilities,
    runtimeSystems,
    genreSystems,
    targetPlatforms: targetPlatforms.length ? targetPlatforms : ["browser"],
    coreMechanics: stringList(input.coreMechanics || input.mechanics),
    features: stringList(input.features),
    creativeDomains: [...GAME_CREATIVE_DOMAINS],
    sourceUniverse: sourceUniverse || null,
    rightsStatus,
    adaptation,
    maturity,
    monetization: stringList(input.monetization || input.businessModel || ["premium", "free-to-play", "downloadable-content"]),
    accessibility: stringList(input.accessibility || ["remappable controls", "subtitles", "readable interface"]),
    successCriteria: stringList(input.successCriteria || ["playable build", "tested core loop", "player instructions", "export and publishing handoff"])
  };
}

/**
 * Resolve browser-first device requests without confusing Android/desktop
 * browser targets with native APK/desktop application packaging.
 */
export function resolveGameTargetPlatforms({ brief = "", plannerTargets = [] } = {}) {
  const targets = Array.isArray(plannerTargets) ? plannerTargets : [];
  const source = String(brief || "");
  const explicitlyRequestsBrowser = /\b(browser|webgl|web browser|desktop browsers)\b/i.test(source) ||
    targets.some(target => /browser|webgl/i.test(String(target)));
  const requestsCrossDevice = /\b(android|phone|mobile|iphone|ipad|computer|desktop)\b/i.test(source);
  const requests3DBrowser = /\b(3d|third[- ]person|first[- ]person)\b/i.test(source);
  if (explicitlyRequestsBrowser && requestsCrossDevice && requests3DBrowser) return ["browser"];
  return targets.length ? targets : ["browser"];
}

/**
 * Preflight only verifies that a real executor exists for every required
 * capability. Production certification happens later, after the generated
 * candidate passes in-game browser QA and the creator's complete playthrough.
 * Do not require release evidence before a candidate can be generated: that
 * would create a circular gate in which no game can ever reach QA.
 */
export function assessGameBuildPreflight(spec = {}) {
  const assessment = assessGameBuildRequirements(spec);
  const enginePlan = resolveGameEnginePlan(spec, assessment);
  const unavailableAdapters = enginePlan.filter(adapter => adapter.ready !== true);
  const genreDefinitionErrors = (assessment.genreContractValidation?.errors || [])
    .filter(error => !error.startsWith("genre-runtime-not-production-ready:"));
  const blockers = [
    ...unavailableAdapters.map(adapter => "Required engine adapter is not connected: " + adapter.label),
    ...genreDefinitionErrors.map(error => "Game genre contract: " + error.replace(/-/g, " ")),
    ...(!assessment.modeSupported ? ["No complete dedicated runtime profile exists for every requested genre."] : []),
    ...(assessment.unsupportedTargets || []).map(target => "No connected build adapter for target platform: " + target),
    ...(assessment.templateFallbackAllowed !== false ? ["Default template fallback must remain disabled."] : [])
  ];
  return {
    ready: blockers.length === 0,
    status: blockers.length ? "blocked" : "candidate-generation-allowed",
    blockers: [...new Set(blockers)],
    enginePlan,
    releaseAssessment: assessment,
    releaseCertified: assessment.professionalReady === true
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
  const unsupportedGenres = [...new Set([...(spec.genreSystems?.unsupportedGenres || []), ...genres.filter(genre => !describeGameGenreEngine(genre).supported)])];
  const modeSupported = genres.length > 0 && unsupportedGenres.length === 0 &&
    (spec.genreSystems?.profiles || []).length === genres.length &&
    spec.genreSystems.profiles.every(profile => profile.profileStatus === "defined" && Boolean(profile.runtimeAdapterId));
  const massiveWorld = ["massive", "planetary", "persistent"].includes(spec.worldScale);
  // Starter/prototype renderers are not finished-game engines and must never be
  // offered as substitutes for a creator's requested production build.
  const browser3DStarterAvailable = false;
  const browserAdaptationStarterAvailable = false;
  const needsEngineAdapter = true;
  const blockers = [];
  if (requires3D) blockers.push("production 3D engine and high-fidelity asset pipeline: authored/imported environment assets, detailed human and creature models, robust animation and retargeting, physically based materials and lighting, advanced physics, level streaming, and mobile/desktop performance verification");
  if (requiresMultiplayer) blockers.push("authoritative server, networking, accounts and synchronization");
  if (nativeTargets.length) blockers.push("platform SDK, packaging, signing and device acceptance tests");
  if (!modeSupported) blockers.push("specialized gameplay engine for requested genres: " + (unsupportedGenres.join(", ") || spec.gameMode || "custom mechanics"));
  if (spec.worldScale === "massive" || spec.worldScale === "planetary" || spec.worldScale === "persistent") {
    blockers.push("streaming world architecture, performance budgets and persistent data services");
  }
  if (spec.sourceUniverse && !["licensed", "creator-owned", "public-domain", "permission-granted"].includes(spec.rightsStatus)) {
    blockers.push("documented adaptation rights before commercial distribution");
  }
  const assessment = {
    modeSupported,
    browser2DStarterAvailable: false,
    browser3DStarterAvailable,
    browserAdaptationStarterAvailable,
    requiresEngineAdapter: needsEngineAdapter,
    adapterRequirements: [...new Set([...blockers, "all six game production workstreams must be implemented and live-verified"])],
    unsupportedTargets: nativeTargets,
    status: "production-engine-required",
    detectedCapabilities: spec.capabilities || inferGameCapabilities(spec.brief || "", spec),
    note: "NYX will not generate or save a prototype, starter, reskin or default template. A finished game is created only after its dedicated genre engine and all six production workstreams pass."
  };
  assessment.productionWorkstreams = buildGameProductionWorkstreams(spec, assessment);
  assessment.genreContractValidation = validateGameGenreProductionContract(spec.genreSystems || {});
  assessment.genreProductionReady = assessment.genreContractValidation.valid &&
    spec.genreSystems?.productionReady === true;
  assessment.genreProductionBlockers = assessment.genreContractValidation.errors.map(error =>
    "Game genre contract: " + error.replace(/-/g, " ")
  );
  assessment.templateFallbackAllowed = false;
  assessment.professionalReady = assessment.genreProductionReady &&
    assessment.productionWorkstreams.every(item => !item.required || item.status === "verified");
  assessment.productionReadiness = assessment.professionalReady ? "verified" :
    assessment.productionWorkstreams.some(item => item.required && item.status === "implementation-required")
      ? "implementation-required"
      : "awaiting-verification";
  return assessment;
}

export function buildGameProductionPlan(spec = {}, assessment = assessGameBuildRequirements(spec)) {
  const capabilities = assessment.detectedCapabilities || spec.capabilities || {};
  const yes = value => value ? "Required" : "Optional / not detected";
  const enginePlan = resolveGameEnginePlan(spec, assessment);
  const rows = [
    ["Core gameplay and player loop", "movement, objectives, progression, feedback, fail/win states"],
    ["World and level systems", "world layout, traversal, encounters, interactables, environmental rules"],
    ["Characters and AI", "player identity, NPCs, enemies, allies, behaviour trees or state machines"],
    ["Combat and equipment", "fictional weapons, abilities, damage rules, inventory and balancing"],
    ["Vehicles and traversal", "vehicle handling, camera, collisions, boarding and physics"],
    ["Story and cinematic systems", "episodes, cutscenes, dialogue, branching choices and continuity"],
    ["Simulation and economy", "world state, resources, schedules, crafting, trading and persistence"],
    ["Multiplayer and live services", "sessions, authoritative state, matchmaking, moderation and anti-cheat"],
    ["Audio and accessibility", "music, sound effects, captions, remappable input and assist options"],
    ["Release and business", "build verification, store assets, pricing, rights, launch and analytics"]
  ];
  return [
    "# Game production blueprint: " + clean(spec.title || "Untitled NYX Game", 140),
    "",
    "## Creator's idea",
    clean(spec.brief || "No brief supplied.", 12000),
    "",
    ...(spec.adaptation?.enabled ? [buildGameAdaptationPlan(spec.adaptation), ""] : []),
    "## Interpreted creative direction",
    "- Genres / formats: " + stringList(spec.genres).join(", "),
    "- Experience: " + clean(spec.experienceType || "traditional-game", 80),
    "- Platforms: " + stringList(spec.targetPlatforms).join(", "),
    "- World scale: " + clean(spec.worldScale || "project-defined", 80),
    "- Player mode: " + clean(spec.playerMode || "single-player", 80),
    "",
    "## Detected systems",
    ...Object.entries(capabilities).map(([key, value]) => "- " + key + ": " + yes(value)),
    "",
    "## Genre-specific gameplay architecture",
    "- Resolved genres: " + stringList(spec.genreSystems?.genres || spec.genres).join(", "),
    "- Core gameplay loop: " + stringList(spec.genreSystems?.combinedLoop).join(" → "),
    "- Required mechanics: " + stringList(spec.genreSystems?.requiredMechanics).join(", "),
    "- State model: " + stringList(spec.genreSystems?.stateModel).join(", "),
    "- Player actions: " + stringList(spec.genreSystems?.inputActions).join(", "),
    "- Specialist adapters: " + stringList(spec.genreSystems?.specialistAdapters).join(", "),
    "- Creator-defined mechanics preserved: " + stringList(spec.genreSystems?.creatorDefinedMechanics).join(", "),
    "",
    "## Runtime system coverage",
    ...((spec.runtimeSystems || inferGameRuntimeSystems(spec)).map(id => {
      const module = GAME_RUNTIME_SYSTEMS.find(item => item.id === id);
      return "- " + (module?.label || id) + " — " + (module?.runtime ? "gameplay logic available" : "renderer or specialist adapter required");
    })),
    "- Runtime scope: deterministic gameplay state and rules; visual rendering, advanced physics and authoritative online services are separate adapters.",
    "",
    "## Engine and adapter plan",
    ...enginePlan.map(adapter => "- " + adapter.label + " — " + (adapter.ready ? "connected" : "required; not connected") + " — " + adapter.capabilities.join(", ")),
    "",
    "## Production workstreams",
    ...rows.map(([name, scope]) => "- [ ] " + name + " — " + scope),
    "",
    "## Build readiness",
    "- Status: " + assessment.status,
    "- Finished browser game available: " + (assessment.browser2DStarterAvailable ? "yes" : "no"),
    "- Engine adapters required: " + (assessment.requiresEngineAdapter ? "yes" : "no"),
    "- 3D engine foundation: " + (assessment.browser3DStarterAvailable ? "production-ready" : "not certified for finished-game release"),
    ...(assessment.adapterRequirements || []).map(item => "- Adapter requirement: " + item),
    "",
    "## Six shared production workstreams",
    ...((assessment.productionWorkstreams || buildGameProductionWorkstreams(spec, assessment)).map(item =>
      "- " + item.label + ": " + (item.required ? item.status : "not required") +
      (item.missingAdapters.length ? " — missing adapters: " + item.missingAdapters.join(", ") : "") +
      (item.adaptersRequiringUpgrade.length ? " — production upgrades required: " + item.adaptersRequiringUpgrade.join(", ") : "") +
      ". Acceptance: " + item.acceptanceCriteria.join("; ")
    )),
    "- Professional release readiness: " + (assessment.professionalReady ? "verified" : "not certified") +
      ". A connected engine foundation is not evidence of a finished professional game.",
    "",
    "## Delivery gates",
    "1. Confirm the interpreted game loop and convert it into an implementation specification.",
    "2. Select the engine and adapters from required rendering, physics, AI, audio, networking and platform capabilities.",
    "3. Build the complete creator-directed game using dedicated genre rules, authored assets, AI, physics, audio, progression and save systems. Do not substitute a prototype or starter.",
    "4. Test controls, objectives, edge cases, performance, accessibility and save/load behaviour.",
    "5. Produce a release candidate, player guide, platform package and publishing handoff.",
    "",
    "- Treat named games as high-level genre references only; create original characters, maps, missions, assets and story unless the creator has the necessary adaptation rights.",
    "",
    "## Adaptability rule",
    "Do not reject a novel game idea because its genre or mechanics are not in a fixed list. Preserve the creator's brief, infer the required systems, select or request the appropriate engine adapters, and report exactly what can be built now versus what still needs implementation or external services."
  ].join("\n");
}

export function buildGamePlayerGuide(spec = {}, options = {}) {
  const platforms = Array.isArray(spec.targetPlatforms) ? spec.targetPlatforms : ["browser"];
  const controls = options.controls || {};
  const adaptationGame = spec.experienceType === "creative-adaptation-and-imagination" || spec.genres?.includes("creative-adaptation-and-imagination") || Boolean(spec.adaptation?.sourceType && spec.adaptation.sourceType !== "original-world");
  const keyboard = controls.keyboard || (adaptationGame ? ["Choose a story action using the on-screen choices (mouse, touch or keyboard focus).", "Select Restart story to replay and explore another path."] : [
    ...(spec.capabilities?.threeDimensional ? ["Move: W/A/S/D or arrow keys in the 3D world", "Jump: Space or the on-screen Jump button", "Drag the 3D world to orbit the camera; scroll to zoom."] : ["Move: WASD or arrow keys"]),
    ...(spec.gameMode === "shooter" ? ["Fire: Space"] : []),
    ...(spec.gameMode === "horror" ? ["Flashlight: F", "Hide / emerge: H", "Interact / escape: E"] : []),
    ...(spec.gameMode === "runner" || spec.gameMode === "platformer" ? ["Jump: W, Up Arrow or Space"] : []),
    ...(Number(spec.localPlayerCount) > 1 ? ["Local co-op: Player 1 uses WASD, Player 2 uses the arrow keys, Players 3–4 use IJKL and TFGH; additional seats use connected gamepads."] : []),
    "Restart: select the Restart control below the game"
  ]);
  const touch = controls.touch || (adaptationGame ? ["Tap a story choice to decide what happens next.", "Tap Restart story to replay and discover another ending."] : [
    "Tap the on-screen directional controls to move",
    ...(spec.gameMode === "shooter" ? ["Tap Fire / Action to shoot"] : []),
    ...(spec.gameMode === "horror" ? ["Tap Flashlight on/off to conserve battery", "Tap Hide / emerge when the creature is close", "Tap Interact / escape at the exit after finding all three keys"] : []),
    "Tap Restart to begin again"
  ]);
  const gameTitle = clean(spec.title || "Your game", 140);
  const defaultObjectives = adaptationGame
    ? ["Explore the opening, collect story traits, and make decisions that shape the route.", "Reach an ending, then replay to discover different choices and consequences."]
    : spec.capabilities?.threeDimensional
      ? ["Explore the world and complete the authored objectives.", "Avoid hazards and hostile entities; collisions may reduce health.", "Complete the chapter objectives and reach the authored ending."]
    : spec.gameMode === "horror"
      ? ["Find all three keys and reach the exit to escape.", "Use the flashlight to see, conserve its battery, and hide to avoid the stalking creature.", "Keep noise low so the creature does not close in."]
    : spec.gameMode === "shooter"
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
    ...(Number(spec.localPlayerCount) > 1 ? ["Local gamepad input is wired through the browser Gamepad API; verify each connected controller on the target device before release."] : ["Controller support is included only when the delivered build explicitly lists tested controller mappings."]),
    "",
    "## Objectives and rules",
    ...(objectives.length ? objectives.map(item => "- " + item) : ["- Follow the objectives and on-screen prompts in the game."]),
    "",
    "## Save, pause and accessibility",
    "- Play Station can autosave verified 2D/3D browser-game progress to private NYX Project Files when signed in and online; standalone offline exports do not sync cloud progress.",
    "- Pause, subtitles, remappable controls and other accessibility features depend on the features confirmed in the delivered build.",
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
  const rightsRequired = Boolean(spec.adaptation?.rightsReviewRequired) || (Boolean(spec.sourceUniverse) &&
    !["licensed", "creator-owned", "public-domain", "permission-granted"].includes(spec.rightsStatus));
  return [
    "# Publishing and earning plan: " + clean(spec.title || "Untitled NYX Game", 140),
    "",
    "## Suggested distribution destinations",
    ...destinations.map(item => "- " + item + (MARKETPLACE_PORTALS[item] ? " — " + MARKETPLACE_PORTALS[item] : "")),
    "",
    "## Release preparation",
    "- Confirm the final target platform and its current technical and store requirements.",
    "- Produce and reopen the release build; test installation, startup, controls, save behaviour and performance on target devices.",
    "- Prepare the store capsule, screenshots, gameplay trailer, short description, full description, tags and accessibility notes.",
    "- Set an age rating and disclose online interaction, user-generated content, purchases and data collection accurately.",
    ...(spec.maturity?.mature ? ["- MATURE CONTENT: disclose the configured rating (" + clean(spec.maturity.ageRating || "unrated", 20) + "), scene-level descriptors and age gate; verify the destination store accepts this content before submission."] : ["- Confirm whether any scene needs a maturity rating or content warning before release."]),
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
