import test from "node:test";
import assert from "node:assert/strict";
import { createGameLiveStream, planGameStreamTopology } from "./GameLiveStreaming.js";

class FakePeerConnection {
  constructor() { FakePeerConnection.instances.push(this); this.connectionState = "new"; this.localDescription = null; this.remoteDescription = null; this.tracks = []; }
  addTrack(track, stream) { this.tracks.push({ track, stream }); }
  async createOffer() { return { type: "offer", sdp: "fake-offer" }; }
  async createAnswer() { return { type: "answer", sdp: "fake-answer" }; }
  async setLocalDescription(value) { this.localDescription = value; }
  async setRemoteDescription(value) { this.remoteDescription = value; }
  async addIceCandidate(value) { this.lastCandidate = value; }
  close() { this.connectionState = "closed"; }
}
FakePeerConnection.instances = [];

globalThis.RTCPeerConnection = FakePeerConnection;

test("broadcast requires a video track", async () => {
  const manager = createGameLiveStream();
  await assert.rejects(manager.startBroadcast({ getVideoTracks: () => [] }, "host"), /SCREEN_VIDEO_TRACK_REQUIRED/);
});

test("host creates an offer for an authenticated room viewer", async () => {
  const sent = [];
  const manager = createGameLiveStream({
    sendSignal: async message => sent.push(message),
    maxViewers: 2
  });
  const track = { kind: "video", stop() {} };
  const stream = { getVideoTracks: () => [track], getTracks: () => [track] };
  await manager.startBroadcast(stream, "host");
  assert.equal(await manager.handleSignal({ fromUserId: "viewer-1", targetUserId: "host", signal: { type: "watch" } }), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].targetUserId, "viewer-1");
  assert.equal(sent[0].signal.type, "offer");
  assert.equal(manager.viewerCount, 1);
});

test("broadcast enforces its configured peer-to-peer viewer bound", async () => {
  const statuses = [];
  const manager = createGameLiveStream({ sendSignal: async () => {}, onStatus: value => statuses.push(value), maxViewers: 1 });
  const track = { kind: "video", stop() {} };
  await manager.startBroadcast({ getVideoTracks: () => [track], getTracks: () => [track] }, "host");
  await manager.handleSignal({ fromUserId: "viewer-1", targetUserId: "host", signal: { type: "watch" } });
  assert.equal(await manager.handleSignal({ fromUserId: "viewer-2", targetUserId: "host", signal: { type: "watch" } }), false);
  assert.match(statuses.at(-1), /viewer limit reached/i);
  assert.equal(manager.viewerCount, 1);
});

test("viewer sends a watch request and ignores signals for other recipients", async () => {
  const sent = [];
  const manager = createGameLiveStream({ sendSignal: async message => sent.push(message) });
  await manager.watch("host-1", "viewer-1");
  assert.equal(sent[0].targetUserId, "host-1");
  assert.equal(sent[0].signal.type, "watch");
  assert.equal(await manager.handleSignal({ fromUserId: "host-1", targetUserId: "someone-else", signal: { type: "offer" } }), false);
});

test("viewer answers a host offer and accepts queued ICE candidates", async () => {
  const original = globalThis.RTCPeerConnection;
  globalThis.RTCPeerConnection = FakePeerConnection;
  try {
    const sent = [];
    const manager = createGameLiveStream({ sendSignal: async message => sent.push(message) });
    await manager.watch("host-1", "viewer-1");
    await manager.handleSignal({ fromUserId: "host-1", targetUserId: "viewer-1", signal: { type: "ice", candidate: { candidate: "candidate:1" } } });
    await manager.handleSignal({ fromUserId: "host-1", targetUserId: "viewer-1", signal: { type: "offer", description: { type: "offer", sdp: "offer" } } });
    assert.equal(sent.at(-1).signal.type, "answer");
    assert.equal(sent.at(-1).targetUserId, "host-1");
  } finally {
    if (original === undefined) delete globalThis.RTCPeerConnection;
    else globalThis.RTCPeerConnection = original;
  }
});

