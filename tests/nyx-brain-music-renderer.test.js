import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
const dir=mkdtempSync(join(tmpdir(),"nyx-music-render-")),bundle=join(dir,"music.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/nyx-creative-audio-adapters.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const music=await import(pathToFileURL(bundle).href);
const audioBundle=join(dir,"dsp.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/audio-dsp.ts","--bundle","--format=esm","--platform=node","--outfile="+audioBundle],{stdio:"pipe"});
const {decodePcmWav}=await import(pathToFileURL(audioBundle).href);
const notes=instrument=>Array.from({length:12},(_,i)=>({startSeconds:i*.22,durationSeconds:.32,frequencyHz:220*Math.pow(2,i%5/12),velocity:.45,waveform:"sine",instrument,pan:(i%3-1)*.5}));
test("Music renderer exports real stereo PCM16 at 44.1 kHz with bounded peaks",()=>{
 const bytes=music.renderMusicWav({title:"Test",tempo:100,durationSeconds:5,events:notes("piano")});
 const decoded=decodePcmWav(bytes);assert.equal(decoded.channels,2);assert.equal(decoded.sampleRate,44100);assert.ok(decoded.frames>200000);
 let peak=0;for(const channel of decoded.samples)for(const sample of channel)peak=Math.max(peak,Math.abs(sample));
 assert.ok(peak>0.01&&peak<=.9);
});
test("Different instrument timbres produce distinct playable waveforms",()=>{
 const piano=music.renderMusicWav({title:"Piano",tempo:100,durationSeconds:5,events:notes("piano")});
 const bell=music.renderMusicWav({title:"Bell",tempo:100,durationSeconds:5,events:notes("bell")});
 assert.equal(piano.length,bell.length);
 assert.notDeepEqual(piano,bell);
});
test.after(()=>rmSync(dir,{recursive:true,force:true}));

test("Full-song verification rejects arrangements with silent middle or final sections",()=>{
 const complete={durationSeconds:90,events:[{startSeconds:2},{startSeconds:8},{startSeconds:35},{startSeconds:42},{startSeconds:68},{startSeconds:82}]};
 const incomplete={durationSeconds:90,events:[{startSeconds:2},{startSeconds:8},{startSeconds:15},{startSeconds:22}]};
 assert.deepEqual(music.inspectMusicSectionCoverage(complete),{passed:true,sections:[2,2,2]});
 assert.deepEqual(music.inspectMusicSectionCoverage(incomplete),{passed:false,sections:[4,0,0]});
});
