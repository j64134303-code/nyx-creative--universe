import test from "node:test";
import assert from "node:assert/strict";
import { buildGameCreatorDiscovery, buildGameCreatorDiscoveryDocument, GAME_CREATOR_KNOWLEDGE, GAME_CREATION_LEVELS } from "../src/studios/GameCreatorKnowledge.js";

test("creator knowledge is broad, source-backed and has stable unique topics", () => {
  assert.ok(GAME_CREATOR_KNOWLEDGE.length >= 12);
  const ids = GAME_CREATOR_KNOWLEDGE.map(item => item.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const item of GAME_CREATOR_KNOWLEDGE) {
    assert.ok(item.title && item.insight && item.hidden && item.risk, item.id);
    assert.ok(item.questions.length >= 2, item.id);
    assert.ok(item.checks.length >= 2, item.id);
    assert.ok(item.sources.length > 0, item.id);
    for (const [, url] of item.sources) assert.match(url, /^https:\/\//);
  }
});

test("discovery reveals multiplayer, open-world and 3D risks from natural language", () => {
  const result = buildGameCreatorDiscovery({
    brief: "Create a 3D open-world adventure with online co-op, NPCs and a persistent world",
    dimension: "3d",
    targetPlatforms: ["browser", "android"]
  });
  const ids = new Set(result.map(item => item.id));
  for (const id of ["player-promise", "world-and-streaming", "dimension-and-camera", "3d-asset-pipeline", "multiplayer-and-security", "physics-and-ai", "accessibility-and-mobile", "testing-and-performance"]) {
    assert.ok(ids.has(id), id);
  }
});

test("six creation levels are cumulative and 3D starts at Level 1", () => {
  assert.deepEqual(GAME_CREATION_LEVELS.map(item => item.level), [1, 2, 3, 4, 5, 6]);
  assert.match(GAME_CREATION_LEVELS[0].requirement, /2D and 3D/i);
  assert.match(GAME_CREATION_LEVELS[5].requirement, /All earlier levels remain included/i);
});

test("each saved creator discovery guide surfaces project-specific blind spots and verification limits", () => {
  const guide = buildGameCreatorDiscoveryDocument({
    title: "Open World Co-op",
    brief: "A 3D open-world online co-op adventure for Android",
    dimension: "3d",
    targetPlatforms: ["android", "browser"],
    multiplayer: true
  });
  assert.match(guide, /Open World Co-op/);
  assert.match(guide, /multiplayer/i);
  assert.match(guide, /world streaming/i);
  assert.match(guide, /target device/i);
  assert.match(guide, /not a claim that NYX has implemented or verified/i);
  assert.match(guide, /OWASP/);
});
