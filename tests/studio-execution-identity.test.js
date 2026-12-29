import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { isStudioExecutionOwner, isStudioExecutionCallbackCurrent, shouldKeepActiveStudioOperation } from "../src/studios/StudioExecutionIdentity.js";

test("a delayed asset from an older run cannot be assigned to the currently active run", () => {
  const active = { executionId: "run-new-operation-1", studioId: "research" };
  assert.equal(isStudioExecutionOwner(active, "run-old-operation-4", "run-old-operation-4"), false);
});

test("a saved asset with a different execution identity is never claimed by the active studio", () => {
  const active = { executionId: "run-new-operation-1", studioId: "music" };
  assert.equal(isStudioExecutionOwner(active, "run-new-operation-1", "run-old-operation-4"), false);
});

test("an asset with matching execution identity can be attributed to its owner", () => {
  const active = { executionId: "run-new-operation-1", studioId: "books" };
  assert.equal(isStudioExecutionOwner(active, "run-new-operation-1", "run-new-operation-1"), true);
});

test("late completion callbacks from an earlier operation are ignored", () => {
  const active = { executionId: "run-new-operation-1", studioId: "books", operation: "write_book" };
  assert.equal(isStudioExecutionCallbackCurrent(active, {
    executionId: "run-old-operation-1", studioId: "books", operation: "write_book"
  }), false);
});

test("completion callbacks without an execution id cannot complete an active run", () => {
  const active = { executionId: "run-new-operation-1", studioId: "books", operation: "write_book" };
  assert.equal(isStudioExecutionCallbackCurrent(active, { studioId: "books", operation: "write_book" }), false);
});

test("an asset without a source or saved execution identity cannot be claimed by the active run", () => {
  const active = { executionId: "run-new-operation-1", studioId: "music" };
  assert.equal(isStudioExecutionOwner(active, null, null), false);
});

test("the studio workspace binds callbacks to their mounting execution and preserves explicit asset identity", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  const books = await readFile(new URL("../src/studios/BookProductionWorkspace.jsx", import.meta.url), "utf8");
  const music = await readFile(new URL("../src/studios/BeatMakerWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /onProjectSaved=\{handleStudioProjectAssetSaved\}/);
  assert.match(books, /confirmStudioAssetHandoff\(onProjectSaved, manuscriptAsset, execution\.id\)/);
  assert.match(music, /confirmStudioAssetHandoff\(onProjectSaved,savedAsset,execution\.id\)/);
  assert.match(music, /verifyProjectAudioAsset\(savedAsset\)/);
  assert.match(workspace, /onOperationCompleted=\{result => handleStudioOperationCompleted\(\{ \.\.\.result, executionId: studioExecution\?\.id \|\| null \}\)\}/);
  assert.match(workspace, /onOperationFailed=\{result => handleStudioOperationFailed\(\{ \.\.\.result, executionId: studioExecution\?\.id \|\| null \}\)\}/);
  assert.match(workspace, /studioExecutionId: existingMetadata\.studioExecutionId \|\| active\?\.executionId/);
  assert.match(workspace, /if \(savedExecutionId && savedExecutionId !== activeOperation\.executionId\) return/);
  assert.match(workspace, /requiresExplicitCompletion: \["music", "books", "voice", "audiobooks", "research", "games"\]\.includes\(operation\.studioId\)/);
});


test("studio ledger persists versioned operation and run snapshots for browser recovery", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /schemaVersion: 1/);
  assert.match(workspace, /operationSnapshot:/);
  assert.match(workspace, /ledgerDetails\.runSnapshot =/);
  assert.match(workspace, /snapshotLedgerExecutionId/);
  assert.match(workspace, /Store it once per run/);
  assert.match(workspace, /run_plan_operations:details->runSnapshot->baseExecution->plan->operations/);
  assert.match(workspace, /operation_snapshot:details->operationSnapshot/);
  assert.match(workspace, /run_snapshot:details->runSnapshot/);
  assert.match(workspace, /buildStudioRecoveryQueue/);
  assert.match(workspace, /resumed_after_interruption/);
  assert.match(workspace, /Saved production runs are never dispatched just because a project opens/);
});

