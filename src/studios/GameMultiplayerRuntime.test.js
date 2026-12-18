import test from "node:test";
import assert from "node:assert/strict";
import { createMultiplayerSession, normalizeMultiplayerConfig, planMultiplayerTopology } from "./GameMultiplayerRuntime.js";

test("defaults to elastic capacity and allows creator-defined rooms without a product ceiling", () => {
  assert.equal(normalizeMultiplayerConfig().maxPlayers, null);
  assert.equal(normalizeMultiplayerConfig().capacityPolicy, "infrastructure-managed-elastic");
  assert.equal(normalizeMultiplayerConfig({ maxPlayers: 24 }).maxPlayers, 24);
  assert.equal(normalizeMultiplayerConfig({ maxPlayers: 999999 }).maxPlayers, 999999);
  assert.equal(normalizeMultiplayerConfig({ maxPlayers: null }).maxPlayers, null);
  assert.equal(normalizeMultiplayerConfig({ maxPlayers: "elastic" }).capacityPolicy, "infrastructure-managed-elastic");
  const defaultRoom = createMultiplayerSession({ roomCode: "default-elastic", hostId: "host" });
  for (let i = 0; i < 1200; i++) assert.equal(defaultRoom.join({ id: "default-" + i }).ok, true);
  assert.equal(defaultRoom.size, 1201);
});

test("finite room policy is enforced only when the creator sets it", () => {
  const room = createMultiplayerSession({ roomCode: "nyx12", hostId: "p0", config: { maxPlayers: 12 } });
  for (let i = 1; i < 12; i++) assert.equal(room.join({ id: "p" + i }).ok, true);
  assert.equal(room.size, 12);
  assert.equal(room.join({ id: "p12" }).code, "ROOM_FULL");
  assert.deepEqual(room.roster().players.map(p => p.slot), Array.from({ length: 12 }, (_, i) => i));
});

test("elastic room admits beyond the old 256-player ceiling", () => {
  const room = createMultiplayerSession({ roomCode: "elastic", hostId: "host", config: { maxPlayers: null, mode: "teams", teamCount: 8 } });
  for (let i = 1; i <= 1200; i++) assert.equal(room.join({ id: "player-" + i }).ok, true);
  assert.equal(room.size, 1201);
  assert.equal(new Set(room.roster().players.map(p => p.slot)).size, 1201);
});

test("finite large rooms assign balanced teams", () => {
  const room = createMultiplayerSession({ roomCode: "large", hostId: "host", config: { maxPlayers: 32, mode: "teams", teamCount: 4 } });
  for (let i = 1; i < 32; i++) assert.equal(room.join({ id: "p" + i }).ok, true);
  assert.equal(room.size, 32);
  const teamCounts = room.roster().players.reduce((counts, player) => { counts[player.team] = (counts[player.team] || 0) + 1; return counts; }, {});
  assert.deepEqual(Object.values(teamCounts).sort((a, b) => a - b), [8, 8, 8, 8]);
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

test("spectator policy, reconnect and events are explicit", () => {
  const room = createMultiplayerSession({ roomCode: "spectate", hostId: "host", config: { allowSpectators: true, maxSpectators: 1 } });
  assert.equal(room.join({ id: "s1", role: "spectator" }).ok, true);
  assert.equal(room.join({ id: "s1", role: "spectator" }).reconnected, true);
  assert.equal(room.join({ id: "s2", role: "spectator" }).code, "SPECTATOR_LIMIT_REACHED");
  assert.ok(room.getEvents().some(event => event.type === "spectator:joined"));
  const elasticSpectators = createMultiplayerSession({ roomCode: "spectate2", hostId: "host", config: { allowSpectators: true, maxSpectators: null } });
  for (let i = 0; i < 150; i++) assert.equal(elasticSpectators.join({ id: "viewer-" + i, role: "spectator" }).ok, true);
  assert.equal(elasticSpectators.spectatorCount, 150);
});

test("topology planner scales architecture shape without imposing a player limit", () => {
  assert.equal(planMultiplayerTopology({ expectedPlayers: 12 }).topology, "authoritative-room");
  assert.equal(planMultiplayerTopology({ expectedPlayers: 500 }).topology, "sharded-authoritative-rooms");
  const massive = planMultiplayerTopology({ expectedPlayers: 100000, persistentWorld: true, regions: ["africa", "europe"] });
  assert.equal(massive.topology, "distributed-world-zones");
  assert.equal(massive.capacity, "elastic-with-infrastructure-admission");
  assert.equal(massive.requiresAutoscaling, true);
  assert.equal(massive.regionStrategy, "regional-matchmaking-and-relay");
});

test("large rosters are paginated and slots are reused without rebuilding a full roster on join", () => {
  const room = createMultiplayerSession({ roomCode: "pages", hostId: "host", config: { maxPlayers: null } });
  for (let i = 0; i < 245; i++) assert.equal(room.join({ id: "member-" + i }).ok, true);
  const first = room.getRosterPage({ limit: 100 });
  const second = room.getRosterPage({ afterSlot: first.nextCursor, limit: 100 });
  const third = room.getRosterPage({ afterSlot: second.nextCursor, limit: 100 });
  assert.equal(first.players.length, 100);
  assert.equal(second.players.length, 100);
  assert.equal(third.players.length, 46);
  assert.equal(first.totalPlayers, 246);
  assert.equal(room.leave("member-0"), true);
  assert.equal(room.join({ id: "replacement" }).player.slot, 1);
});

test("live infrastructure capacity is separate from creator-selected room size", () => {
  const elastic = createMultiplayerSession({
    roomCode: "hostcap",
    hostId: "host",
    config: { maxPlayers: null, infrastructureCapacity: 3 }
  });
  assert.equal(elastic.join({ id: "p1" }).ok, true);
  assert.equal(elastic.join({ id: "p2" }).ok, true);
  assert.equal(elastic.join({ id: "p3" }).code, "INFRASTRUCTURE_CAPACITY_REACHED");
  assert.equal(elastic.config.maxPlayers, null);
  assert.equal(elastic.config.infrastructureCapacity, 3);
  const uncapped = createMultiplayerSession({
    roomCode: "nocap",
    hostId: "host",
    config: { maxPlayers: null, infrastructureCapacity: null }
  });
  for (let i = 0; i < 1500; i++) assert.equal(uncapped.join({ id: "u" + i }).ok, true);
  assert.equal(uncapped.size, 1501);
});

test("late-join policy locks only after the host starts the session", () => {
  const room = createMultiplayerSession({
    roomCode: "lobby",
    hostId: "host",
    config: { maxPlayers: 8, allowLateJoin: false }
  });
  assert.equal(room.join({ id: "guest-before-start" }).ok, true);
  assert.equal(room.start().ok, true);
  assert.equal(room.isStarted, true);
  assert.equal(room.join({ id: "guest-after-start" }).code, "LATE_JOIN_DISABLED");
  assert.equal(room.stop().ok, true);
  assert.equal(room.isStarted, false);
  assert.equal(room.join({ id: "guest-after-stop" }).ok, true);
});
