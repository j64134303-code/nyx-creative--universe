import test from "node:test";
import assert from "node:assert/strict";
import { BEAT_GENRES, getBeatPattern, generateArrangement, generateBeat } from "../src/studios/BeatMakerEngine.js";

test("beat engine creates downloadable PCM WAV for all included genre grooves", async () => {
  assert.ok(BEAT_GENRES.length >= 10);
  for (const genre of BEAT_GENRES) {
    const result=generateBeat({genre,bpm:120,bars:2});
    assert.equal(result.blob.type,"audio/wav");
    assert.equal(result.bpm,120);
    assert.equal(result.bars,2);
    const bytes=new Uint8Array(await result.blob.arrayBuffer());
    assert.equal(String.fromCharCode(...bytes.slice(0,4)),"RIFF");
    assert.equal(String.fromCharCode(...bytes.slice(8,12)),"WAVE");
    assert.ok(bytes.length>44);
  }
});

test("beat engine clamps unsafe tempo and length values to supported bounds", () => {
  const low=generateBeat({bpm:1,bars:0});
  const high=generateBeat({bpm:999,bars:99});
  assert.equal(low.bpm,50);
  assert.equal(low.bars,1);
  assert.equal(high.bpm,200);
  assert.equal(high.bars,64);
});

test("beat duration follows BPM and bar count", () => {
  const result=generateBeat({bpm:120,bars:4});
  assert.equal(result.durationSeconds,8);
});

test("instrumental arrangements support longer song structures within the render safety limit", () => {
  const result=generateArrangement({genre:"afrobeat",bpm:100,bars:32});
  assert.equal(result.bars,32);
  assert.ok(result.durationSeconds>70);
  assert.equal(result.blob.type,"audio/wav");
  assert.equal(result.stems.length,4);
});

test("instrumental arrangements cap very slow tempos to the three-minute render limit", () => {
  const result=generateArrangement({bpm:50,bars:64});
  assert.ok(result.durationSeconds<=180);
  assert.ok(result.durationSeconds>80);
  assert.equal(result.sampleRate,22050);
  assert.ok(result.bars<64);
});


test("enhanced beat engine exposes distinct drum kits and evolving bar variations", () => {
  const studio=generateBeat({genre:"hip-hop",bpm:96,bars:8,kit:"studio",variation:true});
  const lofi=generateBeat({genre:"hip-hop",bpm:96,bars:8,kit:"lofi",variation:true});
  const staticPattern=generateBeat({genre:"hip-hop",bpm:96,bars:8,kit:"studio",variation:false});
  assert.equal(studio.kit,"studio");
  assert.equal(lofi.kit,"lofi");
  assert.equal(studio.variation,true);
  assert.notDeepEqual(studio.samples,lofi.samples);
  assert.notDeepEqual(studio.samples,staticPattern.samples);
  assert.ok(studio.humanize>=0);
});

test("enhanced beat generation is repeatable for identical settings", () => {
  const first=generateBeat({genre:"afrobeat",bpm:108,bars:4,kit:"808",humanize:.1});
  const second=generateBeat({genre:"afrobeat",bpm:108,bars:4,kit:"808",humanize:.1});
  assert.deepEqual(first.samples,second.samples);
});


test("beat and arrangement WAV exports are 16-bit stereo PCM", async () => {
  const beat=generateBeat({genre:"trap",bpm:140,bars:2});
  const arrangement=generateArrangement({genre:"afrobeat",bpm:105,bars:4,mood:"cinematic",progression:"cinematic"});
  for (const result of [beat,arrangement,...arrangement.stems]) {
    const blob=result.blob;
    const bytes=new Uint8Array(await blob.slice(0,44).arrayBuffer());
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    assert.equal(view.getUint16(20,true),1);
    assert.equal(view.getUint16(22,true),2);
    assert.equal(view.getUint32(24,true),44100);
    assert.equal(view.getUint16(34,true),16);
  }
});

test("instrumental composition responds to mood and chord progression choices", async () => {
  const emotional=generateArrangement({bpm:100,bars:4,mood:"emotional",progression:"emotional"});
  const cinematic=generateArrangement({bpm:100,bars:4,mood:"cinematic",progression:"cinematic"});
  assert.equal(cinematic.mood,"cinematic");
  assert.equal(cinematic.progression,"cinematic");
  const emotionalChords=new Uint8Array(await emotional.stems[2].blob.arrayBuffer());
  const cinematicChords=new Uint8Array(await cinematic.stems[2].blob.arrayBuffer());
  assert.notDeepEqual(emotionalChords,cinematicChords);
});


test("custom 16-step patterns replace genre defaults for beat and arrangement rendering", () => {
  const custom=getBeatPattern("hip-hop");
  custom.kick=Array(16).fill(false);
  custom.kick[2]=true;
  custom.snare=Array(16).fill(false);
  custom.hat=Array(16).fill(false);
  const customBeat=generateBeat({genre:"hip-hop",bpm:100,bars:1,patterns:custom,variation:false,humanize:0});
  const defaultBeat=generateBeat({genre:"hip-hop",bpm:100,bars:1,variation:false,humanize:0});
  assert.notDeepEqual(customBeat.samples,defaultBeat.samples);
  const customArrangement=generateArrangement({genre:"hip-hop",bpm:100,bars:4,patterns:custom});
  assert.equal(customArrangement.stems.length,4);
});


test("imported drum one-shots replace synthesized layers in rendered audio", () => {
  const patterns={kick:Array(16).fill(false),snare:Array(16).fill(false),hat:Array(16).fill(false)};
  patterns.kick[0]=true;
  const sampleKit={kick:{samples:new Float32Array([.7,.6,.5,.4,.3,.2,.1]),sampleRate:44100,name:"user-kick.wav"}};
  const result=generateBeat({genre:"hip-hop",bpm:100,bars:1,patterns,variation:false,humanize:0,sampleKit});
  assert.deepEqual(result.customSampleLayers.map(item=>item.layer),["kick"]);
  assert.equal(result.customSampleLayers[0].name,"user-kick.wav");
  assert.ok(result.samples[0]>.3);
});
