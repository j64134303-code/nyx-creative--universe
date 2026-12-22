import test from "node:test";
import assert from "node:assert/strict";
import { createStudioWorkerAssignment, validateStudioWorkerCompletion, createStudioWorkerState, transitionStudioWorkerState, recordStudioWorkerCheckpoint } from "../src/studios/StudioWorkerRuntime.js";
import { STUDIO_EXECUTION_ROUTES, getStudioExecutionRoute } from "../src/studios/StudioExecutionPipeline.js";

const studios = [
  ["film","render_video"],["music","create_beat"],["books","write_book"],
  ["voice","generate_voice"],["games","create_game"],["marketing","create_campaign"],
  ["characters","generate_character"],["audio","mix_audio"],["animation","create_animation"],
  ["comedy","write_sketch"],["audiobooks","narrate_chapter"],["research","research_web"]
];

test("every NYX studio receives a real worker contract with natural-language intent", () => {
  for (const [studioId, operation] of studios) {
    const assignment = createStudioWorkerAssignment({
      operation: { studioId, operation, parameters: { prompt: "Make this original and complete." } },
      executionId: "run-" + studioId, productionRunId: "run-1"
    });
    assert.equal(assignment.studioId, studioId);
    assert.equal(assignment.operation, operation);
    assert.equal(assignment.assignment.creatorIntent, "Make this original and complete.");
    assert.equal(assignment.outputContract.mustSaveToProject, true);
    assert.ok(assignment.engine.component);
  }
});

test("worker cannot finish from a success message without a saved deliverable", () => {
  const assignment = createStudioWorkerAssignment({
    operation: { studioId: "music", operation: "create_beat", parameters: {} },
    executionId: "music-1", productionRunId: "run-1"
  });
  const report = validateStudioWorkerCompletion({
    assignment, result: { studioId: "music", operation: "create_beat", executionId: "music-1" }
  });
  assert.equal(report.accepted, false);
  assert.ok(report.errors.includes("no_saved_deliverable"));
});

test("worker rejects a callback for another studio or operation", () => {
  const assignment = createStudioWorkerAssignment({
    operation: { studioId: "books", operation: "write_book", parameters: {} },
    executionId: "book-1", productionRunId: "run-1"
  });
  const report = validateStudioWorkerCompletion({
    assignment,
    result: { studioId: "music", operation: "create_beat", executionId: "book-1" },
    artifacts: [{ id: "book-asset", studio_id: "books", size_bytes: 200, mime_type: "text/markdown", metadata: { handoffReady: true } }]
  });
  assert.equal(report.accepted, false);
  assert.ok(report.errors.includes("worker_studio_mismatch"));
  assert.ok(report.errors.includes("worker_operation_mismatch"));
});

test("worker accepts only a non-empty, correctly-owned and handoff-ready saved artifact", () => {
  const assignment = createStudioWorkerAssignment({
    operation: { studioId: "music", operation: "create_beat", parameters: {} },
    executionId: "music-2", productionRunId: "run-2"
  });
  const report = validateStudioWorkerCompletion({
    assignment,
    result: { studioId: "music", operation: "create_beat", executionId: "music-2" },
    artifacts: [{ id: "beat-1", studio_id: "music", size_bytes: 1024, mime_type: "audio/wav", metadata: { handoffReady: true } }]
  });
  assert.equal(report.accepted, true);
  assert.deepEqual(report.artifactIds, ["beat-1"]);
});

test("worker rejects an asset owned by a different studio", () => {
  const assignment = createStudioWorkerAssignment({
    operation: { studioId: "music", operation: "create_beat", parameters: {} },
    executionId: "music-3", productionRunId: "run-3"
  });
  const report = validateStudioWorkerCompletion({
    assignment,
    result: { studioId: "music", operation: "create_beat", executionId: "music-3" },
    artifacts: [{ id: "wrong-owner", studio_id: "audio", size_bytes: 1024, mime_type: "audio/wav", metadata: { handoffReady: true } }]
  });
  assert.equal(report.accepted, false);
  assert.ok(report.errors.includes("no_verified_handoff_ready_deliverable"));
});


