import { isPlayableGameAsset } from "./PlayStationLibrary.js";

export const GAME_RELEASE_REQUIRED_DOCUMENTS = Object.freeze([
  "game-project-spec",
  "game-production-blueprint",
  "game-player-guide",
  "game-publishing-plan"
]);

export const GAME_RELEASE_CHECKS = Object.freeze([
  { id: "complete-playthrough", label: "I played the game from start to finish and its main objectives and endings work." },
  { id: "mechanics-verified", label: "The requested mechanics, levels, interactions and progression work as described." },
  { id: "controls-and-guide", label: "The controls, accessibility options and player guide are accurate." },
  { id: "assets-and-rights", label: "Required assets are present and I have the rights or permissions needed to distribute them." },
  { id: "rights-review-cleared", label: "For adapted or protected source material, I have documented the licence or written permission and confirmed distribution is allowed." },
  { id: "target-device-test", label: "I tested the game on its intended device(s) and checked performance and usability." }
]);

export function assessGameRelease({ gameAsset, projectAssets = [], checks = {} } = {}) {
  const reasons = [];
  if (!isPlayableGameAsset(gameAsset)) reasons.push("A saved, accessible standalone HTML5 game build is required.");
  if (gameAsset?.metadata?.prototypeOnly === true) reasons.push("This build is marked as a prototype and still needs its required engine or production work.");
  if (gameAsset?.metadata?.rightsReviewRequired === true && checks["rights-review-cleared"] !== true && gameAsset?.metadata?.rightsReviewStatus !== "cleared") reasons.push("Source-material rights review must be explicitly cleared before release.");
  const fileBase = String(gameAsset?.file_name || "").replace(/\.html?$/i, "").replace(/-(?:2d|3d|adaptation)-prototype$/i, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const gameTitle = String(gameAsset?.metadata?.title || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const relevantDocuments = projectAssets.filter(asset => {
    if (asset?.asset_type !== "document" || !asset.metadata?.deliverableType) return false;
    const docTitle = String(asset.metadata?.title || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
    if (!docTitle) return true;
    return docTitle === (gameTitle || fileBase);
  });
  const available = new Set(relevantDocuments.map(asset => asset.metadata?.deliverableType).filter(Boolean));
  const missingDocuments = GAME_RELEASE_REQUIRED_DOCUMENTS.filter(type => !available.has(type));
  if (missingDocuments.length) reasons.push("Required Game Studio documents are missing: " + missingDocuments.join(", ") + ".");
  const requiredChecks = GAME_RELEASE_CHECKS.filter(item => item.id !== "rights-review-cleared" || gameAsset?.metadata?.rightsReviewRequired === true);
  const missingChecks = requiredChecks.filter(item => checks[item.id] !== true).map(item => item.id);
  if (missingChecks.length) reasons.push("Creator release checks are not complete.");
  return {
    ready: reasons.length === 0,
    reasons,
    missingDocuments,
    missingChecks
  };
}

export function createGameReleaseMetadata(checks, releasedAt = new Date().toISOString()) {
  return {
    productionComplete: true,
    releaseStatus: "complete",
    ...(checks?.["rights-review-cleared"] === true ? { rightsReviewStatus: "cleared" } : {}),
    releaseVerifiedAt: releasedAt,
    releaseChecklist: Object.fromEntries(GAME_RELEASE_CHECKS.map(item => [item.id, checks?.[item.id] === true]))
  };
}
