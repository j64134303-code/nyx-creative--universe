import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-studio-engines-"));
const artifactBundle=join(temp,"artifact.mjs"),musicBundle=join(temp,"music.mjs"),songBundle=join(temp,"song.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/studio-artifact-adapters.ts","--bundle","--format=esm","--platform=node","--outfile="+artifactBundle],{stdio:"pipe"});
execFileSync("npx",["esbuild","supabase/functions/nyx-creative-audio-adapters.ts","--bundle","--format=esm","--platform=node","--outfile="+musicBundle],{stdio:"pipe"});
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/music-songwriting-adapter.ts","--bundle","--format=esm","--platform=node","--outfile="+songBundle],{stdio:"pipe"});
const {validateArtifact,inspectPlayableGameHtml,createStudioArtifactAdapters}=await import(pathToFileURL(artifactBundle).href);
const {renderMusicWav,createMusicCompositionAdapter,inspectMusicSectionCoverage}=await import(pathToFileURL(musicBundle).href);
const {createMusicSongwritingAdapter}=await import(pathToFileURL(songBundle).href);

test("five document and interactive-artifact adapters register separately from voice and 3D engines",()=>{
 const ids=createStudioArtifactAdapters().map(adapter=>adapter.studioId);
 assert.deepEqual(ids,["film","books","games","marketing","characters","comedy"]);
});

test("Game Creation rejects an HTML file that is not a runnable local game",()=>{
 const config={artifactType:"playable_html",outputKinds:["game"]};
 const result=validateArtifact(config,{mimeType:"text/html",content:"<html><body><h1>Game idea</h1><p>Only a description, no actual game logic.</p></body></html>"},"game");
 assert.equal(result.passed,false);
});

test("Game Creation rejects a game without mobile controls, restart or a runnable self-test contract",()=>{
 const config={artifactType:"playable_html",outputKinds:["game"]};
 const html="<!doctype html><html><body><canvas></canvas><script>document.addEventListener('keydown',()=>{});function loop(){requestAnimationFrame(loop)}loop();let score=0;</script></body></html>";
 const result=validateArtifact(config,{mimeType:"text/html",content:html},"game");
 assert.equal(result.passed,false);
 assert.ok(result.checks.some(item=>item.name==="embedded_runtime_self_test"&&!item.passed));
});
test("Game Creation accepts self-contained mobile-ready HTML with a complete browser self-test contract",()=>{
 const config={artifactType:"playable_html",outputKinds:["game"]};
 const html=`<!doctype html><html><head><style>body{margin:0}</style></head><body><canvas id="game"></canvas><button id="restart">Restart</button><script>
 const canvas=document.querySelector("canvas");let score=0,gameState="ready",running=true;let controlsReady=false;
 document.addEventListener("keydown",()=>{score++;gameState="playing"});
 canvas.addEventListener("pointerdown",()=>{score++;gameState="playing"});
 function restartGame(){score=0;gameState="ready"}
 function loop(){if(running)requestAnimationFrame(loop)}loop();
 window.NYX_GAME_SELF_TEST=async function(){const before=score;document.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight"}));const stateTransitions=score>before&&gameState==="playing";restartGame();return {canvasReady:!!canvas,controlsReady:true,gameLoopReady:running,stateTransitions,restartWorks:score===0&&gameState==="ready"}};
 </script></body></html>`;
 const inspection=inspectPlayableGameHtml(html);
 const result=validateArtifact(config,{mimeType:"text/html",content:html},"game");
 assert.equal(inspection.passed,true);
 assert.equal(result.passed,true);
});

test("Animation rejects a static image presented as a finished animation",()=>{
 const config={artifactType:"animated_html",outputKinds:["animation"]};
 const html="<!doctype html><html><body><svg viewBox='0 0 100 100'><circle cx='50' cy='50' r='20'/></svg></body></html>";
 assert.equal(validateArtifact(config,{mimeType:"text/html",content:html},"animation").passed,false);
});

