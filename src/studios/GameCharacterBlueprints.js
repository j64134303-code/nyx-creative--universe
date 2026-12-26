/**
 * NYX character blueprint and animation foundation.
 * Creates renderer-neutral skeletal rig metadata and sampleable keyframe poses.
 * A renderer/asset pipeline is still required to skin meshes and play these poses.
 */
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clean = (value, max = 80) => String(value ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const vec3 = value => ({
  x: finite(value?.x), y: finite(value?.y), z: finite(value?.z)
});
const bone = (id, parent, role, position = {}) => ({
  id, parent, role, rest: { position: vec3(position), rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 } }
});

const RIGS = Object.freeze({
  humanoid: [
    bone("root", null, "root"), bone("pelvis", "root", "hips", { y: 0.9 }),
    bone("spine", "pelvis", "spine", { y: 0.35 }), bone("chest", "spine", "chest", { y: 0.35 }),
    bone("neck", "chest", "neck", { y: 0.3 }), bone("head", "neck", "head", { y: 0.22 }),
    bone("left-upper-arm", "chest", "arm", { x: -0.28, y: 0.2 }), bone("left-lower-arm", "left-upper-arm", "forearm", { y: -0.35 }), bone("left-hand", "left-lower-arm", "hand", { y: -0.32 }),
    bone("right-upper-arm", "chest", "arm", { x: 0.28, y: 0.2 }), bone("right-lower-arm", "right-upper-arm", "forearm", { y: -0.35 }), bone("right-hand", "right-lower-arm", "hand", { y: -0.32 }),
    bone("left-upper-leg", "pelvis", "leg", { x: -0.14, y: -0.12 }), bone("left-lower-leg", "left-upper-leg", "shin", { y: -0.45 }), bone("left-foot", "left-lower-leg", "foot", { y: -0.42, z: 0.08 }),
    bone("right-upper-leg", "pelvis", "leg", { x: 0.14, y: -0.12 }), bone("right-lower-leg", "right-upper-leg", "shin", { y: -0.45 }), bone("right-foot", "right-lower-leg", "foot", { y: -0.42, z: 0.08 })
  ],
  quadruped: [
    bone("root", null, "root"), bone("spine", "root", "spine", { y: 0.9 }), bone("chest", "spine", "chest", { y: 0.1 }),
    bone("neck", "chest", "neck", { z: 0.35 }), bone("head", "neck", "head", { z: 0.3 }), bone("tail", "spine", "tail", { z: -0.45 }),
    bone("front-left-upper", "chest", "leg", { x: -0.2, z: 0.2 }), bone("front-left-lower", "front-left-upper", "limb", { y: -0.35 }),
    bone("front-right-upper", "chest", "leg", { x: 0.2, z: 0.2 }), bone("front-right-lower", "front-right-upper", "limb", { y: -0.35 }),
    bone("rear-left-upper", "spine", "leg", { x: -0.2, z: -0.3 }), bone("rear-left-lower", "rear-left-upper", "limb", { y: -0.35 }),
    bone("rear-right-upper", "spine", "leg", { x: 0.2, z: -0.3 }), bone("rear-right-lower", "rear-right-upper", "limb", { y: -0.35 })
  ],
  avian: [
    bone("root", null, "root"), bone("body", "root", "body", { y: 0.7 }), bone("neck", "body", "neck", { y: 0.25 }),
    bone("head", "neck", "head", { y: 0.2 }), bone("beak", "head", "beak", { z: 0.15 }),
    bone("left-wing", "body", "wing", { x: -0.35 }), bone("left-wing-tip", "left-wing", "wing-tip", { x: -0.35 }),
    bone("right-wing", "body", "wing", { x: 0.35 }), bone("right-wing-tip", "right-wing", "wing-tip", { x: 0.35 }),
    bone("tail", "body", "tail", { z: -0.3 }), bone("left-leg", "body", "leg", { x: -0.12, y: -0.4 }), bone("right-leg", "body", "leg", { x: 0.12, y: -0.4 })
  ],
  serpentine: [
    bone("root", null, "root"), bone("body-01", "root", "body", { y: 0.3 }), bone("body-02", "body-01", "body", { z: -0.25 }),
    bone("body-03", "body-02", "body", { z: -0.25 }), bone("body-04", "body-03", "body", { z: -0.25 }),
    bone("neck", "body-01", "neck", { z: 0.25 }), bone("head", "neck", "head", { z: 0.2 })
  ],
  insectoid: [
    bone("root", null, "root"), bone("thorax", "root", "body", { y: 0.7 }), bone("head", "thorax", "head", { y: 0.3 }),
    bone("abdomen", "thorax", "body", { z: -0.3 }), bone("left-wing", "thorax", "wing", { x: -0.25 }),
    bone("right-wing", "thorax", "wing", { x: 0.25 }),
    bone("left-front-leg", "thorax", "leg", { x: -0.2, z: 0.15 }), bone("left-mid-leg", "thorax", "leg", { x: -0.2 }),
    bone("left-rear-leg", "abdomen", "leg", { x: -0.2, z: -0.15 }), bone("right-front-leg", "thorax", "leg", { x: 0.2, z: 0.15 }),
    bone("right-mid-leg", "thorax", "leg", { x: 0.2 }), bone("right-rear-leg", "abdomen", "leg", { x: 0.2, z: -0.15 })
  ],
  aquatic: [
    bone("root", null, "root"), bone("spine", "root", "spine", { y: 0.6 }), bone("head", "spine", "head", { z: 0.3 }),
    bone("tail-base", "spine", "tail", { z: -0.3 }), bone("tail-fin", "tail-base", "fin", { z: -0.3 }),
    bone("left-fin", "spine", "fin", { x: -0.25 }), bone("right-fin", "spine", "fin", { x: 0.25 }),
    bone("dorsal-fin", "spine", "fin", { y: 0.2 })
  ]
});

