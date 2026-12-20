import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { combineWavFiles, decodeBase64Audio, splitNarrationText } from "../src/studios/AudiobookStudioEngine.js";

function wav(samples) {
  const bytes = new Uint8Array(44 + samples.length);
  const view = new DataView(bytes.buffer);
  const text = (offset,value) => { for(let i=0;i<value.length;i++) bytes[offset+i]=value.charCodeAt(i); };
  text(0,"RIFF");view.setUint32(4,bytes.length-8,true);text(8,"WAVE");
  text(12,"fmt ");view.setUint32(16,16,true);view.setUint16(20,1,true);
  view.setUint16(22,1,true);view.setUint32(24,24000,true);view.setUint32(28,48000,true);
  view.setUint16(32,2,true);view.setUint16(34,16,true);text(36,"data");view.setUint32(40,samples.length,true);
  bytes.set(samples,44);return bytes;
}

test("Voice Studio sends long scripts in bounded batches and rejects incomplete parts", async () => {
  const workspace = await readFile(new URL("../src/studios/VoiceProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /MAX_LONG_FORM_CHARACTERS = 9000/);
  assert.match(workspace, /splitNarrationText\(script, 2800\)/);
  assert.match(workspace, /data\.partial === true/);
  assert.match(workspace, /completedSegments !== totalSegments/);
  assert.doesNotMatch(workspace, /\.slice\(0,3000\)/);
});

test("splits long narration into complete provider-safe batches", () => {
  const source = ("A sentence that must remain intact. ").repeat(400);
  const parts = splitNarrationText(source, 2800);
  assert.ok(parts.length > 1);
  assert.ok(parts.every(part => part.length <= 2800));
  assert.ok(parts.every(part => part.length > 0));
  assert.equal(parts.join(" ").replace(/\s+/g, " ").trim(), source.replace(/\s+/g, " ").trim());
});

test("joins PCM WAV chapter segments and updates RIFF/data lengths", async () => {
  const combined=combineWavFiles([wav([1,2,3,4]),wav([5,6,7,8])]);
  const bytes=new Uint8Array(await combined.arrayBuffer());
  const view=new DataView(bytes.buffer);
  assert.equal(combined.type,"audio/wav");
  assert.equal(view.getUint32(4,true),bytes.length-8);
  assert.equal(view.getUint32(40,true),8);
  assert.deepEqual(Array.from(bytes.slice(44)),[1,2,3,4,5,6,7,8]);
});

test("rejects WAV segments with mismatched sample formats", () => {
  const other=wav([1,2]);
  new DataView(other.buffer).setUint32(24,44100,true);
  assert.throws(()=>combineWavFiles([wav([1,2]),other]),/different WAV formats/);
});

test("rejects invalid or empty audio input", () => {
  assert.throws(()=>combineWavFiles([]),/Generate at least one/);
  assert.throws(()=>combineWavFiles([new Uint8Array([1,2,3])]),/invalid WAV/);
});

test("decodes provider base64 audio", () => {
  assert.deepEqual(Array.from(decodeBase64Audio("AQIDBA==")),[1,2,3,4]);
});
