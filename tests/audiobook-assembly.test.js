import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workspace = readFileSync(new URL("../src/studios/AudiobookProductionWorkspace.jsx", import.meta.url), "utf8");
const assets = readFileSync(new URL("../src/studios/ProjectAssets.js", import.meta.url), "utf8");
const engine = readFileSync(new URL("../src/studios/AudiobookStudioEngine.js", import.meta.url), "utf8");

test("assemble_audiobook reopens saved chapter WAVs and does not rerun narration", () => {
  assert.match(workspace, /listProjectAssets, saveProjectAsset/);
  assert.match(workspace, /operation\.operation === "assemble_audiobook"/);
  assert.match(workspace, /deliverableType === "audiobook-chapter-wav"/);
  assert.ok(workspace.includes("metadata?.bookTitle || title"));
  assert.ok(workspace.includes("toLowerCase() === nextTitle.toLowerCase()"));
  assert.match(workspace, /chapterAssets[\s\S]*?\.sort\(\(a, b\) => Number\(a\.metadata\?\.chapterIndex/);
  assert.match(workspace, /fetch\(asset\.signedUrl\)/);
  assert.match(workspace, /new Uint8Array\(await response\.arrayBuffer\(\)\)/);
  assert.match(workspace, /combineWavFiles\(chapterBlobs\)/);
  assert.match(workspace, /assembledFromSavedChapters: true/);
  assert.match(assets, /export async function listProjectAssets/);
  assert.match(engine, /export function combineWavFiles/);
  const assembly = workspace.slice(workspace.indexOf('if (operation.operation === "assemble_audiobook")'), workspace.indexOf("const deliverables =", workspace.indexOf('if (operation.operation === "assemble_audiobook")')));
  assert.doesNotMatch(assembly, /requestNarrationPart/);
});