const CLIP_LIBRARY = Object.freeze({
  idle: { duration: 2, loop: true, channels: { spine: { rotation: { x: 0.025 } }, head: { rotation: { y: 0.035 } } } },
  walk: { duration: 1, loop: true, channels: { "left-upper-leg": { rotation: { x: 0.55 } }, "right-upper-leg": { rotation: { x: -0.55 } }, "left-upper-arm": { rotation: { x: -0.35 } }, "right-upper-arm": { rotation: { x: 0.35 } }, tail: { rotation: { y: 0.12 } } } },
  run: { duration: 0.65, loop: true, channels: { "left-upper-leg": { rotation: { x: 0.9 } }, "right-upper-leg": { rotation: { x: -0.9 } }, "left-upper-arm": { rotation: { x: -0.7 } }, "right-upper-arm": { rotation: { x: 0.7 } }, spine: { rotation: { x: -0.12 } }, tail: { rotation: { y: 0.22 } } } },
  jump: { duration: 0.9, loop: false, channels: { root: { position: { y: 0.8 } }, "left-upper-leg": { rotation: { x: -0.6 } }, "right-upper-leg": { rotation: { x: -0.6 } }, "left-upper-arm": { rotation: { x: -0.9 } }, "right-upper-arm": { rotation: { x: -0.9 } } } },
  attack: { duration: 0.55, loop: false, channels: { spine: { rotation: { y: -0.45 } }, "right-upper-arm": { rotation: { x: -1.15, z: -0.2 } }, "right-lower-arm": { rotation: { x: -0.8 } } } },
  hit: { duration: 0.35, loop: false, channels: { spine: { rotation: { x: -0.25 } }, head: { rotation: { x: 0.2 } } } },
  death: { duration: 1.2, loop: false, channels: { root: { rotation: { z: 1.45 } }, spine: { rotation: { x: 0.8 } } } },
  fly: { duration: 0.7, loop: true, channels: { "left-wing": { rotation: { z: 0.75 } }, "right-wing": { rotation: { z: -0.75 } }, "left-wing-tip": { rotation: { z: 0.35 } }, "right-wing-tip": { rotation: { z: -0.35 } } } },
  swim: { duration: 1.1, loop: true, channels: { "tail-base": { rotation: { y: 0.5 } }, "tail-fin": { rotation: { y: -0.65 } }, "left-fin": { rotation: { z: 0.2 } }, "right-fin": { rotation: { z: -0.2 } } }
  }
});

