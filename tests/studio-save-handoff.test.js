import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const files = {
  marketing: "../src/studios/MarketingProductionWorkspace.jsx",
  comedy: "../src/studios/ComedyProductionWorkspace.jsx",
  animation: "../src/studios/AnimationProductionWorkspace.jsx",
  research: "../src/studios/ResearchProductionWorkspace.jsx"
};

for (const [studio, path] of Object.entries(files)) {
  test(studio + " waits for project asset refresh before confirming chat deliverables", async () => {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    assert.match(source, /await confirmStudioAssetHandoff\(onProjectSaved, asset(?:,\s*execution\.id)?\);/);
  });
}
