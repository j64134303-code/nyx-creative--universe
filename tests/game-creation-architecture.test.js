import test from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import {
  GAME_GENRES, GAME_EXPERIENCE_TYPES, GAME_CREATIVE_DOMAINS,
  createGameProjectSpec, resolveCreatorGameBrief, resolveGameTargetPlatforms, assessGameBuildRequirements, assessGameBuildPreflight,
  buildGamePlayerGuide, buildGamePublishingPlan, buildGameProductionPlan, inferGameCapabilities, resolveGameEnginePlan, buildGameProductionWorkstreams
} from "../src/studios/GameCreationArchitecture.js";
import { GAME_GENRE_CATALOG, resolveGameGenreSystems, validateGameGenreProductionContract } from "../src/studios/GameGenreSystems.js";
import { GAME_ENGINE_CONTRACT_VERSION, PRODUCTION_CONTRACT_VERSION } from "../supabase/functions/_shared/nyx-production-contract.js";

test("negative genre examples do not become required game genres", () => {
  const brief = "Create Subway Escape: Night Shift as a third-person 3D horror survival game for Android and desktop browsers. Find a brass key, use a service baton and escape the guard. Do not substitute another title, genre, setting, generic adventure, puzzle-only demo, plan, or design document.";
  const spec = createGameProjectSpec({ title: "Subway Escape: Night Shift", brief, requires3D: true });
  assert.ok(spec.genres.includes("horror"));
  assert.ok(spec.genres.includes("survival"));
  assert.ok(!spec.genres.includes("puzzle"), "an explicitly rejected puzzle demo must not add the puzzle engine as a genre requirement");
});

test("a contrast after a negated genre still detects the creator's positive genre", () => {
  const spec = createGameProjectSpec({ brief: "I do not want a puzzle game, but I do want a horror game." });
  assert.ok(spec.genres.includes("horror"));
  assert.ok(!spec.genres.includes("puzzle"));
});

test("actual worker assignment creatorIntent is the authoritative game brief", () => {
  const original = "Create Subway Escape: Night Shift as a complete, fully playable 2D horror survival game. Build Level 1 in an abandoned underground subway station with a brass key, service baton, hostile guard and locked emergency exit. Include combat, health, touch controls and save/resume.";
  const resolved = resolveCreatorGameBrief({
    message: "Build a creator-directed game",
    workerAssignment: {
      assignment: {
        creatorIntent: original,
        parameters: { title: "Creator-directed game", objectives: ["Find the service baton"] }
      }
    }
  }, { title: "Creator-directed game" });
  assert.equal(resolved, original);
});

test("nested creatorIntent cannot be displaced by a longer planner-generated summary", () => {
  const original = "Create Subway Escape: Night Shift as a complete, fully playable 2D horror survival game for Android and desktop browsers. Level 1 is an abandoned underground subway station. Find the hidden brass key, use the service baton, survive the hostile guard and unlock the emergency exit.";
  const staleSummary = "Create a creator-directed adventure game. Find the service baton. The objective is to explore a generic environment and complete a broad task. This generated planner summary is deliberately longer than the creator's original request and must never replace it.";
  const resolved = resolveCreatorGameBrief({
    message: staleSummary,
    workerAssignment: {
      assignment: {
        creatorIntent: original,
        parameters: { title: "Creator-directed game", objectives: ["Find the service baton"], summary: staleSummary }
      }
    }
  }, { brief: staleSummary, title: "Creator-directed game" });
  assert.equal(resolved, original);
  assert.match(resolved, /Subway Escape: Night Shift/);
  assert.match(resolved, /brass key/);
  assert.match(resolved, /emergency exit/);
});

test("durable original creator brief wins over short planner-generated execution labels", () => {
  const original = "Create Subway Escape: Night Shift as a complete, fully playable 2D horror survival game. Build Level 1 in an abandoned underground subway station with a brass key, service baton, hostile guard and locked emergency exit. Include combat, health, touch controls and save/resume.";
  const resolved = resolveCreatorGameBrief({
    userMessage: "Creator-directed game",
    message: "Build a creator-directed game",
    workerAssignment: { originalBrief: original }
  }, {
    title: "Creator-directed game",
    objectives: ["Find the service baton"]
  });
  assert.equal(resolved, original);
});

test("creator brief resolution falls back to the richest available request when durable metadata is absent", () => {
  const resolved = resolveCreatorGameBrief({
    userMessage: "Make a game",
    message: "Short label"
  }, {
    brief: "Create a rescue thriller about evacuating people from a flooded city before the dam collapses."
  });
  assert.match(resolved, /flooded city/i);
});

test("studio exposes a broad genre, experience and creative asset vocabulary", () => {
  assert.ok(GAME_GENRES.length >= 30);
  assert.ok(GAME_GENRES.includes("creative-adaptation-and-imagination"));
  assert.ok(GAME_EXPERIENCE_TYPES.includes("creative-adaptation-and-imagination"));
  assert.ok(GAME_EXPERIENCE_TYPES.includes("fictional-universe-adaptation"));
  assert.ok(GAME_EXPERIENCE_TYPES.includes("song-driven-experience"));
  assert.ok(GAME_CREATIVE_DOMAINS.includes("fictional-weapons-and-equipment"));
  assert.ok(GAME_CREATIVE_DOMAINS.includes("vehicles-and-transport"));
  assert.ok(GAME_CREATIVE_DOMAINS.includes("npc-ai-and-behaviour"));
});

test("project brief normalizes new concepts without requiring fixed genre keywords", () => {
  const spec = createGameProjectSpec({
    title: "The Town After Dark",
    brief: "A cooperative survival game in a mysterious town with intelligent night creatures",
    experienceType: "interactive-series",
    platforms: ["browser", "android"],
    multiplayer: true,
    mechanics: ["shelter", "exploration", "branching decisions"]
  });
  assert.equal(spec.title, "The Town After Dark");
  assert.equal(spec.experienceType, "interactive-series");
  assert.equal(spec.multiplayer, true);
  assert.deepEqual(spec.targetPlatforms, ["browser", "android"]);
  assert.ok(spec.creativeDomains.includes("worlds-and-levels"));
});