test("Animation accepts a self-contained animated SVG scene",()=>{
 const config={artifactType:"animated_html",outputKinds:["animation"]};
 const html="<!doctype html><html><head><style>@keyframes float{to{transform:translateY(20px)}}</style></head><body><svg viewBox='0 0 100 100'><circle cx='50' cy='50' r='20' style='animation:float 2s infinite alternate'/></svg></body></html>";
 assert.equal(validateArtifact(config,{mimeType:"text/html",content:html},"animation").passed,true);
});

test("Animation accepts a self-contained WebGL 3D scene with an OBJ export path",()=>{
 const config={artifactType:"animated_html",outputKinds:["animation"]};
 const html="<!doctype html><html><body><canvas id=scene></canvas><script>const gl=document.querySelector('canvas').getContext('webgl');const vertexShader=gl.createShader(gl.VERTEX_SHADER);gl.drawArrays(gl.TRIANGLES,0,3);function exportModel(){const obj='v 0 0 0\\nf 1 2 3';const a=document.createElement('a');a.download='model.obj';a.href=URL.createObjectURL(new Blob([obj]));a.click();}</script><button onclick='exportModel()'>Export OBJ</button></body></html>";
 assert.equal(validateArtifact(config,{mimeType:"text/html",content:html},"animation").passed,true);
});

test("Animation rejects a WebGL canvas without a model export path",()=>{
 const config={artifactType:"animated_html",outputKinds:["animation"]};
 const html="<!doctype html><html><body><canvas></canvas><script>const gl=canvas.getContext('webgl');gl.clear(gl.COLOR_BUFFER_BIT);</script></body></html>";
 assert.equal(validateArtifact(config,{mimeType:"text/html",content:html},"animation").passed,false);
});

test("Music engine renders a real RIFF WAV file from original note events",()=>{
 const score={title:"Test",tempo:90,durationSeconds:5,events:Array.from({length:12},(_,i)=>({startSeconds:i*.25,durationSeconds:.4,frequencyHz:220+i*10,velocity:.25,waveform:"sine"}))};
 const wav=renderMusicWav(score);
 assert.equal(String.fromCharCode(...wav.slice(0,4)),"RIFF");
 assert.equal(String.fromCharCode(...wav.slice(8,12)),"WAVE");
 assert.equal(new DataView(wav.buffer,wav.byteOffset,wav.byteLength).getUint32(40,true),wav.length-44);
 assert.ok(wav.length>220000);
});

rmSync(temp,{recursive:true,force:true});

test("Music songwriting is a real standalone executable capability with a document output contract",()=>{
 const adapter=createMusicSongwritingAdapter();
 assert.equal(adapter.studioId,"music");
 assert.equal(adapter.capabilities[0].availability,"implemented");
 assert.deepEqual(adapter.capabilities[0].operationKinds,["write_song"]);
 const base={id:"song-1",studioId:"music",capabilityId:"music.songwriting",action:"write_song",objective:"Write a complete original song",inputs:{},dependsOn:[],optionalDependencyIds:[],outputContract:{kind:"document",description:"Complete song lyrics",requiredMetadata:["saved_asset","asset_id","download_reference"],requiredVerification:["storage_readback","file_integrity","download"]},approvalRequired:false,idempotencyKey:"song-1",timeoutMs:60000,retry:{maxAttempts:1,retryableErrors:[]}};
 assert.deepEqual(adapter.validate(base),{valid:true,errors:[]});
 assert.equal(adapter.validate({...base,outputContract:{...base.outputContract,kind:"audio"}}).valid,false);
});

test("Music full-song verification rejects arrangements with silent middle or final sections",()=>{
 const complete={durationSeconds:90,events:[{startSeconds:2},{startSeconds:8},{startSeconds:35},{startSeconds:42},{startSeconds:68},{startSeconds:82}]};
 const incomplete={durationSeconds:90,events:[{startSeconds:2},{startSeconds:8},{startSeconds:15},{startSeconds:22}]};
 assert.deepEqual(inspectMusicSectionCoverage(complete),{passed:true,sections:[2,2,2]});
 assert.deepEqual(inspectMusicSectionCoverage(incomplete),{passed:false,sections:[4,0,0]});
});
