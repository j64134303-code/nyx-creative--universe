import test from "node:test";
import assert from "node:assert/strict";
import { createGameLiveStream } from "./GameLiveStreaming.js";

class FakePeerConnection {
  constructor() { this.connectionState = "new"; this.localDescription = null; this.remoteDescription = null; this.tracks = []; }
  addTrack(track, stream) { this.tracks.push({ track, stream }); }
  async createOffer() { return { type: "offer", sdp: "fake-offer" }; }
  async createAnswer() { return { type: "answer", sdp: "fake-answer" }; }
  async setLocalDescription(value) { this.localDescription = value; }
  async setRemoteDescription(value) { this.remoteDescription = value; }
  async addIceCandidate(value) { this.lastCandidate = value; }
  close() { this.connectionState = "closed"; }
}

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
  const track = { kind: "video" };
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
  const track = { kind: "video" };
  await manager.startBroadcast({ getVideoTracks: () => [track], getTracks: () => [track] }, "host");
  await manager.handleSignal({ fromUserId: "viewer-1", targetUserId: "host", signal: { type: "watch" } });
  assert.equal(await manager.handleSignal({ fromUserId: "viewer-2", targetUserId: "host", signal: { type: "watch" } }), false);
  assert.match(statuses.at(-1), /Viewer limit reached/);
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