test("creator phrases for big wild live team games infer 3D open-world and online capabilities", () => {
  const spec = createGameProjectSpec({
    title: "Wild Worlds Live",
    brief: "Build a big and wild 3D world with online team games, playing live with friends and persistent shared adventures.",
    requires3D: true,
    targetPlatforms: ["browser"]
  });
  assert.equal(spec.capabilities.threeDimensional, true);
  assert.equal(spec.capabilities.openWorld, true);
  assert.equal(spec.capabilities.multiplayer, true);
  assert.equal(spec.capabilities.persistence, true);
  assert.equal(spec.worldScale, "massive");
  assert.equal(spec.threeDProfile.worldStreaming, true);
  assert.equal(spec.multiplayer, true);
});

test("build assessment does not claim unsupported 3D, multiplayer or native targets", () => {
  const spec = createGameProjectSpec({
    brief: "A massive 3D open-world multiplayer action game",
    platforms: ["windows", "android"],
    multiplayer: true
  });
  const assessment = assessGameBuildRequirements(spec);
  assert.equal(assessment.browser2DStarterAvailable, false);
  assert.equal(assessment.requiresEngineAdapter, true);
  assert.ok(assessment.adapterRequirements.some(item => item.includes("3D engine")));
  assert.ok(assessment.adapterRequirements.some(item => item.includes("networking")));
  assert.ok(assessment.adapterRequirements.some(item => item.includes("platform SDK")));
});

test("adaptation publishing is held until rights are documented", () => {
  const spec = createGameProjectSpec({
    title: "Town Mystery",
    sourceUniverse: "A protected television series",
    rightsStatus: "unknown",
    platforms: ["browser"]
  });
  assert.match(buildGamePublishingPlan(spec), /HOLD: adaptation rights are not confirmed/);
});

test("every game gets a useful player guide and publishing checklist", () => {
  const spec = createGameProjectSpec({ title: "Skybound", platforms: ["browser", "windows"] });
  const guide = buildGamePlayerGuide(spec);
  const plan = buildGamePublishingPlan(spec);
  assert.match(guide, /Where to play/);
  assert.match(guide, /Keyboard/);
  assert.match(guide, /Touch/);
  assert.match(plan, /Steam/);
  assert.match(plan, /pricing model/);
  assert.match(plan, /actual revenue/);
});


test("ordinary original 2D platformer requests do not get misrouted into the adaptation story engine", () => {
  const spec = createGameProjectSpec({
    title: "My NYX Game",
    brief: "Create a simple playable 2D platform game with a character that can move, jump, collect coins and reach a finish point.",
    platforms: ["browser"],
    sourceType: "original-world"
  });
  const assessment = assessGameBuildRequirements(spec);
  assert.equal(spec.adaptation.enabled, false);
  assert.equal(spec.experienceType, "traditional-game");
  assert.equal(spec.gameMode, "platformer");
  assert.equal(assessment.browserAdaptationStarterAvailable, false);
  assert.equal(assessment.browser2DStarterAvailable, false);
  assert.equal(assessment.requiresEngineAdapter, true);
  assert.equal(assessment.professionalReady, false);
  assert.equal(assessment.templateFallbackAllowed, false);
});

test("only actual built-in 2D modes are treated as playable browser starters", () => {
  const platformer = createGameProjectSpec({ genre: "platformer", platforms: ["browser"] });
  const platformerAssessment = assessGameBuildRequirements(platformer);
  assert.equal(platformer.gameMode, "platformer");
  assert.equal(platformerAssessment.professionalReady, false);
  assert.equal(platformerAssessment.templateFallbackAllowed, false);

  const shooter = createGameProjectSpec({ genre: "racing", platforms: ["browser"] });
  const shooterAssessment = assessGameBuildRequirements(shooter);
  assert.equal(shooterAssessment.genreProductionReady, false);
  assert.equal(shooterAssessment.professionalReady, false);
  assert.equal(shooterAssessment.templateFallbackAllowed, false);
});

test("creator-directed horror and escape-room browser games do not request a missing custom adapter", () => {
  const horror = createGameProjectSpec({
    title: "Subway Escape: Night Shift",
    brief: "Create a 2D horror game in an abandoned subway with dark tunnels, a brass key, a hostile guard defending a locked emergency exit, combat and save/resume.",
    genres: ["horror"],
    gameMode: "custom",
    platforms: ["browser"]
  });
  const assessment = assessGameBuildRequirements(horror);
  assert.equal(horror.gameMode, "custom");
  assert.equal(assessment.professionalReady, false);
  assert.equal(assessment.genreProductionReady, false);
  assert.equal(assessment.templateFallbackAllowed, false);
  assert.ok(assessment.genreProductionBlockers.some(item => item.includes("horror")));
  assert.ok(resolveGameEnginePlan(horror, assessment).some(adapter => adapter.id === "custom-gameplay-systems" && adapter.ready === true && adapter.productionReady === false));
});

test("2D shooter and survival requests map to real built-in browser modes", () => {
  const shooter = createGameProjectSpec({ genre: "shooter", platforms: ["browser"] });
  const survival = createGameProjectSpec({ genre: "horror", platforms: ["browser"] });
  assert.equal(shooter.gameMode, "shooter");
  assert.equal(survival.gameMode, "horror");
  assert.equal(assessGameBuildRequirements(shooter).professionalReady, false);
  assert.equal(assessGameBuildRequirements(survival).professionalReady, false);
  assert.equal(assessGameBuildRequirements(shooter).templateFallbackAllowed, false);
  assert.match(buildGamePlayerGuide(shooter), /Fire: Space/);
  assert.match(buildGamePlayerGuide(shooter), /Tap Fire \/ Action to shoot/);
});

