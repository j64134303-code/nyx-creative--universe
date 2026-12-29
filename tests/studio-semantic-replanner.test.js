import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildDeterministicGameRecoveryOperation, buildStudioSemanticReplanRequest, mergeStudioSemanticReplan } from "../src/studios/StudioSemanticReplanner.js";
import { shouldRunStudioSemanticReplan } from "../src/studios/StudioExecutionSupervisor.js";


test("terminal Game Production readiness gates stop semantic planner retries", () => {
  assert.equal(shouldRunStudioSemanticReplan(
    { stopSemanticReplan: true },
    { requiresSemanticPlanner: true }
  ), false, "a failed create_game gate must not launch another CORE planner request");
  assert.equal(shouldRunStudioSemanticReplan(
    {},
    { terminalProductionGateFailure: true, requiresSemanticPlanner: true }
  ), false, "terminal engine blockers cannot be repaired by asking the planner again");
  assert.equal(shouldRunStudioSemanticReplan(
    {},
    { requiresSemanticPlanner: true }
  ), true, "ordinary recoverable failures may still use bounded semantic recovery");
});

test("semantic recovery preserves the original creator brief and uses actual saved asset evidence", () => {
  const queue = {
    originalBrief: "Create a suspense film with original music.",
    operations: [
      { studioId: "music", operation: "create_beat", ledgerState: { status: "succeeded", handoff_ready: true, asset_ids: ["beat-1"] } },
      { studioId: "audio", operation: "mix_audio", ledgerState: { status: "failed", error_code: "provider_timeout" } }
    ],
    savedAssets: [{ id: "beat-1", studio_id: "music", asset_type: "audio", mime_type: "audio/wav", metadata: { handoffReady: true } }]
  };
  const request = buildStudioSemanticReplanRequest(queue);
  assert.match(request.message, /Create a suspense film with original music/);
  assert.match(request.message, /beat-1/);
  assert.match(request.message, /provider_timeout/);
  assert.match(request.workspaceContext, /Planning only/);
});

