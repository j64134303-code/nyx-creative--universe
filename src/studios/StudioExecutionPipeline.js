import { STUDIO_OPERATION_REGISTRY, normalizeRegisteredStudioOperation, combineBooksStudioOperations, combineGamesStudioOperations } from "../../supabase/functions/nyx-core/studio-operation-registry.js";

const DEFAULT_STUDIO_OPERATION_ORDER = [
  "characters", "books", "voice", "music", "audio",
  "animation", "comedy", "games", "audiobooks", "marketing",
  "research", "film"
];

function dependencyParts(value) {
  const [studioId, operation] = String(value || "").split(":", 2);
  return { studioId, operation: operation || "" };
}

function operationMatchesDependency(operation, dependency) {
  const parsed = dependencyParts(dependency);
  if (parsed.operation) {
    return operation.studioId === parsed.studioId && operation.operation === parsed.operation;
  }
  return operation.studioId === parsed.studioId;
}

/**
 * Stable topological order for a creator-approved studio work order.
 * Dependencies may name a studio ("voice") or a concrete operation
 * ("music:create_beat"). Missing producers are treated as pre-existing inputs;
 * callers still pass only saved assets owned by the declared dependency studio.
 */
/**
 * Complete a 2.5D game work order with concrete visual/audio producers when
 * the planner has not supplied a complete, verified asset manifest. The game
 * stage depends on these real producers; no fake asset IDs or placeholder
 * blueprint are inserted into the work order.
 */