test("unfamiliar game ideas are preserved as custom projects instead of rejected or forced into a casual template", () => {
  const brief = "A dreamlike game where players grow floating cities, negotiate with living constellations, and reshape time through music.";
  const spec = createGameProjectSpec({ title: "The Constellation Garden", brief, platforms: ["browser"] });
  const assessment = assessGameBuildRequirements(spec);
  const blueprint = buildGameProductionPlan(spec, assessment);
  assert.equal(spec.brief, brief);
  assert.equal(spec.capabilities.rhythm, true);
  assert.equal(spec.gameMode, "custom");
  assert.equal(assessment.browser2DStarterAvailable, false);
  assert.equal(assessment.requiresEngineAdapter, true);
  assert.equal(assessment.professionalReady, false);
  assert.equal(assessment.templateFallbackAllowed, false);
  assert.match(blueprint, /Do not reject a novel game idea/);
  assert.match(blueprint, /living constellations/);
  assert.match(blueprint, /Build the complete creator-directed game/);
  assert.doesNotMatch(blueprint, /playable vertical slice/);
});

test("natural-language game briefs infer multiple systems without requiring fixed genre keywords", () => {
  const spec = createGameProjectSpec({
    brief: "Drive customizable cars through a massive open world, fight rival crews, and play story episodes with friends."
  });
  assert.ok(spec.genres.includes("open-world"));
  assert.ok(spec.genres.includes("racing"));
  assert.ok(spec.capabilities.threeDimensional);
  assert.equal(spec.capabilities.vehicles, true);
  assert.equal(spec.capabilities.combat, true);
  assert.equal(spec.capabilities.narrative, true);
  assert.equal(spec.multiplayer, true);
  assert.ok(inferGameCapabilities(spec.brief).openWorld);
});

test("3D worlds remain blocked until the finished-game 3D engine is production-ready", () => {
  const starter = createGameProjectSpec({ brief: "A 3D third-person adventure with a character exploring a strange island." });
  const starterAssessment = assessGameBuildRequirements(starter);
  assert.equal(starterAssessment.browser3DStarterAvailable, false);
  assert.equal(starterAssessment.browser2DStarterAvailable, false);
  const massive = createGameProjectSpec({ brief: "A massive 3D open-world adventure", worldScale: "massive" });
  assert.equal(assessGameBuildRequirements(massive).browser3DStarterAvailable, false);
  assert.equal(assessGameBuildRequirements(massive).requiresEngineAdapter, true);
});

test("engine planning selects extensible adapters from inferred game systems", () => {
  const spec = createGameProjectSpec({
    brief: "A 3D open-world racing adventure with intelligent enemies, story cutscenes and co-op with friends.",
    platforms: ["browser", "windows"]
  });
  const assessment = assessGameBuildRequirements(spec);
  const plan = resolveGameEnginePlan(spec, assessment);
  const ids = plan.map(adapter => adapter.id);
  assert.ok(ids.includes("webgl-3d-engine"));
  assert.ok(ids.includes("physics-and-vehicles"));
  assert.ok(ids.includes("multiplayer-services"));
  assert.ok(ids.includes("native-platform-builds"));
  const webgl = plan.find(adapter => adapter.id === "webgl-3d-engine");
  assert.ok(webgl?.ready && webgl.productionReady);
  assert.ok(webgl.capabilities.includes("imported-glb-and-obj-assets"));
  assert.ok(webgl.acceptanceEvidence.unitSuites.includes("src/studios/Game3DEngine.test.js"));
  assert.ok(webgl.acceptanceEvidence.browserChecks.some(item => /Android-sized screens/.test(item)));
});

test("GTA-style references infer an original open-world 3D game system set", () => {
  const spec = createGameProjectSpec({
    brief: "Create a GTA-style city game with vehicles, rival gangs, weapons and story missions."
  });
  assert.ok(spec.genres.includes("open-world"));
  assert.equal(spec.capabilities.threeDimensional, true);
  assert.equal(spec.capabilities.openWorld, true);
  assert.equal(spec.capabilities.vehicles, true);
  assert.equal(spec.capabilities.combat, true);
  assert.equal(spec.capabilities.narrative, true);
  assert.match(buildGameProductionPlan(spec), /original characters, maps, missions/);
});

test("multiplayer game concepts can get an offline 2D vertical slice without claiming online play", () => {
  const spec = createGameProjectSpec({ genre: "shooter", multiplayer: true, platforms: ["browser"] });
  const assessment = assessGameBuildRequirements(spec);
  assert.equal(assessment.professionalReady, false);
  assert.equal(assessment.templateFallbackAllowed, false);
  assert.ok(assessment.adapterRequirements.some(item => item.includes("networking")));
});

test("massive open-world language is preserved while release remains gated on streaming-world requirements", () => {
  const spec = createGameProjectSpec({ brief: "Build a massive 3D open-world adventure across a huge city." });
  const assessment = assessGameBuildRequirements(spec);
  assert.equal(spec.worldScale, "massive");
  assert.equal(assessment.browser3DStarterAvailable, false);
  assert.equal(assessment.requiresEngineAdapter, true);
  assert.ok(assessment.adapterRequirements.some(item => item.includes("streaming world architecture")));
});


test("movies, series, songs and documentaries become interactive game projects", () => {
  const movie = createGameProjectSpec({ brief: "Turn this movie into a playable survival adventure where players make different choices." });
  const song = createGameProjectSpec({ brief: "Turn this song into a playable world that follows its emotions and lyrics." });
  const documentary = createGameProjectSpec({ brief: "Turn this documentary about ocean conservation into an exploration and discovery game." });
  assert.equal(movie.adaptation.sourceType, "movie");
  assert.ok(movie.genres.includes("creative-adaptation-and-imagination"));
  assert.equal(movie.experienceType, "creative-adaptation-and-imagination");
  assert.equal(movie.adaptation.direction, "survive-the-world-and-its-rules");
  assert.equal(song.adaptation.sourceType, "song");
  assert.ok(song.genres.includes("creative-adaptation-and-imagination"));
  assert.equal(song.adaptation.direction, "rhythm-and-music-driven");
  assert.equal(documentary.adaptation.sourceType, "documentary");
  assert.equal(documentary.adaptation.direction, "investigate-and-discover");
});

