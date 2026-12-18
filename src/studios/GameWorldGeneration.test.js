import test from "node:test";
import assert from "node:assert/strict";
import {
  generateWorldCell,
  generateWorldChunk,
  generateGameWorld,
  validateWorldBlueprint,
  GAME_WORLD_GENERATION_CAPABILITIES
} from "./GameWorldGeneration.js";

test("world cells are deterministic for a seed and coordinate", () => {
  const first = generateWorldCell({ seed: "nyx-test", x: 12, z: -4 });
  const second = generateWorldCell({ seed: "nyx-test", x: 12, z: -4 });
  assert.deepEqual(first, second);
  assert.notDeepEqual(first, generateWorldCell({ seed: "another-seed", x: 12, z: -4 }));
});

test("neighbouring chunks generate matching shared world coordinates", () => {
  const left = generateWorldChunk({ seed: "seam-test", chunkX: 0, chunkZ: 0, size: 8 });
  const right = generateWorldChunk({ seed: "seam-test", chunkX: 1, chunkZ: 0, size: 8 });
  const leftEdge = left.cells.find(cell => cell.x === 7 && cell.z === 3);
  const rightFirst = right.cells.find(cell => cell.x === 8 && cell.z === 3);
  assert.equal(leftEdge.x + 1, rightFirst.x);
  assert.equal(leftEdge.z, rightFirst.z);
});

test("world blueprint has predictable dimensions and a safe spawn", () => {
  const world = generateGameWorld({ seed: "world-test", radius: 1, chunkSize: 4 });
  assert.equal(world.chunks.length, 9);
  assert.equal(world.dimensions.cells, 144);
  assert.ok(world.spawn);
  assert.ok(world.spawn.biome);
  assert.ok(Object.values(world.biomeDistribution).reduce((a, b) => a + b, 0) === 144);
});

test("custom biome catalogues are respected", () => {
  const cell = generateWorldCell({
    seed: "custom-biome",
    x: 0,
    z: 0,
    biomes: [{ id: "crystal-cavern", weight: 1, terrain: ["crystal-floor"], resources: ["gem"], hazard: 0.4 }],
    pointsOfInterest: [{ id: "ancient-core", weight: 1, tags: ["story"] }]
  });
  assert.equal(cell.biome, "crystal-cavern");
  assert.equal(cell.terrain, "crystal-floor");
  assert.ok(["gem", null].includes(cell.resource));
});

test("blueprint validation reports invalid dimensions and duplicate biomes", () => {
  const result = validateWorldBlueprint({
    radius: 0,
    chunkSize: 256,
    biomes: [
      { id: "forest", weight: 1, hazard: 0.2 },
      { id: "forest", weight: 0, hazard: 1.5 }
    ]
  });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.includes("duplicated")));
  assert.ok(result.errors.some(error => error.includes("radius")));
  assert.ok(result.errors.some(error => error.toLowerCase().includes("chunk size")));
  assert.ok(result.errors.some(error => error.includes("hazard")));
});

test("capability list documents generation outputs", () => {
  assert.ok(GAME_WORLD_GENERATION_CAPABILITIES.includes("streamable-chunk-data"));
  assert.ok(GAME_WORLD_GENERATION_CAPABILITIES.includes("safe-spawn-selection"));
});

test("invalid all-zero biome weights safely fall back to the standard catalogue", () => {
  const cell = generateWorldCell({
    seed: "invalid-catalogue",
    biomes: [{ id: "disabled", weight: 0, terrain: ["void"], resources: [], hazard: 0 }]
  });
  assert.notEqual(cell.biome, "disabled");
  assert.ok(cell.biome);
});

test("complete-world generation clamps excessive dimensions to a bounded workload", () => {
  const world = generateGameWorld({ seed: "bounded-world", radius: 999, chunkSize: 999 });
  assert.equal(world.radius, 8);
  assert.equal(world.chunkSize, 32);
  assert.equal(world.chunks.length, 289);
  assert.equal(world.dimensions.cells, 289 * 32 * 32);
});
