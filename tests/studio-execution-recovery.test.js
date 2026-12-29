import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildStudioRecoveryQueue, hasCompleteExplicitStudioOutputSet, hasRecoverableStudioRun, prioritizeRecoverableRunsForConversation, resolveRecoverableProjectRun, inferRequestedProjectRunTitle } from "../src/studios/StudioExecutionRecovery.js";
import { decideSafeStudioRetry } from "../src/studios/StudioExecutionSupervisor.js";

function ledgerRow(studioId, operation, status, extra = {}) {
  const executionId = "run-1-operation-" + studioId;
  return {
    project_id: "project-1",
    production_run_id: "run-1",
    execution_id: executionId,
    studio_id: studioId,
    operation,
    status,
    asset_ids: [],
    handoff_ready: false,
    details: {
      schemaVersion: 1,
      operationSnapshot: {
        studioId,
        operation,
        parameters: {},
        dependsOn: [],
        optionalDependsOn: []
      },
      runSnapshot: {
        baseExecution: {
          id: "run-1",
          studioId: "film",
          message: "Create a film with all studios.",
          plan: {
            operations: [
              { studioId: "books", operation: "write_book", parameters: {}, dependsOn: [] },
              { studioId: "music", operation: "create_beat", parameters: {}, dependsOn: [] },
              { studioId: "voice", operation: "generate_voice", parameters: {}, dependsOn: [] },
              { studioId: "film", operation: "render_video", parameters: {}, dependsOn: [] }
            ]
          },
          output: { deliverables: [] },
          productionManifest: { projectId: "project-1" }
        },
        productionManifest: { projectId: "project-1" },
        conversationId: "conversation-1",
        filmCommand: { id: "film-command-1", prompt: "Create the final film." }
      },
      ...(extra.details || {})
    },
    ...extra
  };
}

test("explicit Continue recognizes a run whose operations all failed or were skipped",()=>{
 assert.equal(hasRecoverableStudioRun([ledgerRow("audio","create_sound_effect","failed")]),true);
 assert.equal(hasRecoverableStudioRun([ledgerRow("animation","create_animation","skipped")]),true);
 assert.equal(hasRecoverableStudioRun([ledgerRow("film","render_video","succeeded")]),false);
 assert.equal(hasRecoverableStudioRun([ledgerRow("games","create_game","succeeded")]),true);
 const awaitingReview=ledgerRow("games","create_game","succeeded");
 awaitingReview.details.creatorReview={status:"awaiting_creator_review",artifactId:"asset-review-1"};
 assert.equal(hasRecoverableStudioRun([awaitingReview]),true);
 assert.equal(hasRecoverableStudioRun([]),false);
});


test("a succeeded saved game prototype recovers into test_game without rebuilding the game", () => {
  const row = ledgerRow("games", "create_game", "succeeded");
  row.handoff_ready = false;
  row.asset_ids = ["game-prototype"];
  row.details.runSnapshot.baseExecution.message = "Create Subway Escape as a fully playable horror game with mobile controls, combat and a brass key.";
  row.details.runSnapshot.baseExecution.plan.operations = [
    { studioId: "games", operation: "create_game", parameters: { title: "Subway Escape" }, dependsOn: [] }
  ];
  const prototype = {
    id: "game-prototype",
    studio_id: "games",
    asset_type: "document",
    file_name: "Subway-Escape-prototype.html",
    signedUrl: "https://files.example/subway-prototype.html",
    size_bytes: 12000,
    metadata: {
      productionRunId: "run-1",
      prototypeOnly: true,
      finishedGame: false,
      deliverableType: "playable-html5-2d-prototype",
      handoffReady: false,
      artifactValidation: { valid: true, handoffReady: false, deliverableType: "game" }
    }
  };
  const queue = buildStudioRecoveryQueue({
    rows: [row],
    assets: [prototype],
    projectId: "project-1",
    conversationId: "conversation-1"
  });
  assert.ok(queue);
  assert.equal(queue.id, "run-1");
  assert.equal(queue.operations.some(item => item.operation === "create_game"), false);
  assert.equal(queue.operations.some(item => item.operation === "test_game"), true);
  assert.equal(queue.operations.find(item => item.operation === "test_game").parameters.existingGameAssetId, "game-prototype");
  assert.equal(queue.savedAssets.some(item => item.id === "game-prototype"), true);
  const legacyRowWithoutAssetIds = { ...row, asset_ids: [] };
  const legacyQueue = buildStudioRecoveryQueue({
    rows: [legacyRowWithoutAssetIds],
    assets: [prototype],
    projectId: "project-1",
    conversationId: "conversation-1"
  });
  assert.equal(legacyQueue.operations.some(item => item.operation === "test_game"), true);
  assert.equal(legacyQueue.operations.find(item => item.operation === "test_game").parameters.existingGameAssetId, "game-prototype");

  const persistedTestRow = ledgerRow("games", "test_game", "planned");
  persistedTestRow.execution_id = "run-1-gameplay-verification";
  persistedTestRow.details.operationSnapshot.parameters = { existingGameAssetId: "wrong-stale-id" };
  const persistedQueue = buildStudioRecoveryQueue({
    rows: [row, persistedTestRow],
    assets: [prototype],
    projectId: "project-1",
    conversationId: "conversation-1"
  });
  const persistedTest = persistedQueue.operations.find(item => item.operation === "test_game");
  assert.ok(persistedTest);
  assert.equal(persistedQueue.operations.filter(item => item.operation === "test_game").length, 1);
  assert.equal(persistedTest.ledgerExecutionId, "run-1-gameplay-verification");
  assert.equal(persistedTest.parameters.existingGameAssetId, "game-prototype");
  assert.equal(persistedQueue.operations.some(item => item.operation === "test_game"), true);
});


