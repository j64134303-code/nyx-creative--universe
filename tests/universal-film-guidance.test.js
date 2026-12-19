import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Film production guidance remains available to the universal planner without biasing studio selection", async () => {
  const engine = await readFile(new URL("../src/studios/StudioEngine.js", import.meta.url), "utf8");
  assert.match(engine, /const filmProductionDirective = studio\.id === "film" \? \[/);
  assert.match(engine, /FILM & VIDEO PRODUCTION DIRECTIVE/);
  assert.match(engine, /apply Film-specific production rules only when Film & Video is the planner-selected lead/);
});
