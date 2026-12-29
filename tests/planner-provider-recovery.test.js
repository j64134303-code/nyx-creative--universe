import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { STUDIO_EXECUTION_ROUTES } from "../src/studios/StudioExecutionPipeline.js";
import { STUDIO_OPERATION_REGISTRY, normalizeRegisteredStudioOperation, deriveRegisteredOperationMode } from "../supabase/functions/nyx-core/studio-operation-registry.js";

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
 assert.match(guard, /Some providers emit descriptive mode labels/);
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

test("free-provider planner recovery keeps the original brief and registered executor contract in a compact JSON request", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("function buildCompactPlannerRecoveryMessages");
 const end = core.indexOf("async function runNYXIntelligence", start);
 const recovery = core.slice(start, end);
 assert.ok(start >= 0 && end > start, "compact planner recovery helper must exist");
 assert.match(recovery, /CURRENT EXECUTION INPUT/);
 assert.match(recovery, /CANONICAL EXECUTOR CONTRACT/);
 assert.match(recovery, /creatorInput\.content\.slice\(0, 8_000\)/);
 assert.match(recovery, /STRUCTURED OUTPUT REPAIR\\|WORK-ORDER RECOVERY/);
 assert.match(recovery, /repairInstruction/);
 assert.match(recovery, /previousMalformedOutput/);
 assert.match(recovery, /repairInstruction\.content\.slice/);
 assert.match(recovery, /previousMalformedOutput\.content\.slice/);
 assert.match(recovery, /operations, clarification/);
 assert.match(core, /maxTokens: 4_096/);
 assert.match(core, /options\.timeoutMs/);
 assert.match(core, /timeoutMs: 25_000/);
 assert.match(core, /finish_reason\s*===\s*"length"/);
 assert.match(core, /jsonMode: true/);
 assert.match(core, /callNYXProviderWithDiagnostics\("openrouter", recoveryMessages, recoveryOptions\)/);
 assert.match(core, /No studio operations were started/);
});

test("Game Creation uses the live AI planner first and local registered work orders only as last-resort recovery", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const fallback = await read("../supabase/functions/nyx-core/game-creation-fallback.js");
 assert.match(core, /buildRegisteredGameCreationFallback/);
 assert.match(fallback, /studioId === "games"/);
 assert.match(fallback, /selectedStudios\.includes\("games"\)/);
 assert.match(fallback, /operation: "create_game"/);
 assert.match(fallback, /brief: message/);
 assert.match(fallback, /requires3D/);
 assert.match(fallback, /productionStatus: "preparing"/);
 assert.match(fallback, /The game is not complete until its build and required playtests pass/);
 assert.match(fallback, /conceptOnly/);
 assert.match(fallback, /explicitlyNativeTarget/);
 assert.match(fallback, /if \(explicitlyNativeTarget && !requestsBrowser\) return null/);
 const plannerStart = core.indexOf("async function generateNYXStructuredResponse");
 const plannerEnd = core.indexOf("function buildNYXResponseData", plannerStart);
 const planner = core.slice(plannerStart, plannerEnd);
 const providerCallIndex = planner.indexOf("result = await runNYXIntelligence");
 const fallbackIndex = planner.indexOf("const gameFallback = buildDeterministicGameCreationFallback(context, orchestration)", providerCallIndex);
 assert.ok(providerCallIndex >= 0 && fallbackIndex > providerCallIndex, "Game Creation must attempt the live AI planner before local recovery");
 assert.doesNotMatch(planner.slice(0, providerCallIndex), /return \{[\s\S]{0,180}provider: "local"/);
 assert.match(planner, /provider: "local"/);
 assert.match(planner, /model: "registered-game-creation-fallback"/);
 assert.match(planner, /catch \(providerError\)[\s\S]*?buildDeterministicGameCreationFallback\(context, orchestration\)/);
 assert.match(planner, /catch \(repairError\)[\s\S]*?buildDeterministicGameCreationFallback\(context, orchestration\)/);
 const timeoutPolicy = core.slice(core.indexOf("function canUseFallback"), core.indexOf("const MAX_PROVIDER_INPUT_CHARS"));
 assert.match(timeoutPolicy, /independent provider/);
 assert.doesNotMatch(timeoutPolicy, /error.status === 413/);
 const groqRetry = core.slice(core.indexOf("if (canUseFallback(error)"), core.indexOf("if (OPENROUTER_API_KEY &&", core.indexOf("if (canUseFallback(error)")));
 assert.match(groqRetry, /\[413, 429, 422\]/);

 assert.match(core, /Groq attempt failed; retrying with compact work-order recovery/);
 assert.ok(core.includes('callNYXProviderWithDiagnostics("groq", recoveryMessages, recoveryOptions)'));
 assert.match(core, /TOKEN BUDGET/);
 assert.match(core, /fallbackFailure:/);
 assert.match(core, /groqFailure:/);
 assert.match(core, /timed out\|timeout\|abort/);
 assert.match(core, /callNYXProviderWithDiagnostics\("openrouter", recoveryMessages, recoveryOptions\)/);
 assert.match(core, /No studio operations were started/);
});

