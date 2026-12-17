import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
const dir=mkdtempSync(join(tmpdir(),"nyx-audio-dsp-")),bundle=join(dir,"audio.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/audio-dsp.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {decodePcmWav,mixWavTracks}=await import(pathToFileURL(bundle).href);
function tone(freq=440,seconds=1,rate=22050,amplitude=.4){
 const frames=Math.floor(seconds*rate),out=new Uint8Array(44+frames*2),v=new DataView(out.buffer);
 const ascii=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));};
 ascii(0,"RIFF");v.setUint32(4,out.length-8,true);ascii(8,"WAVE");ascii(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);ascii(36,"data");v.setUint32(40,frames*2,true);
 for(let i=0;i<frames;i++)v.setInt16(44+i*2,Math.round(Math.sin(2*Math.PI*freq*i/rate)*amplitude*32767),true);
 return out;
}
test("decodes valid PCM WAV and rejects non-WAV inputs",()=>{
 const decoded=decodePcmWav(tone());assert.equal(decoded.channels,1);assert.equal(decoded.sampleRate,22050);assert.ok(decoded.frames>20000);
 assert.throws(()=>decodePcmWav(new TextEncoder().encode("not audio")),/valid WAV/);
});
test("mixes multiple tracks, applies gain/pan/fades and exports stereo WAV",()=>{
 const result=mixWavTracks({tracks:[{bytes:tone(220,1),options:{gainDb:-3,pan:-.5,fadeInMs:50}},{bytes:tone(440,1),options:{gainDb:-6,pan:.5,fadeOutMs:100}}]});
 assert.equal(result.trackCount,2);assert.equal(result.channels,2);assert.ok(result.bytes.length>result.sampleRate*4);
 assert.equal(String.fromCharCode(...result.bytes.slice(0,4)),"RIFF");assert.equal(result.checks.every(x=>x.passed),true);
});
test("normalizes overlapping tracks below target peak",()=>{
 const result=mixWavTracks({tracks:[{bytes:tone(220,1,22050,.9)},{bytes:tone(440,1,22050,.9)}],targetPeakDb:-2});
 assert.ok(result.peakAfterNormalization<=Math.pow(10,-2/20)+.0001);assert.ok(result.normalizationGainDb<0);
});
test("enforces bounded track count and session duration",()=>{
 assert.throws(()=>mixWavTracks({tracks:[]}),/between one and sixteen/);
 assert.throws(()=>mixWavTracks({tracks:[{bytes:tone(220,2)}],maxDurationSeconds:1}),/exceeds/);
});

test("reopens the exported mix as a valid stereo PCM16 WAV with matching duration",()=>{
 const result=mixWavTracks({tracks:[{bytes:tone(330,.75)}],sampleRate:32000});
 const decoded=decodePcmWav(result.bytes);
 assert.equal(decoded.channels,2);assert.equal(decoded.sampleRate,32000);
 assert.ok(Math.abs(decoded.frames/decoded.sampleRate-.75)<.001);
 assert.equal(result.checks.every(x=>x.passed),true);
});
test("rejects trim ranges outside the source instead of manufacturing silent frames",()=>{
 assert.throws(()=>mixWavTracks({tracks:[{bytes:tone(220,.25),options:{trimStartMs:1000}}]}),/outside the source audio duration/);
 assert.throws(()=>mixWavTracks({tracks:[{bytes:tone(220,.25),options:{trimStartMs:100,trimEndMs:90}}]}),/later than its trim start/);
});
test("rejects truncated RIFF chunks",()=>{
 const broken=tone();broken[40]=0xff;broken[41]=0xff;broken[42]=0xff;broken[43]=0x7f;
 assert.throws(()=>decodePcmWav(broken),/chunk exceeds|RIFF size/);
});

rmSync(dir,{recursive:true,force:true});
