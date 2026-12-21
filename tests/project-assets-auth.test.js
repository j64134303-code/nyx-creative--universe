import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("project asset owner verification refreshes expired sessions without trusting local session user data", async () => {
  const source = await readFile(new URL("../src/studios/ProjectAssets.js", import.meta.url), "utf8");
  assert.match(source, /supabase\.auth\.getUser\(\)/);
  assert.match(source, /supabase\.auth\.refreshSession\(\)/);
  assert.match(source, /server-confirmed user returned by Auth/);
  assert.match(source, /const retry = await supabase\.auth\.getUser\(\)/);
  assert.doesNotMatch(source, /getSession\(\).*?session\.user/s);
});
