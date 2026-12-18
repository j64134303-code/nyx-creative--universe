import test from "node:test";
import assert from "node:assert/strict";
import {GAME_MODES,createGameHtml,buildGameFile} from "./GameStudioEngine.js";

test("engine exposes the original modes and expanded playable runtime modes",()=>{
 const ids=GAME_MODES.map(x=>x.id);
 for(const id of ["collect","runner","topdown","platformer","arena","puzzle","racing"])assert.ok(ids.includes(id),id);
});
test("generated HTML is a standalone runtime with responsive canvas and input support",()=>{
 const html=createGameHtml({title:"Test World",mode:"topdown"});
 assert.match(html,/<!doctype html>/i);
 assert.match(html,/<canvas id="game"/);
 assert.match(html,/requestAnimationFrame/);
 assert.match(html,/pointerdown/);
 assert.match(html,/keydown/);
 assert.match(html,/Pause/);
});
test("arena mode includes enemy AI, health, player projectiles and progression",()=>{
 const html=createGameHtml({mode:"arena"});
 for(const token of ["updateArena","enemyBullets","invulnerable","Defeat all enemies","spawnLevel"])assert.ok(html.includes(token),token);
});
test("platformer, puzzle and racing have their own runtime rules",()=>{
 const platformer=createGameHtml({mode:"platformer"});
 const puzzle=createGameHtml({mode:"puzzle"});
 const racing=createGameHtml({mode:"racing"});
 assert.ok(platformer.includes("wasGrounded"));
 assert.ok(platformer.includes("state.platforms"));
 assert.ok(puzzle.includes("lastPuzzleMove"));
 assert.ok(puzzle.includes("state.grid"));
 assert.ok(racing.includes("trackOffset")||racing.includes("Steer around the track"));
});
test("invalid modes and unsafe title markup are safely normalised",()=>{
 const html=createGameHtml({mode:"<script>",title:"<img src=x onerror=alert(1)>"});
 assert.ok(!html.includes("<img src=x"));
 assert.ok(!html.includes("onerror=alert"));
});
test("game export returns a standalone HTML Blob",async()=>{
 const blob=buildGameFile({mode:"arena"});
 assert.equal(blob.type,"text/html;charset=utf-8");
 assert.match(await blob.text(),/NYX Game/);
});