test("a dispatched game build with its exact saved prototype reconciles into test_game without rebuilding", () => {
  const row = ledgerRow("games", "create_game", "dispatched");
  row.execution_id = "run-1-operation-games";
  row.asset_ids = ["game-prototype"];
  row.details.operationSnapshot.executionId = row.execution_id;
  row.details.runSnapshot.baseExecution.message = "Create Signal in the Fog as a playable 2D adventure for mobile and desktop.";
  row.details.runSnapshot.baseExecution.plan.operations = [
    { studioId: "games", operation: "create_game", parameters: { title: "Signal in the Fog" }, dependsOn: [] }
  ];
  const prototype = {
    id: "game-prototype",
    studio_id: "games",
    asset_type: "document",
    file_name: "Signal-in-the-Fog-prototype.html",
    signedUrl: "https://files.example/signal-prototype.html",
    metadata: {
      productionRunId: "run-1",
      studioExecutionId: row.execution_id,
      studioOperation: "create_game",
      prototypeOnly: true,
      finishedGame: false,
      deliverableType: "playable-html5-2d-prototype",
      artifactValidation: { valid: true, handoffReady: false, deliverableType: "game" }
    }
  };
  const queue = buildStudioRecoveryQueue({
    rows: [row], assets: [prototype], projectId: "project-1", conversationId: "conversation-1"
  });
  assert.ok(queue);
  assert.equal(queue.operations.some(item => item.operation === "create_game"), false);
  const testOperation = queue.operations.find(item => item.operation === "test_game");
  assert.ok(testOperation);
  assert.equal(testOperation.parameters.existingGameAssetId, "game-prototype");
  const recoveredBuild = queue.ledgerOperations.find(item => item.operation === "create_game");
  assert.equal(recoveredBuild.ledgerState.status, "succeeded");
  assert.equal(recoveredBuild.ledgerState.handoff_ready, false);
  assert.deepEqual(recoveredBuild.ledgerState.asset_ids, ["game-prototype"]);
  assert.equal(recoveredBuild.ledgerState.details.recovery.reason, "saved_prototype_reconciled_after_interruption");
  assert.equal(queue.completedOperations.some(item => item.completionType === "saved-prototype-reconciled-after-interruption"), true);
  assert.equal(queue.blockedOperations.length, 0);

  const mismatched = {
    ...prototype,
    metadata: { ...prototype.metadata, studioExecutionId: "another-execution" }
  };
  const unsafeQueue = buildStudioRecoveryQueue({
    rows: [row], assets: [mismatched], projectId: "project-1", conversationId: "conversation-1"
  });
  assert.ok(unsafeQueue);
  assert.equal(unsafeQueue.operations.some(item => item.operation === "test_game"), false);
  assert.equal(unsafeQueue.blockedOperations.some(item => item.reason === "dispatch_started_but_completion_was_not_verified"), true);
});

test("recovery preserves repeated canonical operations and chooses the best matching legacy alias result", () => {
  const first = ledgerRow("animation", "create_animation", "failed");
  first.execution_id = "run-1-animation-scene-1";
  first.details.operationSnapshot.parameters = { scene: "forest", shot: 1 };
  const second = ledgerRow("animation", "create_animation", "succeeded");
  second.execution_id = "run-1-animation-scene-2";
  second.details.operationSnapshot.parameters = { scene: "river", shot: 2 };
  const legacyAlias = ledgerRow("animation", "createAnimation", "succeeded");
  legacyAlias.execution_id = "run-1-animation-legacy-alias";
  legacyAlias.details.operationSnapshot.parameters = { scene: "forest", shot: 1 };
  const plan = [
    { studioId: "animation", operation: "create_animation", parameters: { scene: "forest", shot: 1 }, dependsOn: [] },
    { studioId: "animation", operation: "create_animation", parameters: { scene: "river", shot: 2 }, dependsOn: [] }
  ];
  for (const row of [first, second, legacyAlias]) {
    row.details.runSnapshot.baseExecution.plan.operations = plan;
  }
  const queue = buildStudioRecoveryQueue({
    rows: [first, second, legacyAlias],
    assets: [],
    projectId: "project-1",
    conversationId: "conversation-1"
  });
  assert.ok(queue);
  assert.deepEqual(
    queue.ledgerOperations.map(operation => operation.ledgerExecutionId).sort(),
    ["run-1-animation-legacy-alias", "run-1-animation-scene-2"]
  );
  assert.deepEqual(
    queue.ledgerOperations.map(operation => operation.parameters.scene).sort(),
    ["forest", "river"]
  );
  assert.equal(queue.ledgerOperations.find(operation => operation.ledgerExecutionId === "run-1-animation-legacy-alias").ledgerState.status, "succeeded");
  assert.equal(queue.ledgerOperations.find(operation => operation.ledgerExecutionId === "run-1-animation-scene-2").ledgerState.status, "succeeded");
});