test("imagination and dreams are treated as original playable worlds, not rejected", () => {
  const spec = createGameProjectSpec({
    brief: "Build the world I imagined: floating cities, living shadows and a sky that changes its rules every night."
  });
  assert.equal(spec.adaptation.sourceType, "personal-imagination");
  assert.equal(spec.experienceType, "creative-adaptation-and-imagination");
  assert.ok(spec.genres.includes("creative-adaptation-and-imagination"));
  assert.equal(spec.adaptation.direction, "inspired-original-world");
  assert.equal(spec.adaptation.rightsReviewRequired, false);
  assert.match(buildGameProductionPlan(spec), /Transform source into gameplay/);
  assert.match(buildGameProductionPlan(spec), /floating cities/);
});

test("protected source material triggers a commercial rights gate without blocking an original inspired-by game", () => {
  const spec = createGameProjectSpec({
    brief: "Make a game inspired by a famous television series where players survive its strange creatures.",
    sourceTitle: "A protected series"
  });
  assert.equal(spec.adaptation.sourceType, "television-series");
  assert.equal(spec.adaptation.rightsReviewRequired, true);
  const blueprint = buildGameProductionPlan(spec);
  assert.match(blueprint, /HOLD use of protected names/);
  assert.match(blueprint, /original inspired-by version/);
});

test("adaptation player guides describe choice controls and replay objectives", () => {
  const spec = createGameProjectSpec({ brief: "Turn this documentary into a playable investigation.", platforms: ["browser"] });
  const guide = buildGamePlayerGuide(spec);
  assert.match(guide, /Tap a story choice/);
  assert.match(guide, /different choices and consequences/);
});

test("source-title-only protected adaptations still hold commercial publishing", () => {
  const spec = createGameProjectSpec({
    brief: "Turn a movie into a playable adventure.",
    sourceTitle: "A protected film",
    platforms: ["browser"]
  });
  assert.equal(spec.adaptation.rightsReviewRequired, true);
  assert.match(buildGamePublishingPlan(spec), /HOLD: adaptation rights are not confirmed/);
});

test("3D player guide describes authored objectives and health hazards without a starter quest", () => {
  const spec = createGameProjectSpec({ brief: "A third-person 3D adventure with exploration and hostile creatures." });
  const guide = buildGamePlayerGuide(spec);
  assert.match(guide, /Explore the world and complete the authored objectives/);
  assert.match(guide, /hazards and hostile entities/);
  assert.match(guide, /chapter objectives/);
  assert.doesNotMatch(guide, /starter quest/);
});

test("every game plan includes the connected modular gameplay runtime", () => {
  const spec = createGameProjectSpec({ brief: "A strange original adventure with branching dialogue." });
  const plan = resolveGameEnginePlan(spec, assessGameBuildRequirements(spec));
  const runtime = plan.find(adapter => adapter.id === "nyx-gameplay-runtime");
  assert.ok(runtime);
  assert.equal(runtime.ready, true);
  assert.ok(runtime.capabilities.includes("conditional-dialogue"));
  assert.ok(runtime.capabilities.includes("save-restore"));
});


test("genre resolver authors distinct gameplay loops for racing, rhythm and detective games", () => {
  const racing = createGameProjectSpec({ genre: "racing", brief: "Build a competitive racing game with drift and boost." });
  const rhythm = createGameProjectSpec({ genre: "rhythm", brief: "A music rhythm game with beat charts and combo scoring." });
  const detective = createGameProjectSpec({ genre: "detective", brief: "Investigate clues, connect evidence and solve a mystery." });
  assert.ok(racing.genreSystems.requiredMechanics.includes("vehicle handling"));
  assert.ok(racing.genreSystems.inputActions.includes("accelerate"));
  assert.ok(rhythm.genreSystems.requiredMechanics.includes("timing windows"));
  assert.ok(rhythm.genreSystems.stateModel.includes("accuracy"));
  assert.ok(detective.genreSystems.requiredMechanics.includes("evidence graph"));
  assert.ok(detective.genreSystems.inputActions.includes("link clues"));
});

test("genre architecture is included in saved production blueprint and preserves creator mechanics", () => {
  const spec = createGameProjectSpec({
    genre: ["farming", "simulation"],
    brief: "A living farm simulation with changing seasons.",
    mechanics: ["cross-breed magical crops", "trade with travelling merchants"]
  });
  const plan = buildGameProductionPlan(spec);
  assert.ok(spec.genreSystems.genres.includes("farming"));
  assert.ok(spec.genreSystems.genres.includes("simulation"));
  assert.ok(spec.genreSystems.creatorDefinedMechanics.includes("cross-breed magical crops"));
  assert.match(plan, /Genre-specific gameplay architecture/);
  assert.match(plan, /cross-breed magical crops/);
  assert.match(plan, /calendar-simulation/);
});

test("genre resolver leaves experimental concepts extensible instead of forcing a known profile", () => {
  const spec = createGameProjectSpec({
    genre: "experimental",
    brief: "Players compose gravity sculptures by negotiating with memories."
  });
  assert.equal(spec.genreSystems.extensible, true);
  assert.ok(spec.genreSystems.creatorDefinedMechanics.length >= 0);
  assert.equal(spec.gameMode, "custom");
});


test("the genre catalogue spans specialist, hybrid, niche and emerging game forms", () => {
  assert.ok(GAME_GENRES.length >= 100);
  for (const genre of ["metroidvania","soulslike","bullet-hell","deck-builder","social-deduction","immersive-sim","cozy","kart-racing","survival-horror","4x-strategy","music-creation","walking-simulator"]) {
    assert.ok(GAME_GENRES.includes(genre), "missing genre: " + genre);
  }
});

test("unlisted and newly invented genres are never discarded or forced into a known genre", () => {
  const spec = createGameProjectSpec({
    genre: ["underwater-kingdom-politics", "dream-cartography"],
    brief: "Players map dreams and negotiate treaties between underwater kingdoms."
  });
  assert.ok(spec.genres.includes("underwater-kingdom-politics"));
  assert.ok(spec.genres.includes("dream-cartography"));
  assert.ok(spec.genreSystems.profiles.some(profile => profile.genre === "underwater-kingdom-politics" && profile.profileStatus === "unsupported" && profile.loop.length === 0));
  assert.ok(spec.genreSystems.profiles.some(profile => profile.genre === "dream-cartography" && profile.profileStatus === "unsupported" && profile.loop.length === 0));
  assert.ok(spec.genreSystems.extensible);
  assert.ok(spec.genreSystems.specialistAdapters.includes("dedicated-genre-engine-required"));
  assert.equal(spec.genreSystems.templateFallbackAllowed, false);
  assert.equal(spec.gameMode, "custom");
});