export function ensure2_5DGameAssetDependencies(plan, brief = "") {
  if (!plan || typeof plan !== "object" || !Array.isArray(plan.operations)) return plan;
  const sourceBrief = String(brief || plan.brief || plan.request || "").trim();
  if (!/\b2[.,]?5\s*d\b|2[.,]?5-dimensional|\bisometric\b|depth-layered|2d\s+with\s+depth/i.test(sourceBrief)) return plan;
  const operations = plan.operations.map(operation => ({ ...operation, parameters: { ...(operation.parameters || {}) } }));
  const gameIndex = operations.findIndex(operation => operation.studioId === "games" && operation.operation === "create_game");
  if (gameIndex < 0) return plan;
  const game = operations[gameIndex];
  const suppliedBlueprint = game.parameters.sceneBlueprint || game.parameters.scene_blueprint ||
    game.parameters.gameDesign?.sceneBlueprint || game.parameters.worldBlueprint || game.parameters.world_blueprint;
  const suppliedManifest = game.parameters.assetManifest || game.parameters.asset_manifest || {};
  const suppliedImages = Array.isArray(suppliedManifest.assets) ? suppliedManifest.assets : [];
  const suppliedAudio = Array.isArray(suppliedManifest.audioAssets) ? suppliedManifest.audioAssets : [];
  if (suppliedBlueprint && suppliedImages.length >= 5 && suppliedAudio.length >= 2) return plan;

  const featureRules = [
    { role: "lighthouse", label: "Lighthouse", pattern: /\blighthouse\b/i },
    { role: "shoreline", label: "Shoreline", pattern: /\b(?:shoreline|shore|coast|beach)\b/i },
    { role: "rocks", label: "Rocks", pattern: /\b(?:rocks?|boulders?|cliffs?)\b/i },
    { role: "trees", label: "Trees", pattern: /\b(?:trees?|forest|pines?)\b/i },
    { role: "beacon", label: "Radio Beacon", pattern: /\b(?:radio\s+beacon|beacon|transmitter)\b/i },
    { role: "landmark", label: "Primary Landmark", pattern: /\b(?:tower|bridge|gate|temple|castle|building|station|monument)\b/i },
    { role: "terrain", label: "Terrain Feature", pattern: /\b(?:path|road|trail|cliff|cave|valley|mountain|river|lake|dune|field)\b/i }
  ];
  const features = featureRules.filter(feature => feature.pattern.test(sourceBrief)).slice(0, 6);
  for (const fallback of [
    { role: "landmark", label: "Primary Landmark" },
    { role: "terrain", label: "Terrain Feature" },
    { role: "vegetation", label: "Vegetation Cluster" },
    { role: "foreground", label: "Foreground Prop" }
  ]) {
    if (features.length >= 4) break;
    if (!features.some(feature => feature.role === fallback.role)) features.push(fallback);
  }

  const characterSpecs = [
    {
      role: "player",
      name: "NYX 2.5D Player",
      prompt: "Create a clean 4-column by 2-row sprite sheet for the original human playable character in this game brief: " + sourceBrief +
        ". One consistent full-body human character in every cell, transparent background, exact equal cells, no gutters, no labels, no text. First row: four subtle idle/breathing poses. Second row: four distinct sequential walking-cycle poses. Keep face, clothing, proportions and equipment identical across all eight frames. Professional hand-painted 2.5D adventure game sprite art."
    },
    ...features.map(feature => ({
      role: "feature-" + feature.role,
      name: "NYX 2.5D " + feature.label,
      prompt: "Create one isolated, high-quality 2.5D isometric game environment prop: " + feature.label +
        ". Derive its exact appearance, materials, weather, palette and story details from this complete game brief: " + sourceBrief +
        ". Full object visible, transparent background, strong readable silhouette, cinematic hand-painted game art, no text, no labels, no UI."
    }))
  ];
  const existingCharacterNames = new Set(operations
    .filter(operation => operation.studioId === "characters" && operation.operation === "generate_character")
    .map(operation => String(operation.parameters?.characterName || "").toLowerCase()));
  const addedCharacters = characterSpecs.filter(spec => !existingCharacterNames.has(spec.name.toLowerCase()))
    .map(spec => ({
      studioId: "characters",
      operation: "generate_character",
      parameters: {
        characterName: spec.name,
        prompt: spec.prompt,
        visualPrompt: spec.prompt,
        imageMode: "creative",
        assetRole: spec.role,
        width: spec.role === "player" ? 1024 : 768,
        height: spec.role === "player" ? 576 : 768,
        characterBible: {
          name: spec.name,
          assetRole: spec.role,
          description: spec.prompt,
          visualDescription: spec.prompt,
          imageMode: "creative"
        }
      },
      dependsOn: []
    }));

  const existingAudioRoles = new Set(operations
    .filter(operation => operation.studioId === "audio" && operation.operation === "create_sound_effect")
    .map(operation => String(operation.parameters?.assetRole || "").toLowerCase()));
  const ambienceLayer = /\b(?:ocean|sea|shore|coast|beach|island)\b/i.test(sourceBrief)
    ? "ocean waves ambience"
    : /\b(?:forest|woods|trees|jungle)\b/i.test(sourceBrief)
      ? "forest wind and birds ambience"
      : /\b(?:subway|station|train|tunnel)\b/i.test(sourceBrief)
        ? "subway station ambience"
        : "environmental ambience matching the game setting";
  const footstepLayer = /\b(?:gravel|rocks?|stone|shore|beach)\b/i.test(sourceBrief)
    ? "human footsteps on wet gravel and stones"
    : /\b(?:snow|ice)\b/i.test(sourceBrief)
      ? "human footsteps crunching through snow"
      : /\b(?:wood|floor|ship|deck)\b/i.test(sourceBrief)
        ? "human footsteps on old wooden floorboards"
        : "human footsteps on the game world's natural ground";
  const audioSpecs = [
    {
      role: "ambience",
      layers: [ambienceLayer, "wind moving through the environment"],
      durationSeconds: 24,
      brief: "Create a natural environmental ambience bed for this game. Use authentic licensed recordings only; no speech, no synthetic tones, no unrelated music. Setting: " + sourceBrief
    },
    {
      role: "footstep",
      layers: [footstepLayer],
      durationSeconds: 10,
      brief: "Create a close, readable player movement footstep recording for this game. Use an authentic licensed recording, not synthesized noise. Setting: " + sourceBrief
    }
  ];
  const addedAudio = audioSpecs.filter(spec => !existingAudioRoles.has(spec.role)).map(spec => ({
    studioId: "audio",
    operation: "create_sound_effect",
    parameters: {
      assetRole: spec.role,
      layers: spec.layers,
      durationSeconds: spec.durationSeconds,
      intensity: spec.role === "ambience" ? 0.55 : 0.72,
      brief: spec.brief,
      title: "NYX 2.5D " + spec.role
    },
    dependsOn: []
  }));

  const dependencies = [...new Set([
    ...(Array.isArray(game.dependsOn) ? game.dependsOn : []),
    ...(addedCharacters.length || operations.some(operation => operation.studioId === "characters" && operation.operation === "generate_character")
      ? ["characters:generate_character"] : []),
    ...(addedAudio.length || operations.some(operation => operation.studioId === "audio" && operation.operation === "create_sound_effect")
      ? ["audio:create_sound_effect"] : [])
  ])];
  operations[gameIndex] = {
    ...game,
    dependsOn: dependencies,
    parameters: {
      ...game.parameters,
      requires2_5DProductionAssets: true,
      requiredVisualAssetRoles: ["player", ...features.map(feature => "feature-" + feature.role)],
      requiredAudioAssetRoles: ["ambience", "footstep"]
    }
  };
  const nextOperations = [...operations, ...addedCharacters, ...addedAudio];
  const supportingStudios = [...new Set([
    ...(Array.isArray(plan.supportingStudios) ? plan.supportingStudios : []),
    ...(addedCharacters.length || dependencies.some(value => String(value).startsWith("characters:")) ? ["characters"] : []),
    ...(addedAudio.length || dependencies.some(value => String(value).startsWith("audio:")) ? ["audio"] : [])
  ])].filter(studioId => studioId !== plan.leadStudio);
  return {
    ...plan,
    mode: "create",
    leadStudio: plan.leadStudio || "games",
    supportingStudios,
    operations: nextOperations,
    twoFiveDAssetPreparation: {
      required: true,
      visualAssetCount: characterSpecs.length,
      audioAssetCount: audioSpecs.length,
      visualRoles: characterSpecs.map(spec => spec.role),
      audioRoles: audioSpecs.map(spec => spec.role)
    }
  };
}