test("recovery keeps separate failed same-operation stages and holds each by its own ledger ID", () => {
  const first = ledgerRow("animation", "create_animation", "failed");
  first.execution_id = "run-1-animation-failed-forest";
  first.details.operationSnapshot.parameters = { scene: "forest" };
  const second = ledgerRow("animation", "create_animation", "failed");
  second.execution_id = "run-1-animation-failed-river";
  second.details.operationSnapshot.parameters = { scene: "river" };
  const plan = [
    { studioId: "animation", operation: "create_animation", parameters: { scene: "forest" }, dependsOn: [] },
    { studioId: "animation", operation: "create_animation", parameters: { scene: "river" }, dependsOn: [] }
  ];
  for (const row of [first, second]) row.details.runSnapshot.baseExecution.plan.operations = plan;
  const queue = buildStudioRecoveryQueue({
    rows: [first, second],
    assets: [],
    projectId: "project-1",
    conversationId: "conversation-1"
  });
  assert.ok(queue);
  assert.deepEqual(
    queue.ledgerOperations.map(operation => operation.ledgerExecutionId).sort(),
    ["run-1-animation-failed-forest", "run-1-animation-failed-river"]
  );
  assert.deepEqual(
    queue.blockedOperations.map(operation => operation.ledgerExecutionId).sort(),
    ["run-1-animation-failed-forest", "run-1-animation-failed-river"]
  );
  assert.deepEqual(
    queue.failedOperations.map(operation => operation.ledgerExecutionId).sort(),
    ["run-1-animation-failed-forest", "run-1-animation-failed-river"]
  );
});

test("one workspace serializes queue advancement and atomically claims a stage before mounting it", async () => {
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /dispatchingStudioOperationRef\.current\) return/);
  assert.match(workspace, /\.in\("status", \["planned", "failed", "skipped"\]\)/);
  const claim = workspace.indexOf('.eq("execution_id", sourceOperation.ledgerExecutionId)');
  const mount = workspace.indexOf("setStudioExecution(mountedExecution)", claim);
  assert.ok(claim >= 0 && mount > claim, "the database claim must happen before the specialist workspace mounts");
  assert.match(workspace, /Another NYX session already owns this stage/);
});

test("compact ledger summaries resolve runs without downloading duplicated production snapshots", () => {
  const full = ledgerRow("film", "render_video", "planned", {
    created_at: "2026-12-16T12:00:00.000Z"
  });
  const summary = {
    project_id: full.project_id,
    production_run_id: full.production_run_id,
    execution_id: full.execution_id,
    studio_id: full.studio_id,
    operation: full.operation,
    status: full.status,
    created_at: full.created_at,
    run_plan_operations: full.details.runSnapshot.baseExecution.plan.operations,
    run_title: full.details.runSnapshot.filmCommand.title,
    run_prompt: full.details.runSnapshot.filmCommand.prompt
  };
  const result = resolveRecoverableProjectRun([[summary]], "Create the final film");
  assert.equal(result.status, "selected");
  assert.equal(result.candidate.productionRunId, "run-1");
});

test("cross-project resume selects the clearly newest matching titled run", () => {
  const older = ledgerRow("film", "render_video", "failed", {
    project_id: "older-project",
    production_run_id: "older-run",
    created_at: "2026-12-12T12:00:00.000Z"
  });
  older.details.runSnapshot.filmCommand = { title: "A Small Beginning", prompt: "Create A Small Beginning" };
  const newer = ledgerRow("film", "render_video", "planned", {
    project_id: "newer-project",
    production_run_id: "newer-run",
    created_at: "2026-12-15T14:00:00.000Z"
  });
  newer.details.runSnapshot.filmCommand = { title: "A Small Beginning.", prompt: "Create A Small Beginning." };
  const result = resolveRecoverableProjectRun([[older], [newer]], "A Small Beginning");
  assert.equal(result.status, "selected");
  assert.equal(result.candidate.projectId, "newer-project");
  assert.equal(result.candidate.productionRunId, "newer-run");
});

test("cross-project resume refuses to guess between near-simultaneous matching runs", () => {
  const first = ledgerRow("film", "render_video", "failed", {
    project_id: "project-a", production_run_id: "run-a", created_at: "2026-12-15T14:00:00.000Z"
  });
  const second = ledgerRow("film", "render_video", "planned", {
    project_id: "project-b", production_run_id: "run-b", created_at: "2026-12-15T14:00:30.000Z"
  });
  first.details.runSnapshot.filmCommand = { title: "Same Title", prompt: "Same Title" };
  second.details.runSnapshot.filmCommand = { title: "Same Title", prompt: "Same Title" };
  const result = resolveRecoverableProjectRun([[first], [second]], "Same Title");
  assert.equal(result.status, "ambiguous");
  assert.equal(result.candidate, null);
});

test("cross-project resume can select a unique recoverable run without a title", () => {
  const only = ledgerRow("audio", "create_sound_effect", "failed", {
    project_id: "audio-project", production_run_id: "audio-run", created_at: "2026-12-15T14:00:00.000Z"
  });
  const result = resolveRecoverableProjectRun([[only]], "");
  assert.equal(result.status, "selected");
  assert.equal(result.candidate.projectId, "audio-project");
});


test("untitled resume prioritizes unfinished runs from the current conversation", () => {
  const current = ledgerRow("games", "create_game", "failed", {
    project_id: "one-project", production_run_id: "subway-run",
    created_at: "2026-12-21T16:00:00.000Z"
  });
  current.details.runSnapshot.conversationId = "active-chat";
  const unrelated = ledgerRow("audio", "create_sound_effect", "planned", {
    project_id: "one-project", production_run_id: "old-audio-run",
    created_at: "2026-12-21T16:01:00.000Z"
  });
  unrelated.details.runSnapshot.conversationId = "older-chat";
  const candidates = prioritizeRecoverableRunsForConversation([[unrelated], [current]], "active-chat");
  assert.equal(candidates.length, 1);
  const result = resolveRecoverableProjectRun(candidates, "");
  assert.equal(result.status, "selected");
  assert.equal(result.candidate.productionRunId, "subway-run");
});

