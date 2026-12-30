import test from "node:test";
import assert from "node:assert/strict";
import { createGameHtml, GAME_MODES } from "../src/studios/GameStudioEngine.js";
import { createGameProjectSpec, assessGameBuildRequirements, resolveGameEnginePlan } from "../src/studios/GameCreationArchitecture.js";

const samples = [
  ["platformer", "Create a 2D platform game with jumping and platforms."],
  ["rescue", "Create a rescue mission to locate stranded survivors and evacuate them safely."],
  ["puzzle", "Create a 2D sliding tile puzzle with numbered tiles."],
  ["racing", "Create a 2D arcade racing game with steering and laps."],
  ["stealth", "Create a 2D stealth game where I avoid guards and detection."],
  ["tactical", "Create a turn-based tactical strategy game."],
  ["rhythm", "Create a rhythm game with beat timing and combos."],
  ["management", "Create a farming management game with crops and coins."],
  ["board", "Create a local two-player board game."],
  ["fighting", "Create a 2D fighting duel with health and guarding."],
  ["investigation", "Create a detective mystery investigation game."],
  ["horror", "Create a psychological horror game with unreliable memories and a creature stalking the player."]
];

test("Level 1 natural-language genre requests resolve to their playable 2D engines", () => {
  for (const [expectedMode, brief] of samples) {
    const spec = createGameProjectSpec({ title: "Genre matrix", brief, targetPlatforms: ["browser"] });
    assert.equal(spec.gameMode, expectedMode, brief);
    const assessment = assessGameBuildRequirements(spec);
    assert.equal(assessment.browser2DStarterAvailable, true, brief);
    assert.equal(assessment.requiresEngineAdapter, false, brief);
  }
});

test("every registered Level 1 browser 2D mode produces a standalone parseable game", () => {
  for (const { id } of GAME_MODES) {
    const html = createGameHtml({ title: "Level 1 " + id, mode: id, instructions: "Play and complete the game." });
    assert.match(html, /<html lang="en">/i, id + " must be a standalone HTML document");
    assert.match(html, /<button/i, id + " must expose playable controls");
    if (id !== "investigation") {
      assert.match(html, /NYX_GAME_PROGRESS/, id + " must emit progress");
      assert.match(html, /NYX_GAME_RESTORE_PROGRESS/, id + " must restore progress");
    }
    const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)];
    assert.ok(scripts.length > 0, id + " must include a game script");
    for (const script of scripts) {
      assert.doesNotThrow(() => new Function(script[1]), id + " game script must parse");
    }
  }
});

test("specialist 2D modes produce distinct gameplay builds", () => {
  const modes = ["racing", "puzzle", "tower-defense", "stealth", "tactical", "rhythm", "management", "board", "fighting", "investigation", "rescue"];
  const outputs = new Map(modes.map(mode => [mode, createGameHtml({ title: "Same title", mode })]));
  for (const [mode, html] of outputs) {
    assert.ok(html.length > 2500, mode + " must contain a substantive playable implementation");
    assert.match(html, /<script[^>]*>/i, mode + " must contain executable game logic");
  }
  assert.equal(new Set(outputs.values()).size, modes.length, "each specialist mode must produce its own implementation");
});


test("rescue-adventure uses its own playable rescue and evacuation engine", () => {
  const spec = createGameProjectSpec({
    title: "Stormfront Rescue",
    brief: "Create a rescue mission: locate three stranded survivors, escort each one to an evacuation zone, avoid flood and fire hazards, manage health and finish before the evacuation window closes.",
    genre: "rescue-adventure",
    targetPlatforms: ["browser"]
  });
  assert.equal(spec.gameMode, "rescue");
  const assessment = assessGameBuildRequirements(spec);
  assert.equal(assessment.modeSupported, true);
  assert.equal(assessment.browser2DStarterAvailable, true);
  assert.equal(assessment.requiresEngineAdapter, false);
  const html = createGameHtml({ title: spec.title, mode: spec.gameMode, instructions: spec.brief });
  for (const marker of ["EVACUATION", "RESCUE / EVACUATE", "FLOOD SURGE", "NYX_GAME_PROGRESS", "NYX_GAME_RESTORE_PROGRESS", 'mode:"rescue"']) {
    assert.ok(html.includes(marker), "rescue build must include " + marker);
  }
  const scriptStart = html.indexOf("<script>");
  const scriptEnd = html.indexOf("</script>");
  const script = scriptStart >= 0 && scriptEnd > scriptStart ? html.slice(scriptStart + 8, scriptEnd) : "";
  assert.ok(script, "rescue build must include an executable game script");
  assert.doesNotThrow(() => new Function(script), "rescue gameplay script must parse");
});