export function orderStudioOperations(operations, preferredOrder = DEFAULT_STUDIO_OPERATION_ORDER) {
  const entries = (Array.isArray(operations) ? operations : []).map((operation, index) => ({
    operation,
    index,
    // Optional handoffs must not delay an otherwise independent operation.
    // They are included later when already-saved assets are selected, but only
    // required dependencies participate in the execution order.
    dependencies: [...new Set(
      (Array.isArray(operation?.dependsOn) ? operation.dependsOn : [])
        .map(value => String(value || "").trim())
        .filter(Boolean)
    )]
  }));
  const emitted = new Set();
  const ordered = [];
  const rank = id => {
    const index = preferredOrder.indexOf(id);
    return index < 0 ? preferredOrder.length : index;
  };
  // When an audio mix is requested, render the source studios first even
  // though their handoffs are optional: a failed source must not block a mix
  // of the tracks that did succeed.
  const operationRank = operation => {
    if (operation?.studioId !== "audio") return 0;
    if (operation.operation === "create_sound_effect") return 0;
    if (operation.operation === "mix_audio") return 1;
    return 0;
  };

  while (emitted.size < entries.length) {
    const ready = entries.filter(entry => {
      if (emitted.has(entry.index)) return false;
      return entry.dependencies.every(dependency => {
        const producers = entries.filter(candidate =>
          candidate.index !== entry.index &&
          operationMatchesDependency(candidate.operation, dependency)
        );
        if (!producers.length) return true;
        const sameStudioDependency = dependencyParts(dependency).operation === "" &&
          dependencyParts(dependency).studioId === entry.operation.studioId;
        const requiredProducers = sameStudioDependency
          ? producers.filter(candidate => candidate.index < entry.index)
          : producers;
        return requiredProducers.every(candidate => emitted.has(candidate.index));
      });
    }).sort((left, right) =>
      rank(left.operation?.studioId) - rank(right.operation?.studioId) ||
      operationRank(left.operation) - operationRank(right.operation) ||
      left.index - right.index
    );

    if (!ready.length) {
      const blocked = entries
        .filter(entry => !emitted.has(entry.index))
        .map(entry => entry.operation?.studioId + ":" + entry.operation?.operation);
      throw new Error("Studio operation dependencies contain a cycle or unresolved ordering: " + blocked.join(", "));
    }

    const next = ready[0];
    emitted.add(next.index);
    ordered.push(next.operation);
  }

  return ordered;
}



