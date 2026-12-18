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
});
test("game export returns a standalone HTML Blob",async()=>{
 const blob=buildGameFile({mode:"arena"});
 assert.equal(blob.type,"text/html;charset=utf-8");
 assert.match(await blob.text(),/NYX Game/);
});

test("offline local group play creates two to four controllable player characters",()=>{
 const html=createGameHtml({mode:"topdown",players:4,groupMode:"local-coop"});
 assert.match(html,/"players":4/);
 assert.match(html,/state\.players\.forEach/);
 assert.match(html,/\["a","d","w","s"\]/);
 assert.match(html,/\["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"\]/);
 assert.match(html,/\["f","h","t","g"\]/);
 assert.match(html,/\["j","l","i","k"\]/);
 assert.match(html,/P1 WASD/);
});
test("online mode exposes player-index assignment and realtime input relay hooks",()=>{
 const html=createGameHtml({mode:"arena",players:4,groupMode:"online"});
 for(const token of ["nyx-game-player-input","nyx-game-remote-input","nyx-game-set-player-index","nyx-game-state-snapshot","nyx-game-apply-snapshot","remoteInputs","localPlayerIndex"])assert.ok(html.includes(token),token);
});
test("arena supports team players and remote action inputs",()=>{
 const html=createGameHtml({mode:"arena",players:4,groupMode:"online"});
 assert.match(html,/for\(const p of state\.players\)/);
 assert.match(html,/remoteInputs\[p\.id\]/);
 assert.match(html,/Team HP/);
});
