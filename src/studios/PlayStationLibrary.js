export const PLAYABLE_GAME_TYPES = Object.freeze([
  "playable-html5-game",
  "playable-html5-3d-prototype",
  "playable-html5-adaptation-prototype"
]);

/**
 * Identify a saved browser-game asset independently of its temporary signed URL.
 * Signed URLs expire or can fail to refresh; that must not make a saved game
 * disappear from the user's library. openGame() obtains a fresh URL on demand.
 */
export function isPlayableGameAsset(asset) {
  return asset?.asset_type === "document" &&
    !asset.metadata?.supersededBy &&
    PLAYABLE_GAME_TYPES.includes(asset.metadata?.deliverableType) &&
    /\.html?$/i.test(String(asset.file_name || ""));
}

export function isCompletedGameRelease(asset) {
  return asset?.metadata?.productionComplete === true ||
    asset?.metadata?.releaseStatus === "complete";
}