export function normalizeStudioOperationName(studioId, operation) {
  return normalizeRegisteredStudioOperation(studioId, operation);
}

/** Canonicalize planner aliases before dependency ordering and engine lookup. */
export function normalizeStudioOperations(operations) {
  const normalized = (Array.isArray(operations) ? operations : []).map(operation => {
    const studioId = String(operation?.studioId || "").toLowerCase();
    return { ...operation, operation: normalizeStudioOperationName(studioId, operation?.operation) };
  }).filter(operation => !(String(operation?.studioId || "").toLowerCase() === "film" &&
    String(operation?.operation || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "") === "saveproject"));
  const combined = combineGamesStudioOperations(combineBooksStudioOperations(normalized));
  const hasRender = combined.some(operation =>
    operation?.studioId === "film" && ["render_video", "generate_video"].includes(operation.operation)
  );
  const qualityCheckRequested = combined.some(operation =>
    operation?.studioId === "film" && operation.operation === "quality_check"
  );
  const executable = combined.filter(operation =>
    !(hasRender && operation?.studioId === "film" && operation.operation === "quality_check")
  );
  return qualityCheckRequested && hasRender
    ? executable.map(operation => operation?.studioId === "film" && ["render_video", "generate_video"].includes(operation.operation)
      ? { ...operation, parameters: { ...(operation.parameters || {}), qualityCheckRequested: true } }
      : operation)
    : executable;
}

/**
 * A failed Books deliverable must not cancel unrelated production studios.
 * Audiobook Production is the only studio whose core output strictly requires
 * a saved Books manuscript; other Books handoffs are opportunistic context.
 * Invalid dependency labels (for example a bare operation name) are removed
 * instead of being mistaken for a studio ID.
 */
