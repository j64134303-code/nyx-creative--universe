import { test } from "node:test";
import assert from "node:assert/strict";
import { createLocalGamePlannerResult, resolveExplicitGameCreation } from "../supabase/functions/nyx-core/game-creation-intent.js";

test("explicit Games request creates a canonical work order from ordinary language", () => {
  const result = resolveExplicitGameCreation({
    studioId: "games",
    message: "Create Subway Escape: Night Shift as a complete playable premium 2.5D horror-survival game for Android phones and desktop browsers."
  });
  assert.ok(result);
  assert.equal(result.parameters.title, "Subway Escape: Night Shift");
  assert.equal(result.parameters.dimension, "2.5d");
  assert.deepEqual(result.parameters.dimensions, ["2d", "2.5d"]);
  assert.deepEqual(result.parameters.platforms, ["mobile", "desktop"]);
  assert.match(result.parameters.originalBrief, /horror-survival/i);
});

test("explicit creation works with natural-language variants", () => {
  for (const message of [
    "Make me a playable adventure game",
    "Build a racing game with custom tracks",
    "Develop a strategy game with resource management",
    "Generate a puzzle game called Clockwork Garden",
    "I want to make a little adventure game called Signal in the Fog. You play as a person who gets stranded on a misty island. Find three pieces of a broken radio signal, solve a puzzle, and open the lighthouse gate."
  ]) assert.ok(resolveExplicitGameCreation({ studioId: "games", message }), message);
});

test("questions, negations and unrelated studio requests do not dispatch game creation", () => {
  assert.equal(resolveExplicitGameCreation({ studioId: "games", message: "Can you create a game?" }), null);
  assert.ok(resolveExplicitGameCreation({ studioId: "games", message: "Can you create a game for me?" }));
  assert.equal(resolveExplicitGameCreation({ studioId: "games", message: "Do not create a game." }), null);
  assert.equal(resolveExplicitGameCreation({ studioId: "music", message: "Create a game soundtrack." }), null);
  assert.equal(resolveExplicitGameCreation({ studioId: "games", message: "What engines can create games?" }), null);
  assert.equal(resolveExplicitGameCreation({ studioId: "games", message: "Create a soundtrack for a game." }), null);
  assert.equal(resolveExplicitGameCreation({ studioId: "games", message: "Create a level for my game." }), null);
  assert.equal(resolveExplicitGameCreation({ studioId: "games", message: "Make a game soundtrack." }), null);
  assert.equal(resolveExplicitGameCreation({ studioId: "games", message: "Create a game concept document." }), null);
  assert.equal(resolveExplicitGameCreation({ studioId: "games", message: "Create a level for my game." }), null);
});


test("local planner creates an executable Games work order when AI providers are unavailable", () => {
  const brief = "Create Subway Escape: Night Shift as a complete playable premium 2.5D horror-survival game for Android phones and desktop browsers.";
  const result = createLocalGamePlannerResult({
    studioId: "games",
    message: brief,
    contractVersion: 3
  });
  assert.ok(result);
  assert.equal(result.provider, "local");
  assert.equal(result.model, "nyx-local-explicit-game-router-v1");
  assert.equal(result.parsed.executionPlan.mode, "create");
  assert.equal(result.parsed.executionPlan.leadStudio, "games");
  assert.equal(result.parsed.executionPlan.operations.length, 1);
  assert.equal(result.parsed.executionPlan.operations[0].studioId, "games");
  assert.equal(result.parsed.executionPlan.operations[0].operation, "create_game");
  assert.equal(result.parsed.executionPlan.operations[0].parameters.originalBrief, brief);
  assert.equal(result.parsed.executionPlan.operations[0].parameters.dimension, "2.5d");
  assert.equal(result.parsed.productionStatus, "preparing");
  assert.match(result.parsed.response, /only be marked finished after a real build/i);
});

test("local planner does not dispatch questions, negations or unrelated work", () => {
  assert.equal(createLocalGamePlannerResult({ studioId: "games", message: "Can you create a game?" }), null);
  assert.equal(createLocalGamePlannerResult({ studioId: "games", message: "Do not create a game." }), null);
  assert.equal(createLocalGamePlannerResult({ studioId: "music", message: "Create a song for my game." }), null);
});
