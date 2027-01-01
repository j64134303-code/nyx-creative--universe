const isRecord = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const words = value => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const hasAny = (value, terms) => terms.some(term => value.includes(term));

/**
 * Strict acceptance profile for creator-generated 2.5D production builds.
 * Generic engine fixtures remain intentionally small; production builds must
 * prove they have real artwork/audio assets, authored animation, depth planes,
 * atmosphere and a gameplay objective linked to an actual interactive target.
 */
export function validateGame2_5DProductionQuality(blueprint, assetManifest = {}, requirements = {}) {
  const errors = [];
  const objects = Array.isArray(blueprint?.objects) ? blueprint.objects : [];
  const layers = Array.isArray(blueprint?.layers) ? blueprint.layers : [];
  const layerIds = layers.map(layer => String(layer?.id || ""));
  const imageAssets = Array.isArray(assetManifest?.assets) ? assetManifest.assets : [];
  const audioAssets = Array.isArray(assetManifest?.audioAssets) ? assetManifest.audioAssets : [];
  const imageIds = new Set(imageAssets.filter(isRecord).map(asset => String(asset.id || "")));
  const player = objects.find(object => object?.id === blueprint?.playerId);
  const semantic = object => words([
    object?.id, object?.name, object?.type, object?.kind,
    ...(Array.isArray(object?.tags) ? object.tags : []),
    object?.payload?.type, object?.payload?.role, object?.payload?.visual?.kind
  ].join(" "));
  const environment = objects.filter(object => object?.id !== blueprint?.playerId && object?.type !== "character").map(semantic).join(" ");
  const animations = isRecord(player?.animations) ? player.animations : {};
  const animationNames = Object.keys(animations).map(words);
  const hasIdle = animationNames.some(name => hasAny(name, ["idle", "stand"]));
  const hasMove = animationNames.some(name => hasAny(name, ["walk", "run", "move"]));
  const playerAssetId = String(player?.payload?.visual?.assetId || "");
  if (!["perspective", "orthographic", "isometric"].includes(String(blueprint?.projectionMode || ""))) errors.push("The scene needs a supported 2.5D projection mode.");
  if (!(Number(blueprint?.width) >= 320 && Number(blueprint?.width) <= 4096 && Number(blueprint?.height) >= 180 && Number(blueprint?.height) <= 4096)) errors.push("The scene needs valid standalone canvas width and height.");
  if (!player || player.body?.type !== "dynamic") errors.push("The human player needs a dynamic physics body.");
  if (!player?.controller?.enabled || !(Number(player.controller.depthSpeed) > 0)) errors.push("The human player needs an enabled controller with positive Z-axis depthSpeed.");
  if (!player?.collider) errors.push("The human player needs a gameplay collider.");
  if (!Number.isFinite(Number(player?.z))) errors.push("The human player needs a numeric Z-depth position.");
  if (blueprint?.camera?.followId !== blueprint?.playerId) errors.push("The scene camera must follow the human player.");
  const bounds = blueprint?.worldBounds;
  if (!bounds || !["left", "right", "top", "bottom", "near", "far"].every(key => Number.isFinite(Number(bounds[key])))) errors.push("The world needs complete numeric bounds including near and far depth.");
  const zPositionedObjects = objects.filter(object => object?.id !== blueprint?.playerId && Number.isFinite(Number(object?.z)));
  if (zPositionedObjects.length < 4) errors.push("At least four world objects need numeric Z-depth positions.");
  const authoredPlayerAsset = playerAssetId && imageIds.has(playerAssetId);
  const clipsUseResolvedAssets = Object.values(animations).every(clip => {
    if (!isRecord(clip)) return false;
    const clipAsset = String(clip.assetId || "");
    const frames = Array.isArray(clip.frames) ? clip.frames : [];
    const frameAssetsValid = frames.length > 0 && frames.every(frame => {
      const id = String(frame?.assetId || clipAsset || playerAssetId);
      return Boolean(id && imageIds.has(id));
    });
    return Boolean((clipAsset && imageIds.has(clipAsset)) || frameAssetsValid);
  });
  const environmentObjects = objects.filter(object =>
    object?.id !== blueprint?.playerId && object?.type !== "character" &&
    Boolean(object?.payload?.visual || object?.payload)
  );
  const environmentHasAuthoredArt = environmentObjects.filter(object => {
    const id = String(object?.payload?.visual?.assetId || "");
    return id && imageIds.has(id);
  }).length >= 4;
  const lightObjects = objects.filter(object => isRecord(object?.light) && Number(object.light.radius) > 0);
  const fog = isRecord(blueprint?.fog) && Number(blueprint.fog.opacity) > 0;
  const audioRoleText = asset => words([asset?.role, ...(Array.isArray(asset?.roles) ? asset.roles : []), asset?.id, asset?.name].join(" "));
  const ambience = audioAssets.some(asset => hasAny(audioRoleText(asset), ["ambience", "ambient", "music", "theme", "wind", "rain", "ocean", "shore"]));
  const footstep = audioAssets.some(asset => hasAny(audioRoleText(asset), ["footstep", "steps", "step"]));
  const requiredWorldElements = Array.isArray(requirements.requiredWorldElements)
    ? requirements.requiredWorldElements.map(item => words(item?.name || item?.label || item)).filter(Boolean)
    : Array.isArray(blueprint?.metadata?.requiredWorldElements)
      ? blueprint.metadata.requiredWorldElements.map(item => words(item?.name || item?.label || item)).filter(Boolean)
      : [];
  const missingWorldElements = requiredWorldElements.filter(element => !environment.includes(element));
  const objectives = Array.isArray(blueprint?.objectives) ? blueprint.objectives : [];
  const linkedObjective = objectives.some(objective => {
    if (!isRecord(objective) || !objective.id || !objective.targetId) return false;
    const target = objects.find(object => object?.id === objective.targetId);
    return Boolean(target && target.interactable === true && String(objective.type || "") === "interact");
  });

  if (objects.length < 10) errors.push("Production scenes must contain at least 10 purposeful world objects, not a minimal test scene.");
  if (!["background", "far", "world", "foreground"].every(id => layerIds.includes(id))) errors.push("Production scenes must define the four ordered depth planes: background, far, world and foreground.");
  if (new Set(layerIds).size !== layerIds.length) errors.push("Depth plane IDs must be unique.");
  if (!authoredPlayerAsset) errors.push("The human player needs a resolved authored image/sprite asset; primitive character shapes are not production art.");
  if (!hasIdle || !hasMove) errors.push("The player needs both idle and walk/run animation clips.");
  if (!clipsUseResolvedAssets) errors.push("Every player animation must reference resolved image assets or sprite frames.");
  if (!environmentHasAuthoredArt) errors.push("At least four creator-specific environment objects need resolved authored visual assets.");
  if (missingWorldElements.length) errors.push("The generated scene is missing creator-requested world elements: " + missingWorldElements.join(", ") + ".");
  if (!fog) errors.push("Atmospheric fog must be configured with visible opacity.");
  if (lightObjects.length === 0) errors.push("The scene needs at least one authored radial light source; ambient darkness alone is not a lighting system.");
  if (audioAssets.length < 2 || !ambience || !footstep) errors.push("Production audio needs at least two real audio assets, including ambience/music and footstep feedback.");
  if (!linkedObjective) errors.push("An interact objective must resolve to an existing interactable target.");
  return {
    ok: errors.length === 0,
    errors,
    evidence: {
      depthLayers: layers.length,
      objectCount: objects.length,
      imageAssetCount: imageAssets.length,
      authoredEnvironmentAssets: environmentObjects.filter(object => imageIds.has(String(object?.payload?.visual?.assetId || ""))).length,
      requiredWorldElements: requiredWorldElements.length,
      missingWorldElements,
      characterAnimationClips: animationNames.length,
      authoredLightSources: lightObjects.length,
      fogEnabled: fog,
      audioAssetCount: audioAssets.length,
      ambienceConfigured: ambience,
      footstepConfigured: footstep,
      linkedObjective
    }
  };
}
