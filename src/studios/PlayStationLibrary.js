export const PLAYABLE_GAME_TYPES = Object.freeze([
  "playable-html5-game",
  "playable-html5-3d-prototype",
  "playable-html5-adaptation-prototype"
]);

export function isPlayableGameAsset(asset) {
  return asset?.asset_type === "document" &&
    PLAYABLE_GAME_TYPES.includes(asset.metadata?.deliverableType) &&
    Boolean(asset.signedUrl) &&
    /\.html?$/i.test(String(asset.file_name || ""));
}

export function isCompletedGameRelease(asset) {
  return asset?.metadata?.productionComplete === true ||
    asset?.metadata?.releaseStatus === "complete";
}
