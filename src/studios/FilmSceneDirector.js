const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || min));
const clean = (value, limit = 500) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, limit);
const slug = value => clean(value, 80).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "scene";

function normalizeCharacters(value, characterBible = {}) {
  const source = Array.isArray(value) ? value : [];
  const bible = Array.isArray(characterBible) ? characterBible : Object.values(characterBible || {});
  return source.slice(0, 8).map((character, index) => {
    const name = clean(character?.name || character?.characterName || character?.id || "Character " + (index + 1), 80);
    const canon = bible.find(item => clean(item?.name || item?.characterName || item?.id, 80).toLowerCase() === name.toLowerCase()) || {};
    return {
      id: clean(character?.characterId || character?.id || canon?.id || slug(name), 80),
      name,
      action: clean(character?.action || character?.performance || "hold position", 180),
      emotion: clean(character?.emotion || character?.emotionalBeat || "alert", 100),
      blocking: clean(character?.blocking || character?.position || "", 160),
      dialogue: clean(character?.dialogue || "", 280),
      wardrobeColor: /^#[0-9a-f]{6}$/i.test(character?.wardrobeColor || canon?.wardrobeColor || "") ? (character?.wardrobeColor || canon?.wardrobeColor) : "#62516f",
      visualDescription: clean(canon?.visualDescription || canon?.appearance || character?.visualDescription || "", 260)
    };
  });
}

const DEFAULT_BEATS = [
  { title: "Establishing the world", shotType: "wide", cameraMovement: "slow push-in", sceneType: "landscape", action: "survey the surroundings", emotion: "uneasy anticipation", lighting: "dawn" },
  { title: "The characters enter", shotType: "medium-wide", cameraMovement: "tracking", sceneType: "cinematic", action: "walk forward with purpose", emotion: "resolve", lighting: "soft side light" },
  { title: "The conflict emerges", shotType: "medium", cameraMovement: "slow lateral move", sceneType: "cinematic", action: "turn toward the opposing character and confront them", emotion: "tension", lighting: "hard side light" },
  { title: "The decisive moment", shotType: "medium-close", cameraMovement: "restrained push-in", sceneType: "cinematic", action: "raise a hand and make a decisive choice", emotion: "determination", lighting: "dramatic backlight" },
  { title: "The aftermath", shotType: "wide", cameraMovement: "slow pull-back", sceneType: "landscape", action: "stand together and look toward the horizon", emotion: "solemn hope", lighting: "warm afterglow" }
];

