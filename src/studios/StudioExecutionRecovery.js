import { orderStudioOperations, normalizeStudioOperationName } from "./StudioExecutionPipeline.js";
import { getInterruptedStudioDisposition } from "./StudioExecutionSupervisor.js";
import { createCreatorSampleReview, shouldRequireCreatorSampleReview } from "./StudioReviewCheckpoint.js";
import { getRequiredGameVerificationChecks, validateGameCompletionEvidence } from "./StudioProductionContract.js";

const DEFAULT_STUDIO_ORDER = [
  "research", "characters", "books", "voice", "music", "audio",
  "animation", "comedy", "film", "games", "audiobooks", "marketing"
];

export function hasRecoverableStudioRun(rows) {
  return (Array.isArray(rows) ? rows : []).some(row =>
    ["planned", "dispatched", "failed", "skipped"].includes(String(row?.status || "")) ||
    (row?.studio_id === "games" && row?.status === "succeeded") ||
    row?.details?.creatorReview?.status === "awaiting_creator_review"
  );
}

/**
 * Extract a creator-specified saved production title from a natural-language
 * resume request. Quoted titles take precedence; named recovery phrases such
 * as "the earlier Subway Escape recovery" identify the run without relying on
 * the browser's active-project selection.
 */
export function inferRequestedProductionRunId(message = "") {
  const text = String(message || "").trim();
  const labeledProductionRun = text.match(/\bproduction\s+run\s+(?:id\s*[:#]?\s*)?([a-z0-9][a-z0-9_-]{5,})\b/i);
  const labeledRunId = text.match(/\brun\s+(?:id|identifier)\s*[:#]?\s*([a-z0-9][a-z0-9_-]{5,})\b/i);
  const labeled = labeledProductionRun || labeledRunId;
  if (labeled?.[1]) return labeled[1];
  const stableRunId = text.match(/\bnyx-[a-z0-9]{10,16}\b/i);
  if (stableRunId?.[0]) return stableRunId[0];
  const uuid = text.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/i);
  return uuid?.[0] || "";
}

export function inferRequestedProjectRunTitle(message = "") {
  const text = String(message || "").trim();
  const quoted = text.match(/[“"']([^”"']{2,100})[”"']/)?.[1]?.trim();
  if (quoted) return quoted;
  const named = text.match(/\b(?:earlier|existing|saved|previous)\s+([a-z0-9][a-z0-9'’:-]*(?:\s+[a-z0-9][a-z0-9'’:-]*){0,5})\s+(?:recovery|production|game|run)\b/i);
  return named?.[1]?.trim() || "";
}

function normalizeRunTitle(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’‘“”"'\`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Resolve an explicit resume request across the user's saved projects.
 * A clearly newer matching run wins (the common case when a creator repeats
 * a project title in a later project). Near-tied candidates remain ambiguous:
 * NYX must never silently resume an arbitrary project.
 */
/**
 * Prefer unfinished runs created in the current chat before considering
 * other unfinished runs in the same project. This lets natural-language
 * follow-ups such as "finish creating it" resume the game the creator is
 * actively discussing without guessing between unrelated project runs.
 */
export function prioritizeRecoverableRunsForConversation(runGroups, conversationId, originalBrief = "") {
  const groups = Array.isArray(runGroups) ? runGroups : [];
  if (!conversationId) return groups;
  const matching = groups.filter(rows => Array.isArray(rows) && rows.some(row =>
    row?.conversation_id === conversationId ||
    row?.run_conversation_id === conversationId ||
    row?.details?.runSnapshot?.conversationId === conversationId
  ));
  if (!matching.length) return groups;

  // A single chat can contain repeated retries of the same brief. Prefer an
  // exact original-brief match so unrelated work in that chat cannot win.
  const requestedBrief = normalizeRunTitle(originalBrief);
  if (requestedBrief) {
    const exactMatches = matching.filter(rows => {
      const snapshotRow = rows.find(row => row?.details?.runSnapshot || row?.run_prompt || row?.base_message);
      const snapshot = snapshotRow?.details?.runSnapshot;
      const savedBrief = snapshot?.baseExecution?.message || snapshotRow?.base_message ||
        snapshot?.filmCommand?.prompt || snapshotRow?.run_prompt || "";
      return normalizeRunTitle(savedBrief) === requestedBrief;
    });
    if (exactMatches.length) {
      // If the same request was submitted more than once, resume the run with
      // the most verified progress; break ties by recency, not by run ID.
      const progress = rows => {
        const completed = rows.filter(row => ["succeeded", "completed"].includes(String(row?.status || ""))).length;
        const handedOff = rows.filter(row => row?.handoff_ready === true).length;
        const latestAt = Math.max(...rows.map(row => new Date(row?.created_at || 0).getTime()).filter(Number.isFinite));
        return { completed, handedOff, latestAt: Number.isFinite(latestAt) ? latestAt : 0 };
      };
      return [exactMatches.sort((a, b) => {
        const left = progress(a), right = progress(b);
        return right.completed - left.completed || right.handedOff - left.handedOff || right.latestAt - left.latestAt;
      })[0]];
    }
  }
  return matching;
}

export function resolveRecoverableProjectRun(runGroups, requestedTitle = "") {
  const requested = normalizeRunTitle(requestedTitle);
  const candidates = (Array.isArray(runGroups) ? runGroups : [])
    .filter(rows => Array.isArray(rows) && rows.length && hasRecoverableStudioRun(rows))
    .map(rows => {
      const snapshotRow = rows.find(row =>
        row.details?.runSnapshot || Array.isArray(row.run_plan_operations)
      );
      const snapshot = snapshotRow?.details?.runSnapshot;
      const operations = snapshot?.baseExecution?.plan?.operations || snapshotRow?.run_plan_operations;
      if (!Array.isArray(operations) || !operations.length) return null;
      const title = snapshot?.filmCommand?.title || snapshotRow?.run_title ||
        snapshot?.baseExecution?.title || snapshotRow?.base_title || "";
      const prompt = snapshot?.filmCommand?.prompt || snapshotRow?.run_prompt ||
        snapshot?.baseExecution?.message || snapshotRow?.base_message || snapshot?.brief || "";
      const normalizedTitle = normalizeRunTitle(title);
      const normalizedPrompt = normalizeRunTitle(prompt);
      if (requested && normalizedTitle !== requested && !normalizedPrompt.includes(requested)) return null;
      const latestAt = Math.max(...rows.map(row => new Date(row.created_at || 0).getTime()).filter(Number.isFinite));
      return {
        projectId: rows[0].project_id,
        productionRunId: rows[0].production_run_id,
        rows,
        title: String(title || "").trim(),
        latestAt: Number.isFinite(latestAt) ? latestAt : 0
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.latestAt - a.latestAt);
  if (!candidates.length) return { status: "none", candidate: null, candidates: [] };
  if (candidates.length === 1) return { status: "selected", candidate: candidates[0], candidates };
  // Without a quoted title, multiple unfinished projects are not comparable:
  // keep the choice explicit instead of treating "continue" as "latest".
  if (!requested) return { status: "ambiguous", candidate: null, candidates };
  // Only auto-select when the newest matching run is clearly later than the
  // next candidate. A one-minute guard avoids arbitrary choices for concurrent runs.
  if (candidates[0].latestAt - candidates[1].latestAt >= 60_000) {
    return { status: "selected", candidate: candidates[0], candidates };
  }
  return { status: "ambiguous", candidate: null, candidates };
}

function rowAssets(row, assets) {
  const ids = new Set(Array.isArray(row?.asset_ids) ? row.asset_ids : []);
  return (Array.isArray(assets) ? assets : []).filter(asset =>
    ids.has(asset?.id) && (asset.studio_id || asset.studioId) === row.studio_id
  );
}

/**
 * Music and Books deliberately wait for an explicit completion callback after
 * saving their full deliverable set. If the browser closed after the files were
 * saved but before that callback reached the ledger, safely reconcile the
 * already-verified files instead of regenerating them.
 */
export function hasCompleteExplicitStudioOutputSet(row, assets) {
  if (!row?.handoff_ready) return false;
  const owned = rowAssets(row, assets);
  const types = new Set(owned.map(asset => String(asset.metadata?.deliverableType || "")));
  if (row.studio_id === "books") {
    return types.has("editable-book-manuscript") && types.has("ebook-epub");
  }
  if (row.studio_id === "music") {
    return types.has("generated-beat-wav") ||
      (types.has("instrumental-arrangement-mix-wav") && types.has("instrumental-arrangement-stem"));
  }
  if (row.studio_id === "games") {
    const completeGameEvidence = owned.some(asset => {
      const metadata = asset.metadata || {};
      const gameplay = metadata.gameplayVerification || {};
      const brief = String(
        row.details?.runSnapshot?.baseExecution?.message ||
        row.details?.runSnapshot?.productionManifest?.brief ||
        row.details?.runSnapshot?.baseExecution?.productionManifest?.brief || ""
      );
      const requiredChecks = new Set([
        ...getRequiredGameVerificationChecks(brief),
        ...(Array.isArray(gameplay.requiredChecks)
          ? gameplay.requiredChecks.filter(check => typeof check === "string" && check.trim())
          : [])
      ]);
      return requiredChecks.size > 0 && validateGameCompletionEvidence(asset, brief).valid;
    });
    return completeGameEvidence;
  }
  return false;
}

/**
 * Rebuild a browser execution queue from the durable ledger. Only runs that
 * contain the versioned snapshot written by the current runner are resumable;
 * older ledger rows are left untouched rather than guessed or replayed.
 */
export function buildStudioRecoveryQueue({ rows, assets, projectId, conversationId, allowConversationMismatch = false }) {
  const sourceRows = Array.isArray(rows) ? rows : [];
  if (!sourceRows.length || !projectId || (!conversationId && !allowConversationMismatch)) return null;
  const runId = sourceRows[0]?.production_run_id;
  if (!runId) return null;
  const runRows = sourceRows.filter(row => row.production_run_id === runId);
  const snapshotRow = runRows.find(row =>
    row.details?.schemaVersion === 1 &&
    row.details?.runSnapshot?.baseExecution?.id === runId
  );
  const snapshot = snapshotRow?.details?.runSnapshot;
  // A project can contain many unrelated conversations. Never infer ownership
  // from recency: only recover a run explicitly bound to this conversation.
  if (!allowConversationMismatch && (!snapshot?.conversationId || snapshot.conversationId !== conversationId)) return null;
  if (!snapshot?.baseExecution?.plan?.operations?.length) return null;

  const rawLedgerOperations = runRows.map(row => {
    const saved = row.details?.operationSnapshot;
    if (!saved?.studioId || !saved?.operation) return null;
    return {
      ...saved,
      sourceOperationName: String(saved.operation),
      operation: normalizeStudioOperationName(saved.studioId, saved.operation),
      ledgerExecutionId: row.execution_id,
      currentExecutionId: saved.executionId || null,
      ledgerState: {
        status: row.status,
        execution_mode: row.execution_mode || null,
        error_code: row.error_code || null,
        error_message: row.error_message || null,
        asset_ids: Array.isArray(row.asset_ids) ? row.asset_ids : [],
        handoff_ready: row.handoff_ready === true,
        started_at: row.started_at || null,
        finished_at: row.finished_at || null,
        details: row.details || {}
      }
    };
  }).filter(Boolean);

  // Collapse only proven legacy alias duplicates: the raw saved operation name
  // must differ from its canonical name and an equivalent canonical row with
  // identical parameters must exist. Never collapse two repeated canonical
  // stages merely because they share a studio and operation.
  const operationGroups = new Map();
  for (const operation of rawLedgerOperations) {
    const key = operation.studioId + ":" + operation.operation;
    if (!operationGroups.has(key)) operationGroups.set(key, []);
    operationGroups.get(key).push(operation);
  }
  const stableParameters = operation => {
    try { return JSON.stringify(operation?.parameters || {}); }
    catch { return ""; }
  };
  const recoveryStatusRank = status => ({
    succeeded: 5,
    planned: 4,
    dispatched: 3,
    failed: 2,
    skipped: 1
  }[status] || 0);
  const ledgerOperations = [...operationGroups.values()].flatMap(group => {
    const canonicalRows = group.filter(operation => operation.sourceOperationName === operation.operation);
    const consumedCanonicalIds = new Set();
    const pairedAliasWinners = [];
    const preservedAliases = [];
    for (const alias of group.filter(operation => operation.sourceOperationName !== operation.operation)) {
      const signature = stableParameters(alias);
      const canonicalMatch = canonicalRows
        .filter(operation => !consumedCanonicalIds.has(operation.ledgerExecutionId) && stableParameters(operation) === signature)
        .sort((a, b) =>
          recoveryStatusRank(b.ledgerState.status) - recoveryStatusRank(a.ledgerState.status) ||
          String(b.ledgerExecutionId).localeCompare(String(a.ledgerExecutionId))
        )[0];
      if (canonicalMatch) {
        consumedCanonicalIds.add(canonicalMatch.ledgerExecutionId);
        pairedAliasWinners.push(
          recoveryStatusRank(alias.ledgerState.status) > recoveryStatusRank(canonicalMatch.ledgerState.status)
            ? alias : canonicalMatch
        );
      } else preservedAliases.push(alias);
    }
    const unpairedCanonicalRows = canonicalRows.filter(operation => !consumedCanonicalIds.has(operation.ledgerExecutionId));
    return [...unpairedCanonicalRows, ...pairedAliasWinners, ...preservedAliases].sort((a, b) =>
      Math.max(0, Number(a.ledgerState.details?.creatorReview?.revision || a.parameters?.sampleRevision || 0)) -
        Math.max(0, Number(b.ledgerState.details?.creatorReview?.revision || b.parameters?.sampleRevision || 0)) ||
      String(a.ledgerExecutionId).localeCompare(String(b.ledgerExecutionId))
    );
  });
  if (!ledgerOperations.length) return null;

  const rowByExecutionId = new Map(runRows.map(row => [row.execution_id, row]));
  const completedOperations = [];
  // Failed and skipped rows are deliberately requeued below. They must not remain
  // in failedOperations, because dispatch uses that list to block dependents.
  // A retry must get a clean dependency state; only a new failure in this run
  // should block downstream work.
  const failedOperations = [];
  const pendingOperations = [];
  const skippedOperations = [];
  const blockedOperations = [];
  const errors = [];

  for (const operation of ledgerOperations) {
    const row = rowByExecutionId.get(operation.ledgerExecutionId);
    if (!row) continue;
    // A browser interruption can occur after Games has durably saved its
    // HTML prototype but before the specialist completion callback updates the
    // ledger. Reconcile only the exact artifact owned by this dispatched
    // execution; never infer completion from a similarly named project file.
    const interruptedGamePrototype = row.status === "dispatched" && row.studio_id === "games"
      ? rowAssets(row, assets).find(asset =>
          asset?.metadata?.productionRunId === runId &&
          asset?.metadata?.studioExecutionId === row.execution_id &&
          asset?.metadata?.studioOperation === "create_game" &&
          asset?.metadata?.artifactValidation?.valid === true &&
          asset?.metadata?.prototypeOnly === true &&
          asset?.metadata?.finishedGame !== true &&
          /^playable-html5-.*-prototype$/i.test(String(asset?.metadata?.deliverableType || "")) &&
          /\.html?$/i.test(String(asset?.file_name || "")) &&
          Boolean(asset?.signedUrl)
        )
      : null;
    // Older runners marked a saved game prototype as succeeded even though
    // the creator's full brief had not been playtested. Preserve that build,
    // but recover a dedicated test_game stage instead of treating it as final
    // or regenerating the game from scratch. The same path now handles a
    // dispatched build only when its exact execution-owned artifact is proven.
    if ((row.status === "succeeded" || interruptedGamePrototype) && row.studio_id === "games" &&
        !hasCompleteExplicitStudioOutputSet(row, assets)) {
      const isSavedPrototype = asset =>
        asset?.metadata?.prototypeOnly === true &&
        asset?.metadata?.finishedGame !== true &&
        Boolean(asset?.signedUrl);
      const prototypeAsset = interruptedGamePrototype ||
        rowAssets(row, assets).find(isSavedPrototype) ||
        (Array.isArray(assets) ? assets : []).find(asset =>
          (asset.studio_id || asset.studioId) === "games" &&
          asset.metadata?.productionRunId === runId &&
          isSavedPrototype(asset)
        );
      operation.ledgerState = {
        ...operation.ledgerState,
        status: "succeeded",
        asset_ids: prototypeAsset ? [prototypeAsset.id] : (Array.isArray(row.asset_ids) ? row.asset_ids : []),
        handoff_ready: false,
        error_code: null,
        error_message: null,
        finished_at: row.finished_at || null,
        details: {
          ...(operation.ledgerState.details || {}),
          ...(interruptedGamePrototype ? {
            recovery: {
              reason: "saved_prototype_reconciled_after_interruption",
              sourceAssetId: prototypeAsset.id,
              sourceExecutionId: row.execution_id
            }
          } : {})
        }
      };
      completedOperations.push({
        studioId: operation.studioId,
        operation: operation.operation,
        completionType: interruptedGamePrototype
          ? "saved-prototype-reconciled-after-interruption"
          : "saved-prototype-preserved-for-gameplay-verification"
      });
      const existingTestOperation = ledgerOperations.find(item =>
        item.studioId === "games" && item.operation === "test_game"
      );
      if (prototypeAsset && !existingTestOperation) {
        const testOperation = {
          studioId: "games",
          operation: "test_game",
          parameters: {
            existingGameAssetId: prototypeAsset.id,
            existingPrototypeAssetIds: [prototypeAsset.id],
            recoveryMode: "verify_existing_game",
            originalBrief: snapshot.baseExecution?.message || snapshot.productionManifest?.brief || ""
          },
          dependsOn: [],
          optionalDependsOn: [],
          ledgerExecutionId: runId + "-gameplay-verification",
          currentExecutionId: null,
          needsLedgerInsert: true,
          ledgerState: {
            status: "planned",
            error_code: null,
            error_message: null,
            asset_ids: [],
            handoff_ready: false,
            started_at: null,
            finished_at: null,
            details: { recovery: { reason: "saved_prototype_requires_full_gameplay_verification", sourceAssetId: prototypeAsset.id } }
          }
        };
        ledgerOperations.push(testOperation);
        pendingOperations.push(testOperation);
      } else if (!prototypeAsset) {
        blockedOperations.push({
          studioId: "games",
          operation: "test_game",
          ledgerExecutionId: existingTestOperation?.ledgerExecutionId || null,
          reason: "saved_game_build_not_found_or_not_reopenable",
          assetIds: []
        });
        failedOperations.push({
          studioId: "games",
          operation: "test_game",
          ledgerExecutionId: existingTestOperation?.ledgerExecutionId || null,
          reason: "saved_game_build_not_found_or_not_reopenable"
        });
        errors.push("Games: the earlier run was marked successful, but its playable prototype could not be safely reopened. No replacement game was created.");
      } else if (existingTestOperation && ["planned", "failed", "skipped"].includes(existingTestOperation.ledgerState?.status)) {
        existingTestOperation.parameters = {
          ...(existingTestOperation.parameters || {}),
          existingGameAssetId: prototypeAsset.id,
          existingPrototypeAssetIds: [prototypeAsset.id],
          recoveryMode: "verify_existing_game",
          originalBrief: snapshot.baseExecution?.message || snapshot.productionManifest?.brief || ""
        };
        existingTestOperation.ledgerState = {
          ...existingTestOperation.ledgerState,
          status: "planned",
          error_code: null,
          error_message: null,
          handoff_ready: false,
          details: {
            ...(existingTestOperation.ledgerState.details || {}),
            recovery: {
              reason: "saved_prototype_requires_full_gameplay_verification",
              sourceAssetId: prototypeAsset.id
            }
          }
        };
      } else if (existingTestOperation?.ledgerState?.status === "succeeded") {
        blockedOperations.push({
          studioId: "games",
          operation: "test_game",
          ledgerExecutionId: existingTestOperation?.ledgerExecutionId || null,
          reason: "browser_qa_still_required",
          assetIds: [prototypeAsset.id]
        });
        errors.push("Games: creator playtest evidence exists, but NYX browser QA is still required before this game can be marked finished.");
      }
      continue;
    }
    if (row.status === "succeeded" ||
        (["dispatched", "failed"].includes(row.status) && hasCompleteExplicitStudioOutputSet(row, assets))) {
      operation.ledgerState.status = "succeeded";
      completedOperations.push({
        studioId: operation.studioId,
        operation: operation.operation,
        completionType: row.status === "succeeded" ? "verified-saved-artifact" : "reconciled-saved-artifact"
      });
      continue;
    }
    const savedOperationEvidence = (Array.isArray(assets) ? assets : []).filter(asset =>
      asset?.metadata?.productionRunId === runId &&
      (asset.studio_id || asset.studioId) === operation.studioId &&
      asset.metadata?.studioOperation === operation.operation &&
      (operation.studioId !== "games" || operation.operation !== "create_game" || asset.metadata?.studioExecutionId === row.execution_id) &&
      asset.metadata?.artifactValidation?.valid !== false
    );
    if (row.status === "failed" && savedOperationEvidence.length) {
      operation.ledgerState = {
        ...operation.ledgerState,
        status: "failed",
        error_code: "saved_output_after_failed_callback",
        error_message: "A project file from this operation exists, but the operation did not record a verified completion. NYX will inspect it rather than create a duplicate.",
        finished_at: null
      };
      blockedOperations.push({
        studioId: operation.studioId,
        operation: operation.operation,
        ledgerExecutionId: operation.ledgerExecutionId,
        reason: "saved_output_requires_reconciliation",
        assetIds: savedOperationEvidence.map(asset => asset.id)
      });
      failedOperations.push({
        studioId: operation.studioId,
        operation: operation.operation,
        ledgerExecutionId: operation.ledgerExecutionId,
        reason: "saved_output_requires_reconciliation"
      });
      errors.push(operation.studioId + ": a saved output exists but its completion was not verified; duplicate production is held.");
      continue;
    }
    if (row.status === "skipped") {
      skippedOperations.push({
        studioId: operation.studioId,
        operation: operation.operation,
        ledgerExecutionId: operation.ledgerExecutionId,
        blockedBy: row.error_message || "dependency_failed"
      });
      // Skipped work never started, so it is safe to re-evaluate after its
      // upstream dependencies are restored.
      if (row.error_message) errors.push(operation.studioId + ": " + row.error_message);
      operation.ledgerState = {
        ...operation.ledgerState,
        status: "planned",
        error_code: null,
        error_message: null,
        started_at: null,
        finished_at: null
      };
      pendingOperations.push(operation);
      continue;
    }
    if (row.status === "failed") {
      const failureDisposition = getInterruptedStudioDisposition(row);
      if (failureDisposition.action === "reconcile") {
        operation.ledgerState = {
          ...operation.ledgerState,
          status: "failed",
          error_code: savedOperationEvidence.length ? "saved_output_after_failed_callback" : "failure_not_proven_safe_to_replay",
          error_message: savedOperationEvidence.length
            ? "A project file from this operation exists, but the operation did not record a verified completion. NYX will inspect it rather than create a duplicate."
            : "The executor did not prove that retrying this failed stage is safe. NYX is holding it rather than risk duplicate work.",
          finished_at: null
        };
        blockedOperations.push({
          studioId: operation.studioId,
          operation: operation.operation,
          ledgerExecutionId: operation.ledgerExecutionId,
          reason: failureDisposition.reason,
          assetIds: savedOperationEvidence.map(asset => asset.id)
        });
        failedOperations.push({
          studioId: operation.studioId,
          operation: operation.operation,
          ledgerExecutionId: operation.ledgerExecutionId,
          reason: failureDisposition.reason
        });
        errors.push(operation.studioId + ": failed work is held until NYX can verify it is safe to retry.");
        continue;
      }
      if (row.error_message) errors.push(operation.studioId + ": " + row.error_message);
      operation.ledgerState = {
        ...operation.ledgerState,
        status: "planned",
        error_code: null,
        error_message: null,
        started_at: null,
        finished_at: null
      };
      pendingOperations.push(operation);
      continue;
    }
    const interruptedDisposition = getInterruptedStudioDisposition(row);
    if (interruptedDisposition.action === "reconcile") {
      operation.ledgerState = {
        ...operation.ledgerState,
        status: "failed",
        error_code: "interrupted_output_unverified",
        error_message: "This stage was dispatched before the browser stopped, but its final output was not verified. NYX will not repeat it automatically.",
        finished_at: null
      };
      blockedOperations.push({
        studioId: operation.studioId,
        operation: operation.operation,
        ledgerExecutionId: operation.ledgerExecutionId,
        reason: savedOperationEvidence.length ? "saved_output_requires_reconciliation" : interruptedDisposition.reason,
        assetIds: savedOperationEvidence.map(asset => asset.id)
      });
      failedOperations.push({
        studioId: operation.studioId,
        operation: operation.operation,
        ledgerExecutionId: operation.ledgerExecutionId,
        reason: "interrupted_output_unverified"
      });
      errors.push(operation.studioId + ": output needs reconciliation before it can safely be repeated.");
      continue;
    }
    if (interruptedDisposition.action === "retry") {
      operation.ledgerState = {
        ...operation.ledgerState,
        status: "planned",
        error_code: null,
        error_message: null,
        started_at: null,
        finished_at: null
      };
      pendingOperations.push(operation);
      continue;
    }
    if (row.status === "planned") {
      pendingOperations.push(operation);
    }
  }

  const queueOperations = orderStudioOperations(
    pendingOperations.filter(operation => operation.studioId !== "film"),
    DEFAULT_STUDIO_ORDER
  );
  const savedAssets = (Array.isArray(assets) ? assets : []).filter(asset =>
    asset?.id &&
    asset.metadata?.productionRunId === runId &&
    asset.metadata?.artifactValidation?.valid !== false
  );
  const characterRow = runRows.find(row => row.studio_id === "characters" && row.status === "succeeded");
  const characterAssetIds = Array.isArray(characterRow?.asset_ids) ? characterRow.asset_ids : [];
  const filmLedgerRow = runRows.find(row => row.studio_id === "film");
  const filmSavedEvidence = (Array.isArray(assets) ? assets : []).filter(asset =>
    asset?.metadata?.productionRunId === runId &&
    (asset.studio_id || asset.studioId) === "film" &&
    asset.metadata?.studioOperation === filmLedgerRow?.operation &&
    asset.metadata?.artifactValidation?.valid !== false
  );
  const pendingReviewRow = runRows.find(row =>
    row.details?.creatorReview?.status === "awaiting_creator_review"
  );
  const pendingReviewAsset = pendingReviewRow
    ? savedAssets.find(asset => asset.id === pendingReviewRow.details?.creatorReview?.artifactId)
    : null;
  const reviewCheckpoint = pendingReviewRow && pendingReviewAsset
    ? createCreatorSampleReview({
        runId,
        operation: { studioId: pendingReviewRow.studio_id, operation: pendingReviewRow.operation },
        artifact: pendingReviewAsset,
        revision: pendingReviewRow.details?.creatorReview?.revision || 0
      })
    : null;
  const reviewApproved = runRows.some(row => row.details?.creatorReview?.status === "approved");
  const reviewRevisionCount = Math.max(0, ...runRows.map(row =>
    Number(row.details?.creatorReview?.revision || row.details?.operationSnapshot?.parameters?.sampleRevision || 0)
  ));
  const reviewCheckpointRequired = shouldRequireCreatorSampleReview({
    operations: ledgerOperations,
    brief: snapshot.baseExecution?.message || "",
    plan: snapshot.baseExecution?.plan || {}
  });
  const filmDisposition = getInterruptedStudioDisposition(filmLedgerRow);
  const filmNeedsReconciliation = filmDisposition.action === "reconcile" ||
    (filmLedgerRow?.status === "failed" && filmSavedEvidence.length > 0);
  if (filmNeedsReconciliation) {
    blockedOperations.push({
      studioId: "film",
      operation: filmLedgerRow?.operation || "film_production",
      ledgerExecutionId: filmLedgerRow?.execution_id || null,
      reason: filmDisposition.reason || "saved_output_requires_reconciliation",
      assetIds: filmSavedEvidence.map(asset => asset.id)
    });
    failedOperations.push({
      studioId: "film",
      operation: filmLedgerRow?.operation || "film_production",
      ledgerExecutionId: filmLedgerRow?.execution_id || null,
      reason: "interrupted_output_unverified"
    });
    errors.push(filmSavedEvidence.length
      ? "Film: a saved output exists but completion was not verified. NYX will not render it again automatically."
      : "Film: the editor/export was interrupted before a final video could be verified. NYX will not render it again automatically.");
  }

  return {
    id: runId,
    // Keep the exact original brief on the recovered queue as a first-class
    // field. The base execution and production manifest are both durable
    // sources, but downstream planners should not have to know snapshot shape.
    originalBrief: String(snapshot.baseExecution?.originalBrief || snapshot.baseExecution?.message || snapshot.productionManifest?.brief || snapshot.baseExecution?.productionManifest?.brief || "").trim(),
    brief: String(snapshot.baseExecution?.originalBrief || snapshot.baseExecution?.message || snapshot.productionManifest?.brief || snapshot.baseExecution?.productionManifest?.brief || "").trim(),
    baseExecution: snapshot.baseExecution,
    snapshotLedgerExecutionId: snapshotRow?.execution_id || null,
    ledgerOperations,
    requireAllStudioOutputs: new Set(ledgerOperations.map(operation => operation.studioId)).size === 12,
    operations: queueOperations,
    reviewCheckpointRequired: reviewCheckpointRequired || Boolean(reviewCheckpoint),
    reviewCheckpointCompleted: reviewApproved,
    reviewCheckpointRevisionCount: reviewRevisionCount,
    awaitingCreatorReview: Boolean(reviewCheckpoint),
    reviewCheckpoint,
    reviewCheckpointOperationId: pendingReviewRow?.execution_id || null,
    nextIndex: 0,
    savedAssets,
    failedOperations,
    completedOperations,
    skippedOperations,
    blockedOperations,
    errors,
    ledgerErrors: [],
    knownAssets: Array.isArray(assets) ? assets : [],
    productionManifest: snapshot.productionManifest || snapshot.baseExecution.productionManifest || null,
    characterAssetIds,
    projectId,
    conversationId,
    filmCommand: filmNeedsReconciliation || filmLedgerRow?.status === "succeeded" ? null : (snapshot.filmCommand || null)
  };
}
