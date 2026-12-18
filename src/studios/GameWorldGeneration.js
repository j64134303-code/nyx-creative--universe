/**
 * NYX procedural world-generation foundation.
 * Deterministic, seedable world data for 2D/3D renderers and engine adapters.
 * Produces data only; it does not claim to render terrain or provide physics.
 */
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const finite = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clean = (value, max = 80) => String(value ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

const DEFAULT_BIOMES = Object.freeze([
  { id: "plains", weight: 30, terrain: ["grass", "meadow"], resources: ["wood", "herbs"], hazard: 0.05 },
  { id: "forest", weight: 24, terrain: ["forest-floor", "dense-forest"], resources: ["wood", "berries"], hazard: 0.16 },
  { id: "highlands", weight: 15, terrain: ["rock", "scree"], resources: ["stone", "ore"], hazard: 0.22 },
  { id: "wetlands", weight: 12, terrain: ["mud", "shallow-water"], resources: ["reeds", "herbs"], hazard: 0.18 },
  { id: "desert", weight: 11, terrain: ["sand", "dunes"], resources: ["salt", "ore"], hazard: 0.2 },
  { id: "snowfield", weight: 8, terrain: ["snow", "ice"], resources: ["ice", "crystal"], hazard: 0.28 }
]);

const DEFAULT_POI = Object.freeze([
  { id: "ruin", weight: 18, tags: ["exploration", "lore"] },
  { id: "settlement", weight: 16, tags: ["social", "trade"] },
  { id: "resource-site", weight: 24, tags: ["gathering", "crafting"] },
  { id: "landmark", weight: 18, tags: ["navigation", "discovery"] },
  { id: "encounter", weight: 14, tags: ["combat", "story"] },
  { id: "cave", weight: 10, tags: ["exploration", "danger"] }
]);

function hash32(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function randomAt(seed, x, z, channel = "cell") {
  const h = hash32(String(seed) + "|" + x + "|" + z + "|" + channel);
  return h / 4294967296;
}
function weightedPick(items, roll) {
  const valid = items.filter(item => item && finite(item.weight, 0) > 0);
  const total = valid.reduce((sum, item) => sum + finite(item.weight, 0), 0);
  if (!valid.length || total <= 0) return null;
  let cursor = roll * total;
  for (const item of valid) { cursor -= finite(item.weight, 0); if (cursor < 0) return item; }
  return valid[valid.length - 1];
}
function normalizeCatalog(input, fallback, kind) {
  if (!Array.isArray(input) || !input.length) return fallback;
  const seen = new Set();
  const result = [];
  for (const item of input) {
    const id = clean(item?.id, 64);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push({
      ...item,
      id,
      weight: clamp(finite(item.weight, 1), 0, 10000),
      ...(kind === "biome" ? {
        terrain: Array.isArray(item.terrain) && item.terrain.length ? item.terrain.map(v => clean(v, 48)).filter(Boolean) : ["default"],
        resources: Array.isArray(item.resources) ? item.resources.map(v => clean(v, 48)).filter(Boolean) : [],
        hazard: clamp(finite(item.hazard, 0), 0, 1)
      } : {
        tags: Array.isArray(item.tags) ? item.tags.map(v => clean(v, 48)).filter(Boolean) : []
      })
    });
  }
  return result.length && result.some(item => item.weight > 0) ? result : fallback;
}

/** Generate a single deterministic world cell at integer grid coordinates. */
export function generateWorldCell({ seed = "nyx-world", x = 0, z = 0, biomes, pointsOfInterest, resourceChance = 0.42 } = {}) {
  const gx = Math.floor(finite(x, 0)), gz = Math.floor(finite(z, 0));
  const biomeCatalog = normalizeCatalog(biomes, DEFAULT_BIOMES, "biome");
  const poiCatalog = normalizeCatalog(pointsOfInterest, DEFAULT_POI, "poi");
  const biome = weightedPick(biomeCatalog, randomAt(seed, gx, gz, "biome"));
  const terrain = biome.terrain[Math.floor(randomAt(seed, gx, gz, "terrain") * biome.terrain.length)];
  const resource = biome.resources.length && randomAt(seed, gx, gz, "resource-roll") < clamp(finite(resourceChance, 0.42), 0, 1)
    ? biome.resources[Math.floor(randomAt(seed, gx, gz, "resource-type") * biome.resources.length)] : null;
  const poi = weightedPick(poiCatalog, randomAt(seed, gx, gz, "poi"));
  const hasPoi = randomAt(seed, gx, gz, "poi-presence") < 0.075;
  const elevation = Math.round((randomAt(seed, gx, gz, "elevation") - 0.5) * 200) / 10;
  return Object.freeze({
    id: gx + ":" + gz, x: gx, z: gz, biome: biome.id, terrain,
    elevation, resource,
    hazard: Math.round(clamp(biome.hazard + (randomAt(seed, gx, gz, "hazard") - 0.5) * 0.12, 0, 1) * 100) / 100,
    pointOfInterest: hasPoi && poi ? { type: poi.id, tags: [...poi.tags] } : null
  });
}

/** Generate a rectangular chunk; adjacent chunks remain stable for the same seed. */
export function generateWorldChunk(options = {}) {
  const chunkX = Math.floor(finite(options.chunkX, 0));
  const chunkZ = Math.floor(finite(options.chunkZ, 0));
  const size = clamp(Math.floor(finite(options.size, 16)), 1, 128);
  const seed = clean(options.seed || "nyx-world", 120);
  const cells = [];
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      cells.push(generateWorldCell({
        ...options, seed,
        x: chunkX * size + x,
        z: chunkZ * size + z
      }));
    }
  }
  return Object.freeze({
    id: chunkX + ":" + chunkZ, seed, chunkX, chunkZ, size,
    bounds: { minX: chunkX * size, minZ: chunkZ * size, maxX: chunkX * size + size - 1, maxZ: chunkZ * size + size - 1 },
    cells
  });
}