test("conversation preference falls back to all runs only when no current-chat run exists", () => {
  const other = ledgerRow("audio", "create_sound_effect", "planned", {
    production_run_id: "old-audio-run"
  });
  assert.deepEqual(
    prioritizeRecoverableRunsForConversation([[other]], "active-chat"),
    [[other]]
  );
});

test("same-chat duplicate runs resume the exact creator brief with the most verified progress", () => {
  const brief = "Create Subway Escape: Night Shift as a fully playable 2D horror game with a brass key, hostile guard, service baton and locked emergency exit.";
  const older = ledgerRow("games", "create_game", "planned", {
    production_run_id: "subway-run-old",
    created_at: "2026-12-21T16:00:00.000Z"
  });
  older.details.runSnapshot.conversationId = "active-chat";
  older.details.runSnapshot.baseExecution.message = brief;
  const newer = ledgerRow("games", "create_game", "succeeded", {
    production_run_id: "subway-run-progressed",
    status: "succeeded",
    handoff_ready: true,
    created_at: "2026-12-21T16:01:00.000Z"
  });
  newer.details.runSnapshot.conversationId = "active-chat";
  newer.details.runSnapshot.baseExecution.message = brief;
  const unrelated = ledgerRow("audio", "create_sound_effect", "planned", {
    production_run_id: "audio-run"
  });
  unrelated.details.runSnapshot.conversationId = "active-chat";
  unrelated.details.runSnapshot.baseExecution.message = "Create a separate subway ambience soundscape.";
  const candidates = prioritizeRecoverableRunsForConversation(
    [[older], [unrelated], [newer]], "active-chat", brief
  );
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0][0].production_run_id, "subway-run-progressed");
});

test("untitled resume refuses to guess when a project has multiple unfinished runs", () => {
  const first = ledgerRow("audio", "create_sound_effect", "failed", {
    project_id: "one-project", production_run_id: "run-a", created_at: "2026-12-15T14:00:00.000Z"
  });
  const second = ledgerRow("voice", "generate_voice", "planned", {
    project_id: "one-project", production_run_id: "run-b", created_at: "2026-12-15T13:00:00.000Z"
  });
  const result = resolveRecoverableProjectRun([[first], [second]], "");
  assert.equal(result.status, "ambiguous");
  assert.equal(result.candidate, null);
});
test("Books completion is recovered only when both the manuscript and EPUB are saved and handoff-ready", () => {
  const row = ledgerRow("books", "write_book", "dispatched", {
    handoff_ready: true,
    asset_ids: ["manuscript", "epub"]
  });
  const assets = [
    { id: "manuscript", studio_id: "books", metadata: { deliverableType: "editable-book-manuscript" } },
    { id: "epub", studio_id: "books", metadata: { deliverableType: "ebook-epub" } }
  ];
  assert.equal(hasCompleteExplicitStudioOutputSet(row, assets), true);
  assert.equal(hasCompleteExplicitStudioOutputSet({ ...row, handoff_ready: false }, assets), false);
});

test("Music completion is recovered for a saved beat or a full mix-and-stems arrangement", () => {
  const beatRow = ledgerRow("music", "create_beat", "dispatched", {
    handoff_ready: true,
    asset_ids: ["beat"]
  });
  assert.equal(hasCompleteExplicitStudioOutputSet(beatRow, [
    { id: "beat", studio_id: "music", metadata: { deliverableType: "generated-beat-wav" } }
  ]), true);
  const arrangementRow = { ...beatRow, asset_ids: ["mix", "stem"] };
  assert.equal(hasCompleteExplicitStudioOutputSet(arrangementRow, [
    { id: "mix", studio_id: "music", metadata: { deliverableType: "instrumental-arrangement-mix-wav" } },
    { id: "stem", studio_id: "music", metadata: { deliverableType: "instrumental-arrangement-stem" } }
  ]), true);
});

test("recovery rebuilds the queue, keeps completed work, holds unsafe retries, and restores Film direction", () => {
  const books = ledgerRow("books", "write_book", "failed", { error_code: "no_chapter" });
  const music = ledgerRow("music", "create_beat", "dispatched", {
    handoff_ready: true,
    asset_ids: ["beat"]
  });
  const voice = ledgerRow("voice", "generate_voice", "planned");
  const film = ledgerRow("film", "render_video", "planned");
  const assets = [
    { id: "beat", studio_id: "music", metadata: { productionRunId: "run-1", deliverableType: "generated-beat-wav", artifactValidation: { valid: true } } }
  ];
  const queue = buildStudioRecoveryQueue({ rows: [books, music, voice, film], assets, projectId: "project-1", conversationId: "conversation-1" });
  assert.equal(queue.id, "run-1");
  assert.equal(queue.snapshotLedgerExecutionId, "run-1-operation-books");
  assert.equal(queue.completedOperations.some(item => item.studioId === "music"), true);
  assert.equal(queue.failedOperations.some(item => item.studioId === "books"), true, "failed work without replay-safety proof stays blocked");
  assert.equal(queue.blockedOperations.some(item => item.studioId === "books"), true);
  assert.deepEqual(queue.operations.map(item => item.studioId), ["voice"]);
  assert.equal(queue.filmCommand.id, "film-command-1");
  assert.equal(queue.savedAssets[0].id, "beat");
  assert.equal(queue.baseExecution.message, "Create a film with all studios.");
});

