import test from "node:test";
import assert from "node:assert/strict";
import { ANIMATION_PRESETS, renderAnimationFrame } from "../src/studios/AnimationStudioEngine.js";

function context(){
 const calls={drawImage:0,translate:0,rotate:0,scale:0,ellipse:0};
 const gradient={addColorStop(){}};
 const ctx={
  calls,clearRect(){},fillRect(){},strokeRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},arc(){},fill(){},fillText(){},ellipse(){},
  createLinearGradient(){return gradient;},save(){},restore(){},translate(){calls.translate++;},rotate(){calls.rotate++;},scale(){calls.scale++;},
  drawImage(){calls.drawImage++;},set fillStyle(v){},set strokeStyle(v){},set lineWidth(v){},set font(v){},set textAlign(v){},set globalAlpha(v){},set shadowColor(v){},set shadowBlur(v){},set shadowOffsetY(v){}
 };
 return ctx;
}

test("Animation Studio exposes supported image-based character motion presets",()=>{
 assert.ok(ANIMATION_PRESETS.some(item=>item.id==="character-bounce"));
 assert.ok(ANIMATION_PRESETS.some(item=>item.id==="character-slide"));
 assert.ok(ANIMATION_PRESETS.some(item=>item.id==="character-orbit"));
 assert.ok(ANIMATION_PRESETS.some(item=>item.id==="character-wave"));
});

test("character motion renders the selected saved identity image into the animation frame",()=>{
 const ctx=context(),image={complete:true,naturalWidth:800,naturalHeight:1200,width:800,height:1200};
 renderAnimationFrame(ctx,{preset:"character-wave",time:1.2,width:960,height:540,characterImage:image});
 assert.equal(ctx.calls.drawImage,1);
 assert.equal(ctx.calls.translate,1);
 assert.equal(ctx.calls.rotate,1);
 assert.equal(ctx.calls.scale,1);
});

test("character motion without a loaded identity image does not invent a character",()=>{
 const ctx=context();
 renderAnimationFrame(ctx,{preset:"character-bounce",time:1,width:960,height:540,characterImage:null});
 assert.equal(ctx.calls.drawImage,0);
});