/** Build a compact world blueprint with deterministic spawn and landmark candidates. */
export function generateGameWorld(options = {}) {
  const seed = clean(options.seed || "nyx-world", 120);
  const radius = clamp(Math.floor(finite(options.radius, 4)), 1, 8);
  const size = clamp(Math.floor(finite(options.chunkSize, 16)), 1, 32);
  const chunks = [];
  for (let z = -radius; z <= radius; z++) {
    for (let x = -radius; x <= radius; x++) {
      chunks.push(generateWorldChunk({ ...options, seed, chunkX: x, chunkZ: z, size }));
    }
  }
  const cells = chunks.flatMap(chunk => chunk.cells);
  const spawnCandidates = cells.filter(cell => cell.hazard <= 0.12 && !cell.pointOfInterest);
  const spawn = spawnCandidates.length
    ? spawnCandidates[Math.floor(randomAt(seed, 0, 0, "spawn") * spawnCandidates.length)]
    : cells.find(cell => cell.x === 0 && cell.z === 0) || cells[0];
  const counts = {};
  for (const cell of cells) counts[cell.biome] = (counts[cell.biome] || 0) + 1;
  return Object.freeze({
    version: 1, seed, radius, chunkSize: size,
    dimensions: { chunksWide: radius * 2 + 1, chunksDeep: radius * 2 + 1, cells: cells.length },
    spawn: { x: spawn.x, z: spawn.z, biome: spawn.biome },
    biomeDistribution: counts,
    chunks
  });
}

/** Validate a creator-authored world blueprint without silently rewriting it. */
export function validateWorldBlueprint(blueprint = {}) {
  const errors = [];
  const warnings = [];
  if (!blueprint || typeof blueprint !== "object" || Array.isArray(blueprint)) {
    return { valid: false, errors: ["World blueprint must be an object."], warnings };
  }
  const biomes = Array.isArray(blueprint.biomes) ? blueprint.biomes : [];
  const ids = new Set();
  for (const [index, biome] of biomes.entries()) {
    const id = clean(biome?.id, 64);
    if (!id) errors.push("Biome " + index + " needs a non-empty id.");
    else if (ids.has(id)) errors.push("Biome id is duplicated: " + id + ".");
    else ids.add(id);
    if (finite(biome?.weight, 0) < 0) errors.push("Biome " + (id || index) + " has a negative weight.");
    if (biome?.hazard != null && (finite(biome.hazard, -1) < 0 || finite(biome.hazard, 2) > 1)) errors.push("Biome " + (id || index) + " hazard must be between 0 and 1.");
  }
  if (biomes.length && !biomes.some(item => finite(item?.weight, 0) > 0)) errors.push("At least one biome must have a positive selection weight.");
  if (blueprint.radius != null && (!Number.isInteger(Number(blueprint.radius)) || Number(blueprint.radius) < 1 || Number(blueprint.radius) > 8)) errors.push("World radius must be an integer from 1 to 8 chunks.");
  if (blueprint.chunkSize != null && (!Number.isInteger(Number(blueprint.chunkSize)) || Number(blueprint.chunkSize) < 1 || Number(blueprint.chunkSize) > 32)) errors.push("Chunk size must be an integer from 1 to 32 cells for complete-world generation.");
  if (!biomes.length) warnings.push("No custom biomes supplied; the standard biome catalogue will be used.");
  return { valid: errors.length === 0, errors, warnings };
}

export const GAME_WORLD_GENERATION_CAPABILITIES = Object.freeze([
  "seeded-deterministic-generation", "biome-and-terrain-catalogues", "resource-distribution",
  "hazard-and-elevation-fields", "points-of-interest", "safe-spawn-selection",
  "streamable-chunk-data", "creator-blueprint-validation"
]);

/** Inline all generator dependencies into a standalone game export. */
export function buildGameWorldGenerationScript({ includeSharedHelpers = true } = {}) {
  const lines = [
    "const clamp = " + clamp.toString() + ";",
    "const finite = " + finite.toString() + ";",
    "const clean = " + clean.toString() + ";",
    "const DEFAULT_BIOMES = " + JSON.stringify(DEFAULT_BIOMES) + ";",
    "const DEFAULT_POI = " + JSON.stringify(DEFAULT_POI) + ";",
    "const hash32 = " + hash32.toString() + ";",
    "const randomAt = " + randomAt.toString() + ";",
    "const weightedPick = " + weightedPick.toString() + ";",
    "const normalizeCatalog = " + normalizeCatalog.toString() + ";",
    "const generateWorldCell = " + generateWorldCell.toString() + ";",
    "const generateWorldChunk = " + generateWorldChunk.toString() + ";",
    "const generateGameWorld = " + generateGameWorld.toString() + ";",
    "const validateWorldBlueprint = " + validateWorldBlueprint.toString() + ";",
    "const GAME_WORLD_GENERATION_CAPABILITIES = " + JSON.stringify(GAME_WORLD_GENERATION_CAPABILITIES) + ";"
  ];
  return (includeSharedHelpers ? lines : lines.slice(3)).join("\n");
}
