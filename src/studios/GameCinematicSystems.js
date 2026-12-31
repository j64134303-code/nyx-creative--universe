const clamp = (value, min, max) => Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : min));
const copy = value => JSON.parse(JSON.stringify(value));

export function createGameCinematicSequence({ duration = 30, tracks = [], cues = [], branches = [] } = {}) {
  const cleanTracks = (Array.isArray(tracks) ? tracks : []).map((track, index) => ({
    id: String(track.id || "track-" + index).slice(0, 120),
    type: ["camera", "actor", "subtitle", "effect", "audio"].includes(track.type) ? track.type : "event",
    keyframes: (Array.isArray(track.keyframes) ? track.keyframes : []).map(frame => ({
      time: clamp(frame.time, 0, 86400),
      value: frame.value && typeof frame.value === "object" ? copy(frame.value) : frame.value
    })).sort((a, b) => a.time - b.time)
  }));
  const cleanCues = (Array.isArray(cues) ? cues : []).map((cue, index) => ({
    id: String(cue.id || "cue-" + index).slice(0, 120),
    at: clamp(cue.at ?? cue.time, 0, 86400),
    type: String(cue.type || "event").slice(0, 40),
    target: String(cue.target || "").slice(0, 120),
    value: cue.value && typeof cue.value === "object" ? copy(cue.value) : cue.value ?? null,
    branch: cue.branch ? String(cue.branch).slice(0, 100) : null
  })).sort((a, b) => a.at - b.at);
  const state = {
    version: 1,
    duration: clamp(duration, 0.1, 86400),
    time: 0,
    paused: true,
    activeBranch: null,
    playedCueIds: [],
    firedEvents: [],
    frame: { camera: null, actors: {}, subtitle: null, effects: [], audioCues: [] }
  };
  const branchAllowed = cue => !cue.branch || cue.branch === state.activeBranch;
  const evaluateTrack = track => {
    const frames = track.keyframes;
    if (!frames.length) return null;
    let left = frames[0], right = frames[frames.length - 1];
    for (let index = 0; index < frames.length; index += 1) {
      if (frames[index].time <= state.time) left = frames[index];
      if (frames[index].time >= state.time) { right = frames[index]; break; }
    }
    if (left === right || right.time === left.time) return copy(left.value);
    const amount = clamp((state.time - left.time) / (right.time - left.time), 0, 1);
    if (typeof left.value === "number" && typeof right.value === "number") return left.value + (right.value - left.value) * amount;
    if (left.value && right.value && typeof left.value === "object" && typeof right.value === "object") {
      const result = {};
      for (const key of new Set([...Object.keys(left.value), ...Object.keys(right.value)])) {
        const a = left.value[key], b = right.value[key];
        result[key] = Number.isFinite(Number(a)) && Number.isFinite(Number(b)) ? Number(a) + (Number(b) - Number(a)) * amount : copy(amount < 1 ? a : b);
      }
      return result;
    }
    return copy(left.value);
  };
  const evaluate = () => {
    const frame = { camera: null, actors: {}, subtitle: null, effects: [], audioCues: [] };
    for (const track of cleanTracks) {
      const value = evaluateTrack(track);
      if (value == null) continue;
      if (track.type === "camera") frame.camera = value;
      else if (track.type === "actor") frame.actors[track.id] = value;
      else if (track.type === "subtitle") frame.subtitle = value;
      else if (track.type === "effect") frame.effects.push({ id: track.id, value });
      else if (track.type === "audio") frame.audioCues.push({ id: track.id, value });
    }
    state.frame = frame;
    return copy(frame);
  };
  const api = {
    snapshot() { return copy(state); },
    evaluate,
    play() { state.paused = false; return api.snapshot(); },
    pause() { state.paused = true; return api.snapshot(); },
    restart() {
      state.time = 0;
      state.paused = true;
      state.activeBranch = null;
      state.playedCueIds = [];
      state.firedEvents = [];
      evaluate();
      return api.snapshot();
    },
    chooseBranch(name) {
      const key = String(name || "").trim().slice(0, 100);
      if (!key || (branches.length && !branches.some(branch => String(branch.id || branch) === key))) return { ok: false, reason: "unknown-cinematic-branch" };
      state.activeBranch = key;
      return { ok: true, branch: key };
    },
    seek(seconds) {
      state.time = clamp(seconds, 0, state.duration);
      evaluate();
      return api.snapshot();
    },
    advance(seconds = 1) {
      if (state.paused) return { snapshot: api.snapshot(), events: [] };
      const previous = state.time;
      state.time = clamp(state.time + clamp(seconds, 0, 60), 0, state.duration);
      const events = [];
      for (const cue of cleanCues) {
        if (cue.at <= previous || cue.at > state.time || state.playedCueIds.includes(cue.id) || !branchAllowed(cue)) continue;
        state.playedCueIds.push(cue.id);
        const event = { id: cue.id, at: cue.at, type: cue.type, target: cue.target, value: copy(cue.value), branch: cue.branch };
        events.push(event);
        state.firedEvents.push(event);
      }
      if (state.time >= state.duration) state.paused = true;
      evaluate();
      return { snapshot: api.snapshot(), events };
    },
    save() { return { schemaVersion: 1, definition: { duration: state.duration, tracks: copy(cleanTracks), cues: copy(cleanCues), branches: copy(branches) }, state: api.snapshot() }; },
    load(payload) {
      if (!payload || payload.schemaVersion !== 1 || !payload.state || payload.state.version !== 1 ||
        !Number.isFinite(Number(payload.state.duration)) || !Number.isFinite(Number(payload.state.time)) ||
        payload.state.time < 0 || payload.state.time > payload.state.duration ||
        !Array.isArray(payload.state.playedCueIds) || !Array.isArray(payload.state.firedEvents)) {
        return { ok: false, reason: "invalid-or-unsupported-cinematic-save" };
      }
      state.duration = clamp(payload.state.duration, 0.1, 86400);
      state.time = clamp(payload.state.time, 0, state.duration);
      state.paused = payload.state.paused !== false;
      state.activeBranch = payload.state.activeBranch || null;
      state.playedCueIds = payload.state.playedCueIds.filter(id => typeof id === "string").slice(0, 10000);
      state.firedEvents = Array.isArray(payload.state.firedEvents) ? copy(payload.state.firedEvents).slice(-10000) : [];
      evaluate();
      return { ok: true, snapshot: api.snapshot() };
    }
  };
  evaluate();
  return api;
}