test("every registered action in every studio has a worker route and output contract", () => {
  for (const [studioId, studioRoute] of Object.entries(STUDIO_EXECUTION_ROUTES)) {
    for (const operation of studioRoute.operations) {
      const route = getStudioExecutionRoute({ studioId, operation, parameters: {} });
      assert.ok(route, studioId + ":" + operation + " must have a real route");
      const assignment = createStudioWorkerAssignment({
        operation: { studioId, operation, parameters: {} },
        executionId: studioId + "-" + operation,
        productionRunId: "all-routes"
      });
      assert.equal(assignment.studioId, studioId);
      assert.ok(assignment.outputContract.deliverables.length > 0);
      assert.ok(assignment.engine.module);
    }
  }
});

test("worker lifecycle records checkpoints and prevents unsafe state transitions", () => {
  const assignment = createStudioWorkerAssignment({
    operation: { studioId: "animation", operation: "create_animation", parameters: {} },
    executionId: "animation-lifecycle", productionRunId: "run-lifecycle"
  });
  let state = createStudioWorkerState(assignment);
  assert.equal(state.state, "assigned");
  state = transitionStudioWorkerState(state, "running", "Engine started.");
  state = recordStudioWorkerCheckpoint(state, "scene-layout", 35, "Scene layout is ready.");
  assert.equal(state.progress, 35);
  assert.equal(state.checkpoints.length, 1);
  assert.throws(() => recordStudioWorkerCheckpoint(state, "backwards", 20), /cannot move backwards/);
  state = transitionStudioWorkerState(state, "blocked", "A required source file is missing.");
  assert.equal(state.blockers.length, 1);
  state = transitionStudioWorkerState(state, "running", "Required source file supplied.");
  assert.equal(state.blockers.length, 0);
  state = transitionStudioWorkerState(state, "completed", "Animation file saved.");
  state = transitionStudioWorkerState(state, "verified", "Executor checked the saved output.");
  assert.equal(state.state, "verified");
  assert.equal(state.progress, 100);
  assert.throws(() => transitionStudioWorkerState(state, "running"), /cannot transition/);
});


test("Music arrangement Worker rejects a partial export set even when one WAV is valid", () => {
  const assignment = createStudioWorkerAssignment({
    operation: { studioId: "music", operation: "create_beat", parameters: { arrangement: true, bars: 16 } },
    executionId: "music-arrangement-1", productionRunId: "run-arrangement-1"
  });
  const mix = {
    id: "mix-1", studio_id: "music", asset_type: "audio", mime_type: "audio/wav",
    size_bytes: 4096, signedUrl: "https://storage.example/mix",
    metadata: {
      studioExecutionId: "music-arrangement-1", deliverableType: "instrumental-arrangement-mix-wav",
      handoffReady: true, playbackVerified: true, channels: 2
    }
  };
  const report = validateStudioWorkerCompletion({
    assignment,
    result: { studioId: "music", operation: "create_beat", executionId: "music-arrangement-1" },
    artifacts: [mix]
  });
  assert.equal(report.accepted, false);
  assert.ok(report.errors.includes("required_audio_export_set_incomplete"));
  assert.deepEqual(report.requiredArtifactSetCheck.missingStemIds, ["rhythm", "bass", "chords", "melody"]);
});