test("planner repairs unsupported provider mode labels only from unambiguous registered operations", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("function assertStructuredPlannerEnvelope");
 const end = core.indexOf("function assertNYXPlannerConsistency", start);
 const validator = core.slice(start, end);
 assert.match(validator, /Some providers emit descriptive mode labels/);
 assert.match(validator, /deriveRegisteredOperationMode\(plan\.operations/);
 assert.doesNotMatch(validator, /operationKinds/);
 assert.match(validator, /registered operations do not establish a safe replacement/);
 assert.match(validator, /else if \(plan\.operations\.length === 0\)/);
 assert.match(validator, /plan\.mode = "conversation"/);
 assert.ok(validator.indexOf("unsupported work mode") > validator.indexOf("invalid dependencies"), "mode recovery must occur only after operation validation");
 assert.ok(validator.indexOf("plan.operations.length === 0") < validator.indexOf("unsupported work mode"), "empty invalid-mode envelopes must remain safe and reach intent-gated fallback");
});

test("planner derives Game Creation mode after folding build, mechanics and playtest stages", () => {
 const operations = [
  { studioId: "games", operation: "create_game", parameters: { brief: "Subway Escape" }, dependsOn: [] },
  { studioId: "games", operation: "implement_mechanics", parameters: { mechanics: ["guard", "key"] }, dependsOn: ["games:create_game"] },
  { studioId: "games", operation: "test_game", parameters: { livePlaytest: true }, dependsOn: ["games:implement_mechanics"] }
 ];
 assert.equal(deriveRegisteredOperationMode(operations), "create");
 assert.equal(deriveRegisteredOperationMode([
  { studioId: "games", operation: "implement_mechanics", parameters: {}, dependsOn: [] }
 ]), "edit");
 assert.equal(deriveRegisteredOperationMode([
  { studioId: "games", operation: "test_game", parameters: {}, dependsOn: [] }
 ]), "edit");
 assert.equal(deriveRegisteredOperationMode([
  { studioId: "games", operation: "create_game", parameters: {}, dependsOn: [] },
  { studioId: "characters", operation: "generate_character", parameters: {}, dependsOn: [] }
 ]), "handoff");
});

test("CORE uses the shared registered-operation mode resolver in preflight and parsed output", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 assert.match(core, /deriveRegisteredOperationMode\(plan\.operations/);
 assert.match(core, /deriveRegisteredOperationMode\(operations\)/);
 assert.match(core, /deriveRegisteredOperationMode } from ".\/studio-operation-registry\.js"/);
});

test("compact planner recovery never mistakes its repair instruction for the creator brief", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("function buildCompactPlannerRecoveryMessages");
 const end = core.indexOf("async function runNYXIntelligence", start);
 const recovery = core.slice(start, end);
 assert.ok(recovery.includes("const latestRepairInstruction = [...messages].reverse().find"));
 assert.ok(recovery.includes("const repairInstruction = includePreviousAttempt ? latestRepairInstruction : undefined"));
 assert.ok(recovery.includes("message !== latestRepairInstruction"));
 assert.match(recovery, /creatorMessages\[creatorMessages\.length - 1\]/);
 assert.doesNotMatch(recovery, /\?\? \[\.\.\.messages\]\.reverse\(\)\.find\(message => message\.role === "user"\)/);
});

test("OpenRouter gets one compact retry after output truncation without weakening JSON validation", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf('if (OPENROUTER_API_KEY && (!groqFailure');
 const end = core.indexOf('if (groqFailure instanceof Error)', start);
 const fallback = core.slice(start, end);
 assert.match(fallback, /wasOutputTruncated/);
 assert.match(fallback, /fallbackError\.status === 422/);
 assert.match(fallback, /buildCompactPlannerRecoveryMessages\(messages, false\)/);
 assert.match(fallback, /maxInputChars: 7_000/);
 assert.match(fallback, /assertStructuredPlannerEnvelope\(conciseResult\.content\)/);
 assert.match(fallback, /retrying once with a compact structured prompt/);
 assert.match(core, /const latestRepairInstruction/);
 assert.match(core, /message !== latestRepairInstruction/);
});
