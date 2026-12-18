import test from "node:test";
import assert from "node:assert/strict";
import { assessGameRelease, createGameReleaseMetadata, GAME_RELEASE_CHECKS, GAME_RELEASE_REQUIRED_DOCUMENTS } from "./GameReleaseGate.js";

const game = {
  asset_type: "document",
  file_name: "finished-game.html",
  signedUrl: "https://example.test/game",
  metadata: { deliverableType: "playable-html5-game", prototypeOnly: false }
};
const docs = GAME_RELEASE_REQUIRED_DOCUMENTS.map(deliverableType => ({ asset_type: "document", metadata: { deliverableType } }));
const allChecks = Object.fromEntries(GAME_RELEASE_CHECKS.map(item => [item.id, true]));

test("release gate blocks prototypes and missing project documents", () => {
  const result = assessGameRelease({ gameAsset: { ...game, metadata: { ...game.metadata, prototypeOnly: true } }, projectAssets: docs, checks: allChecks });
  assert.equal(result.ready, false);
  assert.ok(result.reasons.some(reason => reason.includes("prototype")));
  const missing = assessGameRelease({ gameAsset: game, projectAssets: docs.slice(1), checks: allChecks });
  assert.equal(missing.ready, false);
  assert.ok(missing.missingDocuments.includes("game-project-spec"));
});

test("release gate requires every creator verification and a valid standalone game", () => {
  const result = assessGameRelease({ gameAsset: game, projectAssets: docs, checks: allChecks });
  assert.equal(result.ready, true);
  assert.equal(assessGameRelease({ gameAsset: { ...game, signedUrl: null }, projectAssets: docs, checks: allChecks }).ready, false);
  const partial = { ...allChecks, "target-device-test": false };
  assert.equal(assessGameRelease({ gameAsset: game, projectAssets: docs, checks: partial }).ready, false);
});

test("original games do not require the adaptation-only rights clearance check", () => {
  const checks = { ...allChecks, "rights-review-cleared": false };
  assert.equal(assessGameRelease({ gameAsset: game, projectAssets: docs, checks }).ready, true);
});

test("commercial adaptation rights must be cleared before release", () => {
  const adaptation = { ...game, metadata: { ...game.metadata, rightsReviewRequired: true, rightsReviewStatus: "pending" } };
  const pendingChecks = { ...allChecks, "rights-review-cleared": false };
  assert.equal(assessGameRelease({ gameAsset: adaptation, projectAssets: docs, checks: pendingChecks }).ready, false);
  const cleared = { ...adaptation, metadata: { ...adaptation.metadata, rightsReviewStatus: "cleared" } };
  assert.equal(assessGameRelease({ gameAsset: cleared, projectAssets: docs, checks: allChecks }).ready, true);
});

test("release metadata records an explicit creator checklist and completion state", () => {
  const metadata = createGameReleaseMetadata(allChecks, "2026-12-18T00:00:00.000Z");
  assert.equal(metadata.productionComplete, true);
  assert.equal(metadata.releaseStatus, "complete");
  assert.equal(metadata.releaseChecklist["complete-playthrough"], true);
  assert.equal(metadata.rightsReviewStatus, "cleared");
  assert.equal(metadata.releaseVerifiedAt, "2026-12-18T00:00:00.000Z");
});