test("failed stages are held and skipped stages are safely requeued", () => {
  const failed = ledgerRow("books", "write_book", "failed", { error_code: "provider_timeout" });
  const skipped = ledgerRow("voice", "generate_voice", "skipped", { error_message: "books_dependency_failed" });
  const queue = buildStudioRecoveryQueue({ rows: [failed, skipped], assets: [], projectId: "project-1", conversationId: "conversation-1" });
  assert.deepEqual(queue.operations.map(item => item.studioId), ["voice"]);
  assert.equal(queue.completedOperations.length, 0);
  assert.equal(queue.operations.every(item => item.ledgerState.status === "planned"), true);
  assert.equal(queue.failedOperations.some(item => item.studioId === "books"), true, "failed work without replay-safety proof remains blocked");
  assert.equal(queue.skippedOperations.some(item => item.studioId === "voice"), true);
});

test("legacy or incomplete ledger rows are not guessed into a recoverable run", () => {
  const row = ledgerRow("books", "write_book", "planned");
  row.details = { operationSnapshot: row.details.operationSnapshot };
  assert.equal(buildStudioRecoveryQueue({ rows: [row], assets: [], projectId: "project-1" }), null);
});

test("a run from another conversation in the same project is never recovered", () => {
  const row = ledgerRow("film", "render_video", "planned");
  assert.equal(buildStudioRecoveryQueue({
    rows: [row], assets: [], projectId: "project-1", conversationId: "different-conversation"
  }), null);
});

test("explicit project recovery preserves unsafe failed work for review",()=>{
 const row=ledgerRow("audio","create_sound_effect","failed");
 assert.equal(buildStudioRecoveryQueue({
  rows:[row],assets:[],projectId:"project-1",conversationId:"new-conversation"
 }),null);
 const recovered=buildStudioRecoveryQueue({
  rows:[row],assets:[],projectId:"project-1",conversationId:"new-conversation",allowConversationMismatch:true
 });
 assert.equal(recovered.id,"run-1");
 assert.deepEqual(recovered.operations.map(item=>item.operation),[]);
 assert.equal(recovered.blockedOperations.some(item=>item.studioId === "audio"),true);
 assert.equal(recovered.filmCommand.id,"film-command-1");
});
test("explicit project recovery still requires a versioned run snapshot",()=>{
 const row=ledgerRow("film","render_video","failed");
 row.details={schemaVersion:1,operationSnapshot:row.details.operationSnapshot};
 assert.equal(buildStudioRecoveryQueue({
  rows:[row],assets:[],projectId:"project-1",conversationId:"new-conversation",allowConversationMismatch:true
 }),null);
});
test("recovery requires an explicit active conversation identity", () => {
  const row = ledgerRow("film", "render_video", "planned");
  assert.equal(buildStudioRecoveryQueue({
    rows: [row], assets: [], projectId: "project-1"
  }), null);
});


test("recovery collapses legacy aliases and preserves a successful equivalent operation", () => {
  const failedAlias = ledgerRow("voice", "synthesizeSpeech", "failed", {
    execution_id: "run-1-operation-voice-alias"
  });
  const completedCanonical = ledgerRow("voice", "generate_voice", "succeeded", {
    execution_id: "run-1-operation-voice-canonical"
  });
  const queue = buildStudioRecoveryQueue({
    rows: [failedAlias, completedCanonical],
    assets: [],
    projectId: "project-1",
    conversationId: "conversation-1"
  });
  assert.equal(queue.ledgerOperations.filter(item =>
    item.studioId === "voice" && item.operation === "generate_voice"
  ).length, 1);
  assert.equal(queue.completedOperations.some(item =>
    item.studioId === "voice" && item.operation === "generate_voice"
  ), true);
  assert.equal(queue.operations.some(item =>
    item.studioId === "voice" && item.operation === "generate_voice"
  ), false);
});


test("interrupted dispatched studio work is held for reconciliation instead of replayed", () => {
  const interrupted = ledgerRow("books", "write_book", "dispatched");
  const pending = ledgerRow("voice", "generate_voice", "planned");
  pending.details.operationSnapshot.dependsOn = ["books"];
  const queue = buildStudioRecoveryQueue({
    rows: [interrupted, pending],
    assets: [],
    projectId: "project-1",
    conversationId: "conversation-1"
  });
  assert.equal(queue.operations.some(item => item.studioId === "books"), false);
  assert.equal(queue.blockedOperations.some(item => item.studioId === "books"), true);
  assert.equal(queue.failedOperations.some(item => item.studioId === "books" && item.reason === "interrupted_output_unverified"), true);
  assert.equal(queue.operations.some(item => item.studioId === "voice"), true);
  assert.equal(queue.filmCommand.id, "film-command-1");
  assert.equal(hasRecoverableStudioRun([ledgerRow("books", "write_book", "failed", { error_code: "interrupted_output_unverified" })]), true);
});

test("an interrupted Film export is not silently launched again", () => {
  const film = ledgerRow("film", "render_video", "dispatched");
  const queue = buildStudioRecoveryQueue({
    rows: [film],
    assets: [],
    projectId: "project-1",
    conversationId: "conversation-1"
  });
  assert.equal(queue.filmCommand, null);
  assert.equal(queue.blockedOperations.some(item => item.studioId === "film"), true);
});

