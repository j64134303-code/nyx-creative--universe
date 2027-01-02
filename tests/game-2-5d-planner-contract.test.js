import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("NYX planner contract requires its own versioned 2.5D scene and exact asset roles", async () => {
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.match(core, /2\.5D \/ ISOMETRIC GAME CONTRACT/);
  assert.match(core, /sceneBlueprint/);
  assert.match(core, /assetManifest/);
  assert.match(core, /requiredWorldElements/);
  assert.match(core, /characters:generate_character/);
  assert.match(core, /audio:create_sound_effect/);
  assert.match(core, /assetRequests/);
  assert.match(core, /Fold repeated planner-authored sound jobs into one executor call/);
  assert.match(core, /const audioSoundOperations = normalizedOperations\.filter/);
  assert.match(core, /const assetRequests = audioSoundOperations\.flatMap/);
  assert.match(core, /normalizedOperations\.splice\(firstAudioIndex, 0, mergedAudioOperation\)/);
  assert.match(core, /characterBible\.assetRole/);
  assert.match(core, /compactSystemBudget/);
  assert.match(core, /currentUserBudget/);
});

test("an incomplete 2.5D plan receives one focused NYX planner repair before execution", async () => {
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.match(core, /function getNYX2_5DPlanIssues/);
  assert.match(core, /if \(is2_5DGameRequest\)/);
  assert.match(core, /2\.5D PLAN REPAIR/);
  assert.match(core, /remainingIssues = getNYX2_5DPlanIssues/);
  assert.ok(core.includes("plannerOutputTokenBudget = is2_5DGameRequest ? 8_192 : 1_800"));
  assert.match(core, /PRIMARY EXECUTOR IS MANDATORY/);
  assert.ok(core.includes("first operation in executionPlan.operations MUST be"));
  assert.match(core, /Supporting Character and Audio jobs do not replace the Games create_game operation/);
  assert.match(core, /no studio work was started/);
  assert.ok(core.includes("parameterKeys: Object.keys"));
  assert.ok(core.includes("NYX's planner could not complete the required 2.5D work order"));
});

test("ordinary 2D requests are not forced into the 2.5D planner contract", async () => {
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.ok(core.includes("if (!/\\b2[.,]?\\s*5\\s*d\\b"));
  assert.match(core, /return \[\];/);
});


test("the complete 2.5D authoring contract survives provider prompt compaction as its own system message", async () => {
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  const plannerStart = core.indexOf("async function generateNYXStructuredResponse(");
  const providerCall = core.indexOf("result = await runNYXIntelligence(", plannerStart);
  const planner = core.slice(plannerStart, providerCall);
  assert.match(planner, /const game2_5DPlannerContract = is2_5DGameRequest/);
  assert.match(planner, /messages\.push\(\{ role: "system", content: game2_5DPlannerContract \}\)/);
  assert.match(planner, /maxInputChars: is2_5DGameRequest \? 18_000 : 9_000/);
  const compactorStart = core.indexOf("function compactProviderMessages(");
  const compactorEnd = core.indexOf("async function runNYXIntelligence(", compactorStart);
  const compactor = core.slice(compactorStart, compactorEnd);
  assert.match(compactor, /const compactSystemBudget = Math\.min\(3_000/);
  assert.match(compactor, /Math\.min\(6_000, Math\.max\(4_000, Math\.floor\(maxChars \* 0\.42\)\)\)/);
});

test("2.5D planner and repair preserve the full registered executor contract within the provider input budget", async () => {
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  const plannerStart = core.indexOf("async function generateNYXStructuredResponse(");
  const providerCall = core.indexOf("result = await runNYXIntelligence(", plannerStart);
  const planner = core.slice(plannerStart, providerCall);
  assert.match(planner, /maxInputChars: is2_5DGameRequest \? 18_000 : 9_000/);
  assert.match(core, /maxInputChars: Math\.min\(boundedOptions\.maxInputChars \?\? 18_000, MAX_PROVIDER_INPUT_CHARS\)/);
  assert.equal(core.split("maxInputChars: Math.min(boundedOptions.maxInputChars ?? 18_000, MAX_PROVIDER_INPUT_CHARS)").length - 1, 2);
  assert.match(core, /const compactSystemBudget = Math\.min\(3_000/);
  assert.match(core, /currentUserBudget = Math\.min\(compactSystemIndex >= 0 \? Math\.min\(6_000/);
  assert.match(core, /maxInputChars: 18_000, maxTokens: plannerOutputTokenBudget, jsonMode: true/);
});
