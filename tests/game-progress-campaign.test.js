import test from "node:test";
import assert from "node:assert/strict";
import { normalizeGameProgress, createGameProgressRecord } from "../src/studios/GameProgress.js";

test("game progress preserves independent campaign unlocks and per-level save data", () => {
  const snapshot = {
    version: 1, dimension: "2d", score: 4, health: 2, ended: false, won: false,
    campaignState: {
      activeLevelId: "level-002",
      completedLevelIds: ["level-001"],
      unlockedLevelIds: ["level-001", "level-002"],
      currentLevelIndex: 1,
      levelProgress: {
        "level-001": { coins: [{ x: 80, y: 400, taken: true }], lives: 3, player: { x: 840, y: 200 } },
        "level-002": { coins: [{ x: 90, y: 390, taken: false }], lives: 2, player: { x: 220, y: 300 } }
      }
    }
  };
  const normalized = normalizeGameProgress(snapshot);
  assert.equal(normalized.campaignState.activeLevelId, "level-002");
  assert.deepEqual(normalized.campaignState.completedLevelIds, ["level-001"]);
  assert.deepEqual(normalized.campaignState.unlockedLevelIds, ["level-001", "level-002"]);
  assert.equal(normalized.campaignState.levelProgress["level-001"].coins[0].taken, true);
  assert.equal(normalized.campaignState.levelProgress["level-002"].lives, 2);
  assert.equal(normalized.campaignState.levelProgress["level-002"].player.x, 220);
  const record = createGameProgressRecord(snapshot, "2026-12-21T00:00:00.000Z");
  assert.equal(record.campaignState.activeLevelId, "level-002");
});

test("ordinary game progress remains valid without campaign state", () => {
  const normalized = normalizeGameProgress({ version: 1, dimension: "2d", score: 2, health: 3 });
  assert.equal(normalized.campaignState, null);
});