test("a completed Film export is not repeated during recovery", () => {
  const film = ledgerRow("film", "render_video", "succeeded");
  const queue = buildStudioRecoveryQueue({
    rows: [film],
    assets: [],
    projectId: "project-1",
    conversationId: "conversation-1"
  });
  assert.equal(queue.filmCommand, null);
});

test("only explicitly safe pre-side-effect transient failures receive one automatic retry", () => {
  assert.deepEqual(decideSafeStudioRetry({
    retryable: true,
    sideEffectsStarted: false,
    errorCode: "network_before_execution",
    attemptCount: 0
  }), {
    retry: true,
    reason: "verified_transient_failure_before_side_effect",
    attemptCount: 1
  });
  assert.equal(decideSafeStudioRetry({
    retryable: true,
    sideEffectsStarted: true,
    errorCode: "network_before_execution",
    attemptCount: 0
  }).retry, false);
  assert.equal(decideSafeStudioRetry({
    retryable: true,
    sideEffectsStarted: false,
    errorCode: "unknown",
    attemptCount: 0
  }).retry, false);
  assert.equal(decideSafeStudioRetry({
    retryable: true,
    sideEffectsStarted: false,
    errorCode: "network_before_execution",
    attemptCount: 1
  }).retry, false);
});

test("only an executor that explicitly proves no side effects may authorize interrupted replay", () => {
  assert.equal(decideSafeStudioRetry({
    retryable: true, sideEffectsStarted: false,
    errorCode: "provider_unavailable_before_execution", attemptCount: 0
  }).retry, true);
  assert.equal(decideSafeStudioRetry({
    retryable: true, sideEffectsStarted: true,
    errorCode: "provider_unavailable_before_execution", attemptCount: 0
  }).retry, false);
});


test("failed operations with an already-saved output are held for reconciliation instead of duplicated", () => {
  const failed = ledgerRow("books", "write_book", "failed");
  const assets = [{
    id: "partial-book",
    project_id: "project-1",
    studio_id: "books",
    metadata: {
      productionRunId: "run-1",
      studioOperation: "write_book",
      artifactValidation: { valid: true },
      deliverableType: "editable-book-manuscript"
    }
  }];
  const queue = buildStudioRecoveryQueue({
    rows: [failed],
    assets,
    projectId: "project-1",
    conversationId: "conversation-1"
  });
  assert.equal(queue.operations.some(item => item.studioId === "books"), false);
  assert.equal(queue.blockedOperations.some(item => item.reason === "saved_output_requires_reconciliation"), true);
  assert.equal(queue.failedOperations.some(item => item.studioId === "books"), true);
});

test("failed Film work with a saved file is not rendered a second time", () => {
  const film = ledgerRow("film", "render_video", "failed");
  const assets = [{
    id: "partial-film",
    project_id: "project-1",
    studio_id: "film",
    metadata: {
      productionRunId: "run-1",
      studioOperation: "render_video",
      artifactValidation: { valid: true },
      deliverableType: "video/webm"
    }
  }];
  const queue = buildStudioRecoveryQueue({
    rows: [film],
    assets,
    projectId: "project-1",
    conversationId: "conversation-1"
  });
  assert.equal(queue.filmCommand, null);
  assert.equal(queue.blockedOperations.some(item => item.studioId === "film"), true);
});


test("failed work is replayed only when the ledger contains executor proof that no side effects began", () => {
  const failed = ledgerRow("audio", "create_sound_effect", "failed");
  failed.details.supervisor = { safeToReplay: true };
  const queue = buildStudioRecoveryQueue({
    rows: [failed],
    assets: [],
    projectId: "project-1",
    conversationId: "conversation-1"
  });
  assert.deepEqual(queue.operations.map(item => item.operation), ["create_sound_effect"]);
  assert.equal(queue.blockedOperations.length, 0);
});


test("studio failure evidence is normalized without guessing that unknown work is safe to replay", async () => {
  const { normalizeStudioFailureEvidence } = await import("../src/studios/StudioExecutionSupervisor.js");
  const unknown = normalizeStudioFailureEvidence({
    studioId: "film",
    operation: "render_video",
    error: "Renderer stopped unexpectedly"
  });
  assert.equal(unknown.sideEffectsStarted, null);
  assert.equal(unknown.retryable, false);
  assert.equal(unknown.safeToReplay, false);
  assert.equal(unknown.errorCode, "unspecified_studio_failure");

  const provenPreflightFailure = normalizeStudioFailureEvidence({
    studioId: "audio",
    operation: "create_sound_effect",
    retryable: true,
    sideEffectsStarted: false,
    errorCode: "provider_unavailable_before_execution",
    phase: "preflight",
    provider: "test-provider"
  });
  assert.equal(provenPreflightFailure.safeToReplay, true);
  assert.equal(provenPreflightFailure.provider, "test-provider");
});

test("the universal workspace persists structured failure evidence for supervisor recovery", async () => {
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /normalizeStudioFailureEvidence\(/);
  assert.match(workspace, /failureEvidence/);
  assert.match(workspace, /safeToReplay: failureEvidence\.safeToReplay/);
  assert.match(workspace, /error_code: failureEvidence\.errorCode/);
});


