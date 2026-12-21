const MAX_PROGRESS_BYTES = 64 * 1024;
const MAX_COLLECTION_ITEMS = 1000;
const finite = (value, fallback = 0, min = -1000000, max = 1000000) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
};
const point = value => value && typeof value === "object" && !Array.isArray(value)
  ? { x: finite(value.x), y: finite(value.y), z: finite(value.z) }
  : null;
const isRecord = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
const boundedRecord = (value, limit = 100) => isRecord(value)
  ? Object.fromEntries(Object.entries(value).filter(([key]) => !["__proto__", "constructor", "prototype"].includes(key)).slice(-limit).map(([key, item]) => [String(key).slice(0, 100), item]))
  : {};
function normalizeRuntimeSave(input) {
  if (!isRecord(input) || input.schemaVersion !== 1 || !isRecord(input.state)) return null;
  const source = input.state, player = source.player;
  if (!isRecord(player) || !isRecord(source.inventory)) return null;
  const maxHealth = finite(player.maxHealth, 0, 1, 100000);
  const health = finite(player.health, -1, 0, maxHealth);
  if (maxHealth <= 0 || health < 0) return null;
  return {
    schemaVersion: 1,
    state: {
      version: 1,
      seed: String(source.seed || "nyx-world").slice(0, 120),
      tick: Math.max(0, Math.floor(finite(source.tick, 0, 0, 1000000000))),
      player: {
        x: finite(player.x), z: finite(player.z), health, maxHealth,
        stamina: finite(player.stamina, 100, 0, 100000),
        level: Math.max(1, Math.floor(finite(player.level, 1, 1, 100000))),
        experience: Math.max(0, finite(player.experience, 0, 0, 100000000)),
        defeated: player.defeated === true
      },
      inventory: boundedRecord(source.inventory, 200),
      equipment: boundedRecord(source.equipment, 50),
      quests: boundedRecord(source.quests, 100),
      npcs: boundedRecord(source.npcs, 100),
      characters: boundedRecord(source.characters, 100),
      vehicle: isRecord(source.vehicle) ? boundedRecord(source.vehicle, 40) : null,
      world: {
        radius: finite(source.world?.radius, 64, 8, 4096),
        discoveredRegions: Array.isArray(source.world?.discoveredRegions) ? source.world.discoveredRegions.slice(-500).map(value => String(value).slice(0, 80)) : ["0:0"],
        flags: boundedRecord(source.world?.flags, 200)
      },
      events: Array.isArray(source.events) ? source.events.slice(-50) : [],
      dialogue: isRecord(source.dialogue) ? boundedRecord(source.dialogue, 40) : null,
      currency: Math.max(0, finite(source.currency, 0, 0, 1000000000)),
      structures: Array.isArray(source.structures) ? source.structures.slice(-100) : [],
      statusEffects: boundedRecord(source.statusEffects, 100)
    }
  };
}

export function normalizeGameProgress(input, expectedDimension = "") {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  if (input.version !== 1 || !["2d", "3d"].includes(input.dimension)) return null;
  if (expectedDimension && input.dimension !== expectedDimension) return null;
  const progress = {
    version: 1,
    dimension: input.dimension,
    savedAt: typeof input.savedAt === "string" ? input.savedAt.slice(0, 40) : null,
    pendingSync: input.pendingSync === true,
    score: Math.max(0, Math.floor(finite(input.score, 0, 0, 100000000))),
    health: Math.max(0, finite(input.health, input.dimension === "2d" ? 3 : 100, 0, input.dimension === "2d" ? 3 : 100)),
    ended: input.ended === true,
    won: input.won === true,
    frame: Math.max(0, Math.floor(finite(input.frame, 0, 0, 1000000000))),
    player: point(input.player),
    goal: point(input.goal),
    obstacles: Array.isArray(input.obstacles) ? input.obstacles.slice(0, 100).map(item => ({
      x: finite(item?.x), y: finite(item?.y), z: finite(item?.z),
      r: finite(item?.r, 0, 0, 1000), size: finite(item?.size, 0, 0, 1000),
      vx: finite(item?.vx), vy: finite(item?.vy), vz: finite(item?.vz)
    })) : [],
    collected: Array.isArray(input.collected) ? [...new Set(input.collected.map(value => String(value).slice(0, 100)).filter(Boolean))].slice(0, MAX_COLLECTION_ITEMS) : [],
    coins: Array.isArray(input.coins) ? input.coins.slice(0, MAX_COLLECTION_ITEMS).map(item => ({ x: finite(item?.x), y: finite(item?.y), taken: item?.taken === true })) : [],
    localPlayers: Array.isArray(input.localPlayers) ? input.localPlayers.slice(0, 7).map(point).filter(Boolean) : [],
    runtimeState: normalizeRuntimeSave(input.runtimeState),
    specialistState: isRecord(input.specialistState) ? (() => { try { return JSON.parse(JSON.stringify(input.specialistState)); } catch { return null; } })() : null,
    campaignState: isRecord(input.campaignState) ? (() => {\n      const source = input.campaignState;\n      const levelProgress = {};\n      if (isRecord(source.levelProgress)) {\n        for (const [levelId, raw] of Object.entries(source.levelProgress)) {\n          if (!isRecord(raw)) continue;\n          levelProgress[String(levelId).slice(0, 100)] = {\n            coins: Array.isArray(raw.coins) ? raw.coins.map(item => ({ x: finite(item?.x), y: finite(item?.y), taken: item?.taken === true })) : [],\n            lives: finite(raw.lives, 3, 0, 3),\n            player: point(raw.player)\n          };\n        }\n      }\n      return {\n        activeLevelId: String(source.activeLevelId || "").slice(0, 100),\n        completedLevelIds: Array.isArray(source.completedLevelIds) ? source.completedLevelIds.map(id => String(id).slice(0, 100)) : [],\n        unlockedLevelIds: Array.isArray(source.unlockedLevelIds) ? source.unlockedLevelIds.map(id => String(id).slice(0, 100)) : [],\n        currentLevelIndex: Math.max(0, Math.floor(finite(source.currentLevelIndex, 0, 0, 1000000000))),\n        levelProgress\n      };\n    })() : null\n  };
  let serialized;
  try { serialized = JSON.stringify(progress); } catch { return null; }
  if (new TextEncoder().encode(serialized).byteLength > MAX_PROGRESS_BYTES) return null;
  return progress;
}

export function createGameProgressRecord(input, savedAt = new Date().toISOString()) {
  const progress = normalizeGameProgress(input);
  if (!progress) throw new TypeError("A valid NYX game progress snapshot is required.");
  return { ...progress, pendingSync: false, savedAt: String(savedAt).slice(0, 40) };
}