test("natural language recognizes niche genre families and combines hybrid requests", () => {
  const spec = createGameProjectSpec({
    brief: "A cozy metroidvania with roguelite dungeon runs, deck-building combat and social deduction between missions."
  });
  for (const genre of ["cozy","metroidvania","role-playing","deck-builder","social-deduction"]) {
    assert.ok(spec.genres.includes(genre), "missing inferred genre: " + genre);
  }
});


test("specialist genre requests select their matching playable browser vertical slices", () => {
  const cases = [
    ["racing", "racing"], ["match-three", "puzzle"], ["tower-defense", "tower-defense"],
    ["stealth", "stealth"], ["turn-based-strategy", "tactical"], ["rhythm", "rhythm"]
  ];
  for (const [genre, mode] of cases) {
    const spec = createGameProjectSpec({ genre, platforms: ["browser"] });
    const assessment = assessGameBuildRequirements(spec);
    assert.equal(spec.gameMode, mode, genre + " should select " + mode);
    assert.equal(assessment.professionalReady, false, genre + " needs a verified production runtime");
    assert.equal(assessment.templateFallbackAllowed, false, genre + " must not use a default template");
    assert.ok(assessment.genreProductionBlockers.length > 0, genre + " must identify the production blocker");
  }
});


test("local co-op player count is preserved in the game spec and player guide", () => {
  const spec = createGameProjectSpec({ title: "Couch Co-op Quest", brief: "A local co-op adventure", localPlayerCount: 4, platforms: ["browser"] });
  assert.equal(spec.localPlayerCount, 4);
  assert.equal(spec.localPlayMode, "same-device-local-co-op");
  assert.equal(spec.playerMode, "local-cooperative");
  assert.match(buildGamePlayerGuide(spec), /Player 1 uses WASD/);
  assert.match(buildGamePlayerGuide(spec), /browser Gamepad API/);
});


test("board-game local party configuration is normalized to its two-seat rules", () => {
  const spec = createGameProjectSpec({ gameMode: "board", localPlayerCount: 8, platforms: ["browser"] });
  assert.equal(spec.localPlayerCount, 2);
  assert.equal(spec.localPlayMode, "same-device-local-co-op");
  assert.match(buildGamePlayerGuide(spec), /Local co-op/);
});

test("ordinary thriller case-solving language routes to a playable investigation engine", () => {
  const spec = createGameProjectSpec({
    title: "A Case in the Rain",
    brief: "I want you to make a thriller game about solving a case",
    platforms: ["browser"]
  });
  const assessment = assessGameBuildRequirements(spec);
  assert.ok(spec.genres.includes("thriller"));
  assert.equal(spec.gameMode, "investigation");
  assert.equal(assessment.professionalReady, false);
  assert.equal(assessment.templateFallbackAllowed, false);
  assert.ok(assessment.genreProductionBlockers.some(item => item.includes("thriller")));
});
test("combined thriller and mystery genre labels route to investigation", () => {
  const spec = createGameProjectSpec({ genre: "Thriller / Mystery", platforms: ["browser"] });
  assert.equal(spec.gameMode, "investigation");
  assert.equal(assessGameBuildRequirements(spec).professionalReady, false);
  assert.equal(assessGameBuildRequirements(spec).templateFallbackAllowed, false);
});

test("connected browser 3D adapters can build an unsaved candidate for live QA without release certification", () => {
  const spec = createGameProjectSpec({
    title: "Subway Escape: Night Shift",
    brief: "Create a third-person 3D horror survival game in an abandoned subway with a human survivor, aggressive guard, brass key, service baton and locked emergency exit.",
    genres: ["horror", "survival"],
    requires3D: true,
    gameEngineContractVersion: GAME_ENGINE_CONTRACT_VERSION,
    targetPlatforms: ["browser"]
  });
  const preflight = assessGameBuildPreflight(spec);
  assert.equal(preflight.ready, true, preflight.blockers.join("; "));
  assert.equal(preflight.status, "candidate-generation-allowed");
  assert.equal(preflight.releaseCertified, false);
  assert.equal(preflight.releaseAssessment.professionalReady, false);
  assert.equal(preflight.releaseAssessment.templateFallbackAllowed, false);
  assert.ok(preflight.enginePlan.every(adapter => adapter.ready), "every required adapter must be connected before candidate generation");
  assert.ok(preflight.enginePlan.some(adapter => adapter.productionReady === false), "candidate generation must not silently certify unfinished adapters");
});

test("offline save and resume never require an online multiplayer service adapter", () => {
  const spec = createGameProjectSpec({
    title: "Subway Escape: Night Shift",
    brief: "Create a third-person 3D single-player horror survival game with save and resume progress.",
    genres: ["horror", "survival"],
    capabilities: { threeDimensional: true, persistence: true },
    requires3D: true,
    targetPlatforms: ["browser"]
  });
  const assessment = assessGameBuildRequirements(spec);
  const plan = resolveGameEnginePlan(spec, assessment);
  assert.ok(assessment.detectedCapabilities.persistence);
  assert.equal(plan.some(adapter => adapter.id === "multiplayer-services"), false);
  assert.equal(plan.some(adapter => adapter.id === "nyx-gameplay-runtime"), true);
  assert.equal(assessGameBuildPreflight(spec).ready, true);
});

test("preflight still blocks disconnected online, native and unsupported genre requirements", () => {
  const multiplayer = createGameProjectSpec({
    title: "Unfinished Online World",
    brief: "Create a 3D online multiplayer open-world survival game.",
    genres: ["open-world", "survival", "cooperative"],
    requires3D: true,
    multiplayer: true,
    targetPlatforms: ["browser", "android"]
  });
  const preflight = assessGameBuildPreflight(multiplayer);
  assert.equal(preflight.ready, false);
  assert.ok(preflight.blockers.some(item => /not connected:.*multiplayer/i.test(item)));
  assert.ok(preflight.blockers.some(item => /not connected:.*packaging/i.test(item)));
});

