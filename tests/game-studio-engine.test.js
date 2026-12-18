import test from "node:test";
import assert from "node:assert/strict";
import { createGameHtml, buildGameFile, GAME_MODES } from "../src/studios/GameStudioEngine.js";

test("game engine exports a playable standalone HTML5 canvas game",async()=>{
 const html=createGameHtml({title:"NYX Adventure",mode:"topdown",instructions:"Explore the world"});
 assert.match(html,/<!doctype html>/i);
 assert.match(html,/<canvas id="game"/);
 assert.match(html,/requestAnimationFrame\(frameLoop\)/);
 assert.match(html,/data-key="ArrowUp"/);
 assert.match(html,/id="restart"/);
 const file=buildGameFile({title:"NYX Adventure"});
 assert.equal(file.type,"text/html;charset=utf-8");
 assert.match(await file.text(),/NYX Adventure/);
});

test("game engine exposes seven runtime templates",()=>{
 assert.deepEqual(GAME_MODES.map(item=>item.id),["collect","runner","topdown","platformer","arena","puzzle","racing"]);
 for(const mode of GAME_MODES){const html=createGameHtml({mode:mode.id});assert.ok(html.includes('"mode":"'+mode.id+'"'));}
});

test("game export strips unsafe markup from title and instructions and validates colours",()=>{
 const html=createGameHtml({title:'<script>alert("x")</script>',instructions:'<img src=x onerror=alert(1)>',playerColor:"red"});
 assert.ok(!html.includes('<script>alert("x")</script>'));
 assert.ok(!html.includes('<img src=x'));
 assert.ok(html.includes("#a78bfa"));
});

test("invalid game mode falls back to safe default",()=>{
 const html=createGameHtml({mode:"unknown"});
 assert.ok(html.includes('"mode":"collect"'));
});

test("runner and platformer use grounded jump physics and mobile touch jump controls",()=>{
 const html=createGameHtml({mode:"platformer"});
 assert.match(html,/actionQueued=false/);
 assert.match(html,/if\(actionPressed&&wasGrounded\)/);
 assert.match(html,/p\.vy=Math\.min\(13,p\.vy\+\.42\*dt\)/);
 assert.match(html,/if\(k==="w"\|\|k==="ArrowUp"\)actionQueued=true/);
 assert.doesNotMatch(html,/frame%70===0/);
 const runner=createGameHtml({mode:"runner"});
 assert.match(runner,/if\(actionPressed&&p\.y>=H-55\)/);
});

test("arena, puzzle and racing have dedicated gameplay systems",()=>{
 assert.match(createGameHtml({mode:"arena"}),/updateArena/);
 assert.match(createGameHtml({mode:"puzzle"}),/lastPuzzleMove/);
 assert.match(createGameHtml({mode:"racing"}),/Steer around the track/);
});