test("production recovery restores a pending first-sample creator review",()=>{
 const row=ledgerRow("books","write_book","succeeded");
 row.asset_ids=["asset-1"];
 row.handoff_ready=true;
 row.details.creatorReview={status:"awaiting_creator_review",artifactId:"asset-1",revision:1};
 const asset={id:"asset-1",studio_id:"books",file_name:"sample.md",mime_type:"text/markdown",signedUrl:"https://files.example/sample.md",metadata:{productionRunId:"run-1",handoffReady:true,artifactValidation:{valid:true}}};
 const queue=buildStudioRecoveryQueue({rows:[row],assets:[asset],projectId:"project-1",conversationId:"conversation-1"});
 assert.equal(queue.awaitingCreatorReview,true);
 assert.equal(queue.reviewCheckpoint.artifactId,"asset-1");
 assert.equal(queue.reviewCheckpointOperationId,row.execution_id);
 assert.equal(queue.reviewCheckpointRevisionCount,1);
});

test("production recovery prioritizes a requested sample revision over the earlier successful operation",()=>{
 const original=ledgerRow("books","write_book","succeeded");
 original.execution_id="run-1-operation-books";
 const revision=ledgerRow("books","write_book","planned");
 revision.execution_id="run-1-sample-revision-1";
 revision.details.operationSnapshot.parameters.sampleRevision=1;
 revision.details.creatorReview={status:"revision_requested",revision:1,feedback:"Make the opening warmer."};
 const queue=buildStudioRecoveryQueue({rows:[original,revision],assets:[],projectId:"project-1",conversationId:"conversation-1"});
 assert.equal(queue.operations.length,1);
 assert.equal(queue.operations[0].ledgerExecutionId,revision.execution_id);
 assert.equal(queue.operations[0].parameters.sampleRevision,1);
});


test("recovery fetches the versioned run snapshot with the operation rows in one request", async () => {
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /operation_snapshot:details->operationSnapshot,supervisor:details->supervisor,run_snapshot:details->runSnapshot/);
  assert.doesNotMatch(workspace, /snapshotReadError/);
  assert.match(workspace, /row\.execution_id === snapshotSummaryRow\.execution_id && row\.run_snapshot/);
});


test("recovered production queue restores the original creator brief from the durable run snapshot", () => {
  const originalBrief = "Create Subway Escape: Night Shift as a fully playable 2D horror game. Build Level 1 with an abandoned underground subway station, mobile controls, combat, a guard, a brass key and save/resume.";
  const row = ledgerRow("games", "create_level", "failed");
  row.details.runSnapshot.baseExecution.message = originalBrief;
  row.details.runSnapshot.productionManifest = { projectId: "project-1", brief: originalBrief };
  const queue = buildStudioRecoveryQueue({
    rows: [row], assets: [], projectId: "project-1", conversationId: "conversation-1"
  });
  assert.equal(queue.originalBrief, originalBrief);
  assert.equal(queue.brief, originalBrief);
});


test("interrupted Game Studio saves retain prototype evidence for safe recovery", () => {
  const row = ledgerRow("games", "create_level", "dispatched");
  row.asset_ids = ["game-prototype"];
  row.handoff_ready = true;
  const asset = {
    id: "game-prototype",
    studio_id: "games",
    signedUrl: "https://files.example/game.html",
    metadata: {
      productionRunId: "run-1",
      studioOperation: "create_level",
      deliverableType: "playable-html5-game",
      prototypeOnly: true,
      finishedGame: false,
      handoffReady: true,
      artifactValidation: { valid: true }
    }
  };
  const queue = buildStudioRecoveryQueue({
    rows: [row], assets: [asset], projectId: "project-1", conversationId: "conversation-1"
  });
  assert.equal(queue.completedOperations.some(item => item.studioId === "games"), false);
  assert.equal(queue.blockedOperations.some(item =>
    item.studioId === "games" && item.assetIds.includes("game-prototype")
  ), true);
});

test("only a fully verified finished game can reconcile a failed or interrupted callback", () => {
  const row = ledgerRow("games", "create_game", "failed");
  row.asset_ids = ["finished-game"];
  row.handoff_ready = true;
  row.details.runSnapshot.baseExecution.message = "Create Subway Escape: Night Shift as a fully playable 2D horror game. Build Level 1 with an abandoned underground subway station, dark tunnels, flickering lights, a brass key, a hostile guard ordered to defend the emergency exit, a service baton, and a locked emergency exit. Make the guard aggressive and challenging. Include mobile controls, health, combat, objective tracking, and save/resume.";
  const gameplayVerification = {
    passed: true,
    desktopBrowser: true,
    androidBrowser: true,
    mobileControls: true,
    health: true,
    combat: true,
    objectiveTracking: true,
    saveResume: true,
    guardAI: true,
    aggressiveGuard: true,
    brassKey: true,
    serviceBaton: true,
    lockedExit: true,
    exitUnlock: true,
    abandonedStation: true,
    darkTunnels: true,
    flickeringLights: true,
    horrorThreatDirector: true,
    horrorCombatCooldowns: true,
    horrorKeyGatedExit: true
  };
  const completeAsset = {
    id: "finished-game",
    studio_id: "games",
    signedUrl: "https://files.example/finished-game.html",
    metadata: {
      productionRunId: "run-1",
      deliverableType: "playable-html5-game",
      finishedGame: true,
      prototypeOnly: false,
      qualityStatus: "verified",
      handoffReady: true,
      artifactValidation: { valid: true },
      gameplayVerification
    }
  };
  assert.equal(hasCompleteExplicitStudioOutputSet(row, [completeAsset]), true);
  assert.equal(hasCompleteExplicitStudioOutputSet(row, [{
    ...completeAsset,
    metadata: { ...completeAsset.metadata, prototypeOnly: true }
  }]), false);
  assert.equal(hasCompleteExplicitStudioOutputSet(row, [{
    ...completeAsset,
    metadata: { ...completeAsset.metadata, gameplayVerification: { ...gameplayVerification, flickeringLights: false } }
  }]), false);
});


