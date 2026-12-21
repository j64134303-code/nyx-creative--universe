import test from "node:test";
import assert from "node:assert/strict";
import { isPlayableGameAsset, isCompletedGameRelease } from "../src/studios/PlayStationLibrary.js";

test("saved HTML5 games remain in the library when a signed URL is unavailable", () => {
  const asset = {
    asset_type: "document",
    file_name: "Coin-Quest.html",
    signedUrl: null,
    metadata: { deliverableType: "playable-html5-game" }
  };
  assert.equal(isPlayableGameAsset(asset), true);
});

test("only registered HTML game deliverables qualify for the game library", () => {
  assert.equal(isPlayableGameAsset({
    asset_type: "document", file_name: "notes.html",
    metadata: { deliverableType: "document" }
  }), false);
  assert.equal(isPlayableGameAsset({
    asset_type: "document", file_name: "Coin-Quest.txt",
    metadata: { deliverableType: "playable-html5-game" }
  }), false);
  assert.equal(isPlayableGameAsset({
    asset_type: "audio", file_name: "Coin-Quest.html",
    metadata: { deliverableType: "playable-html5-game" }
  }), false);
});

test("release status remains separate from playable-library visibility", () => {
  const game = {
    asset_type: "document",
    file_name: "Coin-Quest.html",
    metadata: { deliverableType: "playable-html5-game", outputStatus: "needs_review" }
  };
  assert.equal(isPlayableGameAsset(game), true);
  assert.equal(isCompletedGameRelease(game), false);
});