test("Music arrangement Worker verifies the mix and all four stored, playable WAV stems as one job", () => {
  const assignment = createStudioWorkerAssignment({
    operation: { studioId: "music", operation: "create_beat", parameters: { arrangement: true, bars: 16 } },
    executionId: "music-arrangement-2", productionRunId: "run-arrangement-2"
  });
  const makeAsset = (id, deliverableType, stemId = null) => ({
    id, studio_id: "music", asset_type: "audio", mime_type: "audio/wav",
    size_bytes: 4096, signedUrl: "https://storage.example/" + id,
    metadata: {
      studioExecutionId: "music-arrangement-2", deliverableType, stemId,
      handoffReady: true, playbackVerified: true, channels: 2
    }
  });
  const artifacts = [
    makeAsset("mix-2", "instrumental-arrangement-mix-wav"),
    ...["rhythm", "bass", "chords", "melody"].map(id => makeAsset("stem-" + id, "instrumental-arrangement-stem", id))
  ];
  const report = validateStudioWorkerCompletion({
    assignment,
    result: { studioId: "music", operation: "create_beat", executionId: "music-arrangement-2" },
    artifacts
  });
  assert.equal(report.accepted, true, JSON.stringify({errors:report.errors,requiredArtifactSetCheck:report.requiredArtifactSetCheck,artifactChecks:report.artifactChecks},null,2));
  assert.equal(report.requiredArtifactSetCheck.valid, true);
  assert.equal(report.artifactIds.length, 5);
});


test("Game Creation may save a prototype for verification without claiming a finished handoff", () => {
  const assignment = createStudioWorkerAssignment({
    operation: { studioId: "games", operation: "create_game", parameters: {} },
    executionId: "game-prototype-1", productionRunId: "run-game-prototype"
  });
  assert.equal(assignment.outputContract.mustBeHandoffReady, false);
  assert.equal(assignment.outputContract.prototypeMayBeSavedForVerification, true);
  const report = validateStudioWorkerCompletion({
    assignment,
    result: { studioId: "games", operation: "create_game", executionId: "game-prototype-1" },
    artifacts: [{
      id: "prototype-asset",
      studio_id: "games",
      asset_type: "document",
      mime_type: "text/html;charset=utf-8",
      size_bytes: 11975,
      metadata: {
        deliverableType: "playable-html5-2d-prototype",
        prototypeOnly: true,
        finishedGame: false,
        qualityStatus: "verified",
        handoffReady: true,
        artifactValidation: { valid: true }
      }
    }]
  });
  assert.equal(report.accepted, true, JSON.stringify(report));
  assert.deepEqual(report.artifactIds, ["prototype-asset"]);
  assert.equal(report.artifactChecks[0].deliverableType, "game");
  assert.equal(report.artifactChecks[0].savedGamePrototype, true);
  assert.equal(report.artifactChecks[0].handoffReady, false);
});


test("test_game can verify the exact saved prototype while keeping it non-handoff-ready", () => {
  const assignment = createStudioWorkerAssignment({
    operation: { studioId: "games", operation: "test_game", parameters: { existingGameAssetId: "prototype-asset" } },
    executionId: "game-test-1", productionRunId: "run-game-test"
  });
  assert.equal(assignment.outputContract.mustBeHandoffReady, false);
  const prototype = {
    id: "prototype-asset",
    studio_id: "games",
    asset_type: "document",
    mime_type: "text/html;charset=utf-8",
    size_bytes: 11975,
    signedUrl: "https://storage.example/saved-prototype",
    metadata: {
      deliverableType: "playable-html5-2d-prototype",
      prototypeOnly: true,
      finishedGame: false,
      qualityStatus: "verified",
      handoffReady: false,
      artifactValidation: { valid: true }
    }
  };
  const report = validateStudioWorkerCompletion({
    assignment,
    result: { studioId: "games", operation: "test_game", executionId: "game-test-1" },
    verifiedExistingArtifact: prototype
  });
  assert.equal(report.accepted, true, JSON.stringify(report));
  assert.deepEqual(report.artifactIds, ["prototype-asset"]);
  assert.equal(report.artifactChecks[0].savedGamePrototype, true);
  assert.equal(report.artifactChecks[0].handoffReady, false);
});
