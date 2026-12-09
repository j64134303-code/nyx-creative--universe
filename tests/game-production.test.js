import test from "node:test";
import assert from "node:assert/strict";
import { createGameHtml } from "../src/studios/GameStudioEngine.js";

test("platformer builds reachable stepped platforms with landing collision physics",()=>{
 const html=createGameHtml({title:"Platform test",mode:"platformer"});
 assert.match(html,/platforms=C\.mode==="platformer"\?\[\{x:100,y:445/);
 assert.match(html,/previousY\+player\.r<=platform\.y/);
 assert.match(html,/player\.y\+player\.r>=platform\.y/);
 assert.match(html,/player\.grounded=true/);
 assert.match(html,/goal\.y=C\.mode==="platformer"\?190/);
});

test("runner goals remain reachable by jumping and other modes retain keyboard/touch controls",()=>{
 const html=createGameHtml({mode:"runner"});
 assert.match(html,/goal\.y=C\.mode==="runner"\?H-145/);
 assert.match(html,/jumpQueued=true/);
 assert.match(html,/data-key="ArrowUp"/);
});
