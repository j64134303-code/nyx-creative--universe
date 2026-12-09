import test from "node:test";
import assert from "node:assert/strict";
import { generateArrangement, generateBeat } from "../src/studios/BeatMakerEngine.js";

function readHeader(blob){
 return blob.arrayBuffer().then(buffer=>({bytes:new Uint8Array(buffer),view:new DataView(buffer)}));
}

test("instrumental arrangement creates a stereo mix and four usable WAV stems",async()=>{
 const result=generateArrangement({genre:"afrobeat",bpm:100,bars:4,key:"D",scale:"minor",sampleRate:22050});
 assert.equal(result.arrangement,true);
 assert.equal(result.genre,"afrobeat");
 assert.equal(result.key,"D");
 assert.equal(result.scale,"minor");
 assert.equal(result.bars,4);
 assert.equal(result.durationSeconds,9.6);
 assert.deepEqual(result.stems.map(stem=>stem.id),["rhythm","bass","chords","melody"]);
 const mix=await readHeader(result.blob);
 assert.equal(String.fromCharCode(...mix.bytes.slice(0,4)),"RIFF");
 assert.equal(String.fromCharCode(...mix.bytes.slice(8,12)),"WAVE");
 assert.equal(mix.view.getUint16(22,true),2);
 assert.equal(mix.view.getUint16(34,true),16);
 for(const stem of result.stems){
  assert.equal(stem.blob.type,"audio/wav");
  const data=await stem.blob.arrayBuffer();
  assert.ok(data.byteLength>44);
  assert.ok(new Int16Array(data,44).some(sample=>sample!==0),stem.id+" stem should contain audio");
 }
});

test("instrumental arrangement safely defaults invalid key and scale",()=>{
 const result=generateArrangement({key:"not-a-key",scale:"not-a-scale",bars:4,sampleRate:22050});
 assert.equal(result.key,"C");
 assert.equal(result.scale,"minor");
 assert.equal(result.stems.length,4);
});

test("existing beat generation remains compatible and exposes source samples",()=>{
 const result=generateBeat({genre:"hip-hop",bpm:100,bars:4,sampleRate:22050});
 assert.equal(result.blob.type,"audio/wav");
 assert.ok(result.samples instanceof Float32Array);
 assert.equal(result.bars,4);
});
