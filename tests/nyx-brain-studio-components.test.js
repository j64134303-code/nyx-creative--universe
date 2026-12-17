import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
const dir=mkdtempSync(join(tmpdir(),"nyx-studio-components-"));
const bundle=(name,path)=>{const out=join(dir,name+".mjs");execFileSync("npx",["esbuild",path,"--bundle","--format=esm","--platform=node","--outfile="+out],{stdio:"pipe"});return out;};
const animation=await import(pathToFileURL(bundle("animation","supabase/functions/nyx-brain/animation-production-adapters.ts")).href);
const character=await import(pathToFileURL(bundle("character","supabase/functions/nyx-brain/character-reference-adapter.ts")).href);
const artifacts=await import(pathToFileURL(bundle("artifacts","supabase/functions/nyx-brain/studio-artifact-adapters.ts")).href);
const composite=await import(pathToFileURL(bundle("composite","supabase/functions/nyx-brain/composite-adapter.ts")).href);
const film=await import(pathToFileURL(bundle("film","supabase/functions/nyx-brain/film-timeline-adapter.ts")).href);
test("Film development is a registered specialist artifact engine, separate from retrieval",()=>{
 const adapters=artifacts.createStudioArtifactAdapters();
 assert.ok(adapters.some(item=>item.studioId==="film"&&item.capabilities.some(cap=>cap.id==="film.develop")));
});
test("Character reference renderer accepts a substantive local SVG and rejects remote or empty art",()=>{
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 500"><title>Character</title><desc>Full-body character reference</desc><g id="character"><circle cx="150" cy="70" r="35"/><rect x="110" y="110" width="80" height="150"/><path d="M110 260 L80 430 L120 430 L150 300 L180 430 L220 430 L190 260 Z"/><circle cx="138" cy="65" r="4"/><circle cx="162" cy="65" r="4"/><path d="M135 88 Q150 100 165 88"/><line x1="110" y1="150" x2="65" y2="245"/><line x1="190" y1="150" x2="235" y2="245"/></g></svg>';
 assert.equal(character.inspectCharacterSvg(svg).passed,true);
 assert.equal(character.inspectCharacterSvg('<svg><image href="https://example.com/a.png"/></svg>').passed,false);
 assert.equal(character.inspectCharacterSvg('<svg></svg>').passed,false);
});
test("2D Animation requires actual motion in a self-contained scene",()=>{
 const html='<!doctype html><html><head><style>@keyframes drift{to{transform:translateX(30px)}}</style></head><body><svg viewBox="0 0 100 100"><circle cx="20" cy="20" r="10" style="animation:drift 2s infinite alternate"/></svg><button id="play">Play</button><script>document.querySelector("#play").addEventListener("click",()=>{});</script></body></html>';
 assert.equal(animation.inspectMotionHtml(html,"2d").passed,true);
 assert.equal(animation.inspectMotionHtml('<html><body><svg></svg></body></html>',"2d").passed,false);
});
test("3D rig scene requires WebGL, mesh, hierarchy, joint motion and geometry export",()=>{
 const html='<!doctype html><html><body><canvas id="scene"></canvas><script>const gl=document.querySelector("canvas").getContext("webgl");gl.drawArrays(gl.TRIANGLES,0,3);const vertices=new Float32Array([0,0,0,1,0,0,0,1,0]);const indices=new Uint16Array([0,1,2]);const bones=[{name:"root",parent:null},{name:"arm",parent:0}];function animate(){bones[1].rotation=.1;requestAnimationFrame(animate)}animate();function exportModel(){const obj="v 0 0 0";const blob=new Blob([obj]);}</script></body></html>';
 assert.equal(animation.inspectMotionHtml(html,"3d").passed,true);
 assert.equal(animation.inspectMotionHtml('<html><body><canvas></canvas><script>getContext("webgl")</script></body></html>',"3d").passed,false);
});
test("Film timeline validation checks complete sequential coverage and owned visual assets",()=>{
 const valid={durationSeconds:10,aspectRatio:"9:16",soundtrackBrief:"Warm score",soundEffects:[],scenes:[
  {id:"one",startSeconds:0,durationSeconds:5,visualPrompt:"A wide opening scene with clear visual direction.",sourceAssetId:"asset-1"},
  {id:"two",startSeconds:5,durationSeconds:5,visualPrompt:"A close ending scene with clear visual direction.",sourceAssetId:null}
 ]};
 assert.equal(film.validateFilmTimeline(valid,new Set(["asset-1"])).passed,true);
 const foreign=structuredClone(valid);foreign.scenes[0].sourceAssetId="foreign-asset";
 assert.equal(film.validateFilmTimeline(foreign,new Set(["asset-1"])).passed,false);
 const gap=structuredClone(valid);gap.scenes[1].startSeconds=7;
 assert.equal(film.validateFilmTimeline(gap,new Set(["asset-1"])).passed,false);
});
test("Composite adapter routes capability validation to the owning specialist",()=>{
 const make=(id)=>({studioId:"books",version:id,capabilities:[{id,studioId:"books"}],validate:op=>({valid:op.capabilityId===id,errors:[]}),plan:async()=>[],execute:async()=>({}),verify:async result=>result,classifyFailure:()=>({code:id,retryable:false})});
 const merged=composite.combineStudioAdapters(make("books.one"),make("books.two"));
 assert.equal(merged.validate({capabilityId:"books.one"}).valid,true);
 assert.equal(merged.validate({capabilityId:"books.two"}).valid,true);
 assert.equal(merged.validate({capabilityId:"books.missing"}).valid,false);
});
rmSync(dir,{recursive:true,force:true});