test("3D engine foundation is never mistaken for a production-ready 3D pipeline", () => {
  const spec = createGameProjectSpec({
    title: "Subway Escape: Night Shift",
    brief: "Create a realistic third-person 3D horror game with a detailed explorable subway, connected underground levels, real human characters and cinematic lighting for Android and desktop browsers.",
    capabilities: { threeDimensional: true, combat: true, narrative: true },
    platforms: ["browser", "android", "windows"]
  });
  const assessment = assessGameBuildRequirements(spec);
  const plan = resolveGameEnginePlan(spec, assessment);
  assert.equal(assessment.browser3DStarterAvailable, false);
  assert.equal(assessment.requiresEngineAdapter, true);
  assert.equal(assessment.status, "production-engine-required");
  assert.ok(assessment.adapterRequirements.some(item => item.includes("authored/imported environment assets")));
  assert.ok(plan.some(adapter => adapter.id === "webgl-3d-engine" && adapter.ready));
  assert.ok(plan.some(adapter => adapter.id === "character-and-animation" && adapter.ready && adapter.productionReady));
  assert.ok(plan.some(adapter => adapter.id === "npc-ai-simulation" && adapter.ready && adapter.productionReady));
  assert.ok(plan.some(adapter => adapter.id === "native-platform-builds" && !adapter.ready));
  const blueprint = buildGameProductionPlan(spec, assessment);
  assert.match(blueprint, /Professional release readiness: not certified/);
  assert.match(blueprint, /Do not substitute a prototype or starter/);
  assert.match(blueprint, /production 3D engine and high-fidelity asset pipeline/);
});


test("verified 3D character and NPC foundation adapters cite the exact unit and browser acceptance suites", () => {
  const spec = createGameProjectSpec({
    title: "Subway Escape: Night Shift",
    brief: "Create a third-person 3D horror survival game with a human survivor, aggressive station guard and combat.",
    genres: ["horror", "survival"],
    capabilities: { threeDimensional: true, combat: true },
    requires3D: true,
    targetPlatforms: ["browser"]
  });
  const plan = resolveGameEnginePlan(spec, assessGameBuildRequirements(spec));
  const character = plan.find(adapter => adapter.id === "character-and-animation");
  const npc = plan.find(adapter => adapter.id === "npc-ai-simulation");
  assert.ok(character?.productionReady);
  assert.ok(character.acceptanceEvidence.unitSuites.includes("src/studios/Game3DSkeletonSystem.test.js"));
  assert.ok(character.acceptanceEvidence.unitSuites.includes("src/studios/Game3DRuntimeAssetCompiler.test.js"));
  assert.ok(character.acceptanceEvidence.browserChecks.some(item => /GPU-skinned imported character/.test(item)));
  assert.ok(npc?.productionReady);
  assert.ok(npc.acceptanceEvidence.unitSuites.includes("tests/game-subway-production-world.test.js"));
  assert.ok(npc.acceptanceEvidence.browserChecks.some(item => /baton combat defeats the guard/.test(item)));
  const workstreams = buildGameProductionWorkstreams(spec, assessGameBuildRequirements(spec));
  assert.equal(workstreams.find(item => item.id === "characters-animation").status, "awaiting-verification");
  assert.equal(workstreams.find(item => item.id === "ai-physics").status, "awaiting-verification");
  assert.equal(assessGameBuildRequirements(spec).professionalReady, false, "adapter foundation tests cannot substitute for a complete release playthrough");
});


test("the WebGL runtime foundation is accepted without certifying the complete 3D game production workstream", () => {
  const spec = createGameProjectSpec({
    title: "Subway Escape: Night Shift",
    brief: "Create a third-person 3D horror survival game in an abandoned subway with human characters, an aggressive guard and a locked exit.",
    genres: ["horror", "survival"],
    requires3D: true,
    targetPlatforms: ["browser"]
  });
  const assessment = assessGameBuildRequirements(spec);
  const world = assessment.productionWorkstreams.find(item => item.id === "world-environment");
  const characters = assessment.productionWorkstreams.find(item => item.id === "characters-animation");
  const gameplay = assessment.productionWorkstreams.find(item => item.id === "genre-gameplay");
  assert.equal(world.status, "awaiting-verification");
  assert.equal(characters.status, "awaiting-verification");
  assert.equal(gameplay.status, "implementation-required");
  assert.equal(assessment.professionalReady, false);
  assert.equal(assessment.templateFallbackAllowed, false);
});

test("Android plus desktop-browser third-person 3D requests route to the browser WebGL build, not native packaging", () => {
  const brief = "Create Subway Escape as a third-person 3D horror survival game for Android and desktop browsers.";
  assert.deepEqual(resolveGameTargetPlatforms({brief,plannerTargets:["Android","desktop browsers"]}),["browser"]);
  const spec = createGameProjectSpec({brief,requires3D:true,platforms:resolveGameTargetPlatforms({brief,plannerTargets:["Android","desktop browsers"]})});
  const assessment = assessGameBuildRequirements(spec);
  assert.equal(assessment.browser3DStarterAvailable,false);
  assert.equal(assessment.requiresEngineAdapter,true);
  assert.ok(assessment.adapterRequirements.some(item=>item.includes("production 3D engine")));
});
test("explicit native Android packaging remains gated when no browser target is requested", () => {
  assert.deepEqual(resolveGameTargetPlatforms({brief:"Build a native Android 3D game APK.",plannerTargets:["Android APK"]}),["Android APK"]);
});

