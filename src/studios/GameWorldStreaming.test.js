import test from "node:test";
import assert from "node:assert/strict";
import { createGameWorldStreamer, gameWorldChunkCoordinates, normalizeGameWorldStreamingConfig } from "./GameWorldStreaming.js";

test("world chunk coordinates use stable negative and positive grid boundaries",()=>{
  assert.deepEqual(gameWorldChunkCoordinates(0,0,32),{x:0,z:0});
  assert.deepEqual(gameWorldChunkCoordinates(31.99,-32,32),{x:0,z:-1});
  assert.deepEqual(gameWorldChunkCoordinates(-32.01,64,32),{x:-2,z:2});
});

test("world streaming queues nearby chunks with distance-based levels of detail",()=>{
  const streamer=createGameWorldStreamer({chunkSize:32,loadRadius:2,maxActiveChunks:25,maxLoadsPerUpdate:25});
  const result=streamer.update({x:0,z:0});
  assert.equal(result.activeChunks.length,25);
  assert.equal(result.entered.length,25);
  assert.equal(result.activeChunks.find(chunk=>chunk.x===0&&chunk.z===0).lodStep,1);
  assert.equal(result.activeChunks.find(chunk=>chunk.x===2&&chunk.z===0).lodStep,4);
  assert.equal(result.activeChunks.every(chunk=>chunk.status==="queued"),true);
});

test("streaming enforces strict active chunk budgets during long traversals",()=>{
  const streamer=createGameWorldStreamer({loadRadius:4,unloadRadius:6,maxActiveChunks:49,maxLoadsPerUpdate:49});
  for(let x=0;x<500;x+=17)streamer.update({x,z:x/2});
  assert.ok(streamer.size<=49);
  assert.ok(streamer.snapshot().chunks.length<=49);
});

test("chunk lifecycle records successful loads, failures and retries",()=>{
  const streamer=createGameWorldStreamer({loadRadius:1,maxActiveChunks:9,maxLoadsPerUpdate:9});
  const result=streamer.update({x:0,z:0});
  const chunk=result.entered[0];
  assert.equal(streamer.markLoaded(chunk.x,chunk.z,{assetCount:12}),true);
  assert.equal(streamer.markFailed(chunk.x,chunk.z,"asset fetch failed"),true);
  assert.equal(streamer.retryFailed().length,1);
  const restored=streamer.snapshot().chunks.find(item=>item.key===chunk.key);
  assert.equal(restored.status,"queued");
  assert.equal(restored.lastError,null);
});

test("streaming normalization bounds chunk sizes, radii and load work",()=>{
  const config=normalizeGameWorldStreamingConfig({chunkSize:1,loadRadius:99,unloadRadius:0,maxActiveChunks:9999,maxLoadsPerUpdate:9999});
  assert.equal(config.chunkSize,16);
  assert.equal(config.loadRadius,12);
  assert.equal(config.unloadRadius,13);
  assert.equal(config.maxActiveChunks,625);
  assert.equal(config.maxLoadsPerUpdate,128);
});
