import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { STUDIO_EXECUTION_ROUTES } from "../src/studios/StudioExecutionPipeline.js";
import { STUDIO_OPERATION_REGISTRY, normalizeRegisteredStudioOperation } from "../supabase/functions/nyx-core/studio-operation-registry.js";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("planner failures never become an unrelated deterministic Film production", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("async function generateNYXStructuredResponse");
 const end = core.indexOf("function buildNYXResponseData(", start);
 const planner = core.slice(start, end);
 assert.match(planner, /result = await runNYXIntelligence/);
 assert.match(planner, /parseNYXOutput\(result\.content\)/);
 assert.match(core, /NYX could not prepare a valid structured work order/);
 assert.match(planner, /No studio work was started/);
 assert.doesNotMatch(planner, /nyx-deterministic-work-order-v1/);
 assert.doesNotMatch(planner, /buildDeterministicAllStudioFallback\(context\)/);
 const startCoverage = core.indexOf("function completeExplicitAllStudioExecutionPlan");
 const endCoverage = core.indexOf("async function generateNYXStructuredResponse", startCoverage);
 const coverage = core.slice(startCoverage, endCoverage);
 assert.match(coverage, /return parsed/);
 assert.doesNotMatch(coverage, /scenePlan|create_timeline|Lead Character/);
});

test("planner repairs provider output that is truncated or missing the execution-plan envelope", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("function assertStructuredPlannerEnvelope");
 const end = core.indexOf("function buildNYXResponseData", start);
 const guard = core.slice(start, end);
 assert.match(guard, /extractJSONContent\(content\)/);
 assert.match(guard, /selectStructuredExecutionPlan\(payload\)/);
 assert.match(core, /function selectStructuredExecutionPlan/);
 assert.match(core, /payload\.execution_plan/);
 assert.match(core, /payload\.work_order/);
 assert.match(core, /payload\.operations/);
 assert.match(core, /Some planner variants return one specialist operation envelope/);
 assert.match(core, /resolvePlannerOperationOwner\(rawStudioId \|\| "", rawAction \|\| "", payload\.parameters\)/);
 assert.match(core, /SUPPORTED_PLANNER_OPERATIONS\[owner\.studioId\]\?\.has\(owner\.operation\)/);
 assert.match(guard, /allowedModes\.has\(aliasedMode\)/);
 assert.match(guard, /plan\.mode = inferredMode/);
 assert.match(guard, /!canonicalStudios\.has\(plan\.leadStudio\)/);
 assert.match(guard, /!Array\.isArray\(plan\.operations\)/);
 const plannerStart = core.indexOf("async function generateNYXStructuredResponse");
 const planner = core.slice(plannerStart, end);
 assert.match(planner, /assertStructuredPlannerEnvelope\(result\.content\);[\s\S]*parseNYXOutput\(result\.content\)/);
 assert.match(planner, /assertStructuredPlannerEnvelope\(result\.content\);[\s\S]*parseNYXOutput\(result\.content\)/g);
});

test("structured repair repeats the complete execution schema in the final repair message", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("const repairMessages = [");
 const end = core.indexOf("const recoveredResult", start);
 const repair = core.slice(start, end);
 assert.match(repair, /MANDATORY OUTPUT CONTRACT/);
 assert.match(repair, /JSON\.stringify\(\{/);
 for (const field of ["response:", "summary:", "deliverables:", "sources:", "followUpQuestion:", "productionStatus:", "executionPlan:", "leadStudio:", "supportingStudios:", "operations:", "parameters:", "dependsOn:"]) {
  assert.ok(repair.includes(field), "repair schema is missing " + field);
 }
 assert.match(repair, /Never omit executionPlan/);
});

test("planner derives lead and supporting studios from valid executable operations", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("function normalizePlannerStudioAssignments");
 const end = core.indexOf("function assertStructuredPlannerEnvelope", start);
 const normalizer = core.slice(start, end);
 assert.match(normalizer, /operationStudios\.includes\(requestedLead\)/);
 assert.match(normalizer, /plan\.leadStudio = leadStudio/);
 assert.match(normalizer, /plan\.supportingStudios = operationStudios\.filter/);
 assert.match(normalizer, /plan\.leadStudio = "film"/);
 const validatorStart = core.indexOf("function assertStructuredPlannerEnvelope");
 const validatorEnd = core.indexOf("function assertNYXPlannerConsistency", validatorStart);
 const validator = core.slice(validatorStart, validatorEnd);
 assert.match(validator, /normalizePlannerStudioAssignments\(plan\)/);
 assert.ok(validator.indexOf("normalizePlannerStudioAssignments(plan)") < validator.indexOf("unknown lead studio"));
});

