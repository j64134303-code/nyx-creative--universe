import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");

test("archive fallback candidates remain unverified when publisher search fails", () => {
  assert.ok(core.includes("Found archive candidates. These remain unverified references"));
  assert.ok(core.includes("requested: true, available: true, verified: false, saved: false,"));
  const fallback = core.slice(core.indexOf("Found archive candidates. These remain unverified references") - 180);
  assert.match(fallback, /verified: false, saved: false/);
});
