import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");

test("archive fallback candidates remain unverified when publisher search fails", () => {
  assert.match(core, /Found archive candidates\\. These remain unverified references/);
  assert.match(core, /requested: true, available: true, verified: false, saved: false,[\\s\\S]{0,180}Found archive candidates/);
});
