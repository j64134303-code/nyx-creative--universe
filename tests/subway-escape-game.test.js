import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createGameHtml } from "../src/studios/GameStudioEngine.js";
import { createSubwayEscapeGameHtml } from "../src/studios/SubwayEscapeGame.js";

test("Subway Escape creator briefs use the creator-authored game runtime and compact saved-game header", () => {
  const html = createGameHtml({
    title: "Subway Escape: Night Shift",
    mode: "horror",
    brief: "Subway Escape: Night Shift. A maintenance worker returns after a distress call from a colleague. Investigate the missing night crew, restore emergency power, find the access card, evade a hunting guard and rescue the trapped colleague before escaping.",
    gameDesign: { world: "Abandoned underground subway station", objectives: ["Investigate the missing night crew", "Restore emergency power", "Find the control-room access card", "Rescue the trapped colleague", "Unlock the emergency exit"], entities: [
      {id:"worker",name:"Maintenance worker",kind:"npc"},
      {id:"colleague",name:"Missing colleague",kind:"npc"},
      {id:"guard",name:"Station guard",kind:"enemy",enemyType:"hunter",hearingRange:420,sightRange:360},
      {id:"keycard",name:"Control-room access card",kind:"item"},
      {id:"power",name:"Emergency power switch",kind:"switch"},
      {id:"exit",name:"Emergency exit",kind:"door",requiresItem:"Control-room access card"}
    ]}
  });
  assert.match(html, /<h1>Subway Escape: Night Shift<\/h1>/);
  assert.match(html, /<summary>How to Play<\/summary>/);
  assert.doesNotMatch(html, /World: City/);
  assert.doesNotMatch(html, /data-command="(?:follow|hold|defend|attack)"/);
  for (const feature of ["Investigate the missing night crew","Restore emergency power","Control-room access card","Missing colleague","Station guard"]) assert.ok(html.includes(feature), "missing creator-authored story/game feature: "+feature);
});

test("Subway Escape game runtime is independently callable", () => {
  const html = createSubwayEscapeGameHtml();
  assert.match(html, /<canvas id="game"/);
  assert.match(html, /Saved game restored/);
  assert.match(html, /Restart Level 1/);
});

test("separate Subway Escape game runs receive isolated save keys", () => {
  const brief = "Subway Escape: Night Shift with an emergency exit.";
  const first = createSubwayEscapeGameHtml({ title: "Subway Escape: Night Shift", gameInstanceId: "run-alpha" });
  const second = createSubwayEscapeGameHtml({ title: "Subway Escape: Night Shift", gameInstanceId: "run-beta" });
  assert.match(first, /run-alpha/);
  assert.match(second, /run-beta/);
  assert.notEqual(first.match(/K="([^"]+)"/)?.[1], second.match(/K="([^"]+)"/)?.[1], "two saved games must never share the same local progress key");
});


test("Subway Escape presents an abandoned station, dark tunnels and flickering lights", () => {
  const html = createSubwayEscapeGameHtml();
  assert.match(html, /Deep, unlit tunnel mouths/);
  assert.match(html, /function draw\(\)/);
  assert.match(html, /createRadialGradient/);
  assert.match(html, /LOCKED · KEY REQUIRED/);
  assert.match(html, /const vx=\(S\.p\.x-g\.x\)\/\(d\|\|1\),vy=\(S\.p\.y-g\.y\)\/\(d\|\|1\),speed=S\.powerOn\?2\.45/);
  assert.match(html, /GUARD · SEARCHING LAST LOCATION/);
  assert.match(html, /function hide\(\)/);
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
