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
 assert.match(html,/if\(actionQueued&&wasGrounded\)/);
});

test("runner remains playable and touch controls can trigger a jump",()=>{
 const html=createGameHtml({mode:"runner"});
 assert.match(html,/if\(actionQueued&&p\.y>=H-55\)/);
 assert.match(html,/actionQueued=true/);
 assert.match(html,/data-key="ArrowUp"/);
 assert.match(html,/p\.vy=-11/);
});
