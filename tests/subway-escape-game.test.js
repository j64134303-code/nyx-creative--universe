import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createGameHtml } from "../src/studios/GameStudioEngine.js";
import { createSubwayEscapeGameHtml } from "../src/studios/SubwayEscapeGame.js";

test("Subway Escape builds its own playable Level 1 instead of a generic horror preset", () => {
  const html = createGameHtml({
    title: "Subway Escape: Night Shift",
    mode: "horror",
    brief: "Fully playable 2D horror game in an abandoned subway. Brass key, hostile guard, service baton, locked emergency exit, health, combat, objectives and save/resume.",
    creatorDirected: true
  });
  for (const feature of [
    "PLATFORM 1", "SERVICE BATON", "BRASS KEY", "EMERGENCY EXIT", "LOCKED · KEY REQUIRED", "Deep, unlit tunnel mouths", "flicker",
    "GUARD · HUNTING", "ATTACK", "INTERACT", "RESTART",
    "nyx.subway-escape-night-shift.level1.v1", "localStorage",
    "#stick", "SPRINT", "SOUND: OFF", "drawStationDetails", "drawCharacter", "Objective:", "YOU ESCAPED"
  ]) assert.ok(html.includes(feature), "missing requested game feature: " + feature);
  assert.match(html, /function tick\(dt\)/);
  assert.match(html, /g\.alert=true/);
  assert.match(html, /S\.hp=Math\.max\(0,S\.hp-1\)/);
  assert.match(html, /S\.g\.hp--/);
});

test("Subway Escape game runtime is independently callable", () => {
  const html = createSubwayEscapeGameHtml();
  assert.match(html, /<canvas id="game"/);
  assert.match(html, /Saved game restored/);
  assert.match(html, /Restart Level 1/);
});

test("separate Subway Escape game runs receive isolated save keys", () => {
  const brief = "Subway Escape: Night Shift with an emergency exit.";
  const first = createGameHtml({ title: "Subway Escape: Night Shift", brief, gameInstanceId: "run-alpha" });
  const second = createGameHtml({ title: "Subway Escape: Night Shift", brief, gameInstanceId: "run-beta" });
  assert.ok(first.includes('nyx.subway-escape-night-shift.level1.v1.run-alpha'));
  assert.ok(second.includes('nyx.subway-escape-night-shift.level1.v1.run-beta'));
  assert.notEqual(
    first.match(/K="([^"]+)"/)?.[1],
    second.match(/K="([^"]+)"/)?.[1],
    "two saved games must never share the same local progress key"
  );
});


test("Subway Escape presents an abandoned station, dark tunnels and flickering lights", () => {
  const html = createSubwayEscapeGameHtml();
  assert.match(html, /Deep, unlit tunnel mouths/);
  assert.match(html, /function draw\(\)/);
  assert.match(html, /createRadialGradient/);
  assert.match(html, /LOCKED · KEY REQUIRED/);
  assert.match(html, /const chaseSpeed=d<120\?2\.05:1\.65/);
});

test("Subway Escape renders animated human characters and responsive sound cues", () => {
  const html = createSubwayEscapeGameHtml();
  assert.match(html, /function drawCharacter\(/, "player and guard must be drawn as characters, not plain circles");
  assert.match(html, /Math\.sin\(t\)/, "character poses must animate over time");
  assert.match(html, /function playSound\(/, "gameplay must provide sound effects");
  assert.match(html, /AudioContext\|\|window\.webkitAudioContext/, "sound effects must use browser audio");
  for (const cue of ['"pickup"', '"key"', '"hit"', '"damage"', '"win"']) {
    assert.ok(html.includes('playSound(' + cue + ')'), "missing gameplay sound cue: " + cue);
  }
});

test("Subway Escape includes a visible mimicking horror encounter and oppressive station details", () => {
  const html = createSubwayEscapeGameHtml();
  assert.match(html, /function drawMimic\(/, "a human-like mimic must be rendered");
  assert.match(html, /DON'T FOLLOW IT/, "the mimic encounter must be communicated in-world");
  assert.match(html, /function drawHorrorDetails\(/, "the station needs horror-specific environmental props");
  assert.match(html, /porcelain doll/i, "a creepy abandoned doll must appear in the environment");
  assert.match(html, /It copied your face\. RUN\./, "the mimic must create a playable threat, not just decoration");
  assert.match(html, /m\.active=true/, "the mimic encounter must activate during gameplay");
});

test("Subway Escape recovery keeps the existing progress namespace", () => {
  const html = createSubwayEscapeGameHtml({ gameInstanceId: "original-run-operation-1" });
  assert.match(html, /nyx\.subway-escape-night-shift\.level1\.v1\.original-run-operation-1/);
});


test("Subway Escape save and resume work inside NYX's sandboxed game preview", () => {
  const game = createSubwayEscapeGameHtml();
  const workspace = readFileSync(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(game, /NYX_GAME_STORAGE_LOAD/);
  assert.match(game, /NYX_GAME_STORAGE_SAVE/);
  assert.match(game, /storageLoaded=false/);
  assert.match(workspace, /nyx\.game\.save\./);
  assert.match(workspace, /NYX_GAME_STORAGE_LOADED/);
  assert.match(workspace, /NYX_GAME_STORAGE_SAVED/);
});
