import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Game Studio does not pass test_game when it only reopens a saved file", async () => {
  const source = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  const start = source.indexOf('if(op.operation==="test_game"){');
  const end = source.indexOf("  const next={title:", start);
  assert.ok(start >= 0 && end > start, "test_game operation block must exist");
  const testBlock = source.slice(start, end);
  assert.match(testBlock, /setManualTestSession\(/);
  assert.match(testBlock, /NYX has not marked the test complete/);
  assert.doesNotMatch(testBlock, /onOperationCompleted\?\./);
  assert.match(source, /creator-attested-manual-playthrough/);
  assert.match(source, /completedFromStartToFinish:true/);
  assert.match(source, /I played it from start to finish and it passed/);
});

test("manual playtest evidence is retained in the execution ledger", async () => {
  const source = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(source, /manualPlaytestEvidence: result\.manualPlaytestEvidence/);
  assert.match(source, /operation\.operation === "test_game" \? 600000/);
});
