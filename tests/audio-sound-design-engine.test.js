import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderSoundDesign, SOUND_DESIGN_LAYERS, SOUND_DESIGN_MOODS } from "../src/studios/AudioSoundDesignEngine.js";

async function pcm(blob){const bytes=new Uint8Array(await blob.arrayBuffer());return{bytes,view:new DataView(bytes.buffer)};}

test("sound design engine renders layered ambience, creature calls and emotional cues as WAV",async()=>{
 const result=renderSoundDesign({duration:2,intensity:.7,layers:["wind","birds","lion","elephant","monkey","frog","owl","wolf","hyena","leaves"],mood:"suspense",sampleRate:16000});
 const {bytes,view}=await pcm(result.blob);
 assert.equal(result.blob.type,"audio/wav");
 assert.equal(String.fromCharCode(...bytes.slice(0,4)),"RIFF");
 assert.equal(String.fromCharCode(...bytes.slice(8,12)),"WAVE");
 assert.equal(view.getUint32(24,true),16000);
 assert.equal(view.getUint16(22,true),1);
 assert.equal(result.durationSeconds,2);
 assert.equal(result.sourceKind,"synthesized-not-field-recording");
 assert.deepEqual(result.layers,["wind","birds","lion","elephant","monkey","frog","owl","wolf","hyena","leaves"]);
 assert.ok(bytes.slice(44).some(value=>value!==0));
});

test("all supported emotional sound-design directions render without adding background music",async()=>{
 for(const mood of SOUND_DESIGN_MOODS){
  const result=renderSoundDesign({duration:1,intensity:.65,mood,layers:mood==="neutral"?["wind"]:[],noBackgroundMusic:true,sampleRate:16000});
  const {bytes}=await pcm(result.blob);
  assert.equal(result.mood,mood);
  assert.ok(bytes.slice(44).some(value=>value!==0),mood+" must not render silence");
  assert.equal(result.noBackgroundMusic,true);
 }
});

test("sound design supports instrument cues and preserves creator exclusions",async()=>{
 const result=renderSoundDesign({duration:2,intensity:.7,layers:["guitar","crystal","applause"],mood:"excitement",noBackgroundMusic:true,musicalTone:true,sampleRate:16000});
 const {bytes}=await pcm(result.blob);
 assert.ok(bytes.slice(44).some(value=>value!==0));
 assert.equal(result.noBackgroundMusic,true);
 assert.equal(result.musicalTone,false,"no-background-music must suppress the optional tonal bed but retain the guitar layer");
 assert.deepEqual(result.layers,["guitar","crystal","applause"]);
 assert.equal(result.renderMode,"procedural-sound-design");
});

test("sound design rejects unknown layers rather than silently substituting a generic effect",()=>{
 assert.throws(()=>renderSoundDesign({duration:1,layers:["unlisted-creature"]}),/No requested sound was silently replaced/);
 assert.ok(SOUND_DESIGN_LAYERS.some(layer=>layer.id==="elephant"));
 assert.ok(SOUND_DESIGN_LAYERS.some(layer=>layer.id==="guitar"));
});

test("Audio intent is routed for supporting Audio operations in Film-led projects",()=>{
 const core=readFileSync(new URL("../supabase/functions/nyx-core/index.ts",import.meta.url),"utf8");
 const start=core.indexOf("function applyAudioCreativeIntent(");
 const end=core.indexOf("/* -------------------------\\n   18. RUN THE COMPLETE AI RESPONSE",start);
 const resolver=core.slice(start,end);
 assert.match(resolver,/hasAudioSoundOperation/);
 assert.match(resolver,/requestedMood/);
 assert.match(resolver,/parameters\.mood = requestedMood/);
 assert.match(resolver,/parameters\.layers = requestedLayers/);
});
