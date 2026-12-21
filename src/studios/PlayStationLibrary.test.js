import test from "node:test";
import assert from "node:assert/strict";
import { isPlayableGameAsset, isCompletedGameRelease } from "./PlayStationLibrary.js";

test("Play Station only lists saved standalone playable HTML game assets", () => {
  const base = { asset_type: "document", file_name: "Adventure.html", signedUrl: "https://example.test/game", metadata: { deliverableType: "playable-html5-game" } };
  assert.equal(isPlayableGameAsset(base), true);
  // Signed URLs are temporary; the library obtains a fresh one when a game is opened.
  assert.equal(isPlayableGameAsset({ ...base, signedUrl: null }), true);
  assert.equal(isPlayableGameAsset({ ...base, metadata: { ...base.metadata, supersededBy: "new-build-id" } }), false);
  assert.equal(isPlayableGameAsset({ ...base, metadata: { deliverableType: "game-player-guide" } }), false);
  assert.equal(isPlayableGameAsset({ ...base, file_name: "notes.md" }), false);
  assert.equal(isPlayableGameAsset({ ...base, asset_type: "image" }), false);
});

test("Play Station never presents a prototype as a completed release", () => {
  const prototype = { metadata: { deliverableType: "playable-html5-3d-prototype", prototypeOnly: true } };
  assert.equal(isCompletedGameRelease(prototype), false);
  assert.equal(isCompletedGameRelease({ metadata: { releaseStatus: "complete" } }), true);
  assert.equal(isCompletedGameRelease({ metadata: { productionComplete: true } }), true);
  assert.equal(isCompletedGameRelease({ metadata: { deliverableType: "playable-html5-game" } }), false);
});
