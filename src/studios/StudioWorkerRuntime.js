import { getStudioExecutionRoute } from "./StudioExecutionPipeline.js";
import { getStudioProductionContract, validateStudioArtifact } from "./StudioProductionContract.js";

export const NYX_WORKER_PROTOCOL_VERSION = "1.0.0";

const STUDIO_LABELS = Object.freeze({
  film: "Film & Video",
  music: "Music",
  books: "Books & Writing",
  voice: "Storytelling & Voice",
  games: "Game Creation",
  marketing: "Marketing",
  characters: "Character Studio",
  audio: "Audio Production",
  animation: "Animation",
  comedy: "Comedy & Entertainment",
  audiobooks: "Audiobook Production",
  research: "Research & Discovery"
});

function safeString(value, limit = 1000) {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function assetManifest(assets) {
  return (Array.isArray(assets) ? assets : []).filter(asset => asset?.id).map(asset => ({
    assetId: String(asset.id),
    studioId: String(asset.studio_id || asset.studioId || ""),
    assetType: String(asset.asset_type || asset.assetType || ""),
    deliverableType: String(asset.metadata?.deliverableType || ""),
    fileName: String(asset.file_name || asset.fileName || ""),
    handoffReady: asset.metadata?.handoffReady === true
  }));
}

/**
 * Create the durable contract given to the actual studio workspace.
 * It preserves the creator's plain-language brief; no magic words or
 * manually selected command vocabulary are required.
 */
export function createStudioWorkerAssignment({
  operation,
  executionId,
  productionRunId,
  route,
  upstreamAssets = [],
  originalBrief = "",
  attempt = 0
} = {}) {
  if (!operation?.studioId || !operation?.operation) {
    throw new Error("A NYX Worker needs a real studio assignment and action.");
  }
  const resolvedRoute = route || getStudioExecutionRoute(operation);
  if (!resolvedRoute) {
    throw new Error("NYX cannot assign this job because the studio has no registered engine.");
  }
  const contract = getStudioProductionContract(operation.studioId);
  if (!contract) {
    throw new Error("NYX cannot assign this job because the studio has no production contract.");
  }
  const parameters = operation.parameters && typeof operation.parameters === "object" && !Array.isArray(operation.parameters)
    ? operation.parameters : {};
  const creatorIntent = safeString(
    originalBrief || parameters.originalBrief || parameters.creatorBrief ||
    parameters.prompt || parameters.brief || parameters.request || parameters.description,
    12000
  );
  return Object.freeze({
    protocolVersion: NYX_WORKER_PROTOCOL_VERSION,
    workerId: String(executionId),
    executionId: String(executionId),
    productionRunId: String(productionRunId || ""),
    studioId: String(operation.studioId),
    studioName: STUDIO_LABELS[operation.studioId] || String(operation.studioId),
    operation: String(operation.operation),
    attempt: Math.max(0, Number(attempt) || 0),
    // One canonical creator-request envelope travels unchanged from chat to
    // every specialist workspace. Keep creator wording separate from planner
    // parameters so a planner summary can never silently replace the brief.
    creatorRequest: Object.freeze({
      version: 1,
      source: "creator",
      text: creatorIntent
    }),
    assignment: {
      creatorIntent,
      parameters,
      requiredOutcome: "Complete the assigned specialist work and save a real project deliverable.",
      autonomy: "Make specialist decisions needed to fulfil the creator's request. Ask for help only when a real dependency or approval is missing."
    },
    engine: {
      component: resolvedRoute.component,
      module: resolvedRoute.engineModule,
      mode: resolvedRoute.executionMode,
      supportedOperations: [...(resolvedRoute.operations || [])]
    },
    inputs: {
      upstreamAssets: assetManifest(upstreamAssets),
      upstreamAssetIds: assetManifest(upstreamAssets).map(asset => asset.assetId)
    },
    outputContract: {
      deliverables: [...contract.deliverables],
      formats: [...contract.formats],
      qualityGates: [...(contract.qualityGates || [])],
      mustSaveToProject: true,
      mustBeOwnedByAssignedStudio: true,
      mustBeNonEmpty: true,
      mustBeHandoffReady: !(operation.studioId === "games" && ["create_game", "test_game"].includes(operation.operation)),
      ...(operation.studioId === "games" && ["create_game", "test_game"].includes(operation.operation) ? { prototypeMayBeSavedForVerification: true } : {}),
      ...(operation.studioId === "music" && operation.operation === "create_beat" && parameters.arrangement === true
        ? { requiredArtifactSet: {
            mixDeliverableType: "instrumental-arrangement-mix-wav",
            stemDeliverableType: "instrumental-arrangement-stem",
            stemIds: ["rhythm", "bass", "chords", "melody"],
            mimeType: "audio/wav",
            channels: 2,
            minimumSizeBytes: 44
          } }
        : operation.studioId === "music" && operation.operation === "produce_song"
          ? { requiredArtifactSet: {
              mixDeliverableType: "finished-song-mix-wav",
              acceptedMixDeliverableTypes: ["finished-song-mix-wav", "suno-song-reference"],
              externalReferenceDeliverableType: "suno-song-reference",
              stemDeliverableType: "song-vocal-recording",
              stemIds: [],
              additionalDeliverableTypes: ["song-vocal-recording"],
              requiredDocumentTypes: ["song-lyrics-document"],
              mimeType: "audio/wav",
              channels: 2,
              minimumSizeBytes: 44
            } }
          : {})
    },
    workerRules: [
      "Understand the complete request, not just isolated keywords.",
      "Use the assigned studio's real registered engine and preserve the creator's intent.",
      "Use only supplied or explicitly approved upstream project assets.",
      "Do not claim a render, export, upload, publication or external action that did not happen.",
      "Save the actual deliverable before reporting completion.",
      "Report blockers with evidence; never invent a replacement output.",
      "Do not mark the job complete until the Executor verifies the saved artifact."
    ]
  });
}


const WORKER_TRANSITIONS = Object.freeze({
  assigned: ["running", "blocked", "cancelled"],
  running: ["waiting", "blocked", "completed", "failed", "cancelled"],
  waiting: ["running", "blocked", "cancelled"],
  blocked: ["running", "failed", "cancelled"],
  completed: ["verified", "failed"],
  verified: [],
  failed: [],
  cancelled: []
});

export function createStudioWorkerState(assignment) {
  if (!assignment?.workerId || !assignment?.executionId) {
    throw new Error("A worker state needs a valid NYX assignment.");
  }
  const now = new Date().toISOString();
  return {
    workerId: assignment.workerId,
    executionId: assignment.executionId,
    productionRunId: assignment.productionRunId,
    studioId: assignment.studioId,
    operation: assignment.operation,
    state: "assigned",
    progress: 0,
    checkpoints: [],
    blockers: [],
    events: [{ state: "assigned", at: now, detail: "Assignment accepted by the specialist workspace." }],
    updatedAt: now
  };
}

export function transitionStudioWorkerState(state, nextState, detail = "") {
  if (!state || !WORKER_TRANSITIONS[state.state]) {
    throw new Error("NYX cannot transition an unknown Worker state.");
  }
  if (!WORKER_TRANSITIONS[state.state].includes(nextState)) {
    throw new Error("NYX Worker cannot transition from " + state.state + " to " + nextState + ".");
  }
  const now = new Date().toISOString();
  const blockers = nextState === "blocked"
    ? [...(state.blockers || []), safeString(detail || "A required dependency or approval is missing.", 500)].slice(-20)
    : nextState === "running" ? [] : (state.blockers || []);
  const progress = nextState === "verified" ? 100
    : nextState === "running" && state.state === "assigned" ? Math.max(1, Number(state.progress) || 0)
    : Number(state.progress) || 0;
  return {
    ...state,
    state: nextState,
    progress,
    blockers,
    events: [...(state.events || []), { state: nextState, at: now, detail: safeString(detail, 500) }].slice(-50),
    updatedAt: now
  };
}

export function recordStudioWorkerCheckpoint(state, checkpoint, progress, details = "") {
  if (!state || !["running", "waiting"].includes(state.state)) {
    throw new Error("NYX can only record progress for a running or waiting Worker.");
  }
  const label = safeString(checkpoint, 120);
  if (!label) throw new Error("A Worker checkpoint needs a descriptive label.");
  const nextProgress = Number(progress);
  if (!Number.isFinite(nextProgress) || nextProgress < 0 || nextProgress > 99) {
    throw new Error("Worker progress must be between 0 and 99 until final verification.");
  }
  if (nextProgress < (Number(state.progress) || 0)) {
    throw new Error("Worker progress cannot move backwards.");
  }
  const now = new Date().toISOString();
  const item = { label, progress: nextProgress, details: safeString(details, 500), at: now };
  return {
    ...state,
    progress: nextProgress,
    checkpoints: [...(state.checkpoints || []).filter(entry => entry.label !== label), item].slice(-30),
    events: [...(state.events || []), { state: state.state, at: now, detail: "Checkpoint: " + label }].slice(-50),
    updatedAt: now
  };
}

/**
 * The Executor accepts only a callback belonging to the active Worker and
 * backed by a real, non-empty, correctly-owned, handoff-ready project asset.
 */
export function validateStudioWorkerCompletion({
  assignment,
  result,
  artifacts = [],
  verifiedExistingArtifact = null
} = {}) {
  const errors = [];
  if (!assignment) errors.push("missing_worker_assignment");
  if (!result || typeof result !== "object") errors.push("missing_worker_report");
  if (assignment && result) {
    if (result.studioId !== assignment.studioId) errors.push("worker_studio_mismatch");
    if (result.operation !== assignment.operation) errors.push("worker_operation_mismatch");
    if (result.executionId && result.executionId !== assignment.executionId) errors.push("worker_execution_mismatch");
  }
  const candidates = (Array.isArray(artifacts) ? artifacts : []).filter(Boolean);
  if (verifiedExistingArtifact) candidates.push(verifiedExistingArtifact);
  const unique = candidates.filter((asset, index, all) =>
    asset?.id && all.findIndex(item => item?.id === asset.id) === index
  );
  const checks = unique.map(asset => {
    const validation = validateStudioArtifact(asset, assignment?.studioId);
    const savedGamePrototype = assignment?.studioId === "games" &&
      ["create_game", "test_game"].includes(assignment?.operation) &&
      validation.deliverableType === "game" &&
      asset.metadata?.prototypeOnly === true &&
      asset.metadata?.finishedGame !== true &&
      validation.valid &&
      asset.metadata?.artifactValidation?.valid !== false;
    const handoffReady = !savedGamePrototype &&
      asset.metadata?.handoffReady === true &&
      asset.metadata?.artifactValidation?.valid !== false &&
      validation.valid && validation.handoffReady;
    return {
      assetId: String(asset.id || ""),
      studioId: String(asset.studio_id || asset.studioId || ""),
      deliverableType: validation.deliverableType,
      mimeType: validation.mimeType,
      sizeBytes: validation.sizeBytes,
      valid: validation.valid,
      handoffReady,
      savedGamePrototype,
      errors: validation.errors
    };
  });
  if (!unique.length) errors.push("no_saved_deliverable");
  const acceptedPrototype = assignment?.studioId === "games" &&
    ["create_game", "test_game"].includes(assignment?.operation) &&
    checks.some(check => check.valid && check.savedGamePrototype);
  if (unique.length && !checks.some(check => check.valid && check.handoffReady) && !acceptedPrototype) {
    errors.push("no_verified_handoff_ready_deliverable");
  }

  const requiredSet = assignment?.outputContract?.requiredArtifactSet;
  let requiredArtifactSetCheck = null;
  if (requiredSet) {
    const runAssets = unique.filter(asset =>
      asset.studio_id === assignment.studioId &&
      asset.metadata?.studioExecutionId === assignment.executionId
    );
    const acceptedMixTypes = requiredSet.acceptedMixDeliverableTypes || [requiredSet.mixDeliverableType];
    const mix = runAssets.find(asset => acceptedMixTypes.includes(asset.metadata?.deliverableType));
    const isExternalSongReference = Boolean(mix && requiredSet.externalReferenceDeliverableType &&
      mix.metadata?.deliverableType === requiredSet.externalReferenceDeliverableType);
    const stems = Object.fromEntries((requiredSet.stemIds || []).map(stemId => [
      stemId,
      runAssets.find(asset =>
        asset.metadata?.deliverableType === requiredSet.stemDeliverableType &&
        asset.metadata?.stemId === stemId
      ) || null
    ]));
    const missingStemIds = Object.entries(stems).filter(([, asset]) => !asset).map(([stemId]) => stemId);
    const missingAdditionalDeliverableTypes = isExternalSongReference ? [] : (requiredSet.additionalDeliverableTypes || []).filter(type =>
      !runAssets.some(asset => asset.metadata?.deliverableType === type &&
        asset.metadata?.playbackVerified === true && asset.metadata?.handoffReady === true &&
        Number(asset.size_bytes || 0) > 0 && Boolean(asset.signedUrl))
    );
    const missingRequiredDocumentTypes = (requiredSet.requiredDocumentTypes || []).filter(type =>
      !runAssets.some(asset => asset.metadata?.deliverableType === type &&
        asset.metadata?.handoffReady === true && asset.metadata?.contentVerified === true && Number(asset.size_bytes || 0) > 0 &&
        Boolean(asset.signedUrl) && asset.metadata?.artifactValidation?.valid !== false)
    );
    const candidatesToCheck = (isExternalSongReference ? [] : [mix, ...Object.values(stems)]).filter(Boolean);
    const invalidFiles = candidatesToCheck.filter(asset =>
      String(asset.mime_type || "").toLowerCase() !== requiredSet.mimeType ||
      Number(asset.size_bytes || 0) <= Number(requiredSet.minimumSizeBytes || 0) ||
      asset.metadata?.handoffReady !== true ||
      asset.metadata?.playbackVerified !== true ||
      Number(asset.metadata?.channels) !== Number(requiredSet.channels || 2) ||
      asset.metadata?.artifactValidation?.valid === false ||
      !asset.signedUrl
    ).map(asset => String(asset.id));
    const externalSongUrls = Array.isArray(mix?.metadata?.externalSongUrls) ? mix.metadata.externalSongUrls : [];
    const validExternalSongUrls = externalSongUrls.length > 0 && externalSongUrls.every(value => {
      try {
        const url = new URL(value);
        return url.protocol === "https:" && (url.hostname === "suno.com" || url.hostname.endsWith(".suno.com") || url.hostname === "suno.ai" || url.hostname.endsWith(".suno.ai"));
      } catch { return false; }
    });
    const externalSongReferenceValid = isExternalSongReference &&
      mix.metadata?.externalProvider === "Suno" &&
      mix.metadata?.contentVerified === true &&
      mix.metadata?.handoffReady === true &&
      ["streaming", "complete"].includes(String(mix.metadata?.sunoStatus || "").toLowerCase()) &&
      String(mix.mime_type || "").toLowerCase().startsWith("text/") &&
      Number(mix.size_bytes || 0) > 0 && Boolean(mix.signedUrl) && validExternalSongUrls;
    const audioMixValid = !isExternalSongReference && Boolean(mix) &&
      String(mix.mime_type || "").toLowerCase() === requiredSet.mimeType &&
      Number(mix.size_bytes || 0) > Number(requiredSet.minimumSizeBytes || 0) &&
      mix.metadata?.handoffReady === true &&
      mix.metadata?.playbackVerified === true &&
      Number(mix.metadata?.channels) === Number(requiredSet.channels || 2) &&
      mix.metadata?.artifactValidation?.valid !== false && Boolean(mix.signedUrl);
    const mixValid = externalSongReferenceValid || audioMixValid;
    requiredArtifactSetCheck = {
      valid: mixValid && missingStemIds.length === 0 && missingAdditionalDeliverableTypes.length === 0 && missingRequiredDocumentTypes.length === 0 && invalidFiles.length === 0,
      mixAssetId: mix?.id || null,
      stemAssetIds: Object.fromEntries(Object.entries(stems).map(([stemId, asset]) => [stemId, asset?.id || null])),
      missingStemIds,
      missingAdditionalDeliverableTypes,
      missingRequiredDocumentTypes,
      externalSongReference: isExternalSongReference,
      externalSongUrls: externalSongReferenceValid ? externalSongUrls : [],
      invalidAssetIds: invalidFiles
    };
    if (!requiredArtifactSetCheck.valid) errors.push("required_audio_export_set_incomplete");
  }

  const acceptedAssets = checks.filter(check => check.valid && (check.handoffReady || check.savedGamePrototype));
  return {
    protocolVersion: NYX_WORKER_PROTOCOL_VERSION,
    workerId: assignment?.workerId || null,
    executionId: assignment?.executionId || null,
    productionRunId: assignment?.productionRunId || null,
    studioId: assignment?.studioId || null,
    operation: assignment?.operation || null,
    accepted: errors.length === 0,
    state: errors.length ? "rejected" : "verified",
    artifactIds: acceptedAssets.map(asset => asset.assetId),
    artifactChecks: checks,
    requiredArtifactSetCheck,
    errors,
    reportedAt: new Date().toISOString()
  };
}
