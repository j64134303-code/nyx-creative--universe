import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { STUDIO_EXECUTION_ROUTES } from "../src/studios/StudioExecutionPipeline.js";
import { STUDIO_OPERATION_REGISTRY, normalizeRegisteredStudioOperation } from "../supabase/functions/nyx-core/studio-operation-registry.js";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("planner failures recover only explicit game creation inside the creator-selected Games Studio", async () => {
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
 assert.match(planner, /context\.studio\.id === "games"/);
 assert.match(planner, /explicitlyRequestsGameCreation/);
 assert.match(planner, /operation: "create_game"/);
 assert.match(planner, /You are NYX's Game World Architect/);
 assert.match(planner, /recoveredGameDesign/);
 assert.match(planner, /recoveredLevelCampaign/);
 assert.match(planner, /linkedTo is the exact destination level id/);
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
 assert.match(guard, /!allowedModes\.has\(plan\.mode\)/);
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


test("opaque Games planner setup labels recover to create_game only for explicit creator game requests", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("function normalizeNYXPlannerOperationName");
 const end = core.indexOf("function validateNYXStructuredOutput", start);
 const resolver = core.slice(start, end);
 assert.match(resolver, /allowGameCreateFallback/);
 assert.match(resolver, /canonicalStudio === "games"/);
 assert.match(resolver, /explicitGameCreation/);
 assert.match(resolver, /SUPPORTED_PLANNER_OPERATIONS\.games\?\.has\("create_game"\)/);
 const validator = core.slice(core.indexOf("function validateNYXStructuredOutput"), core.indexOf("function normalizePlannerStudioAssignments"));
 assert.match(validator, /normalizeNYXPlannerOperationName\([\s\S]{0,120}context\.message/);
 assert.match(validator, /parameters\.originalBrief \?\?= context\.message/);
 assert.match(validator, /parameters\.plannerOperation = rawOperationName/);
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


test("NYX semantic contract defines one canonical intent and action vocabulary", async () => {
 const contract = await read("../supabase/functions/_shared/nyx-semantic-contract.ts");
 for (const intent of ["conversation", "question", "new_task", "continue", "correction", "approval", "cancellation", "clarification_response"]) {
  assert.ok(contract.includes('"'+intent+'"'), "missing semantic intent " + intent);
 }
 for (const action of ["answer", "execute", "resume", "revise", "approve", "cancel", "clarify", "none"]) {
  assert.ok(contract.includes('"'+action+'"'), "missing semantic action " + action);
 }
 for (const studio of ["film", "music", "books", "voice", "games", "marketing", "characters", "audio", "animation", "comedy", "audiobooks", "research"]) {
  assert.ok(contract.includes('"'+studio+'"'), "missing canonical studio " + studio);
 }
 assert.match(contract, /confidence < 0 \|\| confidence > 1/);
 assert.match(contract, /An actionable NYX semantic decision must preserve its resolved request/);
 assert.match(contract, /A clarification decision must include one focused question/);
});

test("non-actionable semantic decisions are gated before planner operations are normalized", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("function validateNYXStructuredOutput");
 const end = core.indexOf("/* -------------------------\\n   13. PARSE AI RESPONSE", start);
 const validator = core.slice(start, end);
 const gate = validator.indexOf('const semanticActionCanExecute = ["execute", "resume", "revise"].includes(semanticDecision?.action || "")');
 const operations = validator.indexOf("const rawOperations =");
 const normalization = validator.indexOf("const normalizedOperations =");
 assert.ok(gate >= 0, "semantic action gate must fail closed when decision is absent");
 assert.ok(operations > gate, "raw operations must be gated after semantic validation");
 assert.ok(normalization > operations, "operation normalization must happen after the action gate");
 assert.match(validator, /semanticActionCanExecute && Array\.isArray\(rawPlan\.operations\)/);
 assert.match(validator, /const operations = normalizedOperations/);
});
