const MAX_PROGRESS_BYTES = 64 * 1024;
const MAX_COLLECTION_ITEMS = 1000;
const finite = (value, fallback = 0, min = -1000000, max = 1000000) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
};
const point = value => value && typeof value === "object" && !Array.isArray(value)
  ? { x: finite(value.x), y: finite(value.y), z: finite(value.z) }
  : null;

export function normalizeGameProgress(input, expectedDimension = "") {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  if (input.version !== 1 || !["2d", "3d"].includes(input.dimension)) return null;
  if (expectedDimension && input.dimension !== expectedDimension) return null;
  const progress = {
    version: 1,
    dimension: input.dimension,
    score: Math.max(0, Math.floor(finite(input.score, 0, 0, 100000000))),
    health: Math.max(0, finite(input.health, input.dimension === "2d" ? 3 : 100, 0, input.dimension === "2d" ? 3 : 100)),
    ended: input.ended === true,
    frame: Math.max(0, Math.floor(finite(input.frame, 0, 0, 1000000000))),
    player: point(input.player),
    goal: point(input.goal),
    obstacles: Array.isArray(input.obstacles) ? input.obstacles.slice(0, 100).map(item => ({
      x: finite(item?.x), y: finite(item?.y), z: finite(item?.z),
      r: finite(item?.r, 0, 0, 1000), size: finite(item?.size, 0, 0, 1000),
      vx: finite(item?.vx), vy: finite(item?.vy), vz: finite(item?.vz)
    })) : [],
    collected: Array.isArray(input.collected) ? [...new Set(input.collected.map(value => String(value).slice(0, 100)).filter(Boolean))].slice(0, MAX_COLLECTION_ITEMS) : [],
    localPlayers: Array.isArray(input.localPlayers) ? input.localPlayers.slice(0, 7).map(point).filter(Boolean) : []
  };
  const serialized = JSON.stringify(progress);
  if (new TextEncoder().encode(serialized).byteLength > MAX_PROGRESS_BYTES) return null;
  return progress;
}

export function createGameProgressRecord(input, savedAt = new Date().toISOString()) {
  const progress = normalizeGameProgress(input);
  if (!progress) throw new TypeError("A valid NYX game progress snapshot is required.");
  return { ...progress, savedAt: String(savedAt).slice(0, 40) };
}
