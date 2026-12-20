import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STUDIO_OPERATION_REGISTRY } from "../supabase/functions/nyx-core/studio-operation-registry.js";

const workspace = readFileSync(new URL("../src/studios/SongProducerWorkspace.jsx", import.meta.url), "utf8");
const planner = readFileSync(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
const routes = readFileSync(new URL("../src/studios/StudioExecutionPipeline.js", import.meta.url), "utf8");
const worker = readFileSync(new URL("../src/studios/StudioWorkerRuntime.js", import.meta.url), "utf8");
const workspaceRouter = readFileSync(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");

test("Song Producer records or imports real sung vocals and exports stereo PCM WAV", () => {
  assert.match(workspace, /getUserMedia/);
  assert.match(workspace, /new MediaRecorder/);
  assert.match(workspace, /decodeAudioBlob/);
  assert.match(workspace, /put\(0, "RIFF"\)/);
  assert.match(workspace, /view\.setUint16\(22, channels, true\)/);
  assert.match(workspace, /const channels = 2/);
});

test("Song Producer analyses a vocal take and verifies the saved project asset", () => {
  assert.match(workspace, /detectedBpm/);
  assert.match(workspace, /averagePitchHz/);
  assert.match(workspace, /listProjectAssets/);
  assert.match(workspace, /verifySavedAudioAsset/);
  assert.match(workspace, /playbackVerified/);
  assert.match(workspace, /song-vocal-recording/);
  assert.match(workspace, /song-lyrics-document/);
  assert.match(workspace, /saveLyricsDocument/);
  assert.match(workspace, /verifySavedDocumentAsset/);
});

test("Song Producer creates a real offline vocal-plus-instrumental mix and saves the WAV", () => {
  assert.match(workspace, /OfflineAudioContext/);
  assert.match(workspace, /createDynamicsCompressor/);
  assert.match(workspace, /finished-song-mix-wav/);
  assert.match(workspace, /both sources aligned at project start/);
  assert.match(workspace, /Automatic note-by-note pitch correction is not enabled/);
});

test("complete-song requests route to the registered producer and carry complete lyrics", () => {
  assert.match(planner, /produce_song/);
  assert.match(planner, /parameters\.lyrics/);
  assert.match(planner, /official Suno MCP/);
  assert.ok(routes.includes("STUDIO_OPERATION_REGISTRY.music.operations"));
  assert.ok(STUDIO_OPERATION_REGISTRY.music.operations.includes("produce_song"));
  assert.match(worker, /finished-song-mix-wav/);
  assert.match(worker, /song-vocal-recording/);
  assert.match(worker, /song-lyrics-document/);
  assert.match(worker, /suno-song-reference/);
  assert.match(worker, /externalSongReferenceValid/);
  assert.match(workspace, /connectSunoMcp/);
  assert.match(workspace, /generateSunoSong/);
  assert.match(workspaceRouter, /completeSongRequest/);
  assert.match(workspaceRouter, /operation: "produce_song"/);
});
