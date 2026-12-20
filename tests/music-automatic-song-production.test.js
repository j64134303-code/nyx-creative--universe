import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getStudioExecutionRoute, isStudioDocumentOperation } from "../src/studios/StudioExecutionPipeline.js";

const core = readFileSync(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");

test("complete-song planning requires both a saved song document and a real instrumental arrangement", () => {
  assert.match(core, /AUTOMATIC COMPLETE-SONG RULE:[\\s\\S]{0,1500}plan BOTH write_song and create_beat/);
  assert.match(core, /parameters\\.arrangement=true/);
  assert.match(core, /same brief, genre, mood, tempo and song structure/);
  assert.match(core, /never claim their voice has been recorded, tuned, mixed or mastered/);
});

test("songwriting and instrumental rendering remain separate real Music executors", () => {
  const lyrics = { studioId: "music", operation: "write_song", parameters: {} };
  const instrumental = { studioId: "music", operation: "create_beat", parameters: { arrangement: true } };
  assert.equal(isStudioDocumentOperation(lyrics), true);
  assert.equal(getStudioExecutionRoute(lyrics).component, "StudioDocumentWorkspace");
  assert.equal(getStudioExecutionRoute(instrumental).component, "BeatMakerWorkspace");
  assert.ok(getStudioExecutionRoute(instrumental).operations.includes("create_beat"));
});
