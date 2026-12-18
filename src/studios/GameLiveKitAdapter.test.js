import test from "node:test";
import assert from "node:assert/strict";
import { createGameLiveKitAdapter } from "./GameLiveKitAdapter.js";

const events = {
  TrackSubscribed: "trackSubscribed",
  TrackUnsubscribed: "trackUnsubscribed",
  ParticipantConnected: "participantConnected",
  ParticipantDisconnected: "participantDisconnected",
  Disconnected: "disconnected"
};
class FakeRoom {
  constructor() {
    FakeRoom.latest = this;
    this.handlers = new Map();
    this.remoteParticipants = new Map();
    this.localParticipant = {
      published: [],
      publishTrack: async (track, options) => this.localParticipant.published.push({ track, options }),
      unpublishTracks: async () => {}
    };
  }
  on(name, callback) { this.handlers.set(name, callback); return this; }
  async connect(url, token) { this.url = url; this.token = token; }
  async disconnect() { this.disconnected = true; this.handlers.get(events.Disconnected)?.(); }
}
globalThis.MediaStream = class FakeMediaStream { constructor(tracks) { this.tracks = tracks; } };
const fakeSdk = {
  Room: FakeRoom,
  RoomEvent: events,
  Track: { Source: { ScreenShare: "screen", ScreenShareAudio: "screen-audio", Microphone: "microphone" } }
};

test("SFU adapter requests a scoped publisher token and publishes screen plus audio tracks", async () => {
  const requested = [];
  const video = { kind: "video", readyState: "live", addEventListener() {}, stop() {} };
  const audio = { kind: "audio", readyState: "live", addEventListener() {}, stop() {} };
  const adapter = createGameLiveKitAdapter({
    url: "wss://stream.example.test",
    getRoomCode: () => "abc123",
    tokenProvider: async (role, roomCode) => {
      requested.push({ role, roomCode });
      return { url: "wss://stream.example.test", token: "signed-token" };
    },
    livekitModule: fakeSdk
  });
  await adapter.publish({ getVideoTracks: () => [video], getTracks: () => [video, audio] });
  assert.deepEqual(requested, [{ role: "publisher", roomCode: "ABC123" }]);
  assert.equal(adapter.connected, true);
  assert.equal(adapter.viewerCount, 0);
  await adapter.stop();
  assert.equal(adapter.connected, false);
  assert.equal(adapter.isClosed, true);
});

test("SFU adapter subscribes with viewer credentials and forwards subscribed media", async () => {
  let requestedRole = "";
  let received = null;
  const adapter = createGameLiveKitAdapter({
    url: "wss://stream.example.test",
    getRoomCode: () => "ROOM9",
    tokenProvider: async role => { requestedRole = role; return { token: "viewer-token" }; },
    livekitModule: fakeSdk
  });
  let receivedIdentity = "";
  await adapter.subscribe("host", { onStream: (stream, identity) => { received = stream; receivedIdentity = identity; } });
  assert.equal(requestedRole, "viewer");
  assert.equal(adapter.connected, true);
  assert.equal(received, null);
  const mediaTrack = { id: "media-video", kind: "video" };
  FakeRoom.latest.handlers.get(events.TrackSubscribed)({ sid: "track-1", mediaStreamTrack: mediaTrack }, {}, { identity: "host-user" });
  assert.deepEqual(received.tracks, [mediaTrack]);
  assert.equal(receivedIdentity, "host-user");
  FakeRoom.latest.handlers.get(events.TrackUnsubscribed)({ sid: "track-1", mediaStreamTrack: mediaTrack }, {}, { identity: "host-user" });
  assert.equal(received, null);
  await adapter.stop();
});

test("SFU adapter rejects missing room, missing token and missing video tracks", async () => {
  const noRoom = createGameLiveKitAdapter({
    url: "wss://stream.example.test",
    tokenProvider: async () => ({ token: "t" }),
    livekitModule: fakeSdk
  });
  await assert.rejects(noRoom.subscribe("host"), /GAME_ROOM_REQUIRED_FOR_STREAMING/);
  const noToken = createGameLiveKitAdapter({
    url: "wss://stream.example.test",
    getRoomCode: () => "ROOM1",
    tokenProvider: async () => ({}),
    livekitModule: fakeSdk
  });
  await assert.rejects(noToken.subscribe("host"), /LIVEKIT_ACCESS_TOKEN_MISSING/);
  const adapter = createGameLiveKitAdapter({
    url: "wss://stream.example.test",
    getRoomCode: () => "ROOM1",
    tokenProvider: async () => ({ token: "t" }),
    livekitModule: fakeSdk
  });
  await assert.rejects(adapter.publish({ getVideoTracks: () => [] }), /SCREEN_VIDEO_TRACK_REQUIRED/);
});


test("SFU adapter exposes participant identities for host moderation", async () => {
  const updates = [];
  const adapter = createGameLiveKitAdapter({
    url: "wss://stream.example.test",
    getRoomCode: () => "MOD1",
    tokenProvider: async () => ({ token: "publisher-token" }),
    onViewerChange: ids => updates.push(ids),
    livekitModule: fakeSdk
  });
  await adapter.publish({ getVideoTracks: () => [{ kind: "video", readyState: "live", addEventListener() {}, stop() {} }], getTracks: () => [] });
  const room = FakeRoom.latest;
  room.remoteParticipants.set("viewer-1", { identity: "viewer-1" });
  room.handlers.get(events.ParticipantConnected)();
  assert.deepEqual(adapter.viewerIds, ["viewer-1"]);
  assert.deepEqual(updates.at(-1), ["viewer-1"]);
  room.remoteParticipants.delete("viewer-1");
  room.handlers.get(events.ParticipantDisconnected)({ identity: "viewer-1" });
  assert.deepEqual(adapter.viewerIds, []);
  await adapter.stop();
});