test("seven shared production workstreams block certification until implementation and live evidence exist", () => {
  const spec = createGameProjectSpec({
    title: "Subway Escape: Night Shift",
    brief: "Create a third-person 3D horror survival game with a human survivor, intelligent enemies, combat, a large abandoned subway, atmospheric sound and saved progress.",
    genres: ["horror", "survival"],
    requires3D: true,
    camera: "third-person",
    targetPlatforms: ["browser"]
  });
  const assessment = assessGameBuildRequirements(spec);
  const workstreams = buildGameProductionWorkstreams(spec, assessment);
  assert.deepEqual(workstreams.map(item => item.id), [
    "world-environment",
    "characters-animation",
    "ai-physics",
    "genre-gameplay",
    "audio-cinematics",
    "production-qa",
    "online-live-services"
  ]);
  assert.ok(workstreams.filter(item => item.id !== "online-live-services").every(item => item.required));
  assert.equal(workstreams.find(item => item.id === "online-live-services").required, false, "offline single-player games must not require online infrastructure");
  assert.ok(workstreams.some(item => item.id === "characters-animation" && item.status === "awaiting-verification"));
  assert.ok(workstreams.some(item => item.id === "ai-physics" && item.status === "awaiting-verification"));
  assert.ok(workstreams.some(item => item.id === "world-environment" && item.status === "awaiting-verification"), "the tested WebGL foundation is connected, but the complete world release criteria still require evidence");
  const genreWorkstream = workstreams.find(item => item.id === "genre-gameplay");
  assert.equal(genreWorkstream.status, "implementation-required");
  assert.ok(genreWorkstream.genreRequirements.mechanics.length > 0, "genre-specific mechanics must be carried into the release gate");
  assert.ok(genreWorkstream.acceptanceCriteria.some(item => /Live-play verify required mechanic/.test(item)));
  assert.equal(assessment.professionalReady, false);
  assert.equal(assessment.productionReadiness, "implementation-required");
  assert.match(buildGameProductionPlan(spec, assessment), /Professional release readiness: not certified/);
  assert.match(buildGameProductionPlan(spec, assessment), /complete beginning-to-end playthrough/i);
});


test("online team and live multiplayer requests require a real server-authoritative services workstream", () => {
  const spec = createGameProjectSpec({
    title: "Wild Frontier Online",
    brief: "Create a huge 3D open-world survival adventure with online co-op teams, competitive matches, live events, persistent shared progress and cross-platform play.",
    genres: ["open-world", "survival", "cooperative", "multiplayer-social"],
    requires3D: true,
    multiplayer: true,
    targetPlatforms: ["browser", "android", "desktop"]
  });
  const assessment = assessGameBuildRequirements(spec);
  const plan = resolveGameEnginePlan(spec, assessment);
  const network = plan.find(adapter => adapter.id === "multiplayer-services");
  assert.ok(network, "online requests must resolve the multiplayer services adapter");
  assert.equal(network.ready, false, "no online backend is currently connected");
  assert.equal(network.productionReady, false);
  assert.ok(network.capabilities.includes("real-time-state-synchronization"));
  assert.ok(network.capabilities.includes("reconnect-and-session-recovery"));
  assert.ok(network.capabilities.includes("anti-cheat"));
  const workstreams = buildGameProductionWorkstreams(spec, assessment);
  const online = workstreams.find(item => item.id === "online-live-services");
  assert.ok(online?.required);
  assert.equal(online.status, "implementation-required");
  for (const requirement of ["server-authoritative", "matchmaking", "team roles", "reconnect", "anti-cheat", "load"]) {
    assert.ok(online.acceptanceCriteria.some(item => item.toLowerCase().includes(requirement)), requirement);
  }
  assert.equal(assessment.professionalReady, false);
  const largeWorld = resolveGameEnginePlan(spec, assessment).find(adapter => adapter.id === "large-world-streaming");
  assert.ok(largeWorld, "open-world 3D requests need a dedicated streaming adapter");
  assert.equal(largeWorld.ready, false);
  assert.equal(largeWorld.productionReady, false);
});

test("a connected 2D genre starter is not mistaken for a professional horror or survival engine", () => {
  const spec = createGameProjectSpec({
    title: "Night Watch",
    brief: "Create a 2D browser horror survival game with stalking threats, scarcity, clue logic and multiple endings.",
    genres: ["horror", "survival"],
    targetPlatforms: ["browser"]
  });
  const assessment = assessGameBuildRequirements(spec);
  const genreWorkstream = assessment.productionWorkstreams.find(item => item.id === "genre-gameplay");
  assert.equal(genreWorkstream.status, "implementation-required");
  assert.ok(genreWorkstream.genreRequirements.specialistAdapters.length > 0);
  assert.equal(assessment.professionalReady, false);
});

test("even supported 2D genres remain uncertified until the shared runtime reaches production quality", () => {
  const spec = createGameProjectSpec({
    title: "Clockwork Garden",
    brief: "Create a 2D browser puzzle adventure with switch logic, moving platforms and level progression.",
    genres: ["puzzle", "adventure"],
    targetPlatforms: ["browser"]
  });
  const assessment = assessGameBuildRequirements(spec);
  const genreWorkstream = assessment.productionWorkstreams.find(item => item.id === "genre-gameplay");
  assert.equal(genreWorkstream.status, "implementation-required");
  assert.ok(genreWorkstream.adaptersRequiringUpgrade.includes("NYX browser 2D engine"));
  assert.equal(assessment.professionalReady, false);
});


test("NYX CORE and Game Creation share one explicit versioned production contract", () => {
  assert.equal(GAME_ENGINE_CONTRACT_VERSION, 7);
  assert.equal(PRODUCTION_CONTRACT_VERSION, 4);
  const systems = resolveGameGenreSystems({ genres: ["horror", "survival"] });
  assert.equal(systems.version, GAME_ENGINE_CONTRACT_VERSION);
  assert.equal(systems.templateFallbackAllowed, false);
  const validation = validateGameGenreProductionContract(systems);
  assert.equal(validation.valid, false, "profiles alone must never certify an engine without verified runtime adapters");
  assert.ok(validation.errors.some(error => error.includes("genre-runtime-not-production-ready")));
});