export function normalizeStudioOperationDependencies(operations) {
  const source = normalizeStudioOperations(operations);
  const knownStudios = new Set([
    "film", "music", "books", "voice", "games", "marketing",
    "characters", "audio", "animation", "comedy", "audiobooks", "research"
  ]);
  const hasOperation = (studioId, names) => source.some(item =>
    item?.studioId === studioId && names.includes(item?.operation)
  );
  return source.map(operation => {
    const required = [];
    const optional = Array.isArray(operation?.optionalDependsOn) ? [...operation.optionalDependsOn] : [];
    for (const dependency of Array.isArray(operation?.dependsOn) ? operation.dependsOn : []) {
      const { studioId } = dependencyParts(dependency);
      if (!knownStudios.has(studioId)) continue;
      if (studioId === "books" && operation.studioId !== "audiobooks") optional.push(dependency);
      else if (studioId === "research" &&
        !(operation.studioId === "film" && ["import_media", "research_import_media"].includes(operation.operation))) optional.push(dependency);
      else if (studioId === "audiobooks" && operation.studioId === "voice") optional.push(dependency);
      else if (studioId === "voice" && operation.studioId === "audio" && operation.operation === "mix_audio") optional.push(dependency);
      else if (operation.studioId === "audio" && operation.operation === "mix_audio" &&
        ["music", "voice", "audio"].includes(studioId)) optional.push(dependency);
      else required.push(dependency);
    }

    // Animated Film cannot begin timeline assembly until every scene-specific
    // Animation render is saved. Infer this hard edge from the creator's brief,
    // then require the Animation producer instead of trusting a prompt-only hint.
    if (operation.studioId === "film" && ["create_timeline", "render_video", "generate_video"].includes(operation.operation)) {
      const parameters = operation.parameters || {};
      const animatedBrief = [
        parameters.prompt, parameters.brief, parameters.description, parameters.style,
        parameters.visualStyle, parameters.animationStyle, parameters.medium, parameters.format
      ].filter(Boolean).join(" ");
      const requiresAnimation = parameters.requiresCharacterAnimation === true ||
        /\b(?:animated\s+(?:film|short|movie)|animation|cartoon|cgi)\b/i.test(animatedBrief);
      if (requiresAnimation) {
        if (!hasOperation("animation", ["create_animation"])) {
          throw new Error("Animated Film cannot be assembled because the production plan contains no scene-specific Animation create_animation operations.");
        }
        required.push("animation:create_animation");
      }
    }

    // Character animation must wait for a verified identity reference. If the
    // creator did not explicitly select an existing character asset, require
    // Character Studio to create and verify one in this same production run.
    if (operation.studioId === "animation" && operation.operation === "create_animation") {
      const parameters = operation.parameters || {};
      const requiresIdentity = parameters.requiresCharacterAnimation === true || parameters.useCharacterReference === true;
      const hasExplicitReference = Boolean(parameters.characterAssetId || parameters.referenceAssetId ||
        (Array.isArray(parameters.referenceAssetIds) && parameters.referenceAssetIds.length));
      if (requiresIdentity && !hasExplicitReference) {
        if (!hasOperation("characters", ["generate_character"])) {
          throw new Error("Character animation requires a verified identity reference. Add a Characters Studio generate_character operation or explicitly select an approved character asset.");
        }
        required.push("characters:generate_character");
      }
    }

    // A chat planner may describe the tracks in mix_audio.parameters without
    // declaring their producer edges. Infer those edges from the operations
    // actually present in this run. They are optional for failure isolation,
    // but orderStudioOperations still schedules source studios before Audio.
    if (operation.studioId === "audio" && operation.operation === "mix_audio") {
      if (hasOperation("music", ["create_beat"])) optional.push("music:create_beat");
      if (hasOperation("voice", ["generate_voice", "direct_performance"])) {
        for (const name of ["generate_voice", "direct_performance"]) {
          if (hasOperation("voice", [name])) optional.push("voice:" + name);
        }
      }
      if (hasOperation("audio", ["create_sound_effect"])) {
        for (const name of ["create_sound_effect"]) {
          if (hasOperation("audio", [name])) optional.push("audio:" + name);
        }
      }
    }

    return {
      ...operation,
      dependsOn: [...new Set(required)],
      optionalDependsOn: [...new Set(optional.filter(value => {
        const { studioId } = dependencyParts(value);
        return knownStudios.has(studioId);
      }))]
    };
  });
}

/**
 * Select only the audio sources intended for a single production mix.
 * Prefer a Music Studio master over its component stems to avoid doubling the
 * same arrangement; exclude prior Audio Studio mixes to prevent feedback loops.
 */
export function selectAudioMixSourceAssets(assets) {
  const usable = (Array.isArray(assets) ? assets : []).filter(asset =>
    asset?.id &&
    asset.asset_type === "audio" &&
    asset.metadata?.handoffReady === true &&
    asset.metadata?.qualityStatus === "verified" &&
    asset.metadata?.artifactValidation?.valid !== false &&
    asset.metadata?.deliverableType !== "multitrack-stereo-mix-wav"
  );
  const unique = usable.filter((asset, index, all) =>
    all.findIndex(candidate => candidate.id === asset.id) === index
  );
  const music = unique.filter(asset => asset.studio_id === "music");
  const musicMaster = music.filter(asset =>
    asset.metadata?.deliverableType === "instrumental-arrangement-mix-wav"
  );
  const musicBeat = music.filter(asset =>
    asset.metadata?.deliverableType === "generated-beat-wav"
  );
  const musicStems = music.filter(asset =>
    asset.metadata?.deliverableType === "instrumental-arrangement-stem"
  );
  const selectedMusic = musicMaster.length ? musicMaster.slice(0, 1)
    : musicBeat.length ? musicBeat.slice(0, 1)
    : musicStems;
  const voice = unique.filter(asset =>
    asset.studio_id === "voice" &&
    asset.metadata?.deliverableType === "voice-performance-wav"
  );
  const effects = unique.filter(asset =>
    asset.studio_id === "audio" &&
    ["generated-sound-effect", "authentic-recording-sound-design-mix"].includes(asset.metadata?.deliverableType)
  );
  return [...selectedMusic, ...voice, ...effects].slice(0, 12);
}