test("Level 1 recognizes horror, police, serial-killer and experimental subgenres without falsely claiming a finished engine", () => {
  const cases = [
    ["police-procedural", "Create a cop game about patrols, evidence and solving crimes."],
    ["police-simulation", "Create a police department management simulation."],
    ["time-loop", "Create a time loop game where each day repeats with changed clues."],
    ["surreal-experimental", "Create a surreal experimental game with unusual reality-bending rules."]
  ];
  const horrorSpec = createGameProjectSpec({ title: "Horror adapter", brief: "Create a psychological horror game with a flashlight, hiding and a stalking creature.", targetPlatforms: ["browser"] });
  assert.equal(horrorSpec.gameMode, "horror");
  assert.equal(assessGameBuildRequirements(horrorSpec).requiresEngineAdapter, false);
  for (const [genre, brief] of cases) {
    const spec = createGameProjectSpec({ title: "Special genre recognition", brief, targetPlatforms: ["browser"] });
    assert.ok(spec.genres.includes(genre), genre + " must be recognized from natural language");
    const assessment = assessGameBuildRequirements(spec);
    assert.equal(assessment.genreAccepted, true, genre + " must be accepted even when it has no fixed catalogue entry");
    if (genre === "time-loop") {
      assert.equal(assessment.requiresEngineAdapter, true, "time-loop mechanics need an actual timeline system");
      assert.ok(assessment.capabilityGaps.some(item => item.id === "time-loop-state"));
    } else if (genre === "police-procedural") {
      assert.equal(assessment.requiresEngineAdapter, false, "patrol and evidence mechanics map to connected systems");
    } else {
      assert.equal(assessment.requiresEngineAdapter, false, genre + " must enter creator-directed design instead of being rejected by genre name");
      assert.equal(assessment.requiresDesignDecomposition, true, genre + " still needs its specific gameplay loop decomposed");
    }
  }
});

test("thriller subgenres route to the dedicated investigation engine", () => {
  const cases = [
    ["thriller", "Create a tense thriller with clues and suspects."],
    ["crime-thriller", "Create a crime thriller with forensic evidence and a culprit."],
    ["serial-killer-thriller", "Create a serial killer investigation thriller."]
  ];
  for (const [genre, brief] of cases) {
    const spec = createGameProjectSpec({ title: "Thriller routing", brief, genre, targetPlatforms: ["browser"] });
    assert.equal(spec.gameMode, "investigation", genre + " must use the investigation engine");
    const assessment = assessGameBuildRequirements(spec);
    assert.equal(assessment.requiresEngineAdapter, false, genre + " must not request an unavailable genre adapter");
    assert.equal(assessment.modeSupported, true, genre + " must be backed by a playable browser mode");
  }
});

