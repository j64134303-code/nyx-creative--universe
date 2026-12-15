import test from "node:test";
import assert from "node:assert/strict";
import { generateSoundEffect, mixAudioTracks, SOUND_EFFECTS } from "../src/studios/AudioStudioEngine.js";
import { renderAnimationFrame, ANIMATION_PRESETS } from "../src/studios/AnimationStudioEngine.js";

test("audio engine produces valid WAV assets for every procedural effect", async()=>{
 for(const effect of SOUND_EFFECTS){
  const result=generateSoundEffect({type:effect.id,duration:1.5,intensity:.6});
  assert.equal(result.blob.type,"audio/wav");
  const bytes=new Uint8Array(await result.blob.arrayBuffer());
  assert.equal(String.fromCharCode(...bytes.slice(0,4)),"RIFF");
  assert.equal(String.fromCharCode(...bytes.slice(8,12)),"WAVE");
  assert.ok(bytes.length>44);
 }
});

test("audio engine renders multiple requested layers and honors no-background-music",async()=>{
 const result=generateSoundEffect({type:"custom",duration:2,intensity:.7,layers:["laughter","crystal","guitar"],noBackgroundMusic:true,musicalTone:true});
 assert.equal(result.durationSeconds,2);
 assert.equal(result.blob.type,"audio/wav");
 assert.equal(result.noBackgroundMusic,true);
 assert.equal(result.renderMode,"procedural-synthesis");
 assert.deepEqual(result.layers,["laughter","crystal","guitar"]);
 const suppressed=generateSoundEffect({type:"custom",duration:2,intensity:.7,layers:["laughter","crystal","guitar"],noBackgroundMusic:true,musicalTone:false});
 const [a,b]=await Promise.all([result.blob.arrayBuffer(),suppressed.blob.arrayBuffer()]);
 assert.deepEqual(new Uint8Array(a),new Uint8Array(b));
 assert.throws(()=>generateSoundEffect({type:"unrecognized-sound-family",duration:1}),/No generic impact sound was substituted/);
 assert.throws(()=>generateSoundEffect({type:"custom",duration:1,layers:["unimplemented-layer"]}),/No layer was silently omitted/);
});

test("audio engine clamps duration and produces non-silent samples", async()=>{
 const result=generateSoundEffect({type:"impact",duration:99,intensity:1});
 assert.equal(result.durationSeconds,30);
 const bytes=new Uint8Array(await result.blob.arrayBuffer());
 assert.ok(bytes.slice(44).some(value=>value!==0));
});

test("animation renderer supports every preset and draws into a canvas context",()=>{
 const calls=[];
 const ctx={clearRect:(...a)=>calls.push(["clear",...a]),fillRect:(...a)=>calls.push(["rect",...a]),beginPath:()=>calls.push(["begin"]),moveTo:()=>{},lineTo:()=>{},stroke:()=>{},arc:()=>calls.push(["arc"]),fill:()=>calls.push(["fill"]),fillText:()=>calls.push(["text"]),createLinearGradient:()=>({addColorStop:()=>{}}),ellipse:()=>{},save:()=>{},restore:()=>{},translate:()=>{},rotate:()=>{},scale:()=>{},drawImage:()=>{},set shadowColor(v){},set shadowBlur(v){},set shadowOffsetY(v){}};
 for(const preset of ANIMATION_PRESETS){renderAnimationFrame(ctx,{preset:preset.id,time:1.2,title:"Test"});assert.ok(calls.length>0);}
 assert.ok(calls.some(call=>call[0]==="text"));
});


test("multitrack mixer renders valid stereo WAV and applies speed and gain",async()=>{
 const samples=new Float32Array(22050);for(let i=0;i<samples.length;i++)samples[i]=Math.sin(i/12)*.4;
 const result=mixAudioTracks([
  {channels:[samples],sampleRate:22050,gain:1,pan:-.5,playbackRate:1,startSeconds:0},
  {channels:[samples],sampleRate:22050,gain:.5,pan:.5,playbackRate:2,startSeconds:0}
 ],{sampleRate:22050});
 const bytes=new Uint8Array(await result.blob.arrayBuffer());
 const view=new DataView(bytes.buffer);
 assert.equal(result.trackCount,2);
 assert.equal(result.durationSeconds,1);
 assert.equal(result.sampleRate,22050);
 assert.equal(String.fromCharCode(...bytes.slice(0,4)),"RIFF");
 assert.equal(String.fromCharCode(...bytes.slice(8,12)),"WAVE");
 assert.equal(view.getUint16(22,true),2);
 assert.equal(view.getUint16(34,true),16);
 assert.ok(result.peakAfter<=.981);
 assert.ok(bytes.length>44);
});

test("multitrack mixer rejects empty or fully muted sessions",()=>{
 assert.throws(()=>mixAudioTracks([]),/Add at least one audio track/);
 assert.throws(()=>mixAudioTracks([{channels:[new Float32Array([1])],sampleRate:44100,muted:true}]),/All audio tracks are muted/);
});


test("multitrack mixer places tracks at their requested start offsets",async()=>{
 const samples=new Float32Array(11025).fill(.25);
 const result=mixAudioTracks([{channels:[samples],sampleRate:22050,gain:1,pan:0,playbackRate:1,startSeconds:.5}],{sampleRate:22050});
 const bytes=new Uint8Array(await result.blob.arrayBuffer());
 const view=new DataView(bytes.buffer);
 assert.equal(result.durationSeconds,1);
 assert.equal(view.getInt16(44,true),0);
 assert.ok(Math.abs(view.getInt16(44+11025*4,true))>0);
});