/** Only expose saved assets belonging to studios explicitly declared upstream. */
function collectExplicitAssetIds(parameters = {}) {
  const ids = new Set();
  for (const [key, value] of Object.entries(parameters || {})) {
    const normalizedKey = key.toLowerCase().replace(/_/g, "");
    if (!/assetids?$/.test(normalizedKey)) continue;
    if (typeof value === "string" && value.trim()) ids.add(value.trim());
    if (Array.isArray(value)) {
      for (const id of value) if (typeof id === "string" && id.trim()) ids.add(id.trim());
    }
  }
  return ids;
}

export function selectStudioHandoffAssets(operation, assets, {
  productionRunId = operation?.parameters?.productionRunId || null,
  currentRunAssetIds = []
} = {}) {
  const dependencies = [...new Set([
    ...(Array.isArray(operation?.dependsOn) ? operation.dependsOn : []),
    ...(Array.isArray(operation?.optionalDependsOn) ? operation.optionalDependsOn : [])
  ].map(dependency => dependencyParts(dependency).studioId).filter(Boolean))];
  const explicitIds = collectExplicitAssetIds(operation?.parameters);
  if (!dependencies.length && !explicitIds.size) return [];
  const allowed = new Set(dependencies);
  const currentIds = new Set(Array.isArray(currentRunAssetIds) ? currentRunAssetIds : []);
  const seen = new Set();
  return (Array.isArray(assets) ? assets : []).filter(asset => {
    const id = asset?.id;
    const owner = asset?.studio_id || asset?.studioId;
    const belongsToRun = currentIds.has(id) ||
      (productionRunId && asset.metadata?.productionRunId === productionRunId);
    // Never pull a previous test/run into a new task implicitly. Existing
    // project assets are eligible only when the creator/planner named their ID.
    if (!id || !owner || (allowed.size && !allowed.has(owner) && !explicitIds.has(id)) || seen.has(id) ||
        (productionRunId && !belongsToRun && !explicitIds.has(id)) ||
        asset.metadata?.handoffReady !== true ||
        asset.metadata?.qualityStatus !== "verified" ||
        asset.metadata?.artifactValidation?.valid === false) return false;
    seen.add(id);
    return true;
  });
}

/** Return the first failed declared dependency, if any. */
export function getFailedStudioDependency(operation, failedOperations) {
  const dependencies = Array.isArray(operation?.dependsOn) ? operation.dependsOn : [];
  for (const dependency of dependencies) {
    if ((Array.isArray(failedOperations) ? failedOperations : []).some(failed =>
      operationMatchesDependency(failed, dependency)
    )) return dependency;
  }
  return null;
}

/**
 * Canonical operation-to-engine bindings. The component names are the
 * production workspaces mounted by StudioWorkspace; engineModule identifies
 * the actual renderer/provider they invoke. "core-deliverable" means the
 * specialist model produces the authored content and the studio workspace
 * validates, saves and exports it. It is not a rendered media engine.
 */
