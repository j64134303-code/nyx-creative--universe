import test from "node:test";
import assert from "node:assert/strict";
import {
  getRequiredGameVerificationChecks,
  getCreatorManualGameplayChecks,
  validateGameCompletionEvidence,
  validateStudioArtifact,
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
    "serviceBaton", "lockedExit", "exitUnlock",
    "horrorThreatDirector", "horrorCombatCooldowns", "horrorKeyGatedExit"
  ]) assert.ok(checks.includes(check), "missing " + check);
});

test("horror production requests require threat, combat cooldown and key-gated exit evidence", () => {
  const checks = getRequiredGameVerificationChecks("Create a horror game with an aggressive guard, baton combat, a brass key and a locked emergency exit.");
  for (const check of ["horrorThreatDirector", "horrorCombatCooldowns", "horrorKeyGatedExit"]) assert.ok(checks.includes(check), "missing " + check);
  const nonHorror = getRequiredGameVerificationChecks("Create a cozy garden game with a locked garden gate.");
  for (const check of ["horrorThreatDirector", "horrorCombatCooldowns", "horrorKeyGatedExit"]) assert.equal(nonHorror.includes(check), false, "horror checks must stay conditional");
});

test("populated worlds require separate verified human and creature asset readiness", () => {
  const brief = "Create a living fantasy forest with people, moving dinosaurs, exotic animals and monsters.";
  const requiredChecks = getRequiredGameVerificationChecks(brief);
  assert.ok(requiredChecks.includes("worldPopulationAssets"));
  const base = {
    id: "living-world",
    signedUrl: "https://example.invalid/living-world.html",
    metadata: {
      deliverableType: "playable-html5-game",
      prototypeOnly: false,
      finishedGame: true,
      qualityStatus: "verified",
      handoffReady: true,
      artifactValidation: { valid: true },
      gameplayVerification: {
        passed: true,
        requiredChecks,
        ...Object.fromEntries(requiredChecks.map(check => [check, true]))
      }
    }
  };
  const blocked = validateGameCompletionEvidence(base, brief);
  assert.equal(blocked.valid, false);
  assert.ok(blocked.errors.includes("world_population_assets_not_ready"));
  const verified = validateGameCompletionEvidence({
    ...base,
    metadata: {
      ...base.metadata,
      worldPopulationAssetReadiness: {
        ready: true,
        required: [
          { role: "main-character", id: "hero-human.glb" },
          { role: "people", id: "resident-human.glb" },
          { role: "animal:dinosaur", id: "dinosaur.glb" },
          { role: "animal:forest-monster", id: "monster.glb" }
        ],
        blockers: []
      }
    }
  }, brief);
  assert.equal(verified.valid, true, verified.errors.join(", "));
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
  assert.equal(manifest.artifactContractVersion, 4);
  assert.deepEqual(manifest.stages[0].outputContract.qualityGates, [
    "game_engine_contract_version_match",
    "no_default_template_substitution",
    "genre_specific_loop_verified",
    "game_html_structure_verified",
    "asset_integrity_verified",
    "runtime_boot_verified",
    "input_handlers_present",
    "requested_mechanics_verified",
    "win_loss_states_verified",
    "runtime_save_restore_verified",
    "audio_accessibility_verified",
    "performance_budget_verified",
    "desktop_browser_playtest",
    "mobile_browser_playtest_when_requested"
  ]);
});

test("shared artifact validation rejects unsupported formats and unverified handoffs", () => {
  const base = {
    id: "asset-3",
    studio_id: "games",
    size_bytes: 1000,
    mime_type: "text/html",
    metadata: { deliverableType: "game", handoffReady: true, qualityStatus: "needs_review" }
  };
  const unverified = validateStudioArtifact(base, "games");
  assert.equal(unverified.valid, false);
  assert.ok(unverified.errors.includes("quality_not_verified"));
  const unsupported = validateStudioArtifact({
    ...base,
    mime_type: "application/pdf",
    metadata: { deliverableType: "game", handoffReady: true, qualityStatus: "verified" }
  }, "games");
  assert.equal(unsupported.valid, false);
  assert.ok(unsupported.errors.includes("unsupported_file_format"));
});

test("creator manual playtest excludes browser automation checks", () => {
  const checks = getCreatorManualGameplayChecks("Create an Android horror game with health, combat and a guard.");
  assert.ok(checks.includes("health"));
  assert.ok(checks.includes("combat"));
  assert.ok(checks.includes("guardAI"));
  assert.equal(checks.includes("desktopBrowser"), false);
  assert.equal(checks.includes("androidBrowser"), false);
});
