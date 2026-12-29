import test from "node:test";
import assert from "node:assert/strict";
import { createGame3DHtml } from "../src/studios/Game3DEngine.js";
import { enhanceGameHtmlWithHybridPresentation, inspectHybridGameHtml, shouldUseHybridPresentation } from "../src/studios/GameHybridPresentation.js";

test("NYX selects hybrid 2.5D for 3D horror and survival experiences, not flat games",()=>{
 assert.equal(shouldUseHybridPresentation({requires3D:true,genres:["horror"],brief:"A survival horror subway"}),true);
 assert.equal(shouldUseHybridPresentation({requires3D:true,genres:["racing"],brief:"A competitive circuit racer"}),false);
 assert.equal(shouldUseHybridPresentation({requires3D:false,genres:["horror"],brief:"A 2D horror platformer"}),false);
});

test("hybrid 2.5D adds a transparent 2D atmosphere layer over the real 3D game document",()=>{
 const world=createGame3DHtml({title:"Hybrid Subway Test",scene:{version:1,biome:"urban",lighting:"night",objects:[]}});
 const html=enhanceGameHtmlWithHybridPresentation(world,{title:"Subway Escape",objective:"Find the key. Avoid what follows you."});
 const result=inspectHybridGameHtml(html);
 assert.equal(result.valid,true);
 assert.equal(result.worldRenderer,"3d");
 assert.equal(result.effectsRenderer,"2d");
 assert.equal(result.inputPassthrough,true);
 assert.equal(result.standalone,true);
 assert.match(html,/<canvas[^>]+id="world"/);
 assert.match(html,/nyx-hybrid-effects/);
 assert.match(html,/Find the key\. Avoid what follows you\./);
 assert.match(html,/pointer-events:none/);
 assert.equal(enhanceGameHtmlWithHybridPresentation(html),html,"the hybrid layer must not be duplicated");
});