test("mobile foreground and reconnect events retry interrupted-run recovery", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /window\.addEventListener\("pageshow", resumeInterruptedRun\)/);
  assert.match(workspace, /window\.addEventListener\("online", resumeInterruptedRun\)/);
  assert.match(workspace, /document\.addEventListener\("visibilitychange", resumeInterruptedRun\)/);
  assert.match(workspace, /const staleAfterMs = active\?\.studioId === "games" \? 1800000 : active\?\.studioId === "film" \? 240000 : active\?\.studioId === "audiobooks" \? 900000 : active\?\.studioId === "books" \? 240000/);
  assert.match(workspace, /Date\.now\(\) - startedAt >= staleAfterMs/);
  assert.doesNotMatch(workspace, /studioRecoveryPulse/);
});

test("the completed Film command is persisted after its final parameters are assembled", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  const assignment = workspace.indexOf("studioExecutionQueueRef.current.filmCommand = nextFilmEditCommand");
  const snapshot = workspace.indexOf("persistStudioLedger(activeQueue, snapshotOperation", assignment);
  assert.ok(assignment >= 0 && snapshot > assignment);
});

test("specialist queue dispatch begins only after the Film command is attached", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  const assignment = workspace.indexOf("studioExecutionQueueRef.current.filmCommand = nextFilmEditCommand");
  const dispatch = workspace.indexOf("if (studioExecutionQueueRef.current && !activeStudioOperationRef.current && !directMediaSearch)", assignment);
  assert.ok(assignment >= 0 && dispatch > assignment);
  assert.match(workspace, /conversationId: queue\.conversationId \|\| null/);
});

test("Books and Audiobook receive timeouts sized for long-form production", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /operation\.studioId === "audiobooks" \? 900000/);
  assert.match(workspace, /operation\.studioId === "books" \? 240000/);
  assert.match(workspace, /operation\.studioId === "voice" \? 140000/);
});


test("chat shows and preserves a pending user message before network persistence completes", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /const optimisticMessage = \{/);
  assert.match(workspace, /setMessages\(previous => \[\.\.\.previous, optimisticMessage\]\)/);
  assert.match(workspace, /nyx-studio-pending-message-v1-/);
  assert.match(workspace, /deliveryStatus: "failed"/);
  assert.match(workspace, /Not saved — your message is kept on this device/);
  assert.match(workspace, /handleSubmit\(null, item\.content\)/);
  assert.match(workspace, /!\["sending", "failed"\]\.includes\(item\.metadata\?\.deliveryStatus\)/);
  assert.match(workspace, /pendingConversationId: threadId/);
  assert.match(workspace, /recoveredHistory = await listStudioMessages\(pendingMessage\.pendingConversationId\)/);
  assert.match(workspace, /localStorage\.removeItem\(pendingMessageKey\)/);
});

