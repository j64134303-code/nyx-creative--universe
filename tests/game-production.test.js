import test from "node:test";
import assert from "node:assert/strict";
import { createGameHtml } from "../src/studios/GameStudioEngine.js";

test("platformer builds stepped platforms with landing collision physics",()=>{
 const html=createGameHtml({title:"Platform test",mode:"platformer"});
 assert.match(html,/state\.platforms=\[\{x:35,y:470/);
 assert.match(html,/wasY\+p\.r<=q\.y/);
 assert.match(html,/p\.y\+p\.r>=q\.y/);
 assert.match(html,/p\.grounded=true/);
 assert.match(html,/C\.mode==="platformer"\?100/);
 assert.match(html,/if\(actionPressed&&wasGrounded\)/);
});

test("runner remains playable and touch controls can trigger a jump",()=>{
 const html=createGameHtml({mode:"runner"});
 assert.match(html,/if\(actionPressed&&p\.y>=H-55\)/);
 assert.match(html,/actionQueued=true/);
 assert.match(html,/data-key="ArrowUp"/);
 assert.match(html,/p\.vy=-11/);
});

test("local co-op exposes separate player controls and shared objectives",()=>{
 const html=createGameHtml({mode:"topdown",players:2,groupMode:"local-coop"});
 assert.match(html,/\["a","d","w","s"\]/);
 assert.match(html,/\["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"\]/);
 assert.match(html,/state\.players\.forEach/);
 assert.match(html,/Player two touch controls/);
});
test("online mode emits per-player input messages for realtime room relay",()=>{
 const html=createGameHtml({mode:"arena",players:4,groupMode:"online"});
 assert.match(html,/nyx-game-player-input/);
 assert.match(html,/nyx-game-remote-input/);
 assert.match(html,/nyx-game-set-player-index/);
 assert.match(html,/remoteInputs\[p\.id\]/);
});
