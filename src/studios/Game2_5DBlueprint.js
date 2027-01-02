const isRecord = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isFiniteNumber = value => Number.isFinite(Number(value));

export function validateGame2_5DBlueprint(blueprint, assetManifest = {}) {
  const errors = [];
  const warnings = [];
  if (!isRecord(blueprint)) {
    return { ok: false, errors: ["A structured 2.5D scene blueprint is required."], warnings, objectCount: 0, assetCount: 0 };
  }
  if (Number(blueprint.version) !== 1) errors.push("Scene blueprint version must be 1.");
  if (String(blueprint.dimension || "").toLowerCase() !== "2.5d") errors.push("Scene blueprint dimension must be 2.5d.");
  if (!["perspective", "orthographic", "isometric"].includes(blueprint.projectionMode || "perspective")) errors.push("Projection mode must be perspective, orthographic or isometric.");
  if (!isFiniteNumber(blueprint.width ?? 960) || Number(blueprint.width ?? 960) < 320 || Number(blueprint.width ?? 960) > 4096) errors.push("Scene width must be between 320 and 4096 pixels.");
  if (!isFiniteNumber(blueprint.height ?? 540) || Number(blueprint.height ?? 540) < 180 || Number(blueprint.height ?? 540) > 4096) errors.push("Scene height must be between 180 and 4096 pixels.");
  if (!Array.isArray(blueprint.objects) || blueprint.objects.length < 2) errors.push("The scene must contain a player and at least one world object.");
  if (Array.isArray(blueprint.objects) && blueprint.objects.length > 5000) errors.push("A scene cannot exceed 5,000 objects.");
  if (Array.isArray(blueprint.layers) && blueprint.layers.length > 64) errors.push("A scene cannot exceed 64 depth layers.");

  const objects = Array.isArray(blueprint.objects) ? blueprint.objects : [];
  const ids = new Set();
  for (const [index, object] of objects.entries()) {
    if (!isRecord(object)) {
      errors.push("Scene object " + index + " must be an object.");
      continue;
    }
    const id = String(object.id || "").trim();
    if (!id) errors.push("Scene object " + index + " is missing a stable id.");
    else if (ids.has(id)) errors.push("Scene object id is duplicated: " + id + ".");
    else ids.add(id);
    for (const axis of ["x", "y", "z"]) {
      if (object[axis] != null && !isFiniteNumber(object[axis])) errors.push("Scene object " + (id || index) + " has an invalid " + axis + " coordinate.");
    }
    if (object.width != null && (!isFiniteNumber(object.width) || Number(object.width) <= 0)) errors.push("Scene object " + (id || index) + " has an invalid width.");
    if (object.height != null && (!isFiniteNumber(object.height) || Number(object.height) <= 0)) errors.push("Scene object " + (id || index) + " has an invalid height.");
  }

  const playerId = String(blueprint.playerId || "");
  const player = objects.find(object => object?.id === playerId);
  if (!player) errors.push("The scene must identify a playerId that exists in objects.");
  else {
    if (!isRecord(player.body) || player.body.type !== "dynamic") errors.push("The player must have a dynamic physics body.");
    if (!isRecord(player.controller) || player.controller.enabled === false) errors.push("The player must have an enabled character controller.");
  }

  const assets = Array.isArray(assetManifest.assets) ? assetManifest.assets : [];
  if (assets.length > 1000) errors.push("An asset manifest cannot exceed 1,000 image assets.");
  const audioAssets = Array.isArray(assetManifest.audioAssets) ? assetManifest.audioAssets : [];
  if (audioAssets.length > 200) errors.push("An audio manifest cannot exceed 200 sound assets.");
  const assetIds = new Set();
  let totalInlineBytes = 0;
  for (const [kind, collection] of [["image", assets], ["audio", audioAssets]]) {
    for (const asset of collection) {
      if (!isRecord(asset) || !asset.id || !asset.source) {
        errors.push("Every 2.5D " + kind + " asset needs a stable id and a source.");
        continue;
      }
      const id = String(asset.id);
      if (assetIds.has(id)) errors.push("Asset id is duplicated: " + id + ".");
      assetIds.add(id);
      const source = String(asset.source);
      if (source.startsWith("data:")) totalInlineBytes += source.length;
      else if (/^https?:\/\//i.test(source)) warnings.push("Asset " + id + " is externally hosted and may require a network connection.");
      else errors.push("Asset " + id + " must use a data URI or an HTTP(S) source.");
    }
  }
  if (totalInlineBytes > 25_000_000) errors.push("Inline image and audio assets exceed the 25 MB standalone package limit.");

  const referencedAssets = new Set();
  for (const object of objects) {
    const visual = object?.payload?.visual || object?.payload || {};
    if (visual.assetId) referencedAssets.add(String(visual.assetId));
    for (const clip of Object.values(object?.animations || {})) {
      if (clip?.assetId) referencedAssets.add(String(clip.assetId));
      for (const frame of Array.isArray(clip?.frames) ? clip.frames : []) if (frame?.assetId) referencedAssets.add(String(frame.assetId));
    }
  }
  for (const id of referencedAssets) if (!assetIds.has(id)) errors.push("Scene references missing asset " + id + ".");
  if (!Array.isArray(blueprint.objectives) || blueprint.objectives.length === 0) warnings.push("No structured objectives were supplied; the game will have no objective tracker.");
  if (!Array.isArray(blueprint.layers) || blueprint.layers.length === 0) warnings.push("No explicit depth layers supplied; the runtime will use its standard layer stack.");

  return {
    ok: errors.length === 0,
    errors,
    warnings: [...new Set(warnings)],
    objectCount: objects.length,
    assetCount: assets.length,
    playerId,
    referencedAssetCount: referencedAssets.size,
    estimatedInlineBytes: totalInlineBytes
  };
}
