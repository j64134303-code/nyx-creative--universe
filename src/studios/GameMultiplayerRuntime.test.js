import test from "node:test";
import assert from "node:assert/strict";
import { createMultiplayerSession, normalizeMultiplayerConfig, NYX_MULTIPLAYER_LIMITS } from "./GameMultiplayerRuntime.js";

test("defaults to twelve players and accepts creator-selected limits", () => {
  assert.equal(normalizeMultiplayerConfig().maxPlayers, 12);
  assert.equal(normalizeMultiplayerConfig({ maxPlayers: 24 }).maxPlayers, 24);
  assert.equal(normalizeMultiplayerConfig({ maxPlayers: 9999 }).maxPlayers, NYX_MULTIPLAYER_LIMITS.maxPlayers);
});

test("assigns unique player slots and supports twelve players", () => {
  const room = createMultiplayerSession({ roomCode: "nyx12", hostId: "p0", config: { maxPlayers: 12 } });
  for (let i = 1; i < 12; i++) assert.equal(room.join({ id: "p" + i }).ok, true);
  assert.equal(room.size, 12);
  assert.equal(room.join({ id: "p12" }).code, "ROOM_FULL");
  assert.deepEqual(room.roster().players.map(p => p.slot), Array.from({ length: 12 }, (_, i) => i));
});

test("supports higher player counts and balanced default teams", () => {
  const room = createMultiplayerSession({ roomCode: "large", hostId: "host", config: { maxPlayers: 32, mode: "teams", teamCount: 4 } });
  for (let i = 1; i < 32; i++) assert.equal(room.join({ id: "p" + i }).ok, true);
  assert.equal(room.size, 32);
  assert.equal(room.roster().players[4].team, 0);
  assert.equal(room.roster().players[5].team, 1);
});

test("reconnect preserves player slot; leaving frees the slot", () => {
  const room = createMultiplayerSession({ roomCode: "rejoin", hostId: "host", config: { maxPlayers: 2 } });
  const first = room.join({ id: "guest" });
  room.setConnected("guest", false);
  const rejoined = room.join({ id: "guest" });
  assert.equal(rejoined.reconnected, true);
  assert.equal(rejoined.player.slot, first.player.slot);
  assert.equal(room.leave("guest"), true);
  assert.equal(room.join({ id: "next" }).player.slot, 1);
});

test("rejects invalid, stale and oversized input packets", () => {
  const room = createMultiplayerSession({ roomCode: "input", hostId: "host" });
  room.join({ id: "guest" });
  assert.equal(room.acceptInput({ playerId: "missing", sequence: 1, input: { left: true } }).code, "PLAYER_NOT_CONNECTED");
  assert.equal(room.acceptInput({ playerId: "guest", sequence: 1, input: { left: true } }).ok, true);
  assert.equal(room.acceptInput({ playerId: "guest", sequence: 1, input: { left: false } }).code, "STALE_INPUT");
  assert.equal(room.acceptInput({ playerId: "guest", sequence: 2, input: { payload: "x".repeat(3000) } }).code, "INPUT_TOO_LARGE");
});

test("spectator policy and room events are explicit", () => {
  const room = createMultiplayerSession({ roomCode: "spectate", hostId: "host", config: { allowSpectators: true, maxSpectators: 1 } });
  assert.equal(room.join({ id: "s1", role: "spectator" }).ok, true);
  assert.equal(room.join({ id: "s2", role: "spectator" }).code, "SPECTATOR_LIMIT_REACHED");
  assert.ok(room.getEvents().some(event => event.type === "spectator:joined"));
});
