import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-voice-engine-"));
const bundle=join(temp,"voice.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/voice-adapter.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {createVoiceAdapter,parseVoiceWav,combineVoiceWav}=await import(pathToFileURL(bundle).href);

function fixtureWav(sample=1000){
 const buffer=new ArrayBuffer(48),view=new DataView(buffer);
 const put=(offset,value)=>{for(let i=0;i<value.length;i++)view.setUint8(offset+i,value.charCodeAt(i));};
 put(0,"RIFF");view.setUint32(4,40,true);put(8,"WAVE");put(12,"fmt ");view.setUint32(16,16,true);
 view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,22050,true);view.setUint32(28,44100,true);
 view.setUint16(32,2,true);view.setUint16(34,16,true);put(36,"data");view.setUint32(40,4,true);
 view.setInt16(44,sample,true);view.setInt16(46,-sample,true);return new Uint8Array(buffer);
}

test("Voice adapter keeps script creation available without claiming unavailable speech synthesis",()=>{
 const adapter=createVoiceAdapter("");
 assert.equal(adapter.capabilities[0].outputKinds.includes("document"),true);
 assert.equal(adapter.capabilities[0].outputKinds.includes("audio"),false);
 assert.equal(adapter.capabilities[0].operationKinds.includes("synthesize_speech"),false);
});

test("Voice adapter registers speech audio only when the provider key is configured",()=>{
 const adapter=createVoiceAdapter("test-key");
 assert.equal(adapter.capabilities[0].outputKinds.includes("audio"),true);
 assert.equal(adapter.capabilities[0].operationKinds.includes("synthesize_speech"),true);
 assert.equal(adapter.validate({studioId:"voice",capabilityId:"voice.narrative",action:"synthesize_speech",outputContract:{kind:"audio"}}).valid,true);
 assert.equal(adapter.validate({studioId:"voice",capabilityId:"voice.narrative",action:"rig_3d",outputContract:{kind:"audio"}}).valid,false);
});

test("Voice WAV parser accepts PCM16 and extracts sample data",()=>{
 const parsed=parseVoiceWav(fixtureWav());
 assert.equal(parsed.rate,22050);
 assert.equal(parsed.channels,1);
 assert.equal(parsed.bits,16);
 assert.equal(parsed.pcm.length,4);
});

test("Voice WAV assembler joins compatible PCM chunks into a valid WAV",()=>{
 const chunks=[parseVoiceWav(fixtureWav(500)),parseVoiceWav(fixtureWav(900))];
 const joined=combineVoiceWav(chunks);
 assert.equal(String.fromCharCode(...joined.slice(0,4)),"RIFF");
 assert.equal(String.fromCharCode(...joined.slice(8,12)),"WAVE");
 assert.equal(new DataView(joined.buffer,joined.byteOffset,joined.byteLength).getUint32(40,true),8);
 assert.equal(joined.length,52);
});

test("Voice WAV parser rejects truncated and non-PCM files",()=>{
 assert.throws(()=>parseVoiceWav(new Uint8Array([1,2,3])));
 const bad=fixtureWav();new DataView(bad.buffer).setUint16(20,3,true);
 assert.throws(()=>parseVoiceWav(bad));
});

rmSync(temp,{recursive:true,force:true});
