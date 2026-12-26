import test from "node:test";
import assert from "node:assert/strict";
import { prepareStudioExecutionPlan, normalizeStudioOperationName } from "../src/studios/StudioExecutionPipeline.js";
import { buildStudioSupervisorSnapshot, buildStudioAdaptationDecision, buildStudioRunReview, buildStudioAdaptivePlan } from "../src/studios/StudioExecutionSupervisor.js";

const plan = (overrides = {}) => ({
  mode: "create",
  leadStudio: "music",
  supportingStudios: [],
  operations: [{ studioId: "music", operation: "create_beat", parameters: { prompt: "Original beat" }, dependsOn: [] }],
  ...overrides
});

test("planner preflight confirms a real engine route and exposes execution metadata", () => {
  const prepared = prepareStudioExecutionPlan(plan());
  assert.equal(prepared.preflight.valid, true);
  assert.equal(prepared.preflight.operationCount, 1);
  assert.deepEqual(prepared.assignedStudios, ["music"]);
  assert.equal(prepared.preflight.checkedRoutes[0].executionMode, "local-audio-render");
});

test("planner preflight maps continue_production to the connected Games recovery engine", () => {
  const prepared = prepareStudioExecutionPlan({
    mode: "continue",
    leadStudio: "games",
    supportingStudios: [],
    operations: [{ studioId: "games", operation: "continue_production", parameters: { productionRunId: "existing-run", originalBrief: "Subway Escape: Night Shift" }, dependsOn: [] }]
  });
  assert.equal(prepared.operations[0].operation, "create_game");
  assert.equal(prepared.preflight.checkedRoutes[0].executionMode, "html5-game-build");
});

test("planner preflight rejects an operation without a connected engine before dispatch", () => {
  assert.throws(() => prepareStudioExecutionPlan(plan({
    operations: [{ studioId: "music", operation: "invented_operation", parameters: {}, dependsOn: [] }]
  })), /no connected production engine/);
});

test("planner preflight rejects duplicate work instead of silently running it twice", () => {
  assert.throws(() => prepareStudioExecutionPlan(plan({
    operations: [
      { studioId: "music", operation: "create_beat", parameters: {}, dependsOn: [] },
      { studioId: "music", operation: "create_beat", parameters: {}, dependsOn: [] }
    ]
  })), /duplicate work/);
});

test("planner preflight rejects collaborators without a concrete assigned action", () => {
  assert.throws(() => prepareStudioExecutionPlan(plan({ supportingStudios: ["audio"] })), /without giving it a concrete action/);
});

