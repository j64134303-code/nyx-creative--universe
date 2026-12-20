import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Music verifies the mix and every stem before handoff completion", async () => {
  const source = await readFile(new URL("../src/studios/BeatMakerWorkspace.jsx", import.meta.url), "utf8");
  assert.match(source, /savedAssets\.push\(\.\.\.stemAssets\)/);
  assert.match(source, /for\(const savedAsset of savedAssets\)/);
  assert.ok(source.includes("await confirmStudioAssetHandoff(onProjectSaved,savedAsset,execution.id)"));
  assert.match(source, /await verifyProjectAudioAsset\(savedAsset\)/);
  assert.ok(source.includes("const registered=await confirmStudioAssetHandoff(onProjectSaved,verified,execution.id)"));
  assert.match(source, /playbackVerified!==true/);
});

test("Audiobook waits for chapter and assembled-book asset handoffs before success", async () => {
  const source = await readFile(new URL("../src/studios/AudiobookProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(source, /await confirmStudioAssetHandoff\(onProjectSaved, saved\);/);
  assert.match(source, /await confirmStudioAssetHandoff\(onProjectSaved, asset\);/);
  assert.match(source, /await confirmStudioAssetHandoff\(onProjectSaved, asset\);[\s\S]{0,180}setStatus\("Complete audiobook assembled/);
});