test("planner rejects work orders that cannot be executed by a registered studio", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("const SUPPORTED_PLANNER_OPERATIONS");
 const end = core.indexOf("function buildNYXResponseData", start);
 const validator = core.slice(start, end);
 assert.match(validator, /Object\.entries\(STUDIO_OPERATION_REGISTRY\)/);
 assert.match(validator, /new Set<string>\(entry\.operations\)/);
 for (const studio of ["film", "music", "books", "voice", "games", "marketing", "characters", "audio", "animation", "comedy", "audiobooks", "research"]) {
  assert.ok(STUDIO_OPERATION_REGISTRY[studio]?.operations.length, "missing shared operation registry for " + studio);
 }
 assert.match(validator, /!canonicalStudios\.has\(plan\.leadStudio\)/);
 assert.match(validator, /no connected studio executor/);
 assert.match(validator, /!isPlainObject\(operation\.parameters\)/);
 assert.match(core, /assertStructuredPlannerEnvelope\(recoveredResult\.content\)/);
 assert.match(core, /assertStructuredPlannerEnvelope\(repairedResult\.content\)/);
});

test("planner executor allowlist stays identical to the twelve registered workspace routes", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const studios = ["film", "music", "books", "voice", "games", "marketing", "characters", "audio", "animation", "comedy", "audiobooks", "research"];
 for (const studio of studios) {
  assert.ok(STUDIO_EXECUTION_ROUTES[studio], "missing registered route for " + studio);
  assert.deepEqual(STUDIO_OPERATION_REGISTRY[studio].operations, STUDIO_EXECUTION_ROUTES[studio].operations, studio + " planner operations must exactly match its registered executor route");
 }
 assert.ok(core.includes('from "./studio-operation-registry.js"'));
 assert.ok(core.includes("Object.entries(STUDIO_OPERATION_REGISTRY)"));
});

test("planner's advertised executor list is generated from the same canonical registry", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("function buildCompactStudioExecutorContract");
 const end = core.indexOf("function buildDeterministicAudioFallback", start);
 const contract = core.slice(start, end);
 assert.ok(contract.includes("...Object.entries(STUDIO_OPERATION_REGISTRY).map"));
 assert.ok(contract.includes("entry.operations.join"));
 assert.doesNotMatch(contract, /"books: write_book, write_chapter/);
 assert.doesNotMatch(contract, /"film: create_storyboard, develop_script/);
});
test("NYX planner applies an outcome-first reasoning and execution quality workflow", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const instructionsStart = core.indexOf("function buildStructuredOutputInstructions");
 const instructionsEnd = core.indexOf("function buildCompactStudioExecutorContract", instructionsStart);
 const instructions = core.slice(instructionsStart, instructionsEnd);
 for (const requirement of [
  "NYX PLANNER REASONING WORKFLOW",
  "desired finished outcome",
  "smallest set of studios",
  "connected executor contract",
  "final acceptance condition",
  "Sequence genuine dependencies explicitly",
  "compare actual saved outputs",
  "resume or retry only when safe"
 ]) assert.ok(instructions.includes(requirement), "missing planner reasoning requirement: " + requirement);
});

test("NYX planner rejects inconsistent studio assignments and accidental production during conversation", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("function assertNYXPlannerConsistency");
 const end = core.indexOf("function buildNYXResponseData", start);
 const guard = core.slice(start, end);
 assert.ok(guard.includes("supportSet.has(leadStudio)"));
 assert.match(guard, /has no concrete executable operation/);
 assert.match(guard, /missing from the collaboration plan/);
 assert.match(guard, /multiple operations/);
 assert.match(guard, /conversational or clarification response cannot start production/);
 assert.ok(core.includes("assertNYXPlannerConsistency(plan)"));
});

test("planner canonicalizes natural studio names and music-composition action synonyms before executor validation", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("function normalizeNYXPlannerStudioId");
 const end = core.indexOf("function validateNYXStructuredOutput", start);
 const normalizers = core.slice(start, end);
 const registry = await read("../supabase/functions/nyx-core/studio-operation-registry.js");
 assert.match(registry, /musicproductionstudio: "music"/);
 assert.match(registry, /gamecreationstudio: "games"/);
 assert.match(registry, /gamedevelopmentstudio: "games"/);
 assert.match(normalizers, /return normalizeRegisteredStudioId\(studioId\)/);
 for (const alias of ["composeinstrument", "composeinstrumental", "createinstrumental", "createinstrumentaltrack", "composeandrenderinstrumental", "composeandrendertrack", "composeandrender", "renderinstrumental", "arrangemusic", "makebeat", "producebeat", "generatebeat"]) {
  assert.equal(normalizeRegisteredStudioOperation("music", alias), "create_beat", "missing music operation alias " + alias);
 }
 assert.match(core, /normalizeRegisteredStudioOperation\(canonicalStudio, raw\)/);
});

