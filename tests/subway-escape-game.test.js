import test from "node:test";
import assert from "node:assert/strict";
import { createGameHtml } from "../src/studios/GameStudioEngine.js";
import { createSubwayEscapeGameHtml } from "../src/studios/SubwayEscapeGame.js";
import { createGame3DHtml } from "../src/studios/Game3DEngine.js";

const subwayBrief = "Create Subway Escape: Night Shift as a third-person 3D horror survival game for Android and desktop browsers. The abandoned underground station has dark tunnels, a ticket hall, platforms, railway tracks, a moving train, flickering fluorescent lights, a brass key, a service baton, a hunting guard, a porcelain doll, a human mimic and a locked emergency exit.";

test("creator-directed Subway Escape selects its dedicated hybrid 3D horror engine", () => {
  const html = createGameHtml({
    title: "My NYX Game",
    mode: "custom",
    brief: subwayBrief,
    creatorDirected: true,
    gameInstanceId: "subway-regression"
  });
  for (const feature of [
    '<canvas id="world"',
    "getContext('webgl'",
    "nyx-subway-view",
    "nyx-horror-overlay",
    "PLATFORM 01",
    "RECORDING",
    "Night Shift Guard",
    "Porcelain Doll",
    "Ambusher Mimic",
    "Track Crawler",
    "Abandoned Subway Train",
    "subway:exit",
    "subway:key",
    "subway:baton"
  ]) assert.ok(html.includes(feature), "missing hybrid Subway Escape feature: " + feature);
  assert.doesNotMatch(html, /<canvas id="game"/, "the old flat 2D canvas runtime must not be selected");
});

test("Subway Escape uses a 3D human player with a visible procedural fallback", () => {
  const html = createSubwayEscapeGameHtml();
  assert.match(html, /function drawPlayerCharacter\(/);
  assert.match(html, /window\.__NYX_GAME_PLAYER_MODEL_FALLBACK=true/);
  assert.match(html, /drawEllipsoid\(pv,x,y\+1\.39,z/);
  assert.match(html, /function drawSceneObject\(pv,o\)/);
  assert.match(html, /function drawEllipsoid\(pv,x,y,z/);
  assert.match(html, /drawEllipsoid\(pv,x,y\+\.94,z/);
  assert.match(html, /drawBox\(pv,x-sx\*\.22,y\+sy\*\.08/);
  for (const detail of ["isDoll", "isMimic", "isGuard", "nyx-procedural-human", "Exposed corroded service pipe", "Worn yellow platform safety edge"]) {
    assert.ok(html.includes(detail), "missing professional Subway character or environment detail: " + detail);
  }
});

test("direct 3D Subway production automatically declares its procedural human survivor", () => {
  const html = createGame3DHtml({
    title: "Subway Escape: Night Shift",
    instructions: "Third-person 3D horror survival in an abandoned subway with a human survivor.",
    scene: {}
  });
  assert.match(html, /"procedural":true/);
  assert.match(html, /"role":"main-character","id":"nyx-procedural-human","source":"procedural"/);
  assert.match(html, /window\.__NYX_GAME_PLAYER_MODEL_FALLBACK=true/);
  const plannerNamed = createGame3DHtml({ title: "My NYX Game", brief: "Subway Escape: Night Shift horror survival", instructions: "Create the requested game." });
  assert.match(plannerNamed, /subway-escape-night-shift/);
  assert.match(plannerNamed, /subwayMode=/);
  assert.match(plannerNamed, /id="nyx-horror-overlay"/);
  assert.match(plannerNamed, /nyx-subway-flicker/);
});

test("Subway Escape combines WebGL world rendering with 2D horror overlays and mobile controls", () => {
  const html = createSubwayEscapeGameHtml();
  assert.match(html, /getContext\('webgl'/);
  assert.match(html, /id="nyx-horror-overlay"/);
  assert.match(html, /radial-gradient/);
  assert.match(html, /nyx-subway-flicker/);
  assert.match(html, /nyx-subway-objective/);
  assert.match(html, /SIGNAL LOST \/\/ YOU ARE NOT ALONE/);
  assert.match(html, /DISTRESS CALL \/\/ NIGHT SHIFT/);
  for (const key of ["TouchUp", "TouchLeft", "TouchDown", "TouchRight", "f", "e"]) {
    assert.ok(html.includes('data-key="' + key + '"'), "missing mobile or gameplay input: " + key);
  }
  assert.match(html, /"camera":"third-person"/);
});

test("Subway Escape has an isolated save namespace for each game instance", () => {
  const first = createSubwayEscapeGameHtml({ gameInstanceId: "run-alpha" });
  const second = createSubwayEscapeGameHtml({ gameInstanceId: "run-beta" });
  assert.ok(first.includes("nyx.game.progress.") && first.includes('"gameInstanceId":"run-alpha"'));
  assert.ok(second.includes("nyx.game.progress.") && second.includes('"gameInstanceId":"run-beta"'));
  assert.notEqual(first.match(/"gameInstanceId":"([^"]+)"/)?.[1], second.match(/"gameInstanceId":"([^"]+)"/)?.[1]);
  assert.match(first, /NYX_GAME_STORAGE_LOAD/);
  assert.match(first, /NYX_GAME_RESTORE_PROGRESS/);
  assert.match(first, /window\.parent\.postMessage\(\{type:\x27NYX_GAME_PROGRESS\x27,payload:restoredProgress\}/, "restored state must immediately synchronize with the parent workspace");
  assert.match(first, /type:\x27NYX_GAME_STORAGE_SAVE\x27,key:storageKey,value:JSON\.stringify\(restoredProgress\)/, "restored state must immediately persist to the per-game save slot");
});

test("Subway Escape keeps the abandoned station, train and horror actors in its 3D scene", () => {
  const html = createSubwayEscapeGameHtml();
  for (const feature of [
    "ticket-hall-floor",
    "north-platform",
    "track-bed",
    "tunnel-mouth",
    "service-corridor-wall",
    "lift-shaft",
    "emergency-exit-frame",
    "flicker-lamp",
    "porcelain-doll",
    "human-mimic-ambusher",
    "track-crawler",
    "abandoned-subway-train"
  ]) assert.ok(html.includes(feature), "missing 3D scene element: " + feature);
});

test("Subway Escape browser runtime is configured for third-person horror gameplay", () => {
  const html = createSubwayEscapeGameHtml();
  assert.match(html, /window\.__NYX_GAME_SUBWAY_MODE=subwayMode/);
  assert.match(html, /window\.__NYX_GAME_RUNTIME_READY=true/);
  assert.match(html, /cameraYaw/);
  assert.match(html, /subwayGuard/);
  assert.match(html, /subwayThreats/);
  assert.match(html, /threat\.object\.visible=true/, "mimics must become visible when the key triggers the ambush");
  assert.match(html, /if\(threat\.health<=0\)threat\.object\.visible=false/, "defeated mimics must leave the active scene");
  assert.match(html, /subwayBaton\.collected=true;lastProgressFrame=frame-120;/, "baton pickup must immediately publish a saved progress checkpoint");
  assert.match(html, /subwayKey\.collected=true;lastProgressFrame=frame-120;/, "brass-key pickup must immediately publish a saved progress checkpoint");
  assert.match(html, /subwayExit\.unlocked=true/);
  assert.match(html, /playSubwaySfx\('whisper'\)/);
  assert.ok(html.includes("threat.kind==='doll'?'whisper':threat.kind==='crawler'?'crawl':'scream'"));
});
