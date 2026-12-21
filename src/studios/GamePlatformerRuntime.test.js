import test from "node:test";
import assert from "node:assert/strict";
import { createGameHtml } from "./GameStudioEngine.js";

test("platformer mode generates a standalone playable game rather than a planning document", () => {
  const html = createGameHtml({ title: "Coin Quest", mode: "platformer" });
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<canvas[^>]+id="game"/);
  assert.match(html, /Coins: 0 \/ 7/);
  assert.match(html, /data-hold="left"/);
  assert.match(html, /data-hold="right"/);
  assert.match(html, /data-jump/);
  assert.match(html, /keydown/);
  assert.match(html, /Collect all 7 coins/);
  assert.match(html, /finish flag is unlocked/i);
  assert.match(html, /Restart game/);
});

test("platformer contains seven independent coins, solid platforms and hazards", () => {
  const html = createGameHtml({ title: "Coin Quest", mode: "platformer" });
  assert.match(html, /coinsStart=\[\{x:80,y:465\}.*\{x:840,y:170\}\]/);
  assert.match(html, /const platforms=\[/);
  assert.match(html, /const hazards=\[/);
  assert.match(html, /if\(coins\.every\(c=>c\.taken\)\)/);
});

test("platformer restarts its game state and reports progress to NYX", () => {
  const html = createGameHtml({ title: "Coin Quest", mode: "platformer" });
  assert.match(html, /function reset\(\)/);
  assert.match(html, /addEventListener\("click",reset\)/);
  assert.match(html, /NYX_GAME_PROGRESS/);
});


test("platformer finish trigger is wide enough to register a completed run after the flag", () => {
  const html = createGameHtml({ title: "Coin Quest", mode: "platformer" });
  assert.match(html, /finishTrigger=\{x:890,y:402,w:70,h:98\}/);
  assert.match(html, /overlap\(player,finishTrigger\)/);
});
