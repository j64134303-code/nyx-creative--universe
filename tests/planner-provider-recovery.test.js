import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("all-studio planner provider failures recover through the validated local work order", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const start = core.indexOf("async function generateNYXStructuredResponse");
  const end = core.indexOf("function buildNYXResponseData(", start);
  const planner = core.slice(start, end);
  const providerCall = planner.indexOf("result = await runNYXIntelligence");
  const recovery = planner.indexOf("catch (providerError)", providerCall);
  const deterministic = planner.indexOf("buildDeterministicAllStudioFallback(context)", recovery);
  assert.ok(providerCall >= 0);
  assert.ok(recovery > providerCall);
  assert.ok(deterministic > recovery);
  assert.match(planner, /NYX AI planner unavailable; using deterministic execution recovery/);
  assert.match(planner, /nyx-deterministic-work-order-v1/);
  assert.match(planner, /the client-side studio executors still/);
});
