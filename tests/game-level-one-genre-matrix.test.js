import test from "node:test";
import assert from "node:assert/strict";
import { createGameHtml, GAME_MODES } from "../src/studios/GameStudioEngine.js";
import { createGameProjectSpec, assessGameBuildRequirements } from "../src/studios/GameCreationArchitecture.js";

const samples = [
  ["platformer", "Create a 2D platform game with jumping and platforms."],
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

test("Level 1 natural-language genre requests resolve to dedicated engines without starter release claims", () => {
  for (const [expectedMode, brief] of samples) {
    const spec = createGameProjectSpec({ title: "Genre matrix", brief, targetPlatforms: ["browser"] });
    assert.equal(spec.gameMode, expectedMode, brief);
    const assessment = assessGameBuildRequirements(spec);
    assert.equal(assessment.browser2DStarterAvailable,false,brief);
    assert.equal(assessment.requiresEngineAdapter,true,brief);
    assert.equal(assessment.professionalReady,false,brief);
    assert.equal(assessment.templateFallbackAllowed,false,brief);
    assert.ok(spec.genreSystems.profiles[0].runtimeAdapterId,brief+" must select a real engine adapter");
    assert.ok(assessment.genreProductionBlockers.length > 0, brief);
  }
});

test("every registered Level 1 browser 2D mode produces a standalone parseable game", () => {
  for (const { id } of GAME_MODES) {
    if(id==="custom"){assert.throws(()=>createGameHtml({title:"Level 1 custom",mode:id}),/dedicated genre engine/);continue;}
    const html = createGameHtml({ title: "Level 1 " + id, mode: id, instructions: "Play and complete the game." });
    assert.match(html, /<html lang="en">/i, id + " must be a standalone HTML document");
    assert.match(html, /<button/i, id + " must expose playable controls");
    assert.match(html,/NYX_GAME_ENGINES/,id+" must attach a genre engine");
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
  const modes = ["racing", "puzzle", "tower-defense", "stealth", "tactical", "rhythm", "management", "board", "fighting", "investigation"];
  const outputs = new Map(modes.map(mode => [mode, createGameHtml({ title: "Same title", mode })]));
  for (const [mode, html] of outputs) {
    assert.ok(html.length > 2500, mode + " must contain a substantive playable implementation");
    assert.match(html, /<script[^>]*>/i, mode + " must contain executable game logic");
  }
  assert.equal(new Set(outputs.values()).size, modes.length, "each specialist mode must produce its own implementation");
});


test("Level 1 routes supported police, serial-killer and time-loop genres and blocks unknown experiments", () => {
  const cases = [
    ["police-procedural", "Create a cop game about patrols, evidence and solving crimes."],
    ["police-simulation", "Create a police department management simulation."],
    ["serial-killer-thriller", "Create a serial killer investigation thriller."],
    ["time-loop", "Create a time loop game where each day repeats with changed clues."],
    ["surreal-experimental", "Create a surreal experimental game with unusual reality-bending rules."]
  ];
  const horrorSpec = createGameProjectSpec({ title: "Horror adapter", brief: "Create a psychological horror game with a flashlight, hiding and a stalking creature.", targetPlatforms: ["browser"] });
  assert.equal(horrorSpec.gameMode, "horror");
  assert.equal(assessGameBuildRequirements(horrorSpec).professionalReady, false);
  assert.equal(assessGameBuildRequirements(horrorSpec).templateFallbackAllowed, false);
  for (const [genre, brief] of cases) {
    const spec = createGameProjectSpec({ title: "Special genre recognition", brief, targetPlatforms: ["browser"] });
    assert.ok(spec.genres.includes(genre), genre + " must be recognized from natural language");
    const assessment = assessGameBuildRequirements(spec);
    assert.equal(assessment.requiresEngineAdapter,true,genre+" must not be mislabeled as a finished built-in engine");
    assert.equal(assessment.professionalReady,false,genre+" still needs full production certification");
    const profile=spec.genreSystems.profiles.find(item=>item.genre===genre);
    assert.ok(profile,genre+" must produce an explicit genre profile; resolved genres="+JSON.stringify(spec.genres));
    if(profile.profileStatus==="defined"){
      assert.ok(profile.runtimeAdapterId,genre+" must use a dedicated engine family");
      assert.equal(profile.productionReady,false);
    }else{
      assert.equal(profile.runtimeAdapterId,null);
      assert.deepEqual(profile.loop,[]);
      assert.ok(spec.genreSystems.unsupportedGenres.includes(genre));
    }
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
    const profile=spec.genreSystems.profiles.find(item=>item.genre===genre);
    assert.equal(assessment.professionalReady,false,genre+" is not yet a certified professional game");
    assert.equal(assessment.templateFallbackAllowed,false);
    assert.ok(profile?.runtimeAdapterId,genre+" must route to a dedicated engine");
    assert.equal(profile.productionReady,false);
  }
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
