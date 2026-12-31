const isRecord = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const words = value => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const hasAny = (value, terms) => terms.some(term => value.includes(term));

/**
 * Strict acceptance profile for creator-generated 2.5D production builds.
 * The generic engine remains useful for small test fixtures; production builds
 * must prove they contain a real depth scene, authored character behavior,
 * atmosphere, sound and a resolvable gameplay objective.
 */
export function validateGame2_5DProductionQuality(blueprint, assetManifest = {}) {
  const errors = [];
  const objects = Array.isArray(blueprint?.objects) ? blueprint.objects : [];
  const layers = Array.isArray(blueprint?.layers) ? blueprint.layers : [];
  const layerIds = new Set(layers.filter(isRecord).map(layer => String(layer.id || "")));
  const player = objects.find(object => object?.id === blueprint?.playerId);
  const semantic = object => words([
    object?.id, object?.name, object?.type, object?.kind,
    ...(Array.isArray(object?.tags) ? object.tags : []),
    object?.payload?.type, object?.payload?.role, object?.payload?.visual?.kind
  ].join(" "));
  const environment = objects.map(semantic).join(" ");
  const animations = isRecord(player?.animations) ? player.animations : {};
  const animationNames = Object.keys(animations).map(words);
  const animated = animationNames.some(name => hasAny(name, ["idle", "stand"])) &&
    animationNames.some(name => hasAny(name, ["walk", "run", "move"]));
  const hasCharacterArt = Boolean(player && (
    player.payload?.visual?.assetId ||
    player.payload?.visual?.kind === "character" ||
    player.type === "character" ||
    (Array.isArray(player.tags) && player.tags.some(tag => /human|character|player/i.test(String(tag))))
  ));
  const lightObjects = objects.filter(object => isRecord(object?.light) && Number(object.light.radius) > 0);
  const fog = isRecord(blueprint?.fog) && Number(blueprint.fog.opacity) > 0;
  const audioAssets = Array.isArray(assetManifest?.audioAssets) ? assetManifest.audioAssets : [];
  const audioConfigured = audioAssets.length > 0 || isRecord(blueprint?.audio);
  const objectives = Array.isArray(blueprint?.objectives) ? blueprint.objectives : [];
  const linkedObjective = objectives.some(objective => {
    if (!isRecord(objective) || !objective.id || !objective.targetId) return false;
    const target = objects.find(object => object?.id === objective.targetId);
    return Boolean(target && (
      target.interactable === true ||
      ["reach", "collect", "defeat", "custom"].includes(String(objective.type || ""))
    ));
  });

  if (layers.length < 4 || !["background", "far", "world", "foreground"].every(id => layerIds.has(id))) {
    errors.push("Production scenes must define the four ordered depth planes: background, far, world and foreground.");
  }
  if (!hasCharacterArt) errors.push("The player needs authored human/character artwork or an explicit character visual.");
  if (!animated) errors.push("The player needs both idle and walk/run animation clips.");
  if (!hasAny(environment, ["lighthouse"])) errors.push("The world is missing a lighthouse landmark.");
  if (!hasAny(environment, ["shore", "shoreline", "coast", "beach"])) errors.push("The world is missing a shoreline environment feature.");
  if (!hasAny(environment, ["rock", "boulder", "cliff"])) errors.push("The world is missing rocks or cliffs.");
  if (!hasAny(environment, ["tree", "forest", "pine"])) errors.push("The world is missing trees or equivalent vegetation.");
  if (!hasAny(environment, ["beacon", "radio", "transmitter"])) errors.push("The world is missing a radio beacon.");
  if (!fog) errors.push("Atmospheric fog must be configured with visible opacity.");
  if (!(Number(blueprint?.ambientLight) < 1) && lightObjects.length === 0) {
    errors.push("The scene needs environmental lighting: reduced ambient light or authored light sources.");
  }
  if (!audioConfigured) errors.push("A production scene needs an audio asset or explicit audio configuration.");
  if (!linkedObjective) errors.push("At least one objective must resolve to a real target and a supported interaction/reach condition.");
  return {
    ok: errors.length === 0,
    errors,
    evidence: {
      depthLayers: layers.length,
      objectCount: objects.length,
      characterAnimationClips: animationNames.length,
      authoredLightSources: lightObjects.length,
      fogEnabled: fog,
      audioConfigured,
      linkedObjective
    }
  };
}
