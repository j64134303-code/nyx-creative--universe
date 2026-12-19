import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");

test("AI provider timeout remains active until the response body is fully received", () => {
  const start = core.indexOf("async function fetchWithTimeout(");
  const end = core.indexOf("/* -------------------------", start);
  const helper = core.slice(start, end);

  assert.match(helper, /consumeBodyBeforeTimeout = false/);
  assert.match(helper, /if \(consumeBodyBeforeTimeout\)\s*\{\s*await response\.clone\(\)\.arrayBuffer\(\);\s*\}/);
  assert.ok(helper.indexOf("await response.clone().arrayBuffer()") < helper.indexOf("return response"));
  assert.match(helper, /finally\s*\{\s*clearTimeout\(timeout\);\s*\}/);

  const providerStart = core.indexOf("async function callNYXProvider(");
  const providerEnd = core.indexOf("/* -------------------------", providerStart);
  const provider = core.slice(providerStart, providerEnd);
  assert.match(provider, /REQUEST_TIMEOUT_MS,\s*true\s*\)/);
});
