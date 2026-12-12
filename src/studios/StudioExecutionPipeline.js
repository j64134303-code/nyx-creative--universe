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



/**
 * A failed Books deliverable must not cancel unrelated production studios.
 * Audiobook Production is the only studio whose core output strictly requires
 * a saved Books manuscript; other Books handoffs are opportunistic context.
 * Invalid dependency labels (for example a bare operation name) are removed
 * instead of being mistaken for a studio ID.
 */
export function normalizeStudioOperationDependencies(operations) {
  const knownStudios = new Set([
    "film", "music", "books", "voice", "games", "marketing",
    "characters", "audio", "animation", "comedy", "audiobooks", "research"
  ]);
  return (Array.isArray(operations) ? operations : []).map(operation => {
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
      else required.push(dependency);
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

/** Only expose saved assets belonging to studios explicitly declared upstream. */
export function selectStudioHandoffAssets(operation, assets) {
  const dependencies = [...new Set([
    ...(Array.isArray(operation?.dependsOn) ? operation.dependsOn : []),
    ...(Array.isArray(operation?.optionalDependsOn) ? operation.optionalDependsOn : [])
  ].map(dependency => dependencyParts(dependency).studioId).filter(Boolean))];
  if (!dependencies.length) return [];
  const allowed = new Set(dependencies);
  const seen = new Set();
  return (Array.isArray(assets) ? assets : []).filter(asset => {
    const id = asset?.id;
    const owner = asset?.studio_id || asset?.studioId;
    if (!id || !owner || !allowed.has(owner) || seen.has(id) || asset.metadata?.handoffReady === false || asset.metadata?.qualityStatus === "failed" || asset.metadata?.qualityStatus === "reference_only") return false;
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
    operations: ["create_timeline", "render_video", "generate_video", "edit_timeline", "develop_script", "create_storyboard", "create_document"]
  },
  music: {
    component: "BeatMakerWorkspace",
    engineModule: "BeatMakerEngine.js",
    executionMode: "local-audio-render",
    operations: ["create_beat"]
  },
  books: {
    component: "BookProductionWorkspace",
    engineModule: "BookStudioEngine.js + NYX CORE specialist writing",
    executionMode: "specialist-content-and-export",
    operations: ["write_book", "write_chapter", "format_ebook", "revise_manuscript", "edit_manuscript"]
  },
  voice: {
    component: "VoiceProductionWorkspace",
    engineModule: "NYX CORE film_narration / Groq Orpheus",
    executionMode: "speech-render",
    operations: ["generate_voice", "direct_performance"]
  },
  games: {
    component: "GameProductionWorkspace",
    engineModule: "GameStudioEngine.js",
    executionMode: "html5-game-build",
    operations: ["create_document", "create_game", "create_level", "implement_mechanics", "test_game"]
  },
  marketing: {
    component: "MarketingProductionWorkspace",
    engineModule: "NYX CORE specialist executor create_campaign + MarketingProductionWorkspace campaign export",
    executionMode: "specialist-content-and-export",
    operations: ["create_campaign", "create_content_calendar", "write_ad_copy"]
  },
  characters: {
    component: "CharacterCreationEngine",
    engineModule: "CharacterCreationEngine.js -> NYX CORE character_generate_image / Cloudflare Workers AI",
    executionMode: "image-render",
    operations: ["generate_character"]
  },
  audio: {
    component: "AudioProductionWorkspace",
    engineModule: "AudioStudioEngine.js",
    executionMode: "local-audio-render-and-mix",
    operations: ["create_sound_effect", "mix_audio"]
  },
  animation: {
    component: "AnimationProductionWorkspace",
    engineModule: "AnimationStudioEngine.js + Animation3DEngine.js (WebGL)",
    executionMode: "2d-3d-canvas-animation-record",
    operations: ["create_animation"]
  },
  comedy: {
    component: "ComedyProductionWorkspace",
    engineModule: "NYX CORE specialist executor write_comedy_scene + ComedyProductionWorkspace script export",
    executionMode: "specialist-content-and-export",
    operations: ["write_sketch", "write_standup", "write_comedy_scene", "revise_comedy", "create_document"]
  },
  audiobooks: {
    component: "AudiobookProductionWorkspace",
    engineModule: "AudiobookStudioEngine.js + NYX CORE film_narration / Groq Orpheus",
    executionMode: "chapter-speech-and-assembly",
    operations: ["create_document", "narrate_chapter", "assemble_audiobook"]
  },
  research: {
    component: "ResearchProductionWorkspace",
    engineModule: "NYX CORE research_web actions + ProjectAssets.js",
    executionMode: "live-research-and-verified-import",
    operations: ["research_web", "search_images", "search_videos", "search_audio", "search_documents", "verify_facts"]
  }
});

export function getStudioExecutionRoute(operation) {
  if (!operation || typeof operation.studioId !== "string" || typeof operation.operation !== "string") return null;
  const route = STUDIO_EXECUTION_ROUTES[operation.studioId];
  if (!route || !route.operations.includes(operation.operation)) return null;
  return route;
}

/** Use the same registry to decide which production workspace receives a job. */
export function hasStudioExecutionOperation(execution, studioId) {
  const route = STUDIO_EXECUTION_ROUTES[studioId];
  if (!route) return false;
  return (Array.isArray(execution?.plan?.operations) ? execution.plan.operations : [])
    .some(operation => operation?.studioId === studioId && route.operations.includes(operation.operation));
}
