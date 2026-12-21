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
  ["investigation", "Create a detective mystery investigation game."]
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
    const scripts = [...html.matchAll(/<script>([\\s\\S]*?)<\\/script>/gi)];
    assert.ok(scripts.length > 0, id + " must include a game script");
    for (const script of scripts) {
      assert.doesNotThrow(() => new Function(script[1]), id + " game script must parse");
    }
  }
});

test("specialist 2D modes are distinct gameplay implementations, not title-only variants", () => {
  const markers = {
    racing: /player\\.speed|Laps:/,
    puzzle: /Arrange tiles|objects\\[i\\]/,
    "tower-defense": /Wave:|placed\\.forEach/,
    stealth: /Detection:|alert/,
    tactical: /Enemy units:|turn\\+1/,
    rhythm: /Combo:|lastBeat/,
    management: /Crops:|Buildings:/,
    board: /activeMark|Local seats:/,
    fighting: /Rival health:|guard/,
    investigation: /Case progress|Collect evidence/
  };
  for (const [mode, marker] of Object.entries(markers)) {
    const html = createGameHtml({ title: "Distinct " + mode, mode });
    assert.match(html, marker, mode + " must expose its own gameplay system");
  }
});
