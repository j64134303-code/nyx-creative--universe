import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Music waits for the mix and every saved stem to enter Project Files", async () => {
  const source = await readFile(new URL("../src/studios/BeatMakerWorkspace.jsx", import.meta.url), "utf8");
  assert.match(source, /await confirmStudioAssetHandoff\(onProjectSaved, asset\);/);
  assert.match(source, /for\(const stemAsset of stemAssets\)await confirmStudioAssetHandoff\(onProjectSaved, stemAsset\);/);
  assert.match(source, /await confirmStudioAssetHandoff\(onProjectSaved, asset\);[\s\S]{0,700}for\(const stemAsset/);
});

test("Audiobook waits for chapter and assembled-book asset handoffs before success", async () => {
  const source = await readFile(new URL("../src/studios/AudiobookProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(source, /await confirmStudioAssetHandoff\(onProjectSaved, saved\);/);
  assert.match(source, /await confirmStudioAssetHandoff\(onProjectSaved, asset\);/);
  assert.match(source, /await confirmStudioAssetHandoff\(onProjectSaved, asset\);[\s\S]{0,180}setStatus\("Complete audiobook assembled/);
});
