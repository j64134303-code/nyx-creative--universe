import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("live studio assets use the universal output contract before the next studio starts", async () => {
  const source = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(source, /artifactContractVersion:\s*PRODUCTION_CONTRACT_VERSION/);
  assert.match(source, /ownerStudioId:\s*savedStudioId/);
  assert.match(source, /outputStatus:\s*"needs_review"/);
  assert.match(source, /completionStatus:\s*"artifact_saved"/);
  assert.match(source, /artifact_contract_failed/);
  assert.match(source, /handoffReady:\s*artifactValidation\.handoffReady/);
  assert.match(source, /upstreamAssetIds/);
  assert.match(source, /\.update\(\{ metadata: nextMetadata \}\)/);
  assert.match(source, /Independent stages will continue; dependent stages will be skipped/);
});

test("each downstream operation receives exact saved upstream asset IDs and a manifest", async () => {
  const source = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(source, /const upstreamAssets = selectStudioHandoffAssets\(/);
  assert.match(source, /parameters\.upstreamAssetIds =/);
  assert.match(source, /handoffAssets: upstreamAssetManifest/);
  assert.match(source, /orderStudioOperations\([\s\S]*?ledgerOperations\.filter\([\s\S]*?studioOrder\s*\)/);
});


test("direct Film exports, visuals, audio and imported footage also use the central contract", async () => {
  const source = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(source, /onSaveExport=\{async file => \{[\s\S]*?await handleStudioProjectAssetSaved\(saved\)/);
  assert.match(source, /onSaveVisual=\{async \(file, metadata\) => \{[\s\S]*?await handleStudioProjectAssetSaved\(saved\)/);
  assert.match(source, /onSaveAudio=\{async \(file, metadata\) => \{[\s\S]*?await handleStudioProjectAssetSaved\(saved\)/);
  assert.match(source, /await handleStudioProjectAssetSaved\(importedAsset\)/);
  assert.match(source, /await handleStudioProjectAssetSaved\(saved\);[\s\S]*?const refreshed = await listProjectAssets/);
});


test("Character Studio identity references are persisted under the same universal asset contract", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /ownerStudioId: imageMode \? "film" : "characters"/);
  assert.match(core, /identityReference: true/);
  assert.match(core, /completionStatus: "completed"/);
  assert.match(core, /upstreamAssetIds: referenceIds/);
});
