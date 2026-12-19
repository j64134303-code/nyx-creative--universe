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
      mustBeHandoffReady: true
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
    const handoffReady = asset.metadata?.handoffReady === true &&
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
      errors: validation.errors
    };
  });
  if (!unique.length) errors.push("no_saved_deliverable");
  if (unique.length && !checks.some(check => check.valid && check.handoffReady)) {
    errors.push("no_verified_handoff_ready_deliverable");
  }
  const acceptedAssets = checks.filter(check => check.valid && check.handoffReady);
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
    errors,
    reportedAt: new Date().toISOString()
  };
}
