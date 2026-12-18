import test from "node:test";
import assert from "node:assert/strict";
import { GAME_LOCAL_PLAYER_MAX, GAME_LOCAL_KEYMAPS, getGameLocalKeyMap, normalizeGameLocalPlayerCount } from "./GameLocalMultiplayer.js";

test("local party size is configurable without exceeding supported local slots", () => {
  assert.equal(normalizeGameLocalPlayerCount(1), 1);
  assert.equal(normalizeGameLocalPlayerCount(12), GAME_LOCAL_PLAYER_MAX);
  assert.equal(normalizeGameLocalPlayerCount(0), 1);
  assert.equal(normalizeGameLocalPlayerCount("not-a-number"), 1);
});

test("offline keyboard layouts provide distinct controls for four players", () => {
  assert.equal(GAME_LOCAL_KEYMAPS.length, 4);
  assert.ok(getGameLocalKeyMap(0).left.includes("a"));
  assert.ok(getGameLocalKeyMap(1).left.includes("ArrowLeft"));
  assert.ok(getGameLocalKeyMap(2).left.includes("j"));
  assert.ok(getGameLocalKeyMap(3).left.includes("f"));
  assert.equal(getGameLocalKeyMap(4), null);
});
