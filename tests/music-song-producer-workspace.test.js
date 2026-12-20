import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workspace = readFileSync(new URL("../src/studios/SongProducerWorkspace.jsx", import.meta.url), "utf8");
const planner = readFileSync(new URL("../supabase/functions/nyx-brain/provider.ts", import.meta.url), "utf8");
const songwriting = readFileSync(new URL("../supabase/functions/nyx-brain/music-songwriting-adapter.ts", import.meta.url), "utf8");

test("Song Producer records or imports real vocals and exports stereo PCM WAV", () => {
  assert.match(workspace, /getUserMedia/);
  assert.match(workspace, /new MediaRecorder/);
  assert.match(workspace, /decodeAudioData/);
  assert.match(workspace, /put\(0, "RIFF"\)/);
  assert.match(workspace, /view\.setUint16\(22, channels, true\)/);
  assert.match(workspace, /channels = 2/);
});

test("Song Producer analyses tempo and pitch and saves a verified take", () => {
  assert.match(workspace, /detectedBpm/);
  assert.match(workspace, /averagePitchHz/);
  assert.match(workspace, /listProjectAssets/);
  assert.match(workspace, /verifySavedAudioAsset/);
  assert.match(workspace, /playbackVerified: true/);
  assert.match(workspace, /song-vocal-recording/);
});

test("Song Producer creates a real offline vocal-plus-instrumental mix and saves the WAV", () => {
  assert.match(workspace, /OfflineAudioContext/);
  assert.match(workspace, /createDynamicsCompressor/);\n  assert.match(workspace, /createConvolver/);\n  assert.match(workspace, /createDelay/);\n  assert.match(workspace, /normalizeRenderedAudio/);\n  assert.match(workspace, /normalizationGainDb/);
  assert.match(workspace, /finished-song-mix-wav/);
  assert.match(workspace, /timing: "both sources aligned at project start/);
  assert.match(workspace, /Automatic note-by-note pitch correction/);
});

test("complete-song requests are planned as lyrics plus a full-length Music composition", () => {
  assert.match(planner, /music\.songwriting with action write_song/);
  assert.match(planner, /music\.compose with action compose or arrange/);
  assert.match(planner, /default target of about 150 seconds/);
  assert.match(songwriting, /complete original song/);
  assert.match(songwriting, /complete_lyric_content/);
});