function defaultClips(rig) {
  const allowed = new Set(rig.map(item => item.id));
  const clips = {};
  for (const [name, clip] of Object.entries(CLIP_LIBRARY)) {
    const tracks = {};
    for (const [boneId, transform] of Object.entries(clip.channels)) {
      if (!allowed.has(boneId)) continue;
      tracks[boneId] = transform;
    }
    rig.forEach((item, index) => {
      if (tracks[item.id]) return;
      const side = index % 2 === 0 ? 1 : -1;
      if ((name === "walk" || name === "run") && ["leg", "limb"].includes(item.role)) tracks[item.id] = { rotation: { x: side * (name === "run" ? 0.85 : 0.5) } };
      if ((name === "walk" || name === "run") && ["arm", "forearm"].includes(item.role)) tracks[item.id] = { rotation: { x: -side * (name === "run" ? 0.55 : 0.3) } };
      if (name === "fly" && ["wing", "wing-tip"].includes(item.role)) tracks[item.id] = { rotation: { z: side * (item.role === "wing" ? 0.7 : 0.35) } };
      if (name === "swim" && ["tail", "fin"].includes(item.role)) tracks[item.id] = { rotation: { y: side * 0.45 } };
      if ((name === "walk" || name === "run") && ["tail", "body", "spine"].includes(item.role)) tracks[item.id] = { rotation: { y: side * 0.12 } };
    });
    if (Object.keys(tracks).length) clips[name] = { duration: clip.duration, loop: clip.loop, tracks };
  }
  return clips;
}

export function createCharacterBlueprint(options = {}) {
  const id = clean(options.id || "character", 80);
  const archetype = Object.hasOwn(RIGS, options.archetype) ? options.archetype : "humanoid";
  const rig = (Array.isArray(options.customBones) && options.customBones.length ? options.customBones : RIGS[archetype]).map(item => ({
    id: clean(item.id, 80), parent: item.parent == null ? null : clean(item.parent, 80),
    role: clean(item.role || "joint", 40),
    rest: {
      position: vec3(item.rest?.position),
      rotation: vec3(item.rest?.rotation),
      scale: { x: finite(item.rest?.scale?.x, 1), y: finite(item.rest?.scale?.y, 1), z: finite(item.rest?.scale?.z, 1) }
    }
  }));
  return {
    version: 1, id, name: clean(options.name || id, 120), archetype,
    appearance: {
      bodyType: clean(options.appearance?.bodyType || archetype, 80),
      primaryColor: clean(options.appearance?.primaryColor || "#777777", 24),
      secondaryColor: clean(options.appearance?.secondaryColor || "#333333", 24),
      materials: Array.isArray(options.appearance?.materials) ? options.appearance.materials.map(value => clean(value, 64)).filter(Boolean).slice(0, 24) : [],
      features: Array.isArray(options.appearance?.features) ? options.appearance.features.map(value => clean(value, 80)).filter(Boolean).slice(0, 40) : []
    },
    rig: { type: "hierarchical-skeleton", bones: rig },
    animations: defaultClips(rig),
    metadata: { generatedBy: "NYX Game Creation", rendererRequired: true, meshSkinningRequired: true }
  };
}

export function validateCharacterBlueprint(blueprint = {}) {
  const errors = [];
  const warnings = [];
  if (!blueprint || typeof blueprint !== "object" || Array.isArray(blueprint)) return { valid: false, errors: ["Character blueprint must be an object."], warnings };
  const bones = blueprint.rig?.bones;
  if (!Array.isArray(bones) || !bones.length) errors.push("Character rig needs at least one bone.");
  const ids = new Set();
  for (const [index, item] of (Array.isArray(bones) ? bones : []).entries()) {
    const id = clean(item?.id, 80);
    if (!id) errors.push("Bone " + index + " needs an id.");
    else if (ids.has(id)) errors.push("Duplicate bone id: " + id + ".");
    else ids.add(id);
  }
  const roots = (Array.isArray(bones) ? bones : []).filter(item => item?.parent == null);
  if (bones?.length && roots.length !== 1) errors.push("Character rig must have exactly one root bone.");
  for (const item of Array.isArray(bones) ? bones : []) {
    if (item?.parent != null && !ids.has(item.parent)) errors.push("Bone " + item.id + " references missing parent " + item.parent + ".");
  }
  const byId = new Map((Array.isArray(bones) ? bones : []).map(item => [item.id, item]));
  for (const item of Array.isArray(bones) ? bones : []) {
    const visited = new Set([item.id]);
    let parent = item.parent;
    while (parent != null && byId.has(parent)) {
      if (visited.has(parent)) { errors.push("Bone hierarchy contains a cycle at " + item.id + "."); break; }
      visited.add(parent);
      parent = byId.get(parent).parent;
    }
  }
  if (!blueprint.animations || typeof blueprint.animations !== "object" || Array.isArray(blueprint.animations)) warnings.push("No animation clips are defined.");
  return { valid: errors.length === 0, errors, warnings };
}

