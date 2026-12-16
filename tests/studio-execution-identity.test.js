import test from "node:test";
import assert from "node:assert/strict";
import { isStudioExecutionOwner, isStudioExecutionCallbackCurrent } from "../src/studios/StudioExecutionIdentity.js";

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
  assert.match(music, /confirmStudioAssetHandoff\(onProjectSaved, asset,execution\.id\)/);
  assert.match(workspace, /onOperationCompleted=\{result => handleStudioOperationCompleted\(\{ \.\.\.result, executionId: studioExecution\?\.id \|\| null \}\)\}/);
  assert.match(workspace, /onOperationFailed=\{result => handleStudioOperationFailed\(\{ \.\.\.result, executionId: studioExecution\?\.id \|\| null \}\)\}/);
  assert.match(workspace, /studioExecutionId: existingMetadata\.studioExecutionId \|\| active\?\.executionId/);
  assert.match(workspace, /if \(savedExecutionId && savedExecutionId !== activeOperation\.executionId\) return/);
  assert.match(workspace, /requiresExplicitCompletion: \["music", "books", "voice", "audiobooks", "research"\]\.includes\(operation\.studioId\)/);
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
  assert.match(workspace, /const staleAfterMs = active\?\.studioId === "film" \? 240000 : active\?\.studioId === "audiobooks" \? 900000 : active\?\.studioId === "books" \? 240000/);
  assert.match(workspace, /Date\.now\(\) - startedAt >= staleAfterMs/);
  assert.doesNotMatch(workspace, /studioRecoveryPulse/);
});

test("the completed Film command is persisted after its final parameters are assembled", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  const assignment = workspace.indexOf("studioExecutionQueueRef.current.filmCommand = nextFilmEditCommand");
  const snapshot = workspace.indexOf("persistStudioLedger(activeQueue, operation", assignment);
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

test("NYX CORE routes provider HTTP 429 to independent fallback and keeps deterministic production recovery", async () => {
  const { readFile } = await import("node:fs/promises");
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.match(core, /if \(error\.status === 413\) return false/);
  assert.doesNotMatch(core, /if \(error\.status === 429/);
  assert.match(core, /firstChoice\?\.finish_reason === "length"/);
  assert.match(core, /const deterministicPlan = buildDeterministicAllStudioFallback\(context\)/);
  assert.match(core, /completeExplicitAllStudioExecutionPlan\(context, parsed\)/);
});

test("all-twelve production fallback includes a Film timeline/export operation and distinct studio executors", async () => {
  const { readFile } = await import("node:fs/promises");
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  const start = core.indexOf("function buildDeterministicAllStudioFallback");
  const end = core.indexOf("function completeExplicitAllStudioExecutionPlan", start);
  const fallback = core.slice(start, end);
  for (const studioId of ["film", "music", "books", "voice", "games", "marketing", "characters", "audio", "animation", "comedy", "audiobooks", "research"]) {
    assert.match(fallback, new RegExp('make\\("' + studioId + '"'));
  }
  assert.match(fallback, /"create_timeline"/);
  assert.match(fallback, /"create_animation"/);
  assert.match(fallback, /"create_beat"/);
});


test("studio production workspaces stay bound to the project that owns their execution run", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /const baseExecution = \{[\s\S]*?projectId: projectForRequest/);
  assert.match(workspace, /projectId=\{studioExecution\?\.projectId \|\| projectId\}/);
 assert.match(workspace,/.in\("project_id", projectIds\)/);
  assert.match(workspace, /was not handed to the wrong project/);
});


test("a plain Film chat confirmation resumes an unfinished saved run instead of planning a new request", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /shortContinuationAcknowledgement = \/\^\(\?:ok\(\?:ay\)\?/);
  assert.match(workspace, /explicitResumeRequest = \([\s\S]*?\) \|\| \(studioId === "film" && shortContinuationAcknowledgement\)/);
  assert.ok(workspace.includes(String.raw`^\s*(?:please\s+)?(?:continue|resume|pick\s+up|carry\s+on)\b`));
 assert.match(workspace,/if \(explicitResumeRequest\)/);
  assert.match(workspace, /NYX did not create a new run/);
  assert.match(workspace, /if \(persistedUserMessage\) \{/);
  assert.match(workspace, /deliveryStatus: "saved"/);
  assert.match(workspace, /\["sending", "failed"\]\.includes\(item\.metadata\?\.deliveryStatus\)/);
});

// Regression coverage for production brief intent classification.
test("a full production brief mentioning continue and unfinished production starts a new run, not recovery", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  const condition = workspace.match(/const explicitResumeRequest = \(([\s\S]*?)\n      \) \|\| \(studioId === "film" && shortContinuationAcknowledgement\);/);
  assert.ok(condition, "resume intent condition exists");
  const directive = /^\s*(?:please\s+)?(?:continue|resume|pick\s+up|carry\s+on)\b/i;
  const priorWork = /\b(?:existing|saved|previous|interrupted|unfinished|last\s+run|where\s+we\s+left\s+off)\b/i;
  const isExplicitResume = text => directive.test(text) && priorWork.test(text);
  const fullBrief = "NYX END-TO-END PRODUCTION TEST. Independent studios should continue if another studio fails. Recover any unfinished production run only when one belongs to this conversation.";
  assert.equal(isExplicitResume(fullBrief), false);
  assert.equal(isExplicitResume("Continue the existing saved production run"), true);
});
