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


const FEATURE_LAYOUT = {
  lighthouse: { id: "lighthouse", name: "Lighthouse", tags: ["lighthouse", "landmark"], x: 420, y: -150, z: -420, width: 220, height: 330, layer: "far", light: { radius: 230, intensity: 0.7, color: "#f4dca0" } },
  shoreline: { id: "shoreline", name: "Shoreline", tags: ["shore", "shoreline", "coast"], x: -250, y: 145, z: 150, width: 430, height: 175, layer: "world" },
  rocks: { id: "rock-cluster", name: "Rocks", tags: ["rocks", "boulders", "terrain"], x: 300, y: 125, z: 210, width: 210, height: 150, layer: "foreground" },
  trees: { id: "coastal-trees", name: "Coastal Trees", tags: ["trees", "vegetation", "forest"], x: -390, y: -105, z: -300, width: 300, height: 290, layer: "far" },
  beacon: { id: "radio-beacon", name: "Radio Beacon", tags: ["radio", "beacon", "objective", "interactable"], x: 180, y: -85, z: -120, width: 112, height: 190, layer: "world", interactable: true, collider: { sensor: true, width: 130, height: 190, depth: 120 }, light: { radius: 175, intensity: 0.95, color: "#ffb35b" } },
  landmark: { id: "primary-landmark", name: "Primary Landmark", tags: ["landmark"], x: 360, y: -120, z: -360, width: 220, height: 300, layer: "far" },
  terrain: { id: "terrain-feature", name: "Terrain Feature", tags: ["terrain"], x: -260, y: 130, z: 160, width: 420, height: 170, layer: "world" },
  vegetation: { id: "vegetation-cluster", name: "Vegetation Cluster", tags: ["vegetation"], x: -390, y: -100, z: -280, width: 290, height: 270, layer: "far" },
  foreground: { id: "foreground-prop", name: "Foreground Prop", tags: ["foreground", "prop"], x: 300, y: 125, z: 210, width: 190, height: 145, layer: "foreground" }
};

function spriteFrames(asset, row) {
  const width = Math.max(4, Math.floor(Number(asset.width) || 1024));
  const height = Math.max(2, Math.floor(Number(asset.height) || 576));
  const frameWidth = Math.max(1, Math.floor(width / 4));
  const frameHeight = Math.max(1, Math.floor(height / 2));
  return Array.from({ length: 4 }, (_, column) => ({
    assetId: String(asset.id),
    rect: { x: column * frameWidth, y: row * frameHeight, width: frameWidth, height: frameHeight },
    duration: 0.14
  }));
}

/**
 * Build a versioned isometric scene from the exact verified image asset IDs
 * handed off by Character Studio. No image IDs, sources or art are fabricated.
 */