test("reconciliation flags identify one failed stage instead of every same-operation sibling", () => {
  const queue = {
    originalBrief: "Create two separate animation scenes.",
    operations: [],
    ledgerOperations: [
      { studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-one", ledgerState: { status: "failed", error_code: "timeout" } },
      { studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-two", ledgerState: { status: "failed", error_code: "provider_error" } }
    ],
    blockedOperations: [
      { studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-one", reason: "saved_output_requires_reconciliation" }
    ]
  };
  const request = buildStudioSemanticReplanRequest(queue);
  assert.match(request.message, /"executionId":"animation-one"[^}]*"heldForReconciliation":true/);
  assert.match(request.message, /"executionId":"animation-two"[^}]*"heldForReconciliation":false/);
});

test("semantic recovery rejects unregistered, duplicate and already verified operations", () => {
  const queue = {
    operations: [
      { studioId: "music", operation: "create_beat", parameters: { bpm: 90 }, ledgerExecutionId: "music-beat-verified", ledgerState: { status: "succeeded", handoff_ready: true } }
    ]
  };
  const result = mergeStudioSemanticReplan(queue, { mode: "create", operations: [
    { studioId: "music", operation: "create_beat", parameters: { bpm: 90 } },
    { studioId: "unknown", operation: "make_magic", parameters: {} },
    { studioId: "books", operation: "write_book", parameters: { title: "A" } },
    { studioId: "books", operation: "write_book", parameters: { title: "A" } }
  ] });
  assert.equal(result.operations.length, 1);
  assert.equal(result.operations[0].studioId, "books");
  assert.ok(result.rejected.some(item => item.reason === "already_verified_do_not_repeat"));
  assert.ok(result.rejected.some(item => item.reason === "unregistered_studio_operation"));
  assert.ok(result.rejected.some(item => item.reason === "duplicate_replan_operation"));
});

test("semantic recovery never repeats an unchanged failed action", () => {
  const queue = {
    operations: [{ studioId: "audio", operation: "mix_audio", parameters: { assetIds: ["x"] }, ledgerState: { status: "failed" } }]
  };
  const result = mergeStudioSemanticReplan(queue, { mode: "create", operations: [
    { studioId: "audio", operation: "mix_audio", parameters: { assetIds: ["x"] } },
    { studioId: "audio", operation: "mix_audio", parameters: { assetIds: ["y"] }, replaces: "audio:mix_audio" }
  ] });
  assert.equal(result.operations.length, 1);
  assert.deepEqual(result.operations[0].parameters.assetIds, ["y"]);
  assert.ok(result.rejected.some(item => item.reason === "failed_operation_repeated_without_change"));
});

test("semantic recovery does not route Film or Character generation around their dedicated path", () => {
  const result = mergeStudioSemanticReplan({}, { mode: "create", operations: [
    { studioId: "film", operation: "render_video", parameters: {} },
    { studioId: "characters", operation: "generate_character", parameters: {} }
  ] });
  assert.equal(result.operations.length, 0);
  assert.equal(result.rejected.length, 2);
});

test("semantic recovery removes satisfied dependencies and rejects dependencies on failed stages", () => {
  const queue = { operations: [
    { studioId: "music", operation: "create_beat", ledgerState: { status: "succeeded", handoff_ready: true } },
    { studioId: "audio", operation: "create_sound_effect", ledgerState: { status: "failed" } }
  ] };
  const result = mergeStudioSemanticReplan(queue, { mode: "create", operations: [
    { studioId: "books", operation: "write_book", parameters: {}, dependsOn: ["music:create_beat"] },
    { studioId: "animation", operation: "create_animation", parameters: {}, dependsOn: ["audio:create_sound_effect"] }
  ] });
  assert.deepEqual(result.operations.map(item => item.studioId), ["books"]);
  assert.deepEqual(result.operations[0].dependsOn, []);
});

test("semantic recovery explicitly marks only the failed stage it replaces", () => {
  const queue = { operations: [
    { studioId: "audio", operation: "mix_audio", parameters: { assetIds: ["bad"] }, ledgerState: { status: "failed" } }
  ] };
  const result = mergeStudioSemanticReplan(queue, { mode: "create", operations: [
    { studioId: "audio", operation: "create_sound_effect", parameters: { layers: ["rain"] }, replaces: "audio:mix_audio" }
  ] });
  assert.equal(result.operations.length, 1);
  assert.deepEqual(result.supersededKeys, ["audio:mix_audio"]);
});

test("semantic recovery canonicalizes planner action aliases before queueing", () => {
  const result = mergeStudioSemanticReplan({}, { mode: "create", operations: [
    { studioId: "audio", operation: "mixAudio", parameters: { assetIds: [] } }
  ] });
  assert.equal(result.operations.length, 1);
  assert.equal(result.operations[0].operation, "mix_audio");
});

test("NYX CORE preserves semantic replacement references through structured-output validation", () => {
  const core = readFileSync(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.match(core, /replaces\?: string;/);
  assert.match(core, /typeof operation\.replaces === "string"/);
  assert.match(core, /replaces: operation\.replaces\.trim\(\)\.slice\(0, 160\)/);
  assert.match(core, /optional failed stage key \(studioId:operation\)/);
});


test("semantic recovery rejects empty game operations instead of launching a duplicate default build", () => {
  const queue = {
    originalBrief: "Create Subway Escape: Night Shift as a fully playable 2D horror game.",
    operations: [{ studioId: "games", operation: "create_level", parameters: { title: "Subway Escape: Night Shift" }, ledgerState: { status: "failed" } }]
  };
  const result = mergeStudioSemanticReplan(queue, { mode: "create", operations: [
    { studioId: "games", operation: "create_game", parameters: {} }
  ] });
  assert.equal(result.operations.length, 0);
  assert.ok(result.rejected.some(item => item.reason === "missing_creator_game_parameters"));
});


test("semantic recovery inspects held ledger stages and can replace one without replaying it", () => {
  const queue = {
    originalBrief: "Create Subway Escape: Night Shift as a fully playable 2D horror game.",
    operations: [],
    ledgerOperations: [
      { studioId: "games", operation: "create_level", parameters: { title: "Subway Escape: Night Shift" }, ledgerState: { status: "failed", error_code: "saved_output_after_failed_callback", asset_ids: ["saved-game-1"] } }
    ],
    blockedOperations: [{ studioId: "games", operation: "create_level", reason: "saved_output_requires_reconciliation", assetIds: ["saved-game-1"] }],
    knownAssets: [{ id: "saved-game-1", studio_id: "games", file_name: "Subway-Escape-Night-Shift-2d-prototype.html", metadata: { deliverableType: "playable-html5-game" } }]
  };
  const request = buildStudioSemanticReplanRequest(queue);
  assert.match(request.message, /games:create_level/);
  assert.match(request.message, /executionId/);
  assert.match(request.message, /saved-game-1/);
  assert.match(request.message, /heldForReconciliation/);
  const result = mergeStudioSemanticReplan(queue, { mode: "create", operations: [
    { studioId: "games", operation: "create_game", parameters: { title: "Subway Escape: Night Shift", brief: queue.originalBrief }, replaces: "games:create_level" }
  ] });
  assert.equal(result.operations.length, 1);
  assert.deepEqual(result.supersededKeys, ["games:create_level"]);
});


test("one corrected Game Studio build supersedes duplicate failed create_game and create_level stages", () => {
  const queue = {
    originalBrief: "Create Subway Escape: Night Shift as a fully playable 2D horror game.",
    operations: [],
    ledgerOperations: [
      { studioId: "games", operation: "create_level", parameters: { title: "Subway Escape: Night Shift" }, ledgerState: { status: "failed" } },
      { studioId: "games", operation: "create_game", parameters: {}, ledgerState: { status: "failed" } }
    ]
  };
  const result = mergeStudioSemanticReplan(queue, { mode: "create", operations: [
    { studioId: "games", operation: "create_level", parameters: { title: "Subway Escape: Night Shift", brief: queue.originalBrief }, replaces: "games:create_level" }
  ] });
  assert.equal(result.operations.length, 1);
  assert.deepEqual(result.supersededKeys.sort(), ["games:create_game", "games:create_level"]);
});


test("semantic recovery stays below NYX CORE's message limit with large project histories", () => {
  const brief = "Create Subway Escape: Night Shift as a fully playable 2D horror game.";
  const ledgerOperations = Array.from({ length: 180 }, (_, index) => ({
    studioId: index % 2 ? "games" : "music",
    operation: index % 2 ? "create_level" : "create_beat",
    ledgerState: {
      status: index < 2 ? "failed" : "succeeded",
      error_message: "x".repeat(900),
      asset_ids: ["asset-" + index]
    }
  }));
  const knownAssets = Array.from({ length: 180 }, (_, index) => ({
    id: "asset-" + index,
    file_name: "old-project-file-" + index + ".html",
    metadata: { handoffReady: true, notes: "y".repeat(1200) }
  }));
  const request = buildStudioSemanticReplanRequest({
    originalBrief: brief,
    ledgerOperations,
    knownAssets,
    blockedOperations: ledgerOperations.slice(0, 2).map(item => ({ studioId: item.studioId, operation: item.operation }))
  });
  assert.ok(request.message.length <= 18000, "recovery message must leave headroom below the 20,000-character NYX CORE limit");
  assert.match(request.message, /Create Subway Escape: Night Shift/);
  assert.match(request.message, /failed/);
  assert.doesNotMatch(request.message, /old-project-file-179/);
});


test("a saved incomplete game prototype gets one deterministic replacement using the original brief", () => {
  const originalBrief = "Create Subway Escape: Night Shift as a fully playable 2D horror game. Build Level 1 in an abandoned underground subway with dark tunnels, flickering lights, a brass key, a hostile guard, a service baton and a locked emergency exit. Include mobile controls, health, combat, objectives and save/resume.";
  const queue = {
    id: "run-subway",
    originalBrief,
    operations: [],
    ledgerOperations: [
      { studioId: "games", operation: "create_level", parameters: {
        title: "Subway Escape: Night Shift",
        environment: "abandoned underground subway station with dark tunnels and flickering lights",
        items: ["brass key", "service baton"],
        npc: { type: "guard", behavior: "aggressive", role: "defend locked emergency exit" },
        mechanics: ["mobile controls", "health system", "combat", "objective tracking", "save/resume"]
      }, ledgerState: { status: "failed", asset_ids: ["prototype-1"] } },
      { studioId: "games", operation: "create_game", parameters: {}, ledgerState: { status: "failed" } }
    ],
    blockedOperations: [
      { studioId: "games", operation: "create_level", reason: "saved_output_requires_reconciliation", assetIds: ["prototype-1"] },
      { studioId: "games", operation: "create_game", reason: "failure_not_proven_safe_to_replay", assetIds: [] }
    ],
    knownAssets: [{
      id: "prototype-1",
      studio_id: "games",
      file_name: "Subway-Escape-Night-Shift-2d-prototype.html",
      metadata: { productionRunId: "run-subway", prototypeOnly: true, finishedGame: false, deliverableType: "playable-html5-game" }
    }]
  };

  const fallback = buildDeterministicGameRecoveryOperation(queue);
  assert.equal(fallback.operation, "create_game");
  assert.equal(fallback.parameters.title, "Subway Escape: Night Shift");
  assert.equal(fallback.parameters.brief, originalBrief);
  assert.deepEqual(fallback.parameters.existingPrototypeAssetIds, ["prototype-1"]);
  assert.deepEqual(fallback.parameters.upstreamAssetIds, ["prototype-1"]);
  assert.deepEqual(fallback.parameters.mechanics, ["mobile controls", "health system", "combat", "objective tracking", "save/resume"]);

  const merged = mergeStudioSemanticReplan(queue, {
    mode: "create",
    operations: [{ studioId: "games", operation: "create_game", parameters: {} }]
  });
  assert.equal(merged.operations.length, 1);
  assert.equal(merged.operations[0].operation, "create_game");
  assert.equal(merged.operations[0].parameters.recoveryMode, "complete_existing_incomplete_prototype");
  assert.deepEqual(merged.operations[0].parameters.existingPrototypeAssetIds, ["prototype-1"]);
  assert.deepEqual(merged.supersededKeys.sort(), ["games:create_game", "games:create_level"]);

  // A non-empty planner recovery label used to bypass the deterministic
  // prototype reconciliation path and could create a fresh game instead.
  const continued = mergeStudioSemanticReplan(queue, {
    mode: "continue",
    operations: [{ studioId: "games", operation: "continue_production", parameters: { productionRunId: "run-subway" } }]
  });
  assert.equal(continued.operations.length, 1);
  assert.equal(continued.operations[0].operation, "create_game");
  assert.equal(continued.operations[0].parameters.recoveryMode, "complete_existing_incomplete_prototype");
  assert.equal(continued.operations[0].parameters.originalBrief, originalBrief);
  assert.deepEqual(continued.operations[0].parameters.existingPrototypeAssetIds, ["prototype-1"]);
  assert.deepEqual(continued.supersededKeys.sort(), ["games:create_game", "games:create_level"]);
});

test("deterministic game recovery never upgrades a finished or unverified asset", () => {
  const base = {
    id: "run-subway",
    originalBrief: "Create Subway Escape: Night Shift as a fully playable 2D horror game.",
    ledgerOperations: [{ studioId: "games", operation: "create_level", parameters: { title: "Subway Escape: Night Shift" }, ledgerState: { status: "failed" } }],
    blockedOperations: [{ studioId: "games", operation: "create_level", assetIds: ["asset-1"] }]
  };
  assert.equal(buildDeterministicGameRecoveryOperation({
    ...base,
    knownAssets: [{ id: "asset-1", studio_id: "games", metadata: { productionRunId: "run-subway", prototypeOnly: false, finishedGame: true } }]
  }), null);
  assert.equal(buildDeterministicGameRecoveryOperation({
    ...base,
    knownAssets: [{ id: "asset-1", studio_id: "games", metadata: { productionRunId: "run-subway", qualityStatus: "verified" } }]
  }), null);
});


test("Subway Escape recovery excludes a wrong-title default prototype from the same failed run", () => {
  const originalBrief = "Create Subway Escape: Night Shift as a fully playable 2D horror game.";
  const queue = {
    id: "run-subway",
    originalBrief,
    operations: [],
    ledgerOperations: [
      { studioId: "games", operation: "create_level", parameters: { title: "Subway Escape: Night Shift" }, ledgerState: { status: "failed", asset_ids: ["subway-prototype", "wrong-prototype"] } },
      { studioId: "games", operation: "create_game", parameters: {}, ledgerState: { status: "failed", asset_ids: ["wrong-prototype"] } }
    ],
    blockedOperations: [
      { studioId: "games", operation: "create_level", assetIds: ["subway-prototype", "wrong-prototype"] },
      { studioId: "games", operation: "create_game", assetIds: ["wrong-prototype"] }
    ],
    knownAssets: [
      { id: "subway-prototype", studio_id: "games", file_name: "Subway-Escape-Night-Shift-2d-prototype.html", metadata: { productionRunId: "run-subway", prototypeOnly: true, finishedGame: false, studioExecutionId: "original-run-operation-1" } },
      { id: "wrong-prototype", studio_id: "games", file_name: "My-NYX-Game-2d-prototype.html", metadata: { productionRunId: "run-subway", prototypeOnly: true, finishedGame: false } }
    ]
  };
  const recovery = buildDeterministicGameRecoveryOperation(queue);
  assert.equal(recovery.parameters.title, "Subway Escape: Night Shift");
  assert.deepEqual(recovery.parameters.existingPrototypeAssetIds, ["subway-prototype"]);
  assert.deepEqual(recovery.parameters.upstreamAssetIds, ["subway-prototype"]);
  assert.equal(recovery.parameters.existingGameInstanceId, "original-run-operation-1");
  assert.ok(recovery.parameters.requestedOperations.some(item => item.operation === "test_game"), "recovered build must open the saved playtest checkpoint");
});


test("recovery replaces repeated failed stages by exact execution ID without merging siblings", () => {
  const queue = {
    originalBrief: "Create three distinct animated scenes.",
    operations: [],
    ledgerOperations: [
      { studioId: "animation", operation: "create_animation", ledgerExecutionId: "anim-stage-1", parameters: { scene: "forest" }, ledgerState: { status: "failed" } },
      { studioId: "animation", operation: "create_animation", ledgerExecutionId: "anim-stage-2", parameters: { scene: "river" }, ledgerState: { status: "failed" } }
    ]
  };
  const result = mergeStudioSemanticReplan(queue, { mode: "create", operations: [
    { studioId: "animation", operation: "create_animation", parameters: { scene: "forest", corrected: true }, replaces: "animation:create_animation", replacesExecutionId: "anim-stage-1" },
    { studioId: "animation", operation: "create_animation", parameters: { scene: "river", corrected: true }, replaces: "animation:create_animation", replacesExecutionId: "anim-stage-2" }
  ] });
  assert.equal(result.operations.length, 2);
  assert.deepEqual(result.operations.map(item => item.replacesExecutionId), ["anim-stage-1", "anim-stage-2"]);
  assert.deepEqual(result.supersededExecutionIds.sort(), ["anim-stage-1", "anim-stage-2"]);
  assert.deepEqual(result.supersededKeys, ["animation:create_animation"]);
});

test("dependents may proceed only when the exact failed producer stage has an accepted replacement", () => {
  const queue = {
    operations: [],
    ledgerOperations: [
      { studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-failed", parameters: { scene: "forest" }, ledgerState: { status: "failed" } }
    ]
  };
  const result = mergeStudioSemanticReplan(queue, { mode: "create", operations: [
    { studioId: "animation", operation: "create_animation", parameters: { scene: "forest", corrected: true }, replaces: "animation:create_animation", replacesExecutionId: "animation-failed" },
    { studioId: "books", operation: "write_book", parameters: { title: "Forest Stories" }, dependsOn: ["animation:create_animation"] }
  ] });
  assert.equal(result.operations.length, 2);
  assert.deepEqual(result.operations[1].dependsOn, ["animation:create_animation"]);
});

test("one replacement cannot unblock dependents while another same-operation stage remains failed", () => {
  const queue = {
    operations: [],
    ledgerOperations: [
      { studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-failed-1", parameters: { scene: "forest" }, ledgerState: { status: "failed" } },
      { studioId: "animation", operation: "create_animation", ledgerExecutionId: "animation-failed-2", parameters: { scene: "river" }, ledgerState: { status: "failed" } }
    ]
  };
  const result = mergeStudioSemanticReplan(queue, { mode: "create", operations: [
    { studioId: "animation", operation: "create_animation", parameters: { scene: "forest", corrected: true }, replaces: "animation:create_animation", replacesExecutionId: "animation-failed-1" },
    { studioId: "books", operation: "write_book", parameters: { title: "Scene Book" }, dependsOn: ["animation:create_animation"] }
  ] });
  assert.equal(result.operations.length, 1);
  assert.equal(result.operations[0].studioId, "animation");
  assert.equal(result.rejected.length, 0);
});

test("ambiguous logical replacement is rejected when multiple failed stages share an operation", () => {
  const queue = {
    operations: [],
    ledgerOperations: [
      { studioId: "audio", operation: "mix_audio", ledgerExecutionId: "mix-1", parameters: { tracks: ["a"] }, ledgerState: { status: "failed" } },
      { studioId: "audio", operation: "mix_audio", ledgerExecutionId: "mix-2", parameters: { tracks: ["b"] }, ledgerState: { status: "failed" } }
    ]
  };
  const result = mergeStudioSemanticReplan(queue, { mode: "create", operations: [
    { studioId: "audio", operation: "mix_audio", parameters: { tracks: ["a", "fixed"] }, replaces: "audio:mix_audio" }
  ] });
  assert.equal(result.operations.length, 0);
  assert.ok(result.rejected.some(item => item.reason === "ambiguous_replacement_stage_requires_execution_id"));
});

test("a successful sibling cannot satisfy a logical dependency while another sibling stage failed", () => {
  const queue = {
    operations: [],
    ledgerOperations: [
      { studioId: "animation", operation: "create_animation", ledgerExecutionId: "anim-ok", parameters: { scene: "one" }, ledgerState: { status: "succeeded", handoff_ready: true } },
      { studioId: "animation", operation: "create_animation", ledgerExecutionId: "anim-failed", parameters: { scene: "two" }, ledgerState: { status: "failed" } }
    ]
  };
  const result = mergeStudioSemanticReplan(queue, { mode: "create", operations: [
    { studioId: "books", operation: "write_book", parameters: { title: "Recap" }, dependsOn: ["animation:create_animation"] }
  ] });
  assert.equal(result.operations.length, 0);
});

test("Core structured output preserves exact replacement execution IDs", () => {
  const core = readFileSync(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.match(core, /replacesExecutionId\?: string/);
  assert.match(core, /operation\.replacesExecutionId/);
  assert.match(core, /replacesExecutionId.*executionId/);
});


test("workspace supersession and failed-record cleanup are scoped to exact ledger execution IDs", () => {
  const workspace = readFileSync(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /const supersededExecutionIds = new Set\(mergedRecovery\.supersededExecutionIds \|\| \[\]\)/);
  assert.match(workspace, /operation\.ledgerExecutionId && supersededExecutionIds\.has\(operation\.ledgerExecutionId\)/);
  assert.match(workspace, /const exactIds = \[item\.ledgerExecutionId, item\.executionId\]\.filter\(Boolean\)/);
  assert.doesNotMatch(workspace, /supersededKeys\.has\(operation\.studioId \+ ":" \+ operation\.operation\)/);
});


test("bounded semantic recovery context never drops older failed stages from a long ledger", () => {
  const ledgerOperations = Array.from({ length: 64 }, (_, index) => ({
    studioId: "animation",
    operation: "create_animation",
    ledgerExecutionId: "animation-failed-" + index,
    parameters: { scene: "scene-" + index },
    ledgerState: { status: "failed", error_code: "provider_timeout" }
  }));
  const request = buildStudioSemanticReplanRequest({
    originalBrief: "Create and verify all 64 animation scenes.",
    ledgerOperations
  });
  assert.ok(request.message.length <= 18000);
  assert.match(request.message, /animation-failed-0/);
  assert.match(request.message, /animation-failed-63/);
  assert.match(request.message, /ALL FAILED OR SKIPPED STAGE EXECUTION IDS/);
});