test("an explicit production-run ID is extracted for exact recovery", async () => {
  const { inferRequestedProductionRunId } = await import("../src/studios/StudioExecutionRecovery.js");
  assert.equal(inferRequestedProductionRunId("Resume Subway Escape in production run mxxftvif-zgvddq and do not duplicate it."), "mxxftvif-zgvddq");
  assert.equal(inferRequestedProductionRunId("Continue the earlier Subway Escape recovery."), "");
});

test("named natural-language recovery resolves the saved production title without quoted-title syntax", () => {
  const request = "Proceed with the earlier Subway Escape recovery. Continue the existing production run, upgrade the saved prototype, and complete the original game requirements. Do not create a duplicate production run.";
  assert.equal(inferRequestedProjectRunTitle(request), "Subway Escape");
  assert.equal(inferRequestedProjectRunTitle('Resume the existing "Subway Escape: Night Shift" production run'), "Subway Escape: Night Shift");
  assert.equal(inferRequestedProjectRunTitle("Continue working on the game"), "");
});

test("named recovery searches saved projects despite a stale active project and refuses replacement creation", async () => {
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.ok(workspace.includes("inferRequestedProductionRunId(finalCreatorMessage)"));
  assert.ok(workspace.includes('.eq("production_run_id", requestedRunId)'));
  assert.ok(workspace.includes("if (!projectForRequest || (namedRecovery && !requestedRunId))"));
  assert.ok(workspace.includes("requestedRunId\n          // The creator supplied the exact saved run ID above."));
  assert.ok(workspace.includes("allowConversationMismatch: Boolean(requestedRunId)"));
  assert.match(workspace, /const requestedProjectRunTitle = inferRequestedProjectRunTitle\(finalCreatorMessage\)/);
  assert.match(workspace, /No new project or production run was created/);
});


test("the Subway Escape recovery name selects the original saved Game Studio run", () => {
  const row = ledgerRow("games", "create_level", "failed", {
    project_id: "subway-project",
    production_run_id: "mxxftvif-zgvddq",
    created_at: "2026-12-22T12:00:00.000Z"
  });
  row.details.runSnapshot.baseExecution.message = "Create Subway Escape: Night Shift as a fully playable 2D horror game with mobile controls, combat, a brass key, a hostile guard and save/resume.";
  row.details.runSnapshot.filmCommand = { title: "Subway Escape: Night Shift", prompt: row.details.runSnapshot.baseExecution.message };
  const title = inferRequestedProjectRunTitle("Proceed with the earlier Subway Escape recovery. Continue the existing production run, upgrade the saved prototype, and complete the original game requirements. Do not create a duplicate production run.");
  const result = resolveRecoverableProjectRun([[row]], title);
  assert.equal(result.status, "selected");
  assert.equal(result.candidate.projectId, "subway-project");
  assert.equal(result.candidate.productionRunId, "mxxftvif-zgvddq");
});


test("first-time specialist chat creates its owning project before ledger registration and worker dispatch", async () => {
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  const projectCreation = workspace.indexOf("if (plannedOperations.length > 0 && !projectForRequest)");
  const ledgerRegistration = workspace.indexOf("const registered = await persistStudioLedger(ledgerQueue, firstRunnableOperation", projectCreation);
  const dispatch = workspace.indexOf("dispatchNextStudioOperation();", ledgerRegistration);
  assert.ok(projectCreation > 0, "A first-time specialist request must create a project when none is selected.");
  assert.ok(ledgerRegistration > projectCreation, "The project must exist before the first execution-ledger write.");
  assert.ok(dispatch > ledgerRegistration, "The worker must dispatch only after the first stage is registered.");
  assert.match(workspace.slice(projectCreation, ledgerRegistration), /updateStudioConversationProject/);
  assert.match(workspace, /if \(!queue\?\.projectId \|\| !queue\?\.id \|\| !operation\?\.ledgerExecutionId\) return false/);
});

test("Game Creation requires connected runtime adapters and CORE parity before candidate QA, then refuses unverified finalization", async () => {
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  const gameWorkspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(gameWorkspace, /GAME_ENGINE_CONTRACT_VERSION/);
  assert.match(gameWorkspace, /Number\(p\.gameEngineContractVersion\)!==GAME_ENGINE_CONTRACT_VERSION/);
  assert.match(gameWorkspace, /assessGameBuildPreflight\(projectSpec\)/);
  assert.match(gameWorkspace, /phase:"engine_adapter_preflight"/);
  assert.match(gameWorkspace, /templateFallbackAllowed!==false/);
  assert.doesNotMatch(gameWorkspace, /if\(!finalBuildAssessment\.professionalReady\|\|finalBuildAssessment\.templateFallbackAllowed!==false\)/);
  assert.match(gameWorkspace, /browserQaEvidence\?\.passed!==true/);
  assert.match(gameWorkspace, /completedFromStartToFinish:true/);
  assert.match(workspace, /method: "creator-attested-manual-playthrough"/);
  assert.match(workspace, /const browserQaPassed = Boolean/);
  assert.match(workspace, /prototypeOnly: !browserQaPassed/);
  assert.match(workspace, /finishedGame: browserQaPassed/);
  assert.match(workspace, /status: browserQaPassed \? "passed" : "pending"/);
  assert.match(workspace, /game_browser_qa_pending/);
  assert.match(workspace, /manualPlaytestEvidence: result\.manualPlaytestEvidence/);
});