test("Level 1 recognizes the expanded game universe without falsely claiming missing engines", () => {
  const cases = [
    ["escape-room", "Build a multi-room escape room with hidden clues and combination locks."],
    ["role-playing", "Create a fantasy RPG with character classes, quests, inventory and leveling."],
    ["tank-combat", "Make a tank combat game with armored vehicles and fictional missile weapons."],
    ["alien-survival", "Create an alien survival game on a hostile planet."],
    ["extinct-animal-world", "Build a realistic prehistoric world with extinct animals and dinosaurs."],
    ["rescue-adventure", "Create a rescue game saving survivors after a disaster."],
    ["villain-simulator", "Let me play as the villain and build a fictional empire."]
  ];
  for (const [genre, brief] of cases) {
    const spec = createGameProjectSpec({ title: "Expanded universe", brief, targetPlatforms: ["browser"] });
    assert.ok(spec.genres.includes(genre), genre + " must be recognized");
    const assessment = assessGameBuildRequirements(spec);
    if (genre === "escape-room") {
      assert.equal(spec.gameMode, "escape-room");
      assert.equal(assessment.requiresEngineAdapter, false, "escape room now has a dedicated built-in gameplay engine");
    } else if (genre === "rescue-adventure") {
      assert.equal(spec.gameMode, "rescue");
      assert.equal(assessment.requiresEngineAdapter, false, "rescue now has a dedicated playable evacuation engine");
    } else if (genre === "tank-combat") {
      assert.equal(assessment.requiresEngineAdapter, true, "armored vehicle combat needs advanced physics and turret systems");
      assert.ok(assessment.capabilityGaps.some(item => item.id === "armored-vehicle-combat"));
    } else if (genre === "role-playing") {
      assert.equal(assessment.requiresEngineAdapter, false, "quests and inventory already map to connected RPG foundations");
      assert.equal(assessment.gameplayCapabilityReady, true);
    } else {
      assert.equal(assessment.genreAccepted, true);
      assert.equal(assessment.requiresEngineAdapter, false, genre + " must not be rejected solely because its label is unfamiliar");
      assert.equal(assessment.requiresDesignDecomposition, true, genre + " needs its own mechanic loop before production");
    }
  }
});

test("unlisted and invented genres enter the creator-directed hybrid design path without being dropped", () => {
  const spec = createGameProjectSpec({
    title: "Invented Genre",
    brief: "Create a browser game in a genre called storm-cartographer: players chart living weather, negotiate with cloud creatures, and reshape routes through a floating world.",
    genre: "storm-cartographer",
    mechanics: ["living weather simulation", "negotiation with cloud creatures", "player-authored route shaping"],
    targetPlatforms: ["browser"]
  });
  assert.deepEqual(spec.genres, ["storm-cartographer"]);
  assert.equal(spec.gameMode, "custom");
  assert.equal(spec.genreSystems.extensible, true);
  assert.ok(spec.genreSystems.creatorDefinedMechanics.includes("living weather simulation"));
  assert.ok(spec.genreSystems.creatorDefinedMechanics.includes("negotiation with cloud creatures"));
  const assessment = assessGameBuildRequirements(spec);
  assert.equal(assessment.creatorDirectedBrowserStarterAvailable, true);
  assert.equal(assessment.browser2DStarterAvailable, true);
  assert.equal(assessment.modeSupported, true);
  assert.equal(assessment.requiresEngineAdapter, true);
  assert.equal(assessment.genrePolicy, "open-ended");
  assert.equal(assessment.genreAccepted, true);
  assert.ok(assessment.unmappedGenres.includes("storm-cartographer"));
  assert.equal(spec.capabilityPlan.genreMapping[0].mappingStatus, "creator-defined-decomposition");
  assert.ok(spec.capabilityPlan.implementedCapabilities.some(item => item.id === "dynamic-weather-and-climate" && item.ready));
  assert.ok(assessment.capabilityGaps.some(item => /negotiation/i.test(item.label)));
  assert.equal(assessment.status, "creator-directed-starter-plus-capability-work-required");
  assert.match(assessment.note, /accepts unfamiliar and hybrid genres/);
});


test("hybrid 2D, 2.5D, 3D, cinematic and simulation requests are composed without overstating readiness", () => {
  const spec = createGameProjectSpec({
    title: "Many Worlds",
    brief: "Create a hybrid 2D and 3D cinematic survival simulation with hunger, thirst, dynamic weather, NPC companions and branching dialogue.",
    genres: ["survival", "weather-weaving"],
    dimensions: ["2D", "2.5D", "3D"],
    targetPlatforms: ["browser"]
  });
  const assessment = assessGameBuildRequirements(spec);
  assert.equal(assessment.genrePolicy, "open-ended");
  assert.equal(assessment.genreAccepted, true);
  assert.deepEqual(spec.capabilityPlan.dimensionPlan.requested, ["2d", "2.5d", "3d"]);
  assert.equal(spec.capabilityPlan.dimensionPlan.hybrid, true);
  assert.equal(spec.capabilityPlan.dimensionPlan.cinematicLayer, true);
  assert.equal(spec.capabilityPlan.dimensionPlan.simulationLayer, true);
  assert.equal(spec.capabilityPlan.dimensionPlan.renderers.find(item => item.mode === "2d").ready, true);
  assert.equal(spec.capabilityPlan.dimensionPlan.renderers.find(item => item.mode === "2.5d").ready, true);
  assert.equal(spec.capabilityPlan.dimensionPlan.renderers.find(item => item.mode === "3d").availability, "browser-prototype");
  assert.equal(assessment.browser3DStarterAvailable, true);
  assert.equal(assessment.requiresEngineAdapter, true);
  const enginePlan = resolveGameEnginePlan(spec, assessment);
  for (const id of ["nyx-canvas-2d", "nyx-2-5d-composition", "webgl-3d-engine", "cinematic-audio-pipeline"]) {
    assert.ok(enginePlan.some(adapter => adapter.id === id), "hybrid engine plan must include " + id);
  }
  assert.ok(spec.capabilityPlan.implementedCapabilities.some(item => item.id === "survival-needs" && item.ready));
  assert.equal(assessment.dimensionWorkRequired.includes("2.5d"), false);
  assert.ok(assessment.dimensionWorkRequired.includes("3d"));
});