export function createGame2_5DSceneBlueprint({ title = "NYX 2.5D Game", brief = "", assetManifest = {} } = {}) {
  const images = Array.isArray(assetManifest.assets) ? assetManifest.assets : [];
  const playerAsset = images.find(asset => String(asset?.role || "") === "player" && asset.id && asset.source);
  const featureAssets = images.filter(asset => String(asset?.role || "").startsWith("feature-") && asset.id && asset.source);
  if (!playerAsset) throw new Error("The 2.5D scene cannot be assembled: the verified human-player sprite asset is missing.");
  if (featureAssets.length < 4) throw new Error("The 2.5D scene cannot be assembled: at least four verified environment artwork assets are required.");

  const usedIds = new Set();
  const objects = [];
  const add = object => {
    if (!object?.id || usedIds.has(object.id)) return;
    usedIds.add(object.id);
    objects.push(object);
  };
  const featureObjects = featureAssets.map((asset, index) => {
    const role = String(asset.role).replace(/^feature-/, "");
    const layout = FEATURE_LAYOUT[role] || {
      id: "environment-" + role.replace(/[^a-z0-9-]/gi, "-"),
      name: String(asset.name || role.replace(/-/g, " ")),
      tags: [role, "environment"],
      x: -320 + index * 150,
      y: 90,
      z: 120 + index * 35,
      width: 190,
      height: 160,
      layer: index % 2 ? "world" : "far"
    };
    const object = {
      ...layout,
      type: "environment",
      tags: [...(Array.isArray(layout.tags) ? layout.tags : []), "environment", role],
      payload: { visual: { kind: "image", assetId: String(asset.id), opacity: 1 } },
      shadow: { opacity: 0.32, scaleX: 0.9, scaleY: 0.2 }
    };
    if (role === "beacon") {
      object.interactable = true;
      object.collider = layout.collider || { sensor: true, width: 130, height: 190, depth: 120 };
      object.light = layout.light || { radius: 160, intensity: 0.9, color: "#ffd18a" };
    }
    add(object);
    return object;
  });
  const beacon = featureObjects.find(object => object.id === "radio-beacon") || featureObjects.find(object => object.interactable) || featureObjects[0];
  if (!beacon) throw new Error("The 2.5D scene needs a verified environment landmark for its interact objective.");
  beacon.interactable = true;
  beacon.collider = beacon.collider || { sensor: true, width: Math.max(90, beacon.width * 0.7), height: Math.max(100, beacon.height), depth: 120 };
  beacon.light = beacon.light || { radius: 150, intensity: 0.8, color: "#ffd18a" };

  const playerWidth = Number(playerAsset.width) || 1024;
  const playerHeight = Number(playerAsset.height) || 576;
  add({
    id: "player",
    name: "Human Player",
    type: "character",
    x: 0, y: 0, z: 0,
    width: 76, height: 150,
    layer: "world",
    body: { type: "dynamic", gravityScale: 0, mass: 1, friction: 0.84, maxSpeed: 420 },
    controller: { enabled: true, speed: 260, depthSpeed: 230, airControl: 1 },
    collider: { width: 42, height: 118, depth: 54, depthTolerance: 90 },
    payload: { visual: { kind: "image", assetId: String(playerAsset.id) } },
    animations: {
      idle: { assetId: String(playerAsset.id), frameRate: 3, loop: true, frames: spriteFrames(playerAsset, 0) },
      walk: { assetId: String(playerAsset.id), frameRate: 8, loop: true, frames: spriteFrames(playerAsset, 1) }
    },
    animation: { name: "idle", loop: true },
    shadow: { opacity: 0.38, scaleX: 0.65, scaleY: 0.18 }
  });

  add({
    id: "distant-island-ridge", name: "Distant Island Ridge", type: "environment",
    x: 0, y: 155, z: -650, width: 1280, height: 270, layer: "background",
    payload: { visual: { kind: "polygon", color: "#253746", points: [[-640, 90], [-510, -10], [-360, 42], [-190, -72], [0, 24], [160, -80], [340, 18], [500, -24], [640, 80], [640, 180], [-640, 180]] } },
    opacity: 0.72
  });
  add({
    id: "broken-pier", name: "Broken Shore Pier", type: "prop", tags: ["pier", "wood", "shore"],
    x: -40, y: 105, z: 110, width: 220, height: 34, layer: "world",
    collider: { width: 210, height: 22, depth: 36 },
    payload: { visual: { kind: "polygon", color: "#594b43", stroke: "#b59b78", lineWidth: 3, points: [[-110, -10], [90, -10], [110, 4], [75, 15], [-100, 12]] } }
  });
  add({
    id: "driftwood", name: "Driftwood", type: "prop", tags: ["driftwood", "shore"],
    x: -180, y: 70, z: 250, width: 110, height: 24, layer: "foreground",
    payload: { visual: { kind: "polygon", color: "#8a735b", stroke: "#c5a989", lineWidth: 2, points: [[-55, 2], [-20, -10], [55, 0], [34, 10], [-45, 9]] } }
  });
  add({
    id: "signal-cable", name: "Beacon Signal Cable", type: "prop", tags: ["cable", "radio", "beacon"],
    x: 85, y: 20, z: 45, width: 180, height: 12, layer: "world",
    payload: { visual: { kind: "line", color: "#8d7770", stroke: "#8d7770", lineWidth: 4 } }
  });
  add({
    id: "foreground-mist", name: "Foreground Mist", type: "atmosphere", tags: ["fog", "mist"],
    x: 0, y: 250, z: 420, width: 1280, height: 170, layer: "foreground",
    opacity: 0.3,
    payload: { visual: { kind: "ellipse", color: "#b7c6ca", opacity: 0.18 } }
  });

  const imageIds = new Set(images.map(asset => String(asset.id)));
  if (!imageIds.has(String(playerAsset.id)) || featureObjects.some(object => !imageIds.has(String(object.payload?.visual?.assetId || "")))) {
    throw new Error("The 2.5D scene references an image that is not present in its verified asset manifest.");
  }
  return {
    version: 1,
    dimension: "2.5d",
    width: 1280,
    height: 720,
    projectionMode: "isometric",
    camera: { x: 0, y: 0, z: 0, focalLength: 760, zoom: 0.92, smoothing: 0.16, followId: "player", lookAhead: 0.1 },
    gravity: 0,
    worldBounds: { left: -850, right: 850, top: -500, bottom: 500, near: -900, far: 900 },
    ambientLight: 0.36,
    background: "#101b28",
    fog: { color: "#a8b8c0", opacity: 0.34, depth: 0.82 },
    interactionRadius: 190,
    layers: [
      { id: "background", depth: 680, parallax: 0.16, order: 0, opacity: 1 },
      { id: "far", depth: 360, parallax: 0.42, order: 1, opacity: 1 },
      { id: "world", depth: 0, parallax: 1, order: 2, opacity: 1 },
      { id: "foreground", depth: -170, parallax: 1.08, order: 3, opacity: 0.96 }
    ],
    playerId: "player",
    objects,
    objectives: [{
      id: "activate-radio-beacon",
      title: "Reach and activate the radio beacon",
      description: "Cross the island, reach the beacon and interact to send a distress signal.",
      type: "interact",
      targetId: beacon.id,
      completed: false
    }],
    metadata: {
      title: String(title || "NYX 2.5D Game"),
      creatorBrief: String(brief || "").slice(0, 5000),
      sceneBuilder: "NYX deterministic 2.5D scene assembler",
      verifiedImageAssetIds: [String(playerAsset.id), ...featureObjects.map(object => String(object.payload.visual.assetId))]
    }
  };
}
