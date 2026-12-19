import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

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
 const end = core.indexOf("async function generateNYXStructuredResponse", start);
 const guard = core.slice(start, end);
 assert.match(guard, /extractJSONContent\(content\)/);
 assert.match(guard, /typeof plan\.mode !== "string"/);
 assert.match(guard, /typeof plan\.leadStudio !== "string"/);
 assert.match(guard, /!Array\.isArray\(plan\.operations\)/);
 const planner = core.slice(end);
 assert.match(planner, /assertStructuredPlannerEnvelope\(result\.content\);[\s\S]*parseNYXOutput\(result\.content\)/);
 assert.match(planner, /assertStructuredPlannerEnvelope\(result\.content\);[\s\S]*parseNYXOutput\(result\.content\)/g);
});

test("planner rejects work orders that cannot be executed by a registered studio", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("const SUPPORTED_PLANNER_OPERATIONS");
 const end = core.indexOf("async function generateNYXStructuredResponse", start);
 const validator = core.slice(start, end);
 for (const studio of ["film", "music", "books", "voice", "games", "marketing", "characters", "audio", "animation", "comedy", "audiobooks", "research"]) {
  assert.match(validator, new RegExp(studio + ": new Set"));
 }
 assert.match(validator, /!canonicalStudios\.has\(plan\.leadStudio\)/);
 assert.match(validator, /no connected studio executor/);
 assert.match(validator, /!isPlainObject\(operation\.parameters\)/);
 assert.match(core, /assertStructuredPlannerEnvelope\(recoveredResult\.content\)/);
 assert.match(core, /assertStructuredPlannerEnvelope\(repairedResult\.content\)/);
});
