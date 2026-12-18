/**
 * NYX Multiplayer Session Core.
 *
 * Transport-agnostic room/session state for browser and native adapters.
 * This is a client-side coordination layer, not a secure authoritative server.
 * Production online play still needs a trusted server/edge authority and live
 * multi-device testing. The room limit is creator-configurable (default 12).
 */
const clean = (value, max = 80) => String(value ?? "").replace(/[\\u0000-\\u001f<>]/g, " ").trim().slice(0, max);
const int = (value, fallback) => Number.isFinite(Number(value)) ? Math.floor(Number(value)) : fallback;
export const NYX_MULTIPLAYER_LIMITS = Object.freeze({ defaultPlayers: 12, maxPlayers: 256, maxRoomCodeLength: 16, maxInputBytes: 2048 });

export function normalizeMultiplayerConfig(input = {}) {
  const requested = int(input.maxPlayers, NYX_MULTIPLAYER_LIMITS.defaultPlayers);
  const maxPlayers = Math.max(2, Math.min(NYX_MULTIPLAYER_LIMITS.maxPlayers, requested));
  const mode = ["co-op", "versus", "teams", "free-for-all", "asymmetric"].includes(input.mode) ? input.mode : "co-op";
  return Object.freeze({
    maxPlayers,
    minPlayers: Math.max(1, Math.min(maxPlayers, int(input.minPlayers, 2))),
    mode,
    allowLateJoin: input.allowLateJoin !== false,
    allowSpectators: input.allowSpectators === true,
    maxSpectators: Math.max(0, Math.min(1000, int(input.maxSpectators, 0))),
    teamCount: Math.max(2, Math.min(maxPlayers, int(input.teamCount, 2))),
    privateRoom: input.privateRoom !== false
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
  const events = [];
  const emit = (type, detail = {}) => {
    revision += 1;
    events.push(Object.freeze({ revision, type, at: now(), ...detail }));
    if (events.length > 200) events.shift();
  };
  const hostPlayer = { id: host, name: "Host", role: "player", slot: 0, team: 0, connected: true, joinedAt: now(), lastInputSequence: 0 };
  players.set(host, hostPlayer);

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
      return { ok: true, player: { ...existing }, roster: roster(), reconnected: true };
    }
    if (spectators.has(playerId)) return { ok: false, code: "ALREADY_SPECTATING" };
    const spectator = role === "spectator";
    if (spectator) {
      if (!rules.allowSpectators) return { ok: false, code: "SPECTATORS_DISABLED" };
      if (spectators.size >= rules.maxSpectators) return { ok: false, code: "SPECTATOR_LIMIT_REACHED" };
      const record = { id: playerId, name: clean(name, 40) || "Spectator", role: "spectator", connected: true, joinedAt: now() };
      spectators.set(playerId, record);
      emit("spectator:joined", { playerId });
      return { ok: true, player: { ...record }, roster: roster() };
    }
    if (!rules.allowLateJoin && players.size > 0) return { ok: false, code: "LATE_JOIN_DISABLED" };
    if (players.size >= rules.maxPlayers) return { ok: false, code: "ROOM_FULL" };
    const used = new Set([...players.values()].map(player => player.slot));
    let slot = 0;
    while (used.has(slot)) slot += 1;
    const assignedTeam = Number.isInteger(team) && team >= 0 && team < rules.teamCount ? team : slot % rules.teamCount;
    const record = { id: playerId, name: clean(name, 40) || "Player " + (slot + 1), role: "player", slot, team: assignedTeam, connected: true, joinedAt: now(), lastInputSequence: 0 };
    players.set(playerId, record);
    emit("player:joined", { playerId, slot, team: assignedTeam });
    return { ok: true, player: { ...record }, roster: roster() };
  }
  function leave(id) {
    const playerId = clean(id, 100);
    const wasPlayer = players.delete(playerId);
    const wasSpectator = spectators.delete(playerId);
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
    const seq = int(sequence, -1);
    if (seq <= player.lastInputSequence) return { ok: false, code: "STALE_INPUT" };
    if (input == null || typeof input !== "object" || Array.isArray(input)) return { ok: false, code: "INVALID_INPUT" };
    let serialized;
    try { serialized = JSON.stringify(input); } catch { return { ok: false, code: "INVALID_INPUT" }; }
    if (serialized.length > NYX_MULTIPLAYER_LIMITS.maxInputBytes) return { ok: false, code: "INPUT_TOO_LARGE" };
    player.lastInputSequence = seq;
    inputSequence += 1;
    const packet = Object.freeze({ roomCode: code, playerId: id, slot: player.slot, sequence: seq, serverSequence: inputSequence, input: JSON.parse(serialized), receivedAt: now() });
    emit("input:accepted", { playerId: id, serverSequence: inputSequence });
    return { ok: true, packet };
  }
  function getEvents(afterRevision = 0) {
    return events.filter(event => event.revision > Math.max(0, int(afterRevision, 0))).map(event => ({ ...event }));
  }
  return Object.freeze({
    roomCode: code, hostId: host, config: rules, join, leave, setConnected,
    acceptInput, roster, getEvents,
    get size() { return players.size; },
    get spectatorCount() { return spectators.size; },
    get revision() { return revision; }
  });
}