export const STUDIO_EXECUTION_ROUTES = Object.freeze({
  film: {
    component: "FilmTimelineEditor",
    engineModule: "FilmProceduralVisuals.js + FilmAudioComposer.js",
    executionMode: "lead-editor",
    operations: STUDIO_OPERATION_REGISTRY.film.operations
  },
  music: {
    component: "BeatMakerWorkspace",
    engineModule: "BeatMakerEngine.js + SongProducerWorkspace.jsx",
    executionMode: "local-audio-render",
    operations: STUDIO_OPERATION_REGISTRY.music.operations
  },
  books: {
    component: "BookProductionWorkspace",
    engineModule: "BookStudioEngine.js + NYX CORE specialist writing",
    executionMode: "specialist-content-and-export",
    operations: STUDIO_OPERATION_REGISTRY.books.operations
  },
  voice: {
    component: "VoiceProductionWorkspace",
    engineModule: "NYX CORE film_narration / Groq Orpheus",
    executionMode: "speech-render",
    operations: STUDIO_OPERATION_REGISTRY.voice.operations
  },
  games: {
    component: "GameProductionWorkspace",
    engineModule: "GameStudioEngine.js",
    executionMode: "html5-game-build",
    operations: STUDIO_OPERATION_REGISTRY.games.operations
  },
  marketing: {
    component: "MarketingProductionWorkspace",
    engineModule: "NYX CORE specialist executor create_campaign + MarketingProductionWorkspace campaign export",
    executionMode: "specialist-content-and-export",
    operations: STUDIO_OPERATION_REGISTRY.marketing.operations
  },
  characters: {
    component: "CharacterCreationEngine",
    engineModule: "CharacterCreationEngine.js -> NYX CORE character_generate_image / Cloudflare Workers AI",
    executionMode: "image-render",
    operations: STUDIO_OPERATION_REGISTRY.characters.operations
  },
  audio: {
    component: "AudioProductionWorkspace",
    engineModule: "AudioStudioEngine.js",
    executionMode: "local-audio-render-and-mix",
    operations: STUDIO_OPERATION_REGISTRY.audio.operations
  },
  animation: {
    component: "AnimationProductionWorkspace",
    engineModule: "AnimationStudioEngine.js + Animation3DEngine.js (WebGL)",
    executionMode: "2d-3d-canvas-animation-record",
    operations: STUDIO_OPERATION_REGISTRY.animation.operations
  },
  comedy: {
    component: "ComedyProductionWorkspace",
    engineModule: "NYX CORE specialist executor write_comedy_scene + ComedyProductionWorkspace script export",
    executionMode: "specialist-content-and-export",
    operations: STUDIO_OPERATION_REGISTRY.comedy.operations
  },
  audiobooks: {
    component: "AudiobookProductionWorkspace",
    engineModule: "AudiobookStudioEngine.js + NYX CORE film_narration / Groq Orpheus",
    executionMode: "chapter-speech-and-assembly",
    operations: STUDIO_OPERATION_REGISTRY.audiobooks.operations
  },
  research: {
    component: "ResearchProductionWorkspace",
    engineModule: "NYX CORE research_web actions + ProjectAssets.js",
    executionMode: "live-research-and-verified-import",
    operations: STUDIO_OPERATION_REGISTRY.research.operations
  }
});


export const STUDIO_DOCUMENT_OPERATIONS = Object.freeze({
  film: ["develop_script", "create_storyboard", "create_document"],
  music: ["create_document"],
  books: ["create_outline", "create_cover_brief", "create_document"],
  voice: ["create_document"],
  marketing: ["create_brand_asset_brief", "create_document"],
  characters: ["create_character_bible", "create_document"],
  animation: ["create_storyboard", "create_document"],
  research: ["create_document"]
});

export function isStudioDocumentOperation(operation) {
  if (!operation || typeof operation.studioId !== "string" || typeof operation.operation !== "string") return false;
  return Boolean(STUDIO_DOCUMENT_OPERATIONS[operation.studioId]?.includes(operation.operation));
}

export function getStudioExecutionRoute(operation) {
  if (!operation || typeof operation.studioId !== "string" || typeof operation.operation !== "string") return null;
  // Resolve aliases at the final engine boundary as well as at plan creation.
  // This prevents a valid planner spelling (search, generateSoundEffects,
  // animateStoryboard, etc.) from being misreported as a disconnected engine
  // if an upstream caller bypasses plan normalization.
  const canonicalOperation = normalizeStudioOperationName(operation.studioId, operation.operation);
  const canonical = { ...operation, operation: canonicalOperation };
  const route = STUDIO_EXECUTION_ROUTES[canonical.studioId];
  if (!route || !route.operations.includes(canonical.operation)) return null;
  if (isStudioDocumentOperation(canonical)) {
    return {
      ...route,
      component: "StudioDocumentWorkspace",
      engineModule: "StudioDocumentWorkspace.js + ProjectAssets",
      executionMode: "verified-document-save"
    };
  }
  return route;
}

