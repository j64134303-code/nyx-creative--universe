/**
 * NYX Multiplayer Capacity & Session Core.
 *
 * There is no product-imposed player ceiling. A finite maxPlayers is an
 * optional creator/server admission policy; null means infrastructure-managed
 * elastic admission. This module coordinates state only: a trusted server,
 * transport, autoscaling and load tests are still required for real online play.
 */
const clean = (value, max = 80) => String(value ?? "").replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, max);
const integer = (value, fallback) => Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : fallback;

export const NYX_MULTIPLAYER_LIMITS = Object.freeze({
  defaultPlayers: 12,
  maxRoomCodeLength: 16,
  maxInputBytes: 2048,
  eventHistory: 200
});

export function normalizeMultiplayerConfig(input = {}) {
  const requested = input.maxPlayers === null || input.maxPlayers === "elastic"
    ? null
    : integer(input.maxPlayers, NYX_MULTIPLAYER_LIMITS.defaultPlayers);
  const maxPlayers = requested === null ? null : Math.max(2, requested);
  const mode = ["co-op", "versus", "teams", "free-for-all", "asymmetric"].includes(input.mode) ? input.mode : "co-op";
  const requestedTeams = Math.max(2, integer(input.teamCount, 2));
  const teamCount = maxPlayers === null ? requestedTeams : Math.min(maxPlayers, requestedTeams);
  const spectatorLimit = input.maxSpectators === null || input.maxSpectators === "elastic"
    ? null
    : Math.max(0, integer(input.maxSpectators, 0));
  // This is an infrastructure admission limit, never an NYX product ceiling.
  // Omit/null it for elastic admission; hosts may update it as capacity changes.
  const infrastructureCapacity = input.infrastructureCapacity == null
    ? null
    : Math.max(1, integer(input.infrastructureCapacity, 1));
  return Object.freeze({
    maxPlayers,
    infrastructureCapacity,
    minPlayers: Math.max(1, Math.min(maxPlayers ?? Number.MAX_SAFE_INTEGER, integer(input.minPlayers, 2))),
    mode,
    allowLateJoin: input.allowLateJoin !== false,
    allowSpectators: input.allowSpectators === true,
    maxSpectators: spectatorLimit,
    teamCount,
    privateRoom: input.privateRoom !== false,
    capacityPolicy: maxPlayers === null ? "infrastructure-managed-elastic" : "creator-defined"
  });
}

/**
 * Advisory routing choice, not a capacity limit or proof of provisioned servers.
 * Thresholds select an architecture shape; they never reject a player.
 */
export function planMultiplayerTopology({ expectedPlayers = null, competitive = false, persistentWorld = false, regions = [] } = {}) {
  const expected = expectedPlayers == null ? null : Math.max(1, integer(expectedPlayers, 1));
  const topology = persistentWorld || expected === null || expected > 1000
    ? "distributed-world-zones"
    : expected > 64
      ? "sharded-authoritative-rooms"
      : "authoritative-room";
  return Object.freeze({
    topology,
    authority: competitive || (expected !== null && expected > 32) ? "server-authoritative" : "server-authoritative-recommended",
    capacity: "elastic-with-infrastructure-admission",
    admission: "creator-policy-and-live-host-capacity-are-independent",
    regionStrategy: regions.length > 1 ? "regional-matchmaking-and-relay" : "nearest-healthy-region",
    partitioning: topology === "distributed-world-zones" ? "spatial-or-instance-based" : topology === "sharded-authoritative-rooms" ? "room-or-party-shards" : "single-room",
    requiresAutoscaling: true,
    requiresLoadTesting: true,
    expectedPlayers: expected
  });
}

