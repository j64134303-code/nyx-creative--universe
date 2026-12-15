import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const cases = [
  ["Game", "../src/studios/GameProductionWorkspace.jsx", /\.then\(async asset=>\{await confirmStudioAssetHandoff\(onProjectSaved, asset,execution\.id\);/],
  ["Audio", "../src/studios/AudioProductionWorkspace.jsx", /await confirmStudioAssetHandoff\(onProjectSaved, asset\);setStatus\("Stereo mix saved/],
  ["Voice", "../src/studios/VoiceProductionWorkspace.jsx", /await confirmStudioAssetHandoff\(onProjectSaved, asset\);setStatus\("Voice performance saved/],
  ["Music", "../src/studios/BeatMakerWorkspace.jsx", /await confirmStudioAssetHandoff\(onProjectSaved, asset\);/],
  ["Audiobook", "../src/studios/AudiobookProductionWorkspace.jsx", /await confirmStudioAssetHandoff\(onProjectSaved, saved\);/]
];

for (const [studio, path, pattern] of cases) {
  test(studio + " waits for saved asset registration before reporting completion", async () => {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    assert.match(source, pattern);
  });
}