export function buildDirectedFilmScenePlan(command = {}) {
  const targetDuration = clamp(command.targetDuration || 60, 1, 3600);
  const characterBible = command.characterBible || command.characters || {};
  const supplied = Array.isArray(command.scenePlan) ? command.scenePlan : Array.isArray(command.scenePlan?.scenes) ? command.scenePlan.scenes : Array.isArray(command.sceneDirections) ? command.sceneDirections : Array.isArray(command.sceneDirections?.scenes) ? command.sceneDirections.scenes : Array.isArray(command.storyboard) ? command.storyboard : Array.isArray(command.storyboard?.scenes) ? command.storyboard.scenes : [];
  const rawScenes = supplied.length ? supplied.slice(0, 48) : DEFAULT_BEATS;
  const suppliedCharacterBible = Array.isArray(characterBible) ? characterBible : Object.values(characterBible || {});
  const fallbackCharacters = suppliedCharacterBible.length ? suppliedCharacterBible : [{ id: "lead-character", name: "Lead character", appearance: "Consistent lead character", wardrobeColor: "#62516f" }];
  const scenes = rawScenes.map((scene, index) => {
    const requestedCharacters = Array.isArray(scene?.characters) && scene.characters.length
      ? scene.characters
      : Array.isArray(scene?.performances) && scene.performances.length
        ? scene.performances
        : fallbackCharacters.map((item, characterIndex) => ({
            ...item,
            action: scene?.action || (index === 0 ? "survey the surroundings" : DEFAULT_BEATS[index % DEFAULT_BEATS.length].action),
            emotion: scene?.emotion || DEFAULT_BEATS[index % DEFAULT_BEATS.length].emotion,
            blocking: characterIndex === 0 ? "foreground left" : "midground right"
          }));
    const sceneCharacters = normalizeCharacters(requestedCharacters, characterBible);
    return {
      id: clean(scene?.id || scene?.sceneId || "scene-" + (index + 1), 80),
      title: clean(scene?.title || scene?.name || DEFAULT_BEATS[index % DEFAULT_BEATS.length].title, 120),
      description: clean(scene?.description || scene?.summary || scene?.visualPrompt || command.prompt || "A cinematic story moment", 700),
      visualPrompt: clean(scene?.visualPrompt || scene?.visualDescription || scene?.description || command.prompt || "", 900),
      shotType: clean(scene?.shotType || scene?.cameraShot || DEFAULT_BEATS[index % DEFAULT_BEATS.length].shotType, 80),
      cameraMovement: clean(scene?.cameraMovement || scene?.camera || DEFAULT_BEATS[index % DEFAULT_BEATS.length].cameraMovement, 100),
      sceneType: clean(scene?.sceneType || DEFAULT_BEATS[index % DEFAULT_BEATS.length].sceneType, 40),
      lighting: clean(scene?.lighting || DEFAULT_BEATS[index % DEFAULT_BEATS.length].lighting, 100),
      action: clean(scene?.action || "", 180),
      emotion: clean(scene?.emotion || "", 100),
      characters: sceneCharacters
    };
  });
  const requested = scenes.map((scene, index) => {
    const raw = Number(supplied[index]?.durationSeconds ?? supplied[index]?.duration);
    return Number.isFinite(raw) && raw > 0 ? clamp(raw, 1, 180) : null;
  });
  const fixedTotal = requested.reduce((sum, value) => sum + (value || 0), 0);
  const flexibleCount = requested.filter(value => value == null).length;
  const remaining = Math.max(flexibleCount, targetDuration - fixedTotal);
  const flexibleDuration = flexibleCount ? remaining / flexibleCount : 0;
  let durations = requested.map(value => value ?? flexibleDuration);
  if (durations.reduce((a, b) => a + b, 0) > targetDuration && fixedTotal > targetDuration) {
    const scale = targetDuration / fixedTotal;
    durations = durations.map(value => value * scale);
  } else if (durations.reduce((a, b) => a + b, 0) < targetDuration) {
    const extra = (targetDuration - durations.reduce((a, b) => a + b, 0)) / durations.length;
    durations = durations.map(value => value + extra);
  }
  return {
    version: 1,
    targetDuration,
    directionPolicy: "Every scene has explicit story purpose, shot and camera direction; every named character has an action, emotion and blocking. Preserve character identity and wardrobe across scenes.",
    scenes: scenes.map((scene, index) => ({
      ...scene,
      durationSeconds: Number(durations[index].toFixed(3)),
      sceneNumber: index + 1,
      visualSpec: {
        name: slug(scene.title),
        sceneType: scene.sceneType,
        shotType: scene.shotType,
        cameraMovement: scene.cameraMovement,
        lighting: scene.lighting,
        action: scene.action || scene.characters.map(character => character.action).join("; "),
        emotion: scene.emotion || scene.characters.map(character => character.emotion).join("; "),
        characters: scene.characters
      }
    }))
  };
}

export function validateDirectedFilmScenePlan(plan) {
  if (!plan || !Array.isArray(plan.scenes) || !plan.scenes.length) return { valid: false, errors: ["A film needs at least one directed scene."] };
  const errors = [];
  const ids = new Set();
  let duration = 0;
  for (const scene of plan.scenes) {
    if (!scene.id || ids.has(scene.id)) errors.push("Scene IDs must be present and unique.");
    ids.add(scene.id);
    if (!(Number(scene.durationSeconds) > 0)) errors.push("Every scene needs a positive duration.");
    if (!scene.shotType || !scene.cameraMovement) errors.push("Every scene needs shot and camera direction.");
    if (!Array.isArray(scene.characters)) errors.push("Every scene needs an explicit character list, even when empty.");
    for (const character of scene.characters || []) {
      if (!character.name || !character.action || !character.emotion) errors.push("Every character needs a name, action and emotional direction.");
    }
    duration += Number(scene.durationSeconds) || 0;
  }
  if (Math.abs(duration - Number(plan.targetDuration)) > 0.1) errors.push("Directed scene durations must cover the requested runtime.");
  return { valid: errors.length === 0, errors, durationSeconds: Number(duration.toFixed(3)) };
}
