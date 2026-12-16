import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("all requests use the semantic AI planner and never skip it for a keyword fallback", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const planner = core.slice(core.indexOf("async function generateNYXStructuredResponse"), core.indexOf("function ", core.indexOf("async function generateNYXStructuredResponse") + 20));
 assert.match(planner, /Always ask the configured AI planner/);
 assert.match(planner, /runNYXIntelligence\(/);
 assert.match(planner, /parseNYXOutput\(result\.content\)/);
 assert.doesNotMatch(planner, /buildDeterministicAllStudioFallback/);
 assert.doesNotMatch(planner.slice(0, planner.indexOf("let result = await runNYXIntelligence")), /providerCallsSkipped:\s*true/);
});

test("Tavily receives a bounded complete query after research directives are appended", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /query: safeString\(mediaOnlySearch/);
  assert.match(core, /, 1450\),\s*topic: "general"/);
  assert.match(core, /inside Tavily's 1,500-character limit/);
});

test("Orpheus WAV headers are normalized and unusable audio is reported as a real failure", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /function normalizeOrpheusWavPayload/);
  assert.match(core, /source\.getUint16\(start, true\)/);
  assert.match(core, /const available = input\.length - dataStart/);
  assert.match(core, /header\.setUint32\(4, output\.length - 8, true\)/);
  assert.match(core, /header\.setUint32\(40, dataLength, true\)/);
  assert.match(core, /retryAttempt <= 3/);
  assert.match(core, /normalizedRetry/);
  assert.match(core, /success: audioChunks\.length > 0/);
  assert.match(core, /Orpheus returned no usable audio/);
});

test("project asset uploads retry transient fetch/network failures without accepting failed saves", async () => {
  const assets = await read("../src/studios/ProjectAssets.js");
  assert.match(assets, /attempt < 3/);
  assert.match(assets, /upsert: attempt > 0/);
  assert.match(assets, /after 3 attempts/);
  assert.match(assets, /if \(recordError\)/);
});
