import test from "node:test";
import assert from "node:assert/strict";
import { generateSoundEffect, mixAudioTracks } from "../src/studios/AudioStudioEngine.js";
import { renderAnimationFrame, ANIMATION_PRESETS } from "../src/studios/AnimationStudioEngine.js";

test("legacy procedural audio generation is disabled and cannot masquerade as a real recording",()=>{
 assert.throws(()=>generateSoundEffect({type:"birds",duration:2}),/disabled for production/);
 assert.throws(()=>generateSoundEffect({type:"guitar",duration:2}),/disabled for production/);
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


test("mastering presets apply compression, tone shaping, saturation and stereo effects", async()=>{
 const samples=new Float32Array(22050);
 for(let i=0;i<samples.length;i++)samples[i]=Math.sin(i/8)*.65;
 const clean=mixAudioTracks([{channels:[samples],sampleRate:22050,gain:1,pan:0}],{sampleRate:22050,effects:"clean"});
 const cinematic=mixAudioTracks([{channels:[samples],sampleRate:22050,gain:1,pan:0}],{sampleRate:22050,effects:"cinematic"});
 const cleanBytes=new Uint8Array(await clean.blob.arrayBuffer());
 const cinematicBytes=new Uint8Array(await cinematic.blob.arrayBuffer());
 assert.equal(clean.effectsApplied,true);
 assert.equal(cinematic.effectsApplied,true);
 assert.notDeepEqual(cleanBytes,cinematicBytes);
 assert.ok(cinematic.peakAfter<=.981);
});
