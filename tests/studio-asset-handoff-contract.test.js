import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("live studio assets use the universal output contract before the next studio starts", async () => {
  const source = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(source, /artifactContractVersion:\s*1/);
  assert.match(source, /ownerStudioId:\s*savedStudioId/);
  assert.match(source, /outputStatus:\s*"needs_review"/);
  assert.match(source, /handoffReady:\s*true/);
  assert.match(source, /upstreamAssetIds/);
  assert.match(source, /\.update\(\{ metadata: nextMetadata \}\)/);
  assert.match(source, /The next studio was not started/);
});

test("each downstream operation receives exact saved upstream asset IDs and a manifest", async () => {
  const source = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(source, /const upstreamAssets = queue\.savedAssets\.filter/);
  assert.match(source, /parameters\.upstreamAssetIds =/);
  assert.match(source, /handoffAssets: upstreamAssetManifest/);
  assert.match(source, /const studioOrder = \["research", "books", "voice", "music", "audio", "animation", "comedy", "games", "audiobooks", "marketing"\]/);
});