test("an unfamiliar genre without mechanics is accepted and routed to design decomposition instead of rejection", () => {
  const spec = createGameProjectSpec({
    title: "Dream Weaving",
    brief: "Create an original dream-weaving experience set in a world made from shifting dreams.",
    genre: "dream-weaving",
    targetPlatforms: ["browser"]
  });
  const assessment = assessGameBuildRequirements(spec);
  assert.equal(assessment.genreAccepted, true);
  assert.equal(assessment.genrePolicy, "open-ended");
  assert.equal(assessment.modeSupported, true);
  assert.equal(assessment.creatorDirectedBrowserStarterAvailable, true);
  assert.equal(assessment.requiresEngineAdapter, false, "an unfamiliar label alone must not be treated as a missing engine");
  assert.equal(assessment.requiresDesignDecomposition, true);
  assert.equal(assessment.gameplayCapabilityReady, false);
  assert.equal(assessment.status, "creator-directed-design-required");
});

test("rescue capability is composed with a registered specialist engine", () => {
  const spec = createGameProjectSpec({
    title: "Coastal Evacuation",
    brief: "Locate and rescue stranded people, escort them to an evacuation point before the flood arrives.",
    genres: ["rescue-adventure"],
    targetPlatforms: ["browser"]
  });
  const assessment = assessGameBuildRequirements(spec);
  assert.ok(spec.capabilityPlan.implementedCapabilities.some(item => item.id === "rescue-and-evacuation" && item.specialistMode === "rescue"));
  assert.equal(assessment.capabilityGaps.some(item => item.id === "rescue-and-evacuation"), false);
});

test("unknown mechanics remain visible as explicit implementation work rather than being silently discarded", () => {
  const spec = createGameProjectSpec({
    title: "Cloud Choir",
    brief: "Create an interactive world where players conduct cloud creatures through musical weather patterns.",
    genre: "cloud-choir",
    mechanics: ["conduct creature harmonies", "weather changes based on musical chords"],
    targetPlatforms: ["browser"]
  });
  const assessment = assessGameBuildRequirements(spec);
  assert.equal(assessment.genreAccepted, true);
  assert.ok(assessment.capabilityGaps.some(item => item.id === "music-composition-and-harmony"));
  assert.ok(spec.capabilityPlan.implementedCapabilities.some(item => item.id === "dynamic-weather-and-climate" && item.ready));
  assert.equal(assessment.gameplayCapabilityReady, false);
});

test("realistic game briefs request believable characters, worlds and creature fidelity", () => {
  const spec = createGameProjectSpec({
    title: "Prehistoric Realism",
    brief: "Create a photorealistic dinosaur survival game with lifelike extinct animals and realistic environments.",
    targetPlatforms: ["browser"]
  });
  assert.equal(spec.visualFidelity.target, "realistic");
  assert.ok(spec.visualFidelity.characterRequirements.some(item => /anatomically coherent/.test(item)));
  assert.ok(spec.visualFidelity.worldRequirements.some(item => /physically based materials/.test(item)));
  assert.ok(spec.visualFidelity.creatureRequirements.some(item => /species-specific anatomy/.test(item)));
  assert.equal(spec.visualFidelity.qualityTarget, "high");
});