function interpolate(a, b, amount) {
  return a + (b - a) * amount;
}
function easeInOut(value) {
  return value * value * (3 - 2 * value);
}

/** Sample a procedural clip into local transforms; renderer applies the returned pose to a skinned mesh. */
export function sampleCharacterAnimation(blueprint, animationName = "idle", elapsedSeconds = 0) {
  const validation = validateCharacterBlueprint(blueprint);
  if (!validation.valid) return { ok: false, reason: "invalid-character-blueprint", errors: validation.errors };
  const clip = blueprint.animations?.[animationName];
  if (!clip || !Number.isFinite(Number(clip.duration)) || clip.duration <= 0) return { ok: false, reason: "animation-not-found" };
  const duration = Math.max(0.001, finite(clip.duration, 1));
  const raw = Math.max(0, finite(elapsedSeconds));
  const time = clip.loop ? raw % duration : Math.min(raw, duration);
  const phase = time / duration * Math.PI * 2;
  const blend = easeInOut(time / duration);
  const pose = {};
  for (const item of blueprint.rig.bones) {
    const rest = item.rest || {};
    const transform = {
      position: vec3(rest.position),
      rotation: vec3(rest.rotation),
      scale: { x: finite(rest.scale?.x, 1), y: finite(rest.scale?.y, 1), z: finite(rest.scale?.z, 1) }
    };
    const track = clip.tracks?.[item.id];
    if (track) {
      for (const channel of ["position", "rotation"]) {
        for (const axis of ["x", "y", "z"]) {
          if (Number.isFinite(Number(track[channel]?.[axis]))) {
            const target = Number(track[channel][axis]);
            const rawWave = clip.loop ? Math.sin(phase) : Math.sin(Math.PI * time / duration);
            const wave = Math.abs(rawWave) < 1e-10 ? 0 : rawWave;
            const current = transform[channel][axis];
            const destination = target * wave;
            transform[channel][axis] = current + (destination - current) * (clip.loop ? 1 : blend);
          }
        }
      }
    }
    pose[item.id] = transform;
  }
  return { ok: true, animation: animationName, time, duration, loop: Boolean(clip.loop), pose };
}

export const GAME_CHARACTER_CAPABILITIES = Object.freeze([
  "humanoid-skeletal-rig", "quadruped-skeletal-rig", "avian-skeletal-rig",
  "serpentine-skeletal-rig", "insectoid-skeletal-rig", "aquatic-skeletal-rig",
  "renderer-neutral-animation-clips", "sampleable-local-bone-poses",
  "custom-bone-hierarchies", "character-blueprint-validation"
]);

/** Inline all rig and animation dependencies into a standalone game export. */
export function buildGameCharacterBlueprintScript({ includeSharedHelpers = true } = {}) {
  const lines = [
    "const clamp = " + clamp.toString() + ";",
    "const finite = " + finite.toString() + ";",
    "const clean = " + clean.toString() + ";",
    "const vec3 = " + vec3.toString() + ";",
    "const bone = " + bone.toString() + ";",
    "const RIGS = " + JSON.stringify(RIGS) + ";",
    "const CLIP_LIBRARY = " + JSON.stringify(CLIP_LIBRARY) + ";",
    "const defaultClips = " + defaultClips.toString() + ";",
    "const createCharacterBlueprint = " + createCharacterBlueprint.toString() + ";",
    "const validateCharacterBlueprint = " + validateCharacterBlueprint.toString() + ";",
    "const interpolate = " + interpolate.toString() + ";",
    "const easeInOut = " + easeInOut.toString() + ";",
    "const sampleCharacterAnimation = " + sampleCharacterAnimation.toString() + ";",
    "const GAME_CHARACTER_CAPABILITIES = " + JSON.stringify(GAME_CHARACTER_CAPABILITIES) + ";"
  ];
  return (includeSharedHelpers ? lines : lines.slice(3)).join("\n");
}