/** Use the same alias-aware registry to decide which production workspace receives a job. */
export function hasStudioExecutionOperation(execution, studioId) {
  const route = STUDIO_EXECUTION_ROUTES[studioId];
  if (!route) return false;
  return (Array.isArray(execution?.plan?.operations) ? execution.plan.operations : [])
    .some(operation => operation?.studioId === studioId &&
      route.operations.includes(normalizeStudioOperationName(studioId, operation.operation)));
}


/**
 * Final planner preflight at the browser execution boundary.
 * The server validates the model envelope; this second check verifies that
 * every requested operation still has a real local engine after aliases,
 * dependency normalization and product-specific routing have been applied.
 */
export function prepareStudioExecutionPlan(plan, preferredOrder = DEFAULT_STUDIO_OPERATION_ORDER) {
  if (!plan || typeof plan !== "object" || !Array.isArray(plan.operations)) {
    throw new Error("NYX cannot start because the planner did not provide a structured operation list.");
  }
  if (plan.operations.length > 64) {
    throw new Error("NYX cannot start more than 64 operations in one production run.");
  }

  const operations = normalizeStudioOperationDependencies(plan.operations);
  const seen = new Set();
  const operationStudios = new Set();

  for (const [index, operation] of operations.entries()) {
    if (!operation?.studioId || !operation?.operation || !operation?.parameters || typeof operation.parameters !== "object" || Array.isArray(operation.parameters)) {
      throw new Error("NYX stopped before execution: operation " + (index + 1) + " is missing its studio, action or structured settings.");
    }
    const parameters = operation.parameters || {};
    const explicitIdentity = [
      operation.operationId, operation.id, parameters.operationId,
      parameters.sceneId, parameters.shotId, parameters.characterId,
      parameters.levelId, parameters.chapterId, parameters.chapterIndex,
      parameters.trackId, parameters.assetId, parameters.campaignId, parameters.taskId
    ].filter(value => value != null && String(value).trim() !== "").map(String);
    const parameterSignature = JSON.stringify(Object.fromEntries(Object.keys(parameters).sort().map(key => [key, parameters[key]])));
    const identity = explicitIdentity.length ? explicitIdentity.join("|") : parameterSignature;
    const key = String(operation.studioId) + ":" + String(operation.operation) + ":" + identity;
    if (seen.has(key)) {
      throw new Error("NYX stopped before execution because the plan contains duplicate work: " + key + ".");
    }
    seen.add(key);
    operationStudios.add(operation.studioId);
    if (!getStudioExecutionRoute(operation)) {
      throw new Error("NYX cannot execute " + operation.studioId + ":" + operation.operation + " because that studio has no connected production engine for this action.");
    }
  }

  const leadStudio = String(plan.leadStudio || "");
  const supportingStudios = Array.isArray(plan.supportingStudios) ? plan.supportingStudios : [];
  if (operations.length && !operationStudios.has(leadStudio)) {
    throw new Error("NYX cannot start because the lead studio has no executable responsibility in this work order.");
  }
  for (const studioId of operationStudios) {
    if (studioId !== leadStudio && !supportingStudios.includes(studioId)) {
      throw new Error("NYX cannot start because " + studioId + " has an action but is missing from the planner's studio assignments.");
    }
  }
  for (const studioId of supportingStudios) {
    if (!operationStudios.has(studioId)) {
      throw new Error("NYX cannot assign " + studioId + " as a collaborator without giving it a concrete action.");
    }
  }

  // This also rejects dependency cycles before any studio is dispatched.
  const orderedOperations = orderStudioOperations(operations, preferredOrder);
  return {
    ...plan,
    operations,
    orderedOperations,
    assignedStudios: [...operationStudios],
    preflight: {
      valid: true,
      operationCount: operations.length,
      studioCount: operationStudios.size,
      checkedRoutes: operations.map(operation => ({
        studioId: operation.studioId,
        operation: operation.operation,
        executionMode: getStudioExecutionRoute(operation).executionMode
      }))
    }
  };
}