test("planner preflight rejects missing collaborator assignments", () => {
  assert.throws(() => prepareStudioExecutionPlan(plan({
    supportingStudios: [],
    operations: [
      { studioId: "music", operation: "create_beat", parameters: {}, dependsOn: [] },
      { studioId: "audio", operation: "mix_audio", parameters: {}, dependsOn: ["music"] }
    ]
  })), /missing from the planner's studio assignments/);
});

test("planner preflight rejects dependency cycles before any operation is dispatched", () => {
  assert.throws(() => prepareStudioExecutionPlan(plan({
    operations: [
      { studioId: "games", operation: "create_game", parameters: {}, dependsOn: ["characters"] },
      { studioId: "characters", operation: "generate_character", parameters: {}, dependsOn: ["games"] }
    ],
    leadStudio: "games",
    supportingStudios: ["characters"]
  })), /cycle or unresolved ordering/);
});


test("supervisor monitor counts dispatched work as running, never complete", () => {
  const snapshot = buildStudioSupervisorSnapshot({
    id: "run-monitor-1",
    ledgerOperations: [
      { studioId: "books", operation: "write_book", ledgerExecutionId: "books-1", ledgerState: { status: "succeeded", asset_ids: ["book"], handoff_ready: true } },
      { studioId: "film", operation: "render_video", ledgerExecutionId: "film-1", ledgerState: { status: "dispatched" } },
      { studioId: "music", operation: "create_beat", ledgerExecutionId: "music-1", ledgerState: { status: "planned" } }
    ]
  });
  assert.equal(snapshot.phase, "running");
  assert.equal(snapshot.complete, false);
  assert.equal(snapshot.succeeded, 1);
  assert.equal(snapshot.running, 1);
  assert.equal(snapshot.queued, 1);
});

test("supervisor monitor distinguishes fully successful runs from partial failures", () => {
  const successful = buildStudioSupervisorSnapshot({
    id: "run-ok",
    ledgerOperations: [
      { studioId: "music", operation: "create_beat", ledgerState: { status: "succeeded", handoff_ready: true } },
      { studioId: "audio", operation: "mix_audio", ledgerState: { status: "succeeded", handoff_ready: true } }
    ]
  });
  assert.equal(successful.phase, "complete");
  assert.equal(successful.complete, true);
  assert.equal(successful.requiresAttention, false);

  const partial = buildStudioSupervisorSnapshot({
    id: "run-partial",
    ledgerOperations: [
      { studioId: "music", operation: "create_beat", ledgerState: { status: "succeeded" } },
      { studioId: "audio", operation: "mix_audio", ledgerState: { status: "failed", error_code: "provider_timeout" } },
      { studioId: "film", operation: "render_video", ledgerState: { status: "skipped" } }
    ]
  });
  assert.equal(partial.phase, "needs_attention");
  assert.equal(partial.complete, true);
  assert.equal(partial.failed, 1);
  assert.equal(partial.skipped, 1);
  assert.equal(partial.requiresAttention, true);
});


test("supervisor only marks a run verified when every successful operation has a ready handoff", () => {
  const pendingHandoff = buildStudioSupervisorSnapshot({
    id: "run-unverified",
    ledgerOperations: [
      { studioId: "books", operation: "write_book", ledgerState: { status: "succeeded", handoff_ready: false } },
      { studioId: "music", operation: "create_beat", ledgerState: { status: "succeeded", handoff_ready: true } }
    ]
  });
  assert.equal(pendingHandoff.complete, true);
  assert.equal(pendingHandoff.verifiedComplete, false);
  assert.equal(pendingHandoff.phase, "needs_attention");
  assert.equal(pendingHandoff.unverifiedOutputs.length, 1);
  assert.equal(pendingHandoff.requiresAttention, true);
});

test("supervisor exposes the active operation, next work and exact blockers", () => {
  const snapshot = buildStudioSupervisorSnapshot({
    id: "run-guidance",
    ledgerOperations: [
      { studioId: "music", operation: "create_beat", ledgerState: { status: "succeeded", handoff_ready: true } },
      { studioId: "audio", operation: "mix_audio", ledgerState: { status: "dispatched" } },
      { studioId: "film", operation: "render_video", ledgerState: { status: "planned" } },
      { studioId: "voice", operation: "generate_voice", ledgerState: { status: "failed", error_code: "provider_timeout" } }
    ]
  });
  assert.equal(snapshot.activeOperation.studioId, "audio");
  assert.equal(snapshot.nextOperations[0].studioId, "film");
  assert.equal(snapshot.blockers[0].errorCode, "provider_timeout");
  assert.equal(snapshot.verifiedComplete, false);
});


test("supervisor continues independent work and blocks transitive required dependents after failure", () => {
  const failed = { studioId: "music", operation: "create_beat", ledgerState: { status: "failed" } };
  const decision = buildStudioAdaptationDecision({ operations: [
    failed,
    { studioId: "audio", operation: "mix_audio", dependsOn: ["music:create_beat"], ledgerState: { status: "planned" } },
    { studioId: "film", operation: "develop_script", dependsOn: [], ledgerState: { status: "planned" } },
    { studioId: "animation", operation: "create_animation", dependsOn: ["audio"], ledgerState: { status: "planned" } }
  ] }, failed, { errorCode: "provider_timeout", safeToReplay: false });
  assert.deepEqual(decision.blockedOperations, ["audio:mix_audio", "animation:create_animation"]);
  assert.deepEqual(decision.continuingOperations, ["film:develop_script"]);
  assert.deepEqual(decision.replacementOperations, []);
  assert.equal(decision.safeToReplay, false);
});

test("supervisor tracks repeated operation stages separately and blocks only their dependents", () => {
  const failed = {
    studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-failed",
    ledgerState: { status: "failed" }
  };
  const sibling = {
    studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-pending",
    ledgerState: { status: "planned" }
  };
  const dependent = {
    studioId: "books", operation: "write_book", ledgerExecutionId: "book-dependent",
    dependsOn: ["animation:create_animation"], ledgerState: { status: "planned" }
  };
  const independent = {
    studioId: "film", operation: "develop_script", ledgerExecutionId: "film-independent",
    dependsOn: [], ledgerState: { status: "planned" }
  };
  const decision = buildStudioAdaptationDecision({ operations: [failed, sibling, dependent, independent] }, failed, { errorCode: "provider_timeout" });
  assert.equal(decision.failedStageId, "animation-failed");
  assert.deepEqual(decision.blockedStageIds, ["book-dependent"]);
  assert.deepEqual(decision.continuingStageIds, ["animation-pending", "film-independent"]);
  assert.deepEqual(decision.blockedOperations, ["books:write_book"]);
  assert.deepEqual(decision.continuingOperations, ["animation:create_animation", "film:develop_script"]);
});

test("adaptive dependency checks do not let a verified sibling hide a failed repeated stage", () => {
  const operations = [
    {
      studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-verified",
      ledgerState: { status: "succeeded", handoff_ready: true, asset_ids: ["animation-asset-1"] }
    },
    {
      studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-failed",
      ledgerState: { status: "failed", error_code: "provider_timeout", handoff_ready: false, asset_ids: [] }
    },
    {
      studioId: "books", operation: "write_book", ledgerExecutionId: "book-needs-animation",
      dependsOn: ["animation:create_animation"], ledgerState: { status: "planned" }
    }
  ];
  const plan = buildStudioAdaptivePlan({
    id: "run-repeated-animation",
    originalBrief: "Create two animation scenes and a book based on them.",
    operations,
    ledgerOperations: operations,
    knownAssets: [{
      id: "animation-asset-1", studio_id: "animation",
      metadata: { handoffReady: true, artifactValidation: { valid: true } }
    }]
  });
  assert.equal(plan.strategy, "request_semantic_replan");
  assert.deepEqual(plan.verifiedStageIds, ["animation-verified"]);
  assert.deepEqual(plan.blockedStageIds, ["book-needs-animation"]);
  assert.deepEqual(plan.failedStageIds, ["animation-failed"]);
});

test("run review exposes unique execution identities for repeated operation names", () => {
  const operations = [
    { studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-one", ledgerState: { status: "planned" } },
    { studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-two", ledgerState: { status: "failed" } }
  ];
  const review = buildStudioRunReview({ id: "run-review-repeated", ledgerOperations: operations });
  assert.deepEqual(review.pendingStageExecutionIds, ["animation-one"]);
  assert.equal(review.blockers[0].executionId, "animation-two");
  assert.deepEqual(review.stages.map(stage => stage.executionId), ["animation-one", "animation-two"]);
});

test("supervisor does not let optional handoffs block independent operations", () => {
  const failed = { studioId: "music", operation: "create_beat", ledgerState: { status: "failed" } };
  const decision = buildStudioAdaptationDecision({ operations: [
    failed,
    { studioId: "marketing", operation: "create_campaign", dependsOn: [], optionalDependsOn: ["music"], ledgerState: { status: "planned" } }
  ] }, failed, { errorCode: "provider_timeout" });
  assert.deepEqual(decision.blockedOperations, []);
  assert.deepEqual(decision.continuingOperations, ["marketing:create_campaign"]);
});


test("closed-loop review requires the actual saved handoff asset, not a success status alone", () => {
  const queue = {
    id: "run-review-1",
    ledgerOperations: [
      { studioId: "music", operation: "create_beat", ledgerState: { status: "succeeded", handoff_ready: true, asset_ids: ["beat-1"] } },
      { studioId: "audio", operation: "mix_audio", ledgerState: { status: "planned", asset_ids: [] } }
    ],
    savedAssets: [{
      id: "beat-1", studio_id: "music", size_bytes: 1024, mime_type: "audio/wav",
      metadata: { handoffReady: true, artifactValidation: { valid: true } }
    }]
  };
  const review = buildStudioRunReview(queue);
  assert.equal(review.state, "in_progress");
  assert.equal(review.verifiedStages, 1);
  assert.deepEqual(review.pendingStages, ["audio:mix_audio"]);
  assert.equal(review.nextAction, "continue_pending_stages");
});

test("closed-loop review flags missing, failed and unverified deliverables separately", () => {
  const review = buildStudioRunReview({
    id: "run-review-2",
    ledgerOperations: [
      { studioId: "books", operation: "write_book", ledgerState: { status: "succeeded", handoff_ready: true, asset_ids: ["missing-book"] } },
      { studioId: "voice", operation: "generate_voice", ledgerState: { status: "failed", error_code: "provider_timeout" } },
      { studioId: "audio", operation: "mix_audio", ledgerState: { status: "succeeded", handoff_ready: false, asset_ids: ["mix-1"] } }
    ],
    savedAssets: [{
      id: "mix-1", studio_id: "audio", size_bytes: 2048, mime_type: "audio/wav",
      metadata: { handoffReady: false, artifactValidation: { valid: true } }
    }]
  });
  assert.equal(review.state, "needs_attention");
  assert.equal(review.nextAction, "resolve_blockers_or_accept_partial_result");
  assert.equal(review.blockers[0].errorCode, "provider_timeout");
  assert.deepEqual(review.unverifiedStages[0].missingAssetIds, ["missing-book"]);
  assert.equal(review.verifiedStages, 0);
});

test("supervisor snapshot carries the closed-loop run review", () => {
  const snapshot = buildStudioSupervisorSnapshot({
    id: "run-review-snapshot",
    ledgerOperations: [{
      studioId: "music", operation: "create_beat",
      ledgerState: { status: "succeeded", handoff_ready: true, asset_ids: ["asset-1"] }
    }],
    savedAssets: [{
      id: "asset-1", studio_id: "music", size_bytes: 100, mime_type: "audio/wav",
      metadata: { handoffReady: true }
    }]
  });
  assert.equal(snapshot.runReview.state, "verified_stages_complete");
  assert.equal(snapshot.runReview.nextAction, "ready_for_final_project_review");
});


test("adaptive planner preserves the original brief and resumes only ready approved operations", () => {
  const queue = {
    id: "adaptive-run-1", originalBrief: "Create a short mystery film with original music.",
    operations: [
      { studioId: "music", operation: "create_beat", dependsOn: [], ledgerState: { status: "succeeded", handoff_ready: true, asset_ids: ["music-1"] } },
      { studioId: "film", operation: "render_video", dependsOn: ["music:create_beat"], ledgerState: { status: "planned" } },
      { studioId: "marketing", operation: "create_campaign", dependsOn: [], ledgerState: { status: "planned" } }
    ],
    savedAssets: [{ id: "music-1", metadata: { handoffReady: true, artifactValidation: { valid: true } } }]
  };
  const plan = buildStudioAdaptivePlan(queue);
  assert.equal(plan.strategy, "continue_approved_work");
  assert.equal(plan.originalBrief, queue.originalBrief);
  assert.deepEqual(plan.readyOperations, ["film:render_video", "marketing:create_campaign"]);
  assert.deepEqual(plan.replacementOperations, []);
  assert.equal(plan.requiresSemanticPlanner, false);
});

test("adaptive planner waits for dispatched work and never replays it", () => {
  const plan = buildStudioAdaptivePlan({
    originalBrief: "Create a game.",
    operations: [
      { studioId: "games", operation: "create_game", dependsOn: [], ledgerState: { status: "dispatched" } },
      { studioId: "marketing", operation: "create_campaign", dependsOn: [], ledgerState: { status: "planned" } }
    ]
  });
  assert.equal(plan.strategy, "wait_for_active_operations");
  assert.deepEqual(plan.activeOperations, ["games:create_game"]);
  assert.deepEqual(plan.readyOperations, ["marketing:create_campaign"]);
});

test("adaptive planner requests semantic replanning after failure without inventing tasks", () => {
  const plan = buildStudioAdaptivePlan({
    originalBrief: "Create a documentary.",
    operations: [{ studioId: "research", operation: "research_web", dependsOn: [], ledgerState: { status: "failed", error_code: "provider_timeout" } }]
  });
  assert.equal(plan.strategy, "request_semantic_replan");
  assert.equal(plan.requiresSemanticPlanner, true);
  assert.deepEqual(plan.replacementOperations, []);
});

test("hard Game Studio engine readiness blockers stop instead of requesting an unavailable semantic planner", () => {
  const failed = {
    studioId: "games",
    operation: "create_game",
    ledgerExecutionId: "subway-create-game",
    ledgerState: { status: "failed", error_code: "game_engine_not_ready", handoff_ready: false, asset_ids: [] }
  };
  const plan = buildStudioAdaptivePlan({
    id: "subway-readiness-blocked",
    originalBrief: "Create Subway Escape: Night Shift as a playable 3D horror game.",
    operations: [failed],
    ledgerOperations: [failed]
  });
  assert.equal(plan.strategy, "stop_at_production_gate");
  assert.equal(plan.terminalProductionGateFailure, true);
  assert.equal(plan.requiresSemanticPlanner, false);
});

test("failed Game Creation stages never trigger a duplicate semantic replan", () => {
  const failed = {
    studioId: "games",
    operation: "create_game",
    ledgerExecutionId: "subway-create-game",
    ledgerState: { status: "failed", error_code: "unspecified_studio_failure" }
  };
  const plan = buildStudioAdaptivePlan({
    id: "subway-failed-create",
    stopSemanticReplan: true,
    originalBrief: "Create Subway Escape: Night Shift as a playable 3D horror game.",
    operations: [failed],
    ledgerOperations: [failed]
  });
  assert.equal(plan.strategy, "stop_at_production_gate");
  assert.equal(plan.terminalProductionGateFailure, true);
  assert.equal(plan.requiresSemanticPlanner, false);
});

test("supervisor treats an explicitly replaced failed stage as resolved only alongside verified replacement work", () => {
  const snapshot = buildStudioSupervisorSnapshot({
    id: "run-replaced-stage",
    ledgerOperations: [
      { studioId: "audio", operation: "mix_audio", ledgerState: { status: "superseded", handoff_ready: false } },
      { studioId: "audio", operation: "create_sound_effect", ledgerState: { status: "succeeded", handoff_ready: true, asset_ids: ["sfx-1"] } }
    ],
    savedAssets: [{
      id: "sfx-1", studio_id: "audio", size_bytes: 512, mime_type: "audio/wav",
      metadata: { handoffReady: true, artifactValidation: { valid: true } }
    }]
  });
  assert.equal(snapshot.complete, true);
  assert.equal(snapshot.verifiedComplete, true);
  assert.equal(snapshot.runReview.state, "verified_stages_complete");
  assert.equal(snapshot.blockers.length, 0);
});


test("Game Studio repairs planner run-test aliases before executor routing", () => {
  assert.equal(normalizeStudioOperationName("games", "run_test"), "test_game");
  assert.equal(normalizeStudioOperationName("games", "run_test_game"), "test_game");
  assert.equal(normalizeStudioOperationName("games", "run_te_t"), "test_game");
});


test("adaptive recovery reads the original brief from a recovered run snapshot", () => {
  const originalBrief = "Create Subway Escape: Night Shift as a fully playable 2D horror game with mobile controls, combat, a guard, a brass key, and save/resume.";
  const plan = buildStudioAdaptivePlan({
    id: "mxxftvif-zgvddq",
    baseExecution: { message: originalBrief },
    productionManifest: { brief: originalBrief },
    operations: [
      { studioId: "games", operation: "create_level", dependsOn: [], ledgerState: { status: "failed", error_code: "saved_output_after_failed_callback" } }
    ]
  });
  assert.equal(plan.strategy, "request_semantic_replan");
  assert.equal(plan.originalBrief, originalBrief);
  assert.equal(plan.requiresSemanticPlanner, true);
});


test("adaptive planner replans when failed stages are held outside the pending operation queue", () => {
  const originalBrief = "Create Subway Escape: Night Shift as a fully playable 2D horror game.";
  const plan = buildStudioAdaptivePlan({
    id: "mxxftvif-zgvddq",
    originalBrief,
    operations: [],
    ledgerOperations: [
      { studioId: "games", operation: "create_level", ledgerState: { status: "failed", error_code: "saved_output_after_failed_callback" } }
    ],
    blockedOperations: [{ studioId: "games", operation: "create_level", reason: "saved_output_requires_reconciliation" }]
  });
  assert.equal(plan.strategy, "request_semantic_replan");
  assert.equal(plan.requiresSemanticPlanner, true);
  assert.equal(plan.originalBrief, originalBrief);
  assert.deepEqual(plan.failedOperations, ["games:create_level"]);
});


test("supervisor isolates repeated same-operation stages by exact execution ID", () => {
  const failed = {
    studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-failed",
    ledgerState: { status: "failed" }
  };
  const sibling = {
    studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-pending",
    ledgerState: { status: "planned" }
  };
  const dependent = {
    studioId: "books", operation: "write_book", ledgerExecutionId: "book-dependent",
    dependsOn: ["animation:create_animation"], ledgerState: { status: "planned" }
  };
  const independent = {
    studioId: "film", operation: "develop_script", ledgerExecutionId: "film-independent",
    dependsOn: [], ledgerState: { status: "planned" }
  };
  const decision = buildStudioAdaptationDecision({ operations: [failed, sibling, dependent, independent] }, failed, { errorCode: "provider_timeout" });
  assert.equal(decision.failedStageId, "animation-failed");
  assert.deepEqual(decision.blockedStageIds, ["book-dependent"]);
  assert.deepEqual(decision.continuingStageIds, ["animation-pending", "film-independent"]);
  assert.deepEqual(decision.blockedOperations, ["books:write_book"]);
  assert.deepEqual(decision.continuingOperations, ["animation:create_animation", "film:develop_script"]);
});

test("adaptive dependency checks do not let a verified sibling hide a failed repeated stage", () => {
  const operations = [
    {
      studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-verified",
      ledgerState: { status: "succeeded", handoff_ready: true, asset_ids: ["animation-asset-1"] }
    },
    {
      studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-failed",
      ledgerState: { status: "failed", error_code: "provider_timeout", handoff_ready: false, asset_ids: [] }
    },
    {
      studioId: "books", operation: "write_book", ledgerExecutionId: "book-needs-animation",
      dependsOn: ["animation:create_animation"], ledgerState: { status: "planned" }
    }
  ];
  const plan = buildStudioAdaptivePlan({
    id: "run-repeated-animation",
    originalBrief: "Create two animation scenes and a book based on them.",
    operations,
    ledgerOperations: operations,
    knownAssets: [{
      id: "animation-asset-1", studio_id: "animation",
      metadata: { handoffReady: true, artifactValidation: { valid: true } }
    }]
  });
  assert.equal(plan.strategy, "request_semantic_replan");
  assert.deepEqual(plan.verifiedStageIds, ["animation-verified"]);
  assert.deepEqual(plan.blockedStageIds, ["book-needs-animation"]);
  assert.deepEqual(plan.failedStageIds, ["animation-failed"]);
});

test("run review exposes unique execution identities for repeated operation names", () => {
  const operations = [
    { studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-one", ledgerState: { status: "planned" } },
    { studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-two", ledgerState: { status: "failed" } }
  ];
  const review = buildStudioRunReview({ id: "run-review-repeated", ledgerOperations: operations });
  assert.deepEqual(review.pendingStageExecutionIds, ["animation-one"]);
  assert.equal(review.blockers[0].executionId, "animation-two");
  assert.deepEqual(review.stages.map(stage => stage.executionId), ["animation-one", "animation-two"]);
});
