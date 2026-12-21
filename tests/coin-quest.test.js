import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";

const html = readFileSync(new URL("../public/games/coin-quest.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/i)?.[1] || "";

test("Coin Quest is a standalone HTML5 canvas game with valid JavaScript", () => {
  assert.match(html, /<!doctype html>/i);
  assert.match(html, /<canvas\b/i);
  assert.ok(script.length > 0);
  assert.doesNotThrow(() => new Script(script));
});

test("Coin Quest includes desktop and touch controls, restart, platforms and hazards", () => {
  for (const token of ["keydown", "keyup", "pointerdown", "pointerup", "requestAnimationFrame", "restart", "platforms", "spikes"]) {
    assert.ok(script.includes(token), "Missing game feature: " + token);
  }
});

test("Coin Quest has eight collectibles and gates the finish until all are collected", () => {
  const match = script.match(/const coinStarts\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(match, "Coin layout missing");
  assert.equal((match[1].match(/\{x:/g) || []).length, 8);
  assert.match(script, /coins\.every\(c\s*=>\s*c\.collected\)/);
  assert.match(html, /Coins 0 \/ 8/);
});

test("Coin Quest saves progress in NYX's supported 2D progress schema", () => {
  assert.match(script, /dimension:"2d"/);
  assert.match(script, /specialistState:\{gameId:"coin-quest"/);
  assert.match(script, /NYX_GAME_RESTORE_PROGRESS/);
});

test("Coin Quest backs up movement and checkpoint progress even between coin pickups", () => {
  assert.match(script, /function publishProgress\(\)/);
  assert.match(script, /lastProgressAt>1200/);
  assert.match(script, /playerY:player\.y/);
});

test("Restart replaces previously saved progress with a clean new game state", () => {
  assert.match(script, /function reset\(saveProgress=false\)/);
  assert.match(script, /if\(saveProgress\)publishProgress\(\)/);
  assert.match(script, /addEventListener\("click",\(\)=>reset\(true\)\)/);
});