test("Music stem export and file verification remain inside the Music Worker completion contract", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 assert.match(core, /function foldMusicStemExportIntoArrangement/);
 assert.match(core, /normalizeNYXPlannerOperationName\("music", String\(operation\.operation \|\| ""\)\) === "create_beat"/);
 assert.match(core, /exportStems: true/);
 assert.match(core, /verifyExports: true/);
 assert.match(core, /verificationActions\.has\(action\)/);
 assert.match(core, /const isMusicArrangementOutput = studioId === "music" &&/);
 assert.match(core, /\(verificationActions\.has\(action\) \|\| renderOutputActions\.has\(action\)\)/);
 assert.match(core, /const isAudioStemExport = studioId === "audio" && stemExportActions\.has\(action\)/);
 assert.match(core, /if \(isMusicArrangementOutput \|\| isAudioStemExport\)/);
 assert.match(core, /foldMusicStemExportIntoArrangement\(plan\);[\s\S]{0,250}normalizePlannerStudioAssignments\(plan\);/);
});


test("planner resolves unfamiliar studio action wording by registered capability intent", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("function normalizeNYXPlannerOperationName");
 const end = core.indexOf("function validateNYXStructuredOutput", start);
 const resolver = core.slice(start, end);
 for (const studio of ["music", "audio", "voice", "film", "animation", "books", "audiobooks", "characters", "games", "marketing", "comedy", "research"]) {
  assert.ok(resolver.includes(studio + ":"), "missing intent rules for " + studio);
 }
 assert.match(resolver, /compose\|compos\|creat\|mak\|produc\|arrang/);
 assert.match(resolver, /SUPPORTED_PLANNER_OPERATIONS\[canonicalStudio\]\?\.has\(inferred\)/);
 assert.match(resolver, /registeredOperation/);
 assert.match(resolver, /pattern\.test\(intentText\)/);
 assert.match(resolver, /return raw\.replace/);
 assert.ok(resolver.includes('"create_beat"'), "instrumental composition language must resolve to Music's registered renderer");
});


test("invalid planner action labels are repaired deterministically from structured intent and the shared registry", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("function resolvePlannerOperationOwner");
 const end = core.indexOf("function normalizePlannerStudioAssignments", start);
 const resolver = core.slice(start, end);
 assert.match(resolver, /suppliedParameters: Record<string, unknown>/);
 assert.match(resolver, /suppliedParameters\.prompt/);
 assert.match(resolver, /const repairedOperation = normalizeNYXPlannerOperationName\(canonicalStudio, intent\)/);
 assert.match(resolver, /SUPPORTED_PLANNER_OPERATIONS\[canonicalStudio\]\?\.has\(repairedOperation\)/);
 assert.match(resolver, /unmatched work fails closed/);
 assert.match(resolver, /canonicalStudio === "characters"/);
 assert.match(resolver, /suppliedParameters\.visualPrompt/);
 assert.match(resolver, /operation: "generate_character"/);
 assert.match(resolver, /canonicalStudio === "audio"/);
 assert.match(resolver, /operation: "create_sound_effect"/);
});
test("Music render and export substeps fold into the registered arrangement renderer", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("function foldMusicStemExportIntoArrangement");
 const end = core.indexOf("function normalizePlannerStudioAssignments", start);
 const fold = core.slice(start, end);
 for (const action of ["renderaudio", "exportaudio", "bounceaudio", "rendertrack", "renderwav", "exportinstrumental"]) {
  assert.ok(fold.includes(action), "Music arrangement must absorb render/export substep " + action);
 }
 assert.match(fold, /isMusicArrangementOutput/);
 assert.match(fold, /arrangement: true/);
 assert.match(fold, /exportStems: true/);
 assert.match(fold, /verifyExports: true/);
});


