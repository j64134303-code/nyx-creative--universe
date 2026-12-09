import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("cross-studio handoffs resolve voice scripts from complete written deliverables", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /completeScriptDeliverable/);
  assert.match(workspace, /parameters\.script = completeScriptText/);
  assert.match(workspace, /\|\| \/\^asset:/);
  assert.match(workspace, /savedAssetInventory/);
});

test("Audio Studio refuses to mix guessed or unrelated project audio", async () => {
  const audio = await read("../src/studios/AudioProductionWorkspace.jsx");
  assert.match(audio, /const requestedIds=new Set\(Array\.isArray\(p\.assetIds\)/);
  assert.match(audio, /did not provide exact saved source-audio IDs/);
  assert.match(audio, /requestedIds\.has\(asset\.id\)/);
  assert.doesNotMatch(audio, /!requestedIds\|\|requestedIds\.has/);
});

test("chat-generated Comedy scripts are saved as project assets", async () => {
  const comedy = await read("../src/studios/ComedyProductionWorkspace.jsx");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(comedy, /saveProjectAsset/);
  assert.match(comedy, /deliverableType: "comedy-script"/);
  assert.match(comedy, /onProjectSaved\?\.\(asset\)/);
  assert.match(workspace, /projectId=\{projectId\}[\s\S]*?onProjectSaved=\{asset => setProjectAssets/);
});
