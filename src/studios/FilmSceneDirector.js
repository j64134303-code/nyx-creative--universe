const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || min));
const clean = (value, limit = 500) => String(value ?? "").replace(/\\s+/g, " ").trim().slice(0, limit);
const slug = value => clean(value, 80).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "scene";
const asList = value => Array.isArray(value) ? value : value == null || value === "" ? [] : [value];
const uniqueText = values => [...new Set(values.map(value => clean(value, 120)).filter(Boolean))];

function normalizeCharacters(value, characterBible = {}) {
  const source = Array.isArray(value) ? value : [];
  const bible = Array.isArray(characterBible) ? characterBible : Object.values(characterBible || {});
  return source.slice(0, 8).map((character, index) => {
    const name = clean(character?.name || character?.characterName || character?.id || "Character " + (index + 1), 80);
    const canon = bible.find(item => clean(item?.name || item?.characterName || item?.id, 80).toLowerCase() === name.toLowerCase()) || {};
    const wardrobeColor = character?.wardrobeColor || canon?.wardrobeColor;
    return {
      id: clean(character?.characterId || character?.id || canon?.id || slug(name), 80),
      name,
      action: clean(character?.action || character?.performance || "hold position", 180),
      emotion: clean(character?.emotion || character?.emotionalBeat || "alert", 100),
      blocking: clean(character?.blocking || character?.position || "", 160),
      dialogue: clean(character?.dialogue || "", 280),
      wardrobe: clean(character?.wardrobe || canon?.wardrobe || canon?.costume || "", 180),
      wardrobeColor: /^#[0-9a-f]{6}$/i.test(wardrobeColor || "") ? wardrobeColor : "#62516f",
      visualDescription: clean(canon?.visualDescription || canon?.appearance || character?.visualDescription || "", 400),
      voiceDescription: clean(canon?.voiceDescription || character?.voiceDescription || "", 180),
      identityReferenceId: clean(canon?.referenceAssetId || canon?.identityReferenceId || character?.identityReferenceId || "", 120)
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

function normalizeBibleEntries(value, fallback = []) {
  const entries = Array.isArray(value) ? value : value && typeof value === "object" ? Object.values(value) : fallback;
  return entries.filter(Boolean).slice(0, 64).map((entry, index) => {
    const item = typeof entry === "string" ? { name: entry, description: entry } : entry;
    return {
      id: clean(item.id || item.name || item.title || "entry-" + (index + 1), 100),
      name: clean(item.name || item.title || item.id || "Entry " + (index + 1), 120),
      description: clean(item.visualDescription || item.appearance || item.description || item.notes || "", 500),
      referenceAssetId: clean(item.referenceAssetId || item.identityReferenceId || "", 120),
      color: /^#[0-9a-f]{6}$/i.test(item.color || item.wardrobeColor || "") ? (item.color || item.wardrobeColor) : ""
    };
  });
}

function resolveSceneDuration(rawScenes, supplied, targetDuration) {
  const requested = rawScenes.map((scene, index) => {
    const raw = Number(supplied[index]?.durationSeconds ?? supplied[index]?.duration);
    return Number.isFinite(raw) && raw > 0 ? Math.max(0.25, raw) : null;
  });
  const fixedTotal = requested.reduce((sum, value) => sum + (value || 0), 0);
  const flexibleCount = requested.filter(value => value == null).length;
  const remaining = Math.max(flexibleCount * 0.25, targetDuration - fixedTotal);
  const flexibleDuration = flexibleCount ? remaining / flexibleCount : 0;
  let durations = requested.map(value => value ?? flexibleDuration);
  // Supplied scene timings are director decisions. Never stretch or
  // compress them to satisfy a nominal runtime. The requested runtime is
  // only a budget for scenes whose director has not assigned a duration.
  return durations;
}

/**
 * Build the director's single source of truth for a film.
 * Scene-level direction and project bibles travel together so downstream
 * image, animation, audio and edit stages receive the same canon.
 */
export function buildDirectedFilmScenePlan(command = {}) {
  const targetDuration = clamp(command.targetDuration || 60, 1, 86400);
  const characterBibleInput = command.characterBible || command.characters || {};
  const supplied = Array.isArray(command.scenePlan) ? command.scenePlan
    : Array.isArray(command.scenePlan?.scenes) ? command.scenePlan.scenes
      : Array.isArray(command.sceneDirections) ? command.sceneDirections
        : Array.isArray(command.sceneDirections?.scenes) ? command.sceneDirections.scenes
          : Array.isArray(command.storyboard) ? command.storyboard
            : Array.isArray(command.storyboard?.scenes) ? command.storyboard.scenes : [];
  if (command.requireStorySpecificPlan === true && !supplied.length) throw new Error("NYX’s director did not return a story-specific scene plan for this film. No generic template will be substituted.");
  if (command.requireStorySpecificPlan === true) {
    const requiredSceneFields = ["title", "storyPurpose", "description", "shotType", "cameraMovement", "cameraLens", "framing", "lighting"];
    const incomplete = supplied.map((scene, index) => {
      const missing = requiredSceneFields.filter(field => !clean(scene?.[field], field === "description" ? 40 : 8));
      if (!(Number(scene?.durationSeconds ?? scene?.duration) > 0)) missing.push("durationSeconds");
      const cast = asList(scene?.characters?.length ? scene.characters : scene?.cast?.length ? scene.cast : scene?.performances);
      const bibleEntries = Array.isArray(characterBibleInput) ? characterBibleInput : Object.values(characterBibleInput || {});
      cast.forEach((character, characterIndex) => {
        const identity = clean(character?.id || character?.characterId || character?.name, 2);
        if (!identity) missing.push("characters[" + characterIndex + "].identity");
        if (!clean(character?.action, 3)) missing.push("characters[" + characterIndex + "].action");
        if (!clean(character?.emotion, 3)) missing.push("characters[" + characterIndex + "].emotion");
        const canon = bibleEntries.find(item =>
          clean(item?.id || item?.characterId || item?.name || item?.characterName, 80).toLowerCase() === identity.toLowerCase() ||
          clean(item?.name || item?.characterName, 80).toLowerCase() === clean(character?.name || character?.characterName, 80).toLowerCase()
        );
        if (!clean(character?.visualDescription || character?.appearance || canon?.visualDescription || canon?.appearance, 24)) {
          missing.push("characters[" + characterIndex + "].visual identity canon");
        }
      });
      return missing.length ? "Scene " + (index + 1) + ": " + [...new Set(missing)].join(", ") : "";
    }).filter(Boolean);
    if (incomplete.length) throw new Error("NYX’s director returned an incomplete story-specific plan. It must direct every scene instead of filling gaps with a sample template. " + incomplete.slice(0, 5).join("; "));
  }
  const rawScenes = supplied.length ? supplied.slice(0, 500) : DEFAULT_BEATS;
  const suppliedCharacterBible = Array.isArray(characterBibleInput) ? characterBibleInput : Object.values(characterBibleInput || {});
  const fallbackCharacters = command.requireStorySpecificPlan === true ? [] : suppliedCharacterBible.length ? suppliedCharacterBible : [{ id: "lead-character", name: "Lead character", appearance: "Consistent lead character", wardrobeColor: "#62516f" }];
  const durations = resolveSceneDuration(rawScenes, supplied, targetDuration);
  const actualRuntime = durations.reduce((sum, value) => sum + value, 0);
  const projectCharacters = normalizeCharacters(fallbackCharacters, characterBibleInput).map(character => ({
    id: character.id, name: character.name, visualDescription: character.visualDescription,
    wardrobe: character.wardrobe, wardrobeColor: character.wardrobeColor,
    voiceDescription: character.voiceDescription, identityReferenceId: character.identityReferenceId
  }));
  const lookBible = {
    visualStyle: clean(command.visualStyle || command.artDirection || "Cinematic, coherent visual storytelling", 220),
    aspectRatio: clean(command.aspectRatio || "9:16", 20),
    frameRate: clamp(command.frameRate || 24, 12, 60),
    colorPalette: uniqueText(asList(command.colorPalette || ["deep shadow", "controlled highlights", "consistent skin tones"])),
    texture: clean(command.texture || "Consistent film grain and image texture", 180),
    continuityRule: "Do not redesign a character, prop, location, costume, screen direction or lighting state between adjacent shots unless the story explicitly shows the change."
  };
  const locations = normalizeBibleEntries(command.locationBible || command.locations || (command.location ? [command.location] : []));
  const props = normalizeBibleEntries(command.propBible || command.props || []);
  const scenes = rawScenes.map((scene, index) => {
    const requestedCharacters = Array.isArray(scene?.characters) && scene.characters.length
      ? scene.characters
      : Array.isArray(scene?.performances) && scene.performances.length
        ? scene.performances
        : command.requireStorySpecificPlan === true ? [] : fallbackCharacters.map((item, characterIndex) => ({
            ...item,
            action: scene?.action || (index === 0 ? "survey the surroundings" : DEFAULT_BEATS[index % DEFAULT_BEATS.length].action),
            emotion: scene?.emotion || DEFAULT_BEATS[index % DEFAULT_BEATS.length].emotion,
            blocking: characterIndex === 0 ? "foreground left" : "midground right"
          }));
    const sceneCharacters = normalizeCharacters(requestedCharacters, characterBibleInput);
    const startSeconds = durations.slice(0, index).reduce((sum, value) => sum + value, 0);
    const durationSeconds = durations[index];
    const defaultBeat = DEFAULT_BEATS[index % DEFAULT_BEATS.length];
    const sceneLocation = scene?.location || scene?.setting || command.location || "";
    const sceneProps = uniqueText(asList(scene?.props || scene?.featuredProps).map(prop =>
      typeof prop === "string" ? prop : prop?.name || prop?.id || prop?.description || ""
    ));
    const sceneSounds = asList(scene?.soundCues || scene?.soundDesign || scene?.sfx).map((cue, cueIndex) => typeof cue === "string"
      ? { id: slug(cue) + "-" + (cueIndex + 1), cue: clean(cue, 180), timing: "throughout", priority: "supporting", offsetSeconds: 0, durationSeconds: durationSeconds }
      : {
        id: clean(cue?.id || slug(cue?.cue || cue?.name) + "-" + (cueIndex + 1), 100),
        cue: clean(cue?.cue || cue?.name || cue?.description, 180),
        timing: clean(cue?.timing || "throughout", 80),
        priority: clean(cue?.priority || "supporting", 40),
        offsetSeconds: clamp(cue?.offsetSeconds ?? cue?.offset ?? 0, 0, Math.max(0, durationSeconds - 0.25)),
        durationSeconds: clamp(cue?.durationSeconds ?? cue?.duration ?? (durationSeconds - clamp(cue?.offsetSeconds ?? cue?.offset ?? 0, 0, Math.max(0, durationSeconds - 0.25))), 0.25, Math.max(0.25, durationSeconds - clamp(cue?.offsetSeconds ?? cue?.offset ?? 0, 0, Math.max(0, durationSeconds - 0.25))))
      });
    return {
      id: clean(scene?.id || scene?.sceneId || "scene-" + (index + 1), 80),
      title: clean(scene?.title || scene?.name || defaultBeat.title, 120),
      storyPurpose: clean(scene?.storyPurpose || scene?.purpose || scene?.dramaticFunction || "Advance the story and emotional arc", 220),
      description: clean(scene?.description || scene?.summary || scene?.visualPrompt || command.prompt || "A cinematic story moment", 700),
      visualPrompt: clean(scene?.visualPrompt || scene?.visualDescription || scene?.description || command.prompt || "", 900),
      shotType: clean(scene?.shotType || scene?.cameraShot || defaultBeat.shotType, 80),
      cameraMovement: clean(scene?.cameraMovement || scene?.camera || defaultBeat.cameraMovement, 100),
      cameraLens: clean(scene?.cameraLens || scene?.lens || "natural perspective", 100),
      framing: clean(scene?.framing || scene?.composition || "clear subject hierarchy; intentional foreground and background depth", 220),
      screenDirection: clean(scene?.screenDirection || scene?.movementDirection || "preserve established screen direction", 100),
      sceneType: clean(scene?.sceneType || defaultBeat.sceneType, 40),
      location: clean(sceneLocation, 180),
      timeOfDay: clean(scene?.timeOfDay || command.timeOfDay || "", 80),
      lighting: clean(scene?.lighting || defaultBeat.lighting, 100),
      colorGrade: clean(scene?.colorGrade || command.colorGrade || "", 120),
      action: clean(scene?.action || "", 180),
      emotion: clean(scene?.emotion || "", 100),
      props: sceneProps,
      soundCues: sceneSounds.filter(item => item.cue),
      dialogue: clean(scene?.dialogue || sceneCharacters.map(character => character.dialogue).filter(Boolean).join(" "), 800),
      transitionIn: clean(scene?.transitionIn || scene?.transition || (index === 0 ? "fade from black" : "motivated cut"), 100),
      transitionOut: clean(scene?.transitionOut || (index === rawScenes.length - 1 ? "fade to black" : "cut on action or emotional beat"), 100),
      continuityNotes: clean(scene?.continuityNotes || scene?.continuity || "Match character identity, wardrobe, prop positions, location layout, lighting direction and screen direction with adjacent scenes.", 500),
      startSeconds: Number(startSeconds.toFixed(3)),
      endSeconds: Number((startSeconds + durationSeconds).toFixed(3)),
      durationSeconds: Number(durationSeconds.toFixed(3)),
      sceneNumber: index + 1,
      shotId: "S" + String(index + 1).padStart(2, "0") + "-A",
      characters: sceneCharacters,
      visualSpec: {
        name: slug(scene?.title || scene?.name || defaultBeat.title),
        sceneType: clean(scene?.sceneType || defaultBeat.sceneType, 40),
        shotType: clean(scene?.shotType || scene?.cameraShot || defaultBeat.shotType, 80),
        cameraMovement: clean(scene?.cameraMovement || scene?.camera || defaultBeat.cameraMovement, 100),
        cameraLens: clean(scene?.cameraLens || scene?.lens || "natural perspective", 100),
        framing: clean(scene?.framing || scene?.composition || "clear subject hierarchy", 220),
        lighting: clean(scene?.lighting || defaultBeat.lighting, 100),
        colorGrade: clean(scene?.colorGrade || command.colorGrade || "", 120),
        location: clean(sceneLocation, 180),
        action: clean(scene?.action || sceneCharacters.map(character => character.action).join("; "), 400),
        emotion: clean(scene?.emotion || sceneCharacters.map(character => character.emotion).join("; "), 240),
        props: sceneProps,
        characters: sceneCharacters,
        continuityNotes: clean(scene?.continuityNotes || scene?.continuity || "Preserve established character and set continuity.", 500)
      }
    };
  });
  const completeCharacterBible = [...projectCharacters, ...scenes.flatMap(scene => scene.characters.map(character => ({
    id: character.id, name: character.name, visualDescription: character.visualDescription,
    wardrobe: character.wardrobe, wardrobeColor: character.wardrobeColor,
    voiceDescription: character.voiceDescription, identityReferenceId: character.identityReferenceId
  })))].reduce((canon, character) => {
    if (!canon.some(item => item.id === character.id)) canon.push(character);
    return canon;
  }, []);
  const allCharacterIds = [...new Set(scenes.flatMap(scene => scene.characters.map(character => character.id)))];
  const dialogueCues = scenes.flatMap(scene => {
    let dialogueCursor = scene.startSeconds;
    return scene.characters.filter(character => character.dialogue).map(character => {
      const text = clean(character.dialogue, 800);
      const cue = {
        sceneId: scene.id, characterId: character.id, characterName: character.name,
        startSeconds: Number(dialogueCursor.toFixed(3)), text, emotion: character.emotion,
        voiceDescription: character.voiceDescription
      };
      const spokenSeconds = Math.max(0.8, text.split(/\\s+/).filter(Boolean).length / 2.6);
      dialogueCursor += spokenSeconds + 0.22;
      return cue;
    });
  });
  const soundCueSheet = scenes.flatMap(scene => scene.soundCues.map(cue => ({ ...cue, sceneId: scene.id, startSeconds: Number((scene.startSeconds + (cue.offsetSeconds || 0)).toFixed(3)), endSeconds: Number((scene.startSeconds + (cue.offsetSeconds || 0) + (cue.durationSeconds || scene.durationSeconds)).toFixed(3)) })));
  return {
    version: 2,
    targetDuration: Number(actualRuntime.toFixed(3)),
    requestedTargetDuration: targetDuration,
    directionPolicy: "Every scene has story purpose, shot, lens, framing, camera direction, lighting, timing and continuity notes. Character canon is shared across all scenes.",
    productionBible: {
      title: clean(command.title || command.projectTitle || "Untitled film", 160),
      premise: clean(command.prompt || command.premise || "", 900),
      visualLook: lookBible,
      characterBible: completeCharacterBible,
      locationBible: locations,
      propBible: props,
      characterIdsUsed: allCharacterIds,
      continuityRules: [
        "Character face, body proportions, age presentation, hair, wardrobe and identifying details remain stable across every shot.",
        "A character's costume or physical condition changes only when an on-screen story event explains it.",
        "Props retain consistent design, ownership and screen position unless moved on camera.",
        "Maintain geography, eyelines, screen direction, time of day and motivated lighting across connected shots.",
        "Every generated asset must retain its scene ID, character IDs and source reference IDs for traceability."
      ]
    },
    scenes,
    dialogueCueSheet: dialogueCues,
    soundCueSheet,
    editorial: {
      totalShots: scenes.length,
      targetDuration: Number(actualRuntime.toFixed(3)),
      transitions: scenes.map(scene => ({ sceneId: scene.id, in: scene.transitionIn, out: scene.transitionOut })),
      musicDirection: clean(command.musicDirection || command.music || "Compose a score that follows the emotional arc without masking dialogue or story-critical sound.", 500),
      mixDirection: "Keep dialogue intelligible; automate music and effects around speech; prevent clipping; preserve intentional silence."
    },
    productionChecklist: [
      "Character reference images are attached and reused for every applicable shot.",
      "Scene images or footage are generated from the approved scene visual specification.",
      "Animation and camera movement are rendered for the full scene duration.",
      "Dialogue, music and sound effects are real playable audio assets with source and rights metadata.",
      "Every scene is assembled in the correct order with continuous timecodes.",
      "The final export is decoded, seek-tested, played and saved to the project."
    ]
  };
}

export function validateDirectedFilmScenePlan(plan) {
  if (!plan || !Array.isArray(plan.scenes) || !plan.scenes.length) return { valid: false, errors: ["A film needs at least one directed scene."] };
  const errors = [];
  const ids = new Set();
  const characterCanon = new Map((plan.productionBible?.characterBible || []).map(character => [character.id, character]));
  let duration = 0;
  for (const scene of plan.scenes) {
    if (!scene.id || ids.has(scene.id)) errors.push("Scene IDs must be present and unique.");
    ids.add(scene.id);
    if (!(Number(scene.durationSeconds) > 0)) errors.push("Every scene needs a positive duration.");
    if (!scene.shotType || !scene.cameraMovement || !scene.cameraLens || !scene.framing) errors.push("Every scene needs complete camera and framing direction.");
    if (!Array.isArray(scene.characters)) errors.push("Every scene needs an explicit character list, even when empty.");
    if (!scene.storyPurpose || !scene.continuityNotes || !scene.transitionIn || !scene.transitionOut) errors.push("Every scene needs story purpose, continuity notes and editorial transitions.");
    for (const character of scene.characters || []) {
      if (!character.name || !character.id || !character.action || !character.emotion) errors.push("Every character needs a stable identity, name, action and emotional direction.");
      const canon = characterCanon.get(character.id);
      if (canon && canon.wardrobeColor && character.wardrobeColor !== canon.wardrobeColor) errors.push("Character wardrobe color changed without an approved canon change: " + character.name + ".");
    }
    if (Number.isFinite(Number(scene.startSeconds)) && Math.abs(Number(scene.startSeconds) - duration) > 0.02) errors.push("Scene timecodes must be continuous with no gaps or overlaps.");
    duration += Number(scene.durationSeconds) || 0;
    if (Number.isFinite(Number(scene.endSeconds)) && Math.abs(Number(scene.endSeconds) - duration) > 0.02) errors.push("Scene end timecode does not match its duration.");
  }
  if (Math.abs(duration - Number(plan.targetDuration)) > 0.1) errors.push("Directed scene durations must match the assembled film runtime.");
  if (!plan.productionBible?.visualLook || !Array.isArray(plan.productionBible?.characterBible)) errors.push("The production bible and character canon are required.");
  return { valid: errors.length === 0, errors, durationSeconds: Number(duration.toFixed(3)), sceneCount: plan.scenes.length, shotCount: plan.scenes.length };
}