test("2.5D planner contract survives prompt compaction and receives enough output budget", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const compactStart = core.indexOf("function buildCompactStudioExecutorContract");
 const compactEnd = core.indexOf("function buildDeterministicAudioFallback", compactStart);
 const compact = core.slice(compactStart, compactEnd);
 assert.match(compact, /2\.5D \/ ISOMETRIC GAME CONTRACT/);
 assert.ok(compact.indexOf("2.5D / ISOMETRIC GAME CONTRACT") < 150, "The 2.5D contract must be inside the compact prompt prefix.");
 assert.match(compact, /multiple Character operations are supported/);
 assert.match(compact, /sceneBlueprint/);
 assert.match(compact, /characters:generate_character/);
 assert.match(compact, /assetRequests/);
 assert.match(compact, /assetRole/);
 assert.match(core, /plannerOutputTokenBudget = is2_5DGameRequest \? 8_192 : 1_800/);
 assert.match(core, /maxTokens: plannerOutputTokenBudget, jsonMode: true/);
 assert.match(core, /groqRecoveryOptions/);
 assert.match(core, /openRouterRecoveryOptions/);
 assert.match(core, /const compactSystemIndex = systemIndices\.length > 1/);
 assert.match(core, /compactSystemBudget = Math\.min\(3_000/);
 assert.match(core, /currentUserBudget = Math\.min\(compactSystemIndex >= 0 \? Math\.min\(6_000, Math\.max\(4_000, Math\.floor\(maxChars \* 0\.42\)\)\) : remaining, remaining\)/);
 assert.ok(core.includes('if (!["film", "books", "games", "characters"].includes(studioId)'));
});


test("2.5D planner output is repaired before any incomplete Games work order can execute", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 assert.match(core, /function getNYX2_5DPlanIssues/);
 assert.match(core, /2\.5D PLAN REPAIR/);
 assert.match(core, /ORIGINAL CREATOR BRIEF/);
 assert.match(core, /PREVIOUS PLAN EXCERPT/);
 assert.match(core, /remainingIssues = getNYX2_5DPlanIssues/);
 assert.match(core, /planner-authored sceneBlueprint/);
 assert.match(core, /assetRequests/);
 assert.match(core, /characterBible\.assetRole/);
 assert.match(core, /No studio work was started/);
});

test("structured planner and provider transport preserve the full 2.5D output budget", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 assert.match(core, /const plannerOutputTokenBudget = is2_5DGameRequest \? 8_192 : 1_800/);
 assert.match(core, /max_completion_tokens: Math\.max\(150, Math\.min\(8192,/);
 assert.match(core, /max_tokens: Math\.max\(150, Math\.min\(8192,/);
 assert.match(core, /maxTokens: Math\.max\(1_600, Math\.min\(8_192, boundedOptions\.maxTokens \?\? 2_000\)\)/);
 assert.doesNotMatch(core, /max_completion_tokens: Math\.max\(150, Math\.min\(4096,/);
});

test("2.5D planner receives the complete scene and asset-handoff contract before its first provider call", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const plannerStart = core.indexOf("async function generateNYXStructuredResponse(");
 const firstProviderCall = core.indexOf("result = await runNYXIntelligence(", plannerStart);
 const initialPrompt = core.slice(plannerStart, firstProviderCall);
 for (const requirement of [
  "MANDATORY 2.5D GAME AUTHORING CONTRACT",
  "apply this to your FIRST plan",
  "sceneBlueprint must be a complete version-1 dimension=2.5d object",
  "background/far/world/foreground",
  "10 or more distinct purposeful objects",
  "controller.enabled=true",
  "idle plus walk/run animation clips",
  "at least five distinct image roles/jobs",
  "assetRequests for ambience and footstep",
  "depend on both Character Studio and Audio Production"
 ]) assert.ok(initialPrompt.includes(requirement), "Missing initial 2.5D planning requirement: " + requirement);
});


test("structured planner never sleeps through a provider rate-limit cooldown inside an Edge request", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("async function runNYXIntelligence");
 const end = core.indexOf("/* -------------------------\n   6. NYX CORE IDENTITY", start);
 const providerFlow = core.slice(start, end);
 assert.match(providerFlow, /no in-request cooldown wait will be attempted/);
 assert.match(providerFlow, /independent OpenRouter fallback above when configured/);
 assert.equal(providerFlow.includes("await new Promise<void>(resolve => setTimeout(resolve, retryDelayMs))"), false);
 assert.equal(providerFlow.includes("for (let attempt = 1; attempt <= 2; attempt++)"), false);
});


test("planner error wrapping preserves provider HTTP status for rate-limit and fallback failures", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 assert.match(core, /providerError instanceof NYXProviderError\)\s*\{\s*throw new NYXProviderError\(safeMessage, providerError\.provider, providerError\.status\)/);
 assert.match(core, /repairError instanceof NYXProviderError\)\s*\{\s*throw new NYXProviderError\(safeMessage, repairError\.provider, repairError\.status\)/);
});
