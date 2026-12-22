import test from "node:test";
import assert from "node:assert/strict";
import {
  getRequiredGameVerificationChecks,
  validateGameCompletionEvidence,
  createStableProductionRunId
} from "./StudioProductionContract.js";
import { createNYXProductionManifest } from "./NYXProjectProductionEngine.js";

test("shared game checks always require desktop gameplay and add requested mobile and mechanics", () => {
  const checks = getRequiredGameVerificationChecks(
    "Create a horror game for Android with health, combat, an aggressive guard, brass key, service baton, and locked emergency exit."
  );
  for (const check of [
    "desktopBrowser", "androidBrowser", "mobileControls",
    "health", "combat", "guardAI", "aggressiveGuard", "brassKey",
    "serviceBaton", "lockedExit", "exitUnlock"
  ]) assert.ok(checks.includes(check), "missing " + check);
});

test("a saved prototype cannot pass the shared finished-game contract", () => {
  const result = validateGameCompletionEvidence({
    id: "asset-1",
    signedUrl: "https://example.invalid/game.html",
    metadata: {
      deliverableType: "playable-html5-game",
      prototypeOnly: true,
      finishedGame: false,
      qualityStatus: "needs_review",
      handoffReady: true,
      artifactValidation: { valid: true },
      gameplayVerification: { passed: false }
    }
  }, "Create a playable horror game for Android.");
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("prototype_not_finished_game"));
  assert.ok(result.errors.includes("gameplay_verification_not_passed"));
  assert.ok(result.errors.includes("missing_gameplay_check:androidBrowser"));
});

test("a complete saved game passes only when every required check is evidenced", () => {
  const brief = "Create a playable horror game for Android with health and combat.";
  const requiredChecks = getRequiredGameVerificationChecks(brief);
  const gameplayVerification = {
    passed: true,
    requiredChecks,
    ...Object.fromEntries(requiredChecks.map(check => [check, true]))
  };
  const result = validateGameCompletionEvidence({
    id: "asset-2",
    signedUrl: "https://example.invalid/game.html",
    metadata: {
      deliverableType: "playable-html5-game",
      prototypeOnly: false,
      finishedGame: true,
      qualityStatus: "verified",
      handoffReady: true,
      artifactValidation: { valid: true },
      gameplayVerification
    }
  }, brief);
  assert.deepEqual(result, { valid: true, errors: [], requiredChecks });
});

test("same conversation, project and unchanged brief always resolve to the same production run", () => {
  const input = { conversationId: "conversation-1", projectId: "project-1", brief: "Create Subway Escape\nwith mobile controls" };
  assert.equal(createStableProductionRunId(input), createStableProductionRunId({ ...input, brief: "Create Subway Escape with mobile controls" }));
  assert.notEqual(createStableProductionRunId(input), createStableProductionRunId({ ...input, projectId: "project-2" }));
  assert.notEqual(createStableProductionRunId(input), createStableProductionRunId({ ...input, brief: "Create Subway Escape with keyboard controls" }));
});

test("production manifest carries the same versioned studio output contract", () => {
  const manifest = createNYXProductionManifest({
    projectId: "project-1",
    productionRunId: "run-1",
    leadStudio: "games",
    brief: "Create a playable game",
    plan: { projectType: "game" },
    operations: [{ studioId: "games", operation: "create_game" }]
  });
  assert.equal(manifest.artifactContractVersion, 2);
  assert.deepEqual(manifest.stages[0].outputContract.qualityGates, [
    "game_html_structure_verified",
    "canvas_loop_present",
    "input_handlers_present",
    "desktop_browser_playtest",
    "requested_mechanics_verified",
    "mobile_browser_playtest_when_requested"
  ]);
});