export function createMultiplayerSession({ roomCode, hostId, config = {}, now = () => Date.now() } = {}) {
  const code = clean(roomCode, NYX_MULTIPLAYER_LIMITS.maxRoomCodeLength).toUpperCase();
  const host = clean(hostId, 100);
  if (!code) throw new TypeError("A room code is required.");
  if (!host) throw new TypeError("A host player id is required.");
  const rules = normalizeMultiplayerConfig(config);
  const players = new Map();
  const spectators = new Map();
  let revision = 0;
  let inputSequence = 0;
  let started = false;
  const events = [];
  const freeSlots = [];
  let nextSlot = 1;
  const teamCounts = new Map(Array.from({ length: rules.teamCount }, (_, teamId) => [teamId, teamId === 0 ? 1 : 0]));
  const emit = (type, detail = {}) => {
    revision += 1;
    events.push(Object.freeze({ revision, type, at: now(), ...detail }));
    if (events.length > NYX_MULTIPLAYER_LIMITS.eventHistory) events.shift();
  };
  players.set(host, { id: host, name: "Host", role: "player", slot: 0, team: 0, connected: true, joinedAt: now(), lastInputSequence: 0 });

  function roster() {
    return {
      roomCode: code, hostId: host, revision, config: rules,
      players: [...players.values()].map(player => ({ ...player })),
      spectators: [...spectators.values()].map(player => ({ ...player }))
    };
  }
  function join({ id, name, role = "player", team } = {}) {
    const playerId = clean(id, 100);
    if (!playerId) return { ok: false, code: "INVALID_PLAYER_ID" };
    if (players.has(playerId)) {
      const existing = players.get(playerId);
      existing.connected = true;
      existing.lastSeenAt = now();
      emit("player:reconnected", { playerId });
      return { ok: true, player: { ...existing }, revision, reconnected: true };
    }
    if (spectators.has(playerId)) {
      if (role !== "spectator") return { ok: false, code: "ALREADY_SPECTATING" };
      const existing = spectators.get(playerId);
      existing.connected = true;
      existing.lastSeenAt = now();
      emit("spectator:reconnected", { playerId });
      return { ok: true, player: { ...existing }, revision, reconnected: true };
    }
    const spectator = role === "spectator";
    if (spectator) {
      if (!rules.allowSpectators) return { ok: false, code: "SPECTATORS_DISABLED" };
      if (rules.maxSpectators !== null && spectators.size >= rules.maxSpectators) return { ok: false, code: "SPECTATOR_LIMIT_REACHED" };
      const record = { id: playerId, name: clean(name, 40) || "Spectator", role: "spectator", connected: true, joinedAt: now() };
      spectators.set(playerId, record);
      emit("spectator:joined", { playerId });
      return { ok: true, player: { ...record }, revision };
    }
    if (!rules.allowLateJoin && started) return { ok: false, code: "LATE_JOIN_DISABLED" };
    if (rules.maxPlayers !== null && players.size >= rules.maxPlayers) return { ok: false, code: "ROOM_FULL" };
    if (rules.infrastructureCapacity !== null && players.size >= rules.infrastructureCapacity) return { ok: false, code: "INFRASTRUCTURE_CAPACITY_REACHED" };
    const slot = freeSlots.length ? freeSlots.pop() : nextSlot++;
    let assignedTeam = Number.isInteger(team) && team >= 0 && team < rules.teamCount ? team : 0;
    if (!(Number.isInteger(team) && team >= 0 && team < rules.teamCount)) {
      let lowestCount = Infinity;
      for (const [teamId, count] of teamCounts) {
        if (count < lowestCount) { lowestCount = count; assignedTeam = teamId; }
      }
    }
    teamCounts.set(assignedTeam, (teamCounts.get(assignedTeam) || 0) + 1);
    const record = { id: playerId, name: clean(name, 40) || "Player " + (slot + 1), role: "player", slot, team: assignedTeam, connected: true, joinedAt: now(), lastInputSequence: 0 };
    players.set(playerId, record);
    emit("player:joined", { playerId, slot, team: assignedTeam });
    return { ok: true, player: { ...record }, revision };
  }
  function leave(id) {
    const playerId = clean(id, 100);
    const leavingPlayer = players.get(playerId);
    const wasPlayer = players.delete(playerId);
    const wasSpectator = spectators.delete(playerId);
    if (leavingPlayer) { freeSlots.push(leavingPlayer.slot); teamCounts.set(leavingPlayer.team, Math.max(0, (teamCounts.get(leavingPlayer.team) || 0) - 1)); }
    if (wasPlayer || wasSpectator) emit("member:left", { playerId, role: wasPlayer ? "player" : "spectator" });
    return wasPlayer || wasSpectator;
  }
  function setConnected(id, connected) {
    const member = players.get(clean(id, 100)) || spectators.get(clean(id, 100));
    if (!member) return false;
    member.connected = Boolean(connected);
    member.lastSeenAt = now();
    emit(member.connected ? "member:reconnected" : "member:disconnected", { playerId: member.id });
    return true;
  }
  function acceptInput({ playerId, sequence, input } = {}) {
    const id = clean(playerId, 100);
    const player = players.get(id);
    if (!player || !player.connected) return { ok: false, code: "PLAYER_NOT_CONNECTED" };
    const seq = integer(sequence, -1);
    if (seq <= player.lastInputSequence) return { ok: false, code: "STALE_INPUT" };
    if (input == null || typeof input !== "object" || Array.isArray(input)) return { ok: false, code: "INVALID_INPUT" };
    let serialized;
    try { serialized = JSON.stringify(input); } catch { return { ok: false, code: "INVALID_INPUT" }; }
    const bytes = typeof TextEncoder !== "undefined" ? new TextEncoder().encode(serialized).length : serialized.length;
    if (bytes > NYX_MULTIPLAYER_LIMITS.maxInputBytes) return { ok: false, code: "INPUT_TOO_LARGE" };
    player.lastInputSequence = seq;
    inputSequence += 1;
    const packet = Object.freeze({ roomCode: code, playerId: id, slot: player.slot, sequence: seq, serverSequence: inputSequence, input: JSON.parse(serialized), receivedAt: now() });
    emit("input:accepted", { playerId: id, serverSequence: inputSequence });
    return { ok: true, packet };
  }
  function getRosterPage({ afterSlot = -1, limit = 100 } = {}) {
    const pageSize = Math.max(1, Math.min(1000, integer(limit, 100)));
    const page = [...players.values()].filter(player => player.slot > afterSlot).sort((a, b) => a.slot - b.slot).slice(0, pageSize);
    const nextCursor = page.length === pageSize ? page[page.length - 1].slot : null;
    return { roomCode: code, hostId: host, revision, players: page.map(player => ({ ...player })), nextCursor, totalPlayers: players.size };
  }
  function start() {
    if (started) return { ok: false, code: "ALREADY_STARTED" };
    started = true;
    emit("session:started");
    return { ok: true, revision };
  }
  function stop() {
    if (!started) return { ok: false, code: "NOT_STARTED" };
    started = false;
    emit("session:stopped");
    return { ok: true, revision };
  }
  function getEvents(afterRevision = 0) {
    return events.filter(event => event.revision > Math.max(0, integer(afterRevision, 0))).map(event => ({ ...event }));
  }
  return Object.freeze({
    roomCode: code, hostId: host, config: rules, join, leave, setConnected,
    acceptInput, roster, getRosterPage, getEvents, start, stop,
    get isStarted() { return started; },
    get size() { return players.size; },
    get spectatorCount() { return spectators.size; },
    get revision() { return revision; }
  });
}