test("stream topology uses an SFU for audiences above the peer-mesh tier",()=>{
 const plan=planGameStreamTopology({requestedViewers:2500,sfuAvailable:true,providerCapacity:5000});
 assert.equal(plan.mode,"sfu");assert.equal(plan.capacity,5000);assert.equal(plan.requiresInfrastructure,false);
});
test("public broadcasts require SFU and CDN rather than pretending peer mesh scales",()=>{
 const blocked=planGameStreamTopology({audience:"public",requestedViewers:10000});
 assert.equal(blocked.mode,"infrastructure-required");assert.deepEqual(blocked.required,["SFU","CDN"]);
 const ready=planGameStreamTopology({audience:"public",requestedViewers:10000,sfuAvailable:true,cdnAvailable:true,providerCapacity:50000});
 assert.equal(ready.mode,"sfu-cdn");assert.equal(ready.capacity,50000);
});
test("media provider adapter publishes and subscribes without peer mesh viewer cap",async()=>{
 const calls=[];
 const adapter={
  publish:async(stream,callbacks)=>{calls.push("publish");callbacks.onViewerCount(18000);},
  subscribe:async(host)=>{calls.push("subscribe:"+host);},
  stop:()=>calls.push("stop")
 };
 const track={kind:"video",stop(){}};
 const manager=createGameLiveStream({mediaAdapter:adapter});
 await manager.startBroadcast({getVideoTracks:()=>[track],getTracks:()=>[track]},"host");
 assert.equal(manager.topology,"provider");assert.equal(manager.viewerCount,18000);
 await manager.watch("host-user","viewer-user");
 assert.deepEqual(calls.slice(0,2),["publish","subscribe:host-user"]);
 manager.stop();assert.equal(calls.at(-1),"stop");
});


test("SFU viewer count reports zero after the last viewer disconnects", async () => {
  let count = 3;
  const adapter = {
    get viewerCount() { return count; },
    publish: async (_stream, callbacks) => callbacks.onViewerCount(count),
    subscribe: async () => true,
    stop: async () => {}
  };
  const manager = createGameLiveStream({ mediaAdapter: adapter });
  const track = { kind: "video", stop() {} };
  await manager.startBroadcast({ getVideoTracks: () => [track], getTracks: () => [track] }, "host");
  assert.equal(manager.viewerCount, 3);
  count = 0;
  assert.equal(manager.viewerCount, 0);
  manager.stop();
});


test("host can block a peer viewer, remove its stream slot and prevent reconnects", async () => {
  const sent = [];
  const updates = [];
  const moderation = [];
  const manager = createGameLiveStream({ sendSignal: async message => sent.push(message), onViewerChange: ids => updates.push(ids), onModeration: event => moderation.push(event) });
  const track = { kind: "video", stop() {} };
  await manager.startBroadcast({ getVideoTracks: () => [track], getTracks: () => [track] }, "host");
  await manager.handleSignal({ fromUserId: "viewer-1", targetUserId: "host", signal: { type: "watch" } });
  assert.deepEqual(manager.viewerIds, ["viewer-1"]);
  assert.equal(await manager.blockViewer("viewer-1"), true);
  assert.deepEqual(manager.viewerIds, []);
  assert.equal(await manager.handleSignal({ fromUserId: "viewer-1", targetUserId: "host", signal: { type: "watch" } }), false);
  assert.equal(moderation.at(-1).type, "blocked");
  assert.deepEqual(updates.at(-1), []);
  manager.stop();
});

test("host reports a viewer and only mutes local remote audio when a track is available", () => {
  const moderation = [];
  const manager = createGameLiveStream({ onModeration: event => moderation.push(event) });
  assert.equal(manager.muteViewer("viewer-1", true), false);
  assert.equal(manager.reportViewer("viewer-1", "spam"), true);
  assert.equal(moderation[0].type, "report");
  assert.equal(moderation[0].reason, "spam");
  assert.equal(manager.unblockViewer("viewer-1"), false);
  manager.stop();
});


test("host can mute an individual peer stream locally and remove its media", async () => {
  const manager = createGameLiveStream({ sendSignal: async () => {} });
  const video = { kind: "video", stop() {} };
  const broadcast = { getVideoTracks: () => [video], getTracks: () => [video] };
  await manager.startBroadcast(broadcast, "host");
  await manager.handleSignal({ fromUserId: "viewer-a", targetUserId: "host", signal: { type: "watch" } });
  const audio = { kind: "audio", enabled: true, stop() { this.stopped = true; } };
  const remote = { getTracks: () => [audio], getAudioTracks: () => [audio] };
  FakePeerConnection.instances.at(-1).ontrack({ streams: [remote] });
  assert.equal(manager.muteViewer("viewer-a", true), true);
  assert.equal(audio.enabled, false);
  assert.equal(manager.muteViewer("viewer-a", false), true);
  assert.equal(audio.enabled, true);
  await manager.removeViewer("viewer-a");
  assert.equal(audio.stopped, true);
  assert.deepEqual(manager.viewerIds, []);
  manager.stop();
});

test("stream topology safely normalizes invalid audience sizes without adding a product cap", () => {
  assert.equal(planGameStreamTopology({ requestedViewers: Number.POSITIVE_INFINITY }).requestedViewers, 1);
  assert.equal(planGameStreamTopology({ requestedViewers: 12000, sfuAvailable: true }).requestedViewers, 12000);
});