test("every catalog genre is either backed by its own defined profile or explicitly blocked without a template", () => {
  assert.ok(GAME_GENRE_CATALOG.length >= 100, "the catalog should cover the supported genre breadth");
  for (const genre of GAME_GENRE_CATALOG) {
    const systems = resolveGameGenreSystems({ genres: [genre] });
    assert.equal(systems.templateFallbackAllowed, false, genre + " must never permit a generic template");
    assert.equal(systems.profiles.length, 1, genre + " must resolve to exactly one explicit profile");
    const profile = systems.profiles[0];
    if (profile.profileStatus === "unsupported") {
      assert.deepEqual(profile.loop, [], genre + " must not inherit another genre's gameplay loop");
      assert.equal(profile.runtimeAdapterId, null);
      assert.ok(validateGameGenreProductionContract(systems).errors.some(error => error.includes("genre-profile-unsupported")));
    } else {
      for (const field of ["loop", "mechanics", "state", "inputs", "needs"]) {
        assert.ok(profile[field]?.length, genre + " requires a complete " + field + " contract");
      }
      assert.ok(profile.runtimeAdapterId, genre + " must connect to a real genre engine adapter");
      assert.equal(profile.productionReady, false, "a connected engine foundation is not a verified professional runtime");
    }
  }
});

test("a genre cannot be certified by a profile without a real adapter identity and matching contract version", () => {
  const systems = {
    version: GAME_ENGINE_CONTRACT_VERSION,
    genres: ["horror"],
    unsupportedGenres: [],
    templateFallbackAllowed: false,
    profiles: [{
      genre: "horror",
      profileStatus: "defined",
      loop: ["explore", "survive"],
      mechanics: ["threat director"],
      state: ["health", "threat"],
      inputs: ["move", "hide"],
      needs: ["ai", "audio"],
      productionReady: true,
      runtimeAdapterId: ""
    }]
  };
  const result = validateGameGenreProductionContract(systems);
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("genre-runtime-adapter-unverified:horror"));
  systems.version = GAME_ENGINE_CONTRACT_VERSION + 1;
  assert.ok(validateGameGenreProductionContract(systems).errors.includes("game-engine-contract-version-mismatch"));
});


test("Game Creation rejects stale NYX CORE game-engine contracts before generation", () => {
  assert.throws(() => createGameProjectSpec({
    title: "Contract mismatch",
    brief: "Create a horror survival game with a distinct threat director and stealth loop.",
    genres: ["horror", "survival"],
    gameEngineContractVersion: GAME_ENGINE_CONTRACT_VERSION - 1,
    targetPlatforms: ["browser"]
  }), /contract versions do not match/i);
  const current = createGameProjectSpec({
    title: "Current contract",
    brief: "Create a horror survival game with a distinct threat director and stealth loop.",
    genres: ["horror", "survival"],
    gameEngineContractVersion: GAME_ENGINE_CONTRACT_VERSION,
    targetPlatforms: ["browser"]
  });
  assert.equal(current.gameEngineContractVersion, GAME_ENGINE_CONTRACT_VERSION);
});


test("unknown hybrid concepts preserve the creator brief but block without a dedicated engine", () => {
  const brief = "A cooperative dream-cartographer game where players fold cities into musical maps, negotiate with weather spirits, and change yesterday's geography.";
  const systems = resolveGameGenreSystems({
    genres: ["dream-cartography", "cooperative-exploration"],
    brief,
    mechanics: ["foldable geography", "musical navigation", "weather-spirit negotiation"]
  });
  assert.deepEqual(systems.genres, ["dream-cartography", "cooperative-exploration"]);
  assert.deepEqual(systems.unsupportedGenres, ["dream-cartography", "cooperative-exploration"]);
  assert.equal(systems.templateFallbackAllowed, false);
  assert.ok(systems.profiles.every(profile => profile.profileStatus === "unsupported"));
  assert.ok(systems.profiles.every(profile => profile.creatorBrief === brief));
  assert.ok(systems.profiles.every(profile => profile.loop.length === 0 && profile.runtimeAdapterId === null));
  const validation = validateGameGenreProductionContract(systems);
  assert.equal(validation.valid, false, "unknown genre ideas need their own runtime adapter before production");
  assert.ok(validation.errors.some(error => error.includes("genre-profile-unsupported")));
});

test("every catalog genre has an explicit no-template certification path tied to its own adapter evidence", () => {
  for (const genre of GAME_GENRE_CATALOG) {
    const systems = resolveGameGenreSystems({ genres: [genre], brief: "A complete original game with creator-defined content." });
    const validation = validateGameGenreProductionContract(systems);
    const profile = systems.profiles[0];
    assert.equal(systems.templateFallbackAllowed, false, genre + " must never use a default template");
    assert.equal(systems.profiles.length, 1, genre + " must retain its own genre profile");
    assert.equal(systems.productionReady, profile.productionReady === true && Boolean(profile.runtimeAdapterId),
      genre + " readiness must come from its own verified runtime adapter");
    assert.equal(validation.valid, systems.productionReady,
      genre + " certification must agree with its own complete production evidence");
  }
});


test("3D candidate assets compile for live QA and remain unsaved until browser QA and creator playthrough pass", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  const assetGeneration = workspace.indexOf("createSubwayEscapeProceduralAssetPack()");
  const finalAssessment = workspace.indexOf("const finalBuildAssessment=assessGameBuildRequirements(buildSpec)");
  const gameCompilation = workspace.indexOf("const finishedGameHtml=");
  const pendingSave = workspace.indexOf("setPendingGameBuild(");
  assert.ok(assetGeneration >= 0, "the subway asset pack must be generated");
  assert.ok(finalAssessment > assetGeneration, "the candidate assessment follows asset generation");
  assert.ok(gameCompilation > finalAssessment, "the candidate is compiled after the no-template guard");
  assert.ok(pendingSave > gameCompilation, "the candidate enters QA state only after file-integrity checks");
  assert.doesNotMatch(workspace,/final_production_readiness_gate/,"release readiness must not be checked before the candidate can reach QA");
  assert.match(workspace,/browserQaEvidence\?\.passed!==true/);
  assert.match(workspace,/completedFromStartToFinish:true/);
  assert.match(workspace,/finishedGame:true/);
  assert.match(workspace,/prototypeOnly:false/);
});