test("NYX CORE reports provider failures without fabricating production", async () => {
 const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
 assert.match(core, /independent provider/);
 assert.doesNotMatch(core, /if \(error\.status === 413\) return false/);
 assert.doesNotMatch(core, /if \(error\.status === 429/);
 assert.match(core, /NYX's AI planner responded, but its execution plan was invalid/);
 assert.match(core, /No studio work was started/);
 assert.doesNotMatch(core, /nyx-deterministic-work-order-v1/);
});

test("all-twelve plans are never fabricated by a deterministic Film fallback", async () => {
 const { readFile } = await import("node:fs/promises");
 const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
 const start = core.indexOf("function completeExplicitAllStudioExecutionPlan");
 const end = core.indexOf("async function generateNYXStructuredResponse", start);
 const helper = core.slice(start, end);
 assert.match(helper, /return parsed/);
 assert.doesNotMatch(helper, /create_timeline|create_animation|create_beat|Lead Character/);
 assert.doesNotMatch(core, /function buildDeterministicAllStudioFallback/);
});

test("studio production workspaces stay bound to the project that owns their execution run", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /const baseExecution = \{[\s\S]*?projectId: projectForRequest/);
  assert.match(workspace, /projectId=\{studioExecution\?\.projectId \|\| projectId\}/);
 assert.match(workspace,/.in\("project_id", projectIds\)/);
  assert.match(workspace, /was not handed to the wrong project/);
});


test("Universal conversational intent gates recovery through the single NYX CORE request", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(workspace, /action:\s*["']classify_conversation_intent["']/);
  assert.match(workspace, /resolveDeterministicConversationContinuation\(/);
  assert.match(workspace, /conversationIntent:\s*conversationalIntent/);
  assert.match(workspace, /conversationalIntent\?\.intent === "continue"/);
  assert.match(workspace, /if \(explicitResumeRequest\)/);
  assert.doesNotMatch(workspace, /shortContinuationAcknowledgement|affirmativeContinuation|explicitFilmApproval/);
});


// Regression coverage for semantic production follow-up classification.
test("explicit Subway Escape prototype recovery bypasses ambiguous LLM follow-up classification without creating a new run", async () => {
  const { readFile } = await import("node:fs/promises");
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.match(core, /explicitExistingGameRecovery/);
  assert.match(core, /hasSubwayEscapeContext/);
  assert.match(core, /existing production run/);
  assert.match(core, /saved prototype/);
  assert.match(core, /continue the same run/);
  assert.match(core, /normal recovery planner must still locate and validate the/);
});

test("Every studio follow-up classification distinguishes a new brief from continuing the existing production", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.doesNotMatch(workspace, /action:\s*["']classify_conversation_intent["']/);
  assert.match(workspace, /history:\s*projectHistoryMessages/);
  assert.match(workspace, /conversationIntent:\s*conversationalIntent/);
  assert.match(workspace, /hasUnfinishedRun:/);
  assert.match(workspace, /conversationalIntent\?\.intent === "continue"/);
  assert.match(core, /continue means the creator wants NYX to continue the existing unfinished\/saved production/);
  assert.match(core, /new_request means a distinct task/);
  assert.match(core, /When uncertain, return unclear with confidence below 0\.8/);
  assert.doesNotMatch(workspace, /shortContinuationAcknowledgement|affirmativeContinuation|explicitFilmApproval/);
});


test("natural-language follow-up understanding is shared by every studio and the universal workspace", async () => {
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.doesNotMatch(workspace, /action:\s*["']classify_conversation_intent["']/);
  assert.match(workspace, /resolveDeterministicConversationContinuation\(/);
  assert.match(workspace, /runStudioRequest\(/);
  assert.match(workspace, /history:\s*projectHistoryMessages/);
  assert.match(workspace, /conversationIntent:\s*conversationalIntent/);
  assert.match(workspace, /hasUnfinishedRun:/);
  assert.match(workspace, /const explicitResumeRequest =\s*conversationalIntent\?\.intent === "continue"/);
  assert.match(workspace, /const originalCreatorBrief = messages\.find/);
  assert.match(core, /STUDIOS\.find\(studio => studio\.id === requestedStudioId\)/);
  assert.match(core, /ongoing \$\{studioName\} conversation/);
  assert.match(core, /hasPendingPaidApproval/);
  assert.match(core, /hasUnfinishedRun:/);
  assert.doesNotMatch(core, /Conversation intent classification is scoped to Film & Video/);
});


test("animation, marketing, comedy and games report completion only after saved output", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
 const animation = await readFile(new URL("../src/studios/AnimationProductionWorkspace.jsx", import.meta.url), "utf8");
 const marketing = await readFile(new URL("../src/studios/MarketingProductionWorkspace.jsx", import.meta.url), "utf8");
 const comedy = await readFile(new URL("../src/studios/ComedyProductionWorkspace.jsx", import.meta.url), "utf8");
 const games = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 for (const component of ["AnimationProductionWorkspace", "MarketingProductionWorkspace", "ComedyProductionWorkspace"]) {
   const start = workspace.indexOf("<" + component);
   const end = workspace.indexOf("</React.Suspense>}", start);
   assert.ok(start >= 0 && end > start, component + " must be mounted for production runs");
   assert.match(workspace.slice(start, end), /onOperationCompleted=/, component + " must report completion");
 }
 assert.match(animation, /onOperationCompleted\?\.\(\{studioId:"animation"/);
 assert.match(marketing, /onOperationCompleted\?\.\(\{studioId:"marketing"/);
 assert.match(comedy, /onOperationCompleted\?\.\(\{studioId:"comedy"/);
 assert.match(games, /onOperationCompleted\?\.\(\{studioId:"games"/);
 assert.match(animation, /await confirmStudioAssetHandoff[\s\S]{0,220}onOperationCompleted/);
 assert.match(marketing, /await confirmStudioAssetHandoff[\s\S]{0,220}onOperationCompleted/);
 assert.match(comedy, /await confirmStudioAssetHandoff[\s\S]{0,220}onOperationCompleted/);
});


test("every specialist completion callback carries the active execution identity", async () => {
 const { readFile } = await import("node:fs/promises");
 const files = [
  ["BookProductionWorkspace.jsx", "books"],
  ["AudiobookProductionWorkspace.jsx", "audiobooks"],
  ["BeatMakerWorkspace.jsx", "music"],
  ["VoiceProductionWorkspace.jsx", "voice"],
  ["AudioProductionWorkspace.jsx", "audio"],
  ["AnimationProductionWorkspace.jsx", "animation"],
  ["MarketingProductionWorkspace.jsx", "marketing"],
  ["ComedyProductionWorkspace.jsx", "comedy"],
  ["GameProductionWorkspace.jsx", "games"],
  ["ResearchProductionWorkspace.jsx", "research"],
  ["StudioDocumentWorkspace.jsx", "documents"]
 ];
 for (const [file] of files) {
  const source = await readFile(new URL("../src/studios/" + file, import.meta.url), "utf8");
  const calls = [...source.matchAll(/onOperationCompleted\?\.\(\{([^}]*)\}\)/g)];
  assert.ok(calls.length, file + " must report completed work");
  for (const call of calls) {
   assert.match(call[1], /executionId\s*:/, file + " completion callback must identify its exact run");
  }
 }
});


test("NYX execution supervisor retries only explicit pre-side-effect transient failures", async () => {
 const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
 const supervisor = await readFile(new URL("../src/studios/StudioExecutionSupervisor.js", import.meta.url), "utf8");
 assert.match(workspace, /decideSafeStudioRetry\(/);
 assert.match(workspace, /queue\.operations\.splice\(queue\.nextIndex, 0, retryOperation\)/);
 assert.match(workspace, /-retry-/);
 assert.match(supervisor, /MAX_SAFE_AUTOMATIC_RETRIES = 1/);
 assert.match(supervisor, /canSafelyReplayStudioFailure/);
 assert.match(supervisor, /sideEffectsStarted === false/);
 assert.match(supervisor, /SAFE_PRE_SIDE_EFFECT_FAILURES/);
});

test("recovery reports uncertain stages instead of silently duplicating them", async () => {
 const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
 const recovery = await readFile(new URL("../src/studios/StudioExecutionRecovery.js", import.meta.url), "utf8");
 assert.match(recovery, /status: "failed"/);
 assert.match(recovery, /interrupted_output_unverified/);
 assert.match(recovery, /blockedOperations/);
 assert.match(workspace, /blockedOperations\?\.length/);
 assert.match(workspace, /does not repeat it automatically|does not duplicate unfinished work/);
});


test("internal studio checks are isolated from creator History and Projects", async () => {
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /function isInternalTestRequest\(value\)/);
  assert.match(workspace, /const isInternalStudioConversation = \(item\) => item\?\.context\?\.visibility === "internal" \|\| item\?\.context\?\.internalTest === true/);
  assert.match(workspace, /rows\.filter\(item => !hiddenHistory\.has\(item\.id\) && !isInternalStudioConversation\(item\)\)/);
  assert.match(workspace, /items\.filter\(item => !isInternalStudioConversation\(item\)\)/);
  assert.match(workspace, /const internalTestRequest = isInternalTestRequest\(finalCreatorMessage\)/);
  assert.match(workspace, /let projectForRequest = internalTestRequest \? "" : projectId/);
  assert.match(workspace, /let threadId = internalTestRequest \? null : activeConversationId/);
  assert.match(workspace, /internalTest: true, visibility: "internal"/);
});


test("Game Studio asset and completion callbacks retain the durable ledger execution identity", async () => {
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  const recovery = await readFile(new URL("../src/studios/StudioExecutionRecovery.js", import.meta.url), "utf8");
  assert.match(workspace, /sourceOperation\.ledgerExecutionId \|\| \(queue\.id \+ "-operation-" \+ Math\.max\(0, queue\.nextIndex - 1\)\)/);
  assert.match(workspace, /sourceOperation\.currentExecutionId = executionId/);
  assert.match(workspace, /executionId: operation\.currentExecutionId \|\| null/);
  assert.match(workspace, /result\?\.executionId \|\| studioExecution\?\.id \|\| null/);
  assert.match(workspace, /operation\.studioId === "games" \? 1800000/);
  assert.match(recovery, /currentExecutionId: saved\.executionId \|\| null/);
});


test("a successful database claim is mirrored into the queue snapshot so the live workspace stays mounted", () => {
  const queue = {
    id: "run-subway",
    ledgerOperations: [{
      ledgerExecutionId: "run-subway-operation-0",
      ledgerState: { status: "planned" }
    }]
  };
  const active = {
    executionId: "run-subway-operation-0",
    ledgerExecutionId: "run-subway-operation-0",
    workerAssignment: { productionRunId: "run-subway" }
  };
  assert.equal(shouldKeepActiveStudioOperation(active, queue), false);
  queue.ledgerOperations[0].ledgerState = {
    ...queue.ledgerOperations[0].ledgerState,
    status: "dispatched"
  };
  assert.equal(shouldKeepActiveStudioOperation(active, queue), true);
});

test("explicit recovery releases a stale in-memory operation only when its ledger row is no longer dispatched", () => {
  const queue = {
    id: "run-subway",
    ledgerOperations: [{
      ledgerExecutionId: "run-subway-operation-0",
      ledgerState: { status: "failed" }
    }]
  };
  const stale = {
    executionId: "attempt-1",
    ledgerExecutionId: "run-subway-operation-0",
    workerAssignment: { productionRunId: "run-subway" }
  };
  assert.equal(shouldKeepActiveStudioOperation(stale, queue), false);
  assert.equal(shouldKeepActiveStudioOperation(stale, {
    ...queue,
    ledgerOperations: [{ ...queue.ledgerOperations[0], ledgerState: { status: "dispatched" } }]
  }), true);
  assert.equal(shouldKeepActiveStudioOperation({
    ...stale,
    ledgerExecutionId: "other-run-operation-0",
    workerAssignment: { productionRunId: "other-run" }
  }, queue), true);
});

test("an active owner is preserved when its queue snapshot temporarily omits the ledger row", () => {
  const active = {
    executionId: "run-subway-operation-0",
    ledgerExecutionId: "run-subway-operation-0",
    workerAssignment: { productionRunId: "run-subway" }
  };
  assert.equal(shouldKeepActiveStudioOperation(active, {
    id: "run-subway",
    ledgerOperations: []
  }), true);
  assert.equal(shouldKeepActiveStudioOperation(active, {
    id: "run-subway",
    ledgerOperations: [{ ledgerExecutionId: active.ledgerExecutionId, ledgerState: { status: "failed" } }]
  }), false);
});


test("a running explicit-completion game owner survives a stale non-dispatched queue snapshot", () => {
  const active = {
    executionId: "run-subway-operation-0",
    ledgerExecutionId: "run-subway-operation-0",
    requiresExplicitCompletion: true,
    workerState: { state: "running" },
    workerAssignment: { productionRunId: "run-subway" }
  };
  assert.equal(shouldKeepActiveStudioOperation(active, {
    id: "run-subway",
    ledgerOperations: [{
      ledgerExecutionId: active.ledgerExecutionId,
      ledgerState: { status: "planned" }
    }]
  }), true);
  assert.equal(shouldKeepActiveStudioOperation({
    ...active,
    workerState: { state: "failed" }
  }, {
    id: "run-subway",
    ledgerOperations: [{
      ledgerExecutionId: active.ledgerExecutionId,
      ledgerState: { status: "failed" }
    }]
  }), false);
});

test("a transient missing React execution ref restores the exact dispatched game workspace instead of advancing the queue", async () => {
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /queue\.activeExecution = \{ active: activeStudioOperationRef\.current, mountedExecution \}/);
  assert.match(workspace, /const queuedOwner = queue\.activeExecution/);
  assert.match(workspace, /queuedOwner\.active\.requiresExplicitCompletion === true/);
  assert.match(workspace, /stage: "queued-owner-check"/);
  assert.doesNotMatch(workspace, /queuedOwner\.active\.workerState\?\.state === "running"/);
  assert.match(workspace, /activeStudioOperationRef\.current = queuedOwner\.active/);
  assert.match(workspace, /setStudioExecution\(queuedOwner\.mountedExecution\)/);
  assert.match(workspace, /active-workspace-owner-restored/);
  assert.match(workspace, /queue\?\.activeExecution\?\.active\?\.executionId === result\.executionId\) queue\.activeExecution = null/);
});


test("studio operation failure diagnostics preserve the original error and readiness evidence before clearing ownership", async () => {
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  const handlerStart = workspace.indexOf("async function handleStudioOperationFailed(result)");
  const handlerEnd = workspace.indexOf("async function handleStudioProjectAssetSaved", handlerStart);
  assert.ok(handlerStart >= 0 && handlerEnd > handlerStart, "failure handler is present");
  const handler = workspace.slice(handlerStart, handlerEnd);
  assert.ok(handler.indexOf('console.error("NYX_STUDIO_OPERATION_FAILURE"') < handler.indexOf("activeStudioOperationRef.current = null"),
    "original failure evidence is logged before the active owner is cleared");
  for (const field of ["errorCode", "message:", "phase:", "retryable:", "sideEffectsStarted:", "requiredCapabilities:", "activeOwnerMatches", "queueNextIndex"]) {
    assert.ok(handler.includes(field), "failure diagnostics include " + field);
  }
});

test("dispatch owner-clear diagnostics never read a callback result outside callback scope", async () => {
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  const diagnostics = [...workspace.matchAll(/console\.info\("NYX_GAME_DISPATCH_TRACE", \{ stage: "active-owner-cleared"[\s\S]*?\}\);/g)];
  assert.ok(diagnostics.length >= 3, "owner-clear trace points remain observable");
  for (const diagnostic of diagnostics) {
    assert.doesNotMatch(diagnostic[0], /\bresult\?/);
  }
  assert.ok(diagnostics.filter(item => /activeStudioOperationRef\.current/.test(item[0])).length >= 2,
    "the detailed owner-clear traces identify the active execution owner");
});
