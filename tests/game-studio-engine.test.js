import { readFile } from "node:fs/promises";
import { createGame3DHtml } from "../src/studios/Game3DEngine.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createGameHtml, buildGameFile, GAME_MODES } from "../src/studios/GameStudioEngine.js";

test("game engine exports a playable standalone HTML5 canvas game", async () => {
  const html=createGameHtml({title:"NYX Adventure",mode:"topdown",instructions:"Explore the world"});
  assert.match(html,/<!doctype html>/i);
  assert.match(html,/<canvas id="game"/);
  assert.match(html,/requestAnimationFrame\(loop\)/);
  assert.match(html,/data-key="ArrowUp"/);
  assert.match(html,/id="restart"/);
  const file=buildGameFile({title:"NYX Adventure"});
  assert.equal(file.type,"text/html;charset=utf-8");
  assert.match(await file.text(),/NYX Adventure/);
});

test("game engine includes core and specialist playable browser modes", () => {
  for(const id of ["collect","runner","topdown","platformer","shooter","survival","racing","puzzle","tower-defense","stealth","tactical","rhythm","management","board","fighting"]) assert.ok(GAME_MODES.some(item=>item.id===id));
  for(const mode of GAME_MODES){
    const html=createGameHtml({mode:mode.id});
    assert.ok(html.includes('mode:"'+mode.id+'"') || html.includes('"mode":"'+mode.id+'"'));
  }
});

test("game export escapes title and instructions and validates colours", () => {
  const html=createGameHtml({title:'<script>alert("x")</script>',instructions:'<img src=x onerror=alert(1)>',playerColor:"red"});
  assert.ok(!html.includes('<script>alert("x")</script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes("#a78bfa"));
});

test("invalid game mode falls back to safe default", () => {
  const html=createGameHtml({mode:"unknown"});
  assert.ok(html.includes('"mode":"collect"'));
});


test("runner and platformer use grounded jump physics and mobile touch jump controls",()=>{
 for(const mode of ["runner","platformer"]){
  const html=createGameHtml({mode});
  assert.match(html,/jumpQueued=false/);
  assert.match(html,/if\(jumpQueued&&player\.grounded\)/);
  assert.match(html,/player\.vy=Math\.min\(14,player\.vy\+\.42\)/);
  assert.match(html,/if\(key==="ArrowUp"&&C\.mode!=="shooter"\)jumpQueued=true/);
  assert.doesNotMatch(html,/frame%70===0/);
 }
});

test("2D shooter is a playable browser mode with firing and enemy waves", () => {
  const html = createGameHtml({ mode: "shooter" });
  assert.match(html, /shootQueued/);
  assert.match(html, /bullets\.push/);
  assert.match(html, /Enemies stopped/);
  assert.match(html, /Fire \/ Action/);
});

test("2D survival is a playable browser mode with pursuing enemies and health", () => {
  const html = createGameHtml({ mode: "survival" });
  assert.match(html, /distance=Math\.max/);
  assert.match(html, /Health: /);
  assert.match(html, /Survival ended/);
});

test("3D browser engine exports a standalone WebGL prototype with mobile controls", () => {
  const html = createGame3DHtml({ title: "NYX 3D Quest" });
  assert.match(html, /getContext\('webgl'/);
  assert.match(html, /Playable 3D game prototype/);
  assert.match(html, /perspective\(/);
  assert.match(html, /requestAnimationFrame\(tick\)/);
  assert.match(html, /data-key="ArrowUp"/);
  assert.match(html, /id="restart"/);
  assert.match(html, /new Float32Array\(\[/);
  const cube = html.match(/const cube=new Float32Array\(\[([^\]]+)\]\)/);
  assert.equal(cube?.[1].split(",").length, 108, "3D cube must contain 36 triangle vertices");
  assert.match(html, /drawArrays\(gl\.TRIANGLES,0,36\)/);
  assert.match(html, /cameraYaw/);
  assert.match(html, /cameraPitch/);
  assert.match(html, /cameraDistance/);
  assert.match(html, /canvas\.addEventListener\('pointermove'/);
  assert.match(html, /playerVelocityY/);
  assert.match(html, /NYX_GAME_LOCAL_INPUT/);
  assert.match(html, /NYX_GAME_REMOTE_INPUT/);
  assert.match(html, /NYX_GAME_REMOTE_LEAVE/);
  assert.match(html, /Drag the world to orbit the camera/);

  const scriptStart = html.indexOf("<script>") + 8;
  const scriptEnd = html.indexOf("</script>", scriptStart);
  const script = html.slice(scriptStart, scriptEnd);
  assert.ok(scriptStart >= 8 && scriptEnd > scriptStart, "standalone 3D HTML must contain its game script");
  assert.doesNotThrow(() => new Function(script), "generated WebGL game script must parse");
});

test("3D prototype embeds the reusable runtime for quest progression, inventory, health and NPC behaviour", () => {
  const html = createGame3DHtml({ title: "NYX Living World", instructions: "Explore, defend the village and collect signals." });
  assert.match(html, /const createGameRuntime = function createGameRuntime/);
  assert.match(html, /runtime\.movePlayer/);
  assert.match(html, /runtime\.collect\('signal-shard'/);
  assert.match(html, /runtime\.completeQuest\('collect-signals'/);
  assert.match(html, /runtime\.spawnNpc/);
  assert.match(html, /runtime\.damagePlayer/);
  assert.match(html, /Quest: /);
});

test("2D game prototype exposes safe local controls and remote multiplayer avatars", () => {
  const html = createGameHtml({ mode: "topdown" });
  assert.match(html, /NYX_GAME_LOCAL_INPUT/);
  assert.match(html, /NYX_GAME_REMOTE_INPUT/);
  assert.match(html, /NYX_GAME_REMOTE_LEAVE/);
  assert.match(html, /moveRemotePlayers/);
  assert.match(html, /remotePlayers\.set/);
  const start = html.indexOf("<script>") + 8;
  const end = html.indexOf("</script>", start);
  assert.doesNotThrow(() => new Function(html.slice(start, end)), "2D multiplayer game script must parse");
});

test("Game Studio exposes a selectable 3D world mode and routes previews through WebGL", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /nyx-game-dimension/);
  assert.match(workspace, /option value="3d">3D \/ WebGL/);
  assert.match(workspace, /dimension==="3d"\?createGame3DHtml\(options\):createGameHtml\(options\)/);
  assert.match(workspace, /requires3D:dimension==="3d"/);
  assert.match(workspace, /Live input relay is wired to the standard 2D canvas and the 3D exploration starter/);
});
