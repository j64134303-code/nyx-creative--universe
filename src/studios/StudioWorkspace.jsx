import React, { useEffect, useRef, useState } from "react";
import { Paperclip } from "lucide-react";
import { supabase } from "../lib/supabase";
import { getStudio } from "./StudioRegistry";
import GameProductionWorkspace from "./GameProductionWorkspace";
import GameCreatorCompass from "./GameCreatorCompass";
function lazyWithDeploymentRefresh(importer, moduleName) {
  const retryKey = "nyx.lazy-chunk-retry." + String(moduleName || "workspace");
  return React.lazy(() => importer().then(module => {
    try { window.sessionStorage.removeItem(retryKey); } catch {}
    return module;
  }).catch(error => {
    const message = String(error?.message || error || "");
    console.error("NYX lazy studio module load failed:", { moduleName, message, pageUrl: window.location.href, error });
    if (!/Failed to fetch dynamically imported module|Loading chunk .* failed|ChunkLoadError|Expected a JavaScript-or-Wasm module script/i.test(message)) throw error;
    let shouldReload = false;
    try {
      shouldReload = window.sessionStorage.getItem(retryKey) !== "1";
      if (shouldReload) window.sessionStorage.setItem(retryKey, "1");
    } catch {}
    if (shouldReload && typeof window !== "undefined") {
      window.location.reload();
      return new Promise(() => {});
    }
    throw error;
  }));
}

const BookProductionWorkspace = lazyWithDeploymentRefresh(() => import("./BookProductionWorkspace"), "BookProductionWorkspace");
const AudiobookProductionWorkspace = lazyWithDeploymentRefresh(() => import("./AudiobookProductionWorkspace"), "AudiobookProductionWorkspace");
const BeatMakerWorkspace = lazyWithDeploymentRefresh(() => import("./BeatMakerWorkspace"), "BeatMakerWorkspace");
const SongProducerWorkspace = lazyWithDeploymentRefresh(() => import("./SongProducerWorkspace"), "SongProducerWorkspace");
const VoiceProductionWorkspace = lazyWithDeploymentRefresh(() => import("./VoiceProductionWorkspace"), "VoiceProductionWorkspace");
const ResearchProductionWorkspace = lazyWithDeploymentRefresh(() => import("./ResearchProductionWorkspace"), "ResearchProductionWorkspace");
const AudioProductionWorkspace = lazyWithDeploymentRefresh(() => import("./AudioProductionWorkspace"), "AudioProductionWorkspace");
const AnimationProductionWorkspace = lazyWithDeploymentRefresh(() => import("./AnimationProductionWorkspace"), "AnimationProductionWorkspace");
const MarketingProductionWorkspace = lazyWithDeploymentRefresh(() => import("./MarketingProductionWorkspace"), "MarketingProductionWorkspace");
const ComedyProductionWorkspace = lazyWithDeploymentRefresh(() => import("./ComedyProductionWorkspace"), "ComedyProductionWorkspace");
import StudioDocumentWorkspace from "./StudioDocumentWorkspace";
import { routeFilmVideoOperationToLocal, createFilmVideoGenerationFallbackOperation, isExplicitFilmVideoCreationRequest, parseRequestedFilmDuration } from "./FilmProceduralVisuals.js";
import { orderStudioOperations, selectStudioHandoffAssets, selectAudioMixSourceAssets, getFailedStudioDependency, getStudioExecutionRoute, hasStudioExecutionOperation, normalizeStudioOperationDependencies, normalizeStudioOperationName, isStudioDocumentOperation, prepareStudioExecutionPlan } from "./StudioExecutionPipeline.js";
import { validateStudioArtifact, PRODUCTION_CONTRACT_VERSION, getRequiredGameVerificationChecks, createStableProductionRunId } from "./StudioProductionContract.js";
import { extractFilmDirectorScenePlan, validateFilmDirectorScenePlan } from "./FilmDirectorResponse.js";
import { createNYXProductionManifest } from "./NYXProjectProductionEngine.js";
import { isStudioExecutionOwner, isStudioExecutionCallbackCurrent, shouldKeepActiveStudioOperation } from "./StudioExecutionIdentity.js";
import { buildStudioRecoveryQueue, hasRecoverableStudioRun, prioritizeRecoverableRunsForConversation, resolveRecoverableProjectRun, inferRequestedProjectRunTitle, inferRequestedProductionRunId } from "./StudioExecutionRecovery.js";
import { decideSafeStudioRetry, normalizeStudioFailureEvidence, buildStudioSupervisorSnapshot, buildStudioAdaptationDecision, buildStudioAdaptivePlan, shouldRunStudioSemanticReplan } from "./StudioExecutionSupervisor.js";
import { buildStudioSemanticReplanRequest, mergeStudioSemanticReplan, MAX_SEMANTIC_REPLANS_PER_RUN } from "./StudioSemanticReplanner.js";
import { createStudioWorkerAssignment, createStudioWorkerState, transitionStudioWorkerState, validateStudioWorkerCompletion } from "./StudioWorkerRuntime.js";
import { selectProjectMemoryThreads, formatProjectMemoryThread } from "./StudioProjectContext.js";
import { enforceStudioIntakeGate } from "./StudioIntakeGate.js";
import { shouldRequireCreatorSampleReview, createCreatorSampleReview } from "./StudioReviewCheckpoint.js";
import { resolveDeterministicConversationContinuation, buildDeterministicGameCreationOperation, isNonExecutablePlannerFallback } from "./StudioConversationIntent.js";

function getChatAudioDeliveries(projectAssets, messages, studioId) {
  if (!["voice", "audio", "audiobooks"].includes(studioId)) return [];
  const latestRequest = [...(messages || [])].reverse().find(message => message.role === "user");
  const requestCreatedAt = latestRequest?.createdAt || latestRequest?.created_at;
  const requestTime = requestCreatedAt ? new Date(requestCreatedAt).getTime() : NaN;
  // Never substitute a previous recording when the current request cannot be
  // matched. A missing timestamp means "no verified chat delivery", not "show
  // whichever old file happens to be newest".
  if (!Number.isFinite(requestTime)) return [];
  return (projectAssets || [])
    .filter(asset => {
      if (asset.asset_type !== "audio" || asset.studio_id !== studioId || !asset.signedUrl) return false;
      if (asset.metadata?.createdFromChat !== true) return false;
      const assetTime = new Date(asset.created_at || asset.createdAt || 0).getTime();
      return Number.isFinite(assetTime) && assetTime >= requestTime;
    })
    .sort((a, b) => new Date(b.created_at || b.createdAt || 0).getTime() - new Date(a.created_at || a.createdAt || 0).getTime())
    .slice(0, 1);
}

function isUsableNarrationScript(value) {
  const script = String(value || "").trim();
  if (script.length < 80) return false;
  if (/project:\/\//i.test(script) || /\bplayback verified\b/i.test(script)) return false;
  if (/\b(?:final\s+)?\d{0,3}\s*[- ]?second\s+(?:mp4\s+)?video\b[\s\S]{0,160}\b(?:saved|exported|rendered|verified)\b/i.test(script)) return false;
  return true;
}

async function createSpecialistDocumentPreview(asset) {
  const mime = String(asset?.mime_type || "").toLowerCase();
  if (!asset?.signedUrl || !/^(text\/(plain|markdown|html)|application\/json)/.test(mime)) return null;
  const response = await fetch(asset.signedUrl);
  if (!response.ok) throw new Error("Could not read " + (asset.file_name || "the specialist document") + " for Film preview.");
  let content = (await response.text()).slice(0, 24000);
  if (mime.includes("json")) {
    try { content = JSON.stringify(JSON.parse(content), null, 2); } catch {}
  } else if (mime.includes("html")) {
    content = content.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<\/(?:p|div|h[1-6]|li|tr|section|article)>/gi, "\n")
      .replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"');
  }
  const canvas = document.createElement("canvas");
  canvas.width = 720; canvas.height = 1280;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Film could not prepare a document preview canvas.");
  ctx.fillStyle = "#0b0712"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#9b7bea"; ctx.font = "700 18px Arial"; ctx.fillText("NYX  /  " + String(asset.studio_id || "SPECIALIST").toUpperCase(), 48, 62);
  ctx.fillStyle = "#ffffff"; ctx.font = "700 30px Arial";
  const title = String(asset.metadata?.title || asset.file_name || "Studio deliverable").slice(0, 100);
  const titleWords = title.split(/\s+/); let titleLine = "", y = 118;
  for (const word of titleWords) {
    const next = titleLine ? titleLine + " " + word : word;
    if (ctx.measureText(next).width > 620 && titleLine) { ctx.fillText(titleLine, 48, y); y += 38; titleLine = word; }
    else titleLine = next;
  }
  if (titleLine) { ctx.fillText(titleLine, 48, y); y += 58; }
  ctx.strokeStyle = "#4b356d"; ctx.beginPath(); ctx.moveTo(48, y); ctx.lineTo(672, y); ctx.stroke(); y += 34;
  ctx.fillStyle = "#e9e2f5"; ctx.font = "20px Arial";
  const maxY = 1190, lineHeight = 29, maxWidth = 620;
  const lines = String(content || "").replace(/\r/g, "").split("\n");
  for (const rawLine of lines) {
    const words = rawLine.trim().split(/\s+/);
    if (!rawLine.trim()) { y += lineHeight * 0.6; continue; }
    let line = "";
    for (const word of words) {
      const next = line ? line + " " + word : word;
      if (ctx.measureText(next).width > maxWidth && line) {
        if (y > maxY) break;
        ctx.fillText(line, 48, y); y += lineHeight; line = word;
      } else line = next;
    }
    if (y > maxY) break;
    if (line) { ctx.fillText(line, 48, y); y += lineHeight; }
    if (y > maxY) break;
  }
  if (y > maxY) { ctx.fillStyle = "#a99abf"; ctx.font = "16px Arial"; ctx.fillText("Preview shortened. Open the original file in Project Files for the complete work.", 48, 1230); }
  const blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error("Film could not encode the document preview.")), "image/png"));
  const safeName = String(asset.file_name || "studio-document").replace(/[^a-z0-9_-]+/gi, "-").slice(0, 64);
  return new File([blob], safeName + "-film-preview.png", { type: "image/png" });
}

class FilmWorkspaceErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false, message: "" };
  }

  static getDerivedStateFromError(error) {
    return {
      failed: true,
      message: String(error?.message || "Unexpected workspace rendering error").slice(0, 240)
    };
  }

  componentDidCatch(error, info) {
    console.error("NYX Film workspace component failed:", this.props.label, error, info?.componentStack || "");
  }

  render() {
    if (this.state.failed) {
      return (
        <div role="alert" className="nyx-media-error" style={{ margin: "10px 0", padding: 12, border: "1px solid #75475f", borderRadius: 10, background: "#1a101b", color: "#f4d8e8" }}>
          <strong>{this.props.label || "Film workspace section"} could not load.</strong>
          <p style={{ margin: "6px 0" }}>Your saved project files and timeline have not been cleared. NYX chat remains available.</p>
          <small>{this.state.message}</small>
          <div><button type="button" onClick={() => this.setState({ failed: false, message: "" })} style={{ marginTop: 8 }}>Try this section again</button></div>
        </div>
      );
    }
    return this.props.children;
  }
}
import {
  listUserProjects,
  createUserProject,
  runStudioRequest,
  listStudioConversations,
  listProjectConversations,
  createStudioConversation,
  listStudioMessages,
  saveStudioMessage,
  renameStudioConversation,
  updateStudioConversationContext,
  editStudioMessage,
  updateStudioConversationProject
} from "./StudioEngine";
import { deleteProjectAsset, importResearchMedia, verifyResearchMediaPlayback, listProjectAssets, saveProjectAsset } from "./ProjectAssets";
import "./studios.css";
import MessageContent from "../components/MessageContent";
const FilmTimelineEditor = React.lazy(() => import("./FilmTimelineEditor"));
import FilmChatVideoGenerator from "./FilmChatVideoGenerator";
import FilmContinuityManager from "./FilmContinuityManager";
import { generateCharacterReference } from "./CharacterCreationEngine";
import FilmSceneShotManager from "./FilmSceneShotManager";
import MediaSourceCard from "./MediaSourceCard";
import VideoRetrievalEngine from "./VideoRetrievalEngine";
import { searchFilmVisualReferences, importFilmImageReference, canImportFilmImageReference } from "./FilmVisualResearch";
import AttachmentPicker from "../components/AttachmentPicker";
import { uploadMessageAttachments, attachmentDisplay, refreshMessageAttachments } from "../lib/MessageAttachments";

async function getFilmFunctionError(error, fallback) {
  let detail = error?.message || fallback;
  const response = error?.context;
  if (response && typeof response.clone === "function") {
    try {
      const raw = await response.clone().text();
      if (raw) {
        try {
          const body = JSON.parse(raw);
          detail = body?.error || body?.message || detail;
        } catch {
          detail = raw.slice(0, 500);
        }
      }
    } catch { /* Keep the SDK error when the response body is unavailable. */ }
  }
  return String(detail).replace(/Bearer\s+\S+/gi, "Bearer [redacted]").slice(0, 500);
}

const QUICK_IDEAS = {
  music: [
    "Help me create an original song",
    "Let's develop a beat",
    "Help me explore a music genre"
  ],
  film: [
    "Develop a film concept and story bible with me",
    "Research real footage and assemble it into a cinematic film",
    "Create a real-footage travel montage with a real artist song",
    "Turn my photos and clips into a music-led video",
    "Find a real released song that fits my film",
    "Break a scene into shots and a storyboard",
    "Prepare a production, sound and continuity audit"
  ],
  books: [
    "Help me develop a book idea",
    "Let's plan my chapters",
    "Help me write a story"
  ],
  voice: [
    "Design a character voice",
    "Help me plan a narration",
    "Explore different voice styles"
  ],
  games: [
    "Develop a game concept",
    "Let's design the gameplay",
    "Create a world for my game"
  ],
  marketing: [
    "Develop a campaign idea",
    "Help me understand my audience",
    "Create a brand strategy"
  ],
  characters: [
    "Create an original character",
    "Develop a character's personality",
    "Build a character backstory"
  ],
  audio: [
    "Design sound for my project",
    "Plan an audio atmosphere",
    "Help me develop sound effects"
  ],
  animation: [
    "Develop an animation concept",
    "Plan an animated scene",
    "Design character movement"
  ],
  comedy: [
    "Help me write a comedy sketch",
    "Develop a funny character",
    "Let's create original jokes"
  ],
  audiobooks: [
    "Plan an audiobook",
    "Develop narrator direction",
    "Prepare my book for audio"
  ],
  research: [
    "Research a creative idea",
    "Find useful references",
    "Help me explore a subject"
  ]
};

const APP_HIDDEN_HISTORY_KEY = "nyx-app-hidden-history-v1";
const APP_HIDDEN_PROJECTS_KEY = "nyx-app-hidden-projects-v1";
const APP_HIDE_LEGACY_KEY = "nyx-app-hide-legacy-history-v1";
function readHiddenIds(key) { try { const value = JSON.parse(localStorage.getItem(key) || "[]"); return new Set(Array.isArray(value) ? value : []); } catch { return new Set(); } }
function hideIdsInApp(key, ids) { const next = new Set([...readHiddenIds(key), ...ids]); try { localStorage.setItem(key, JSON.stringify([...next])); } catch {} }

function getStorageKey(studioId) {
  return `nyx-studio-chat-${studioId}`;
}

function isInternalTestRequest(value) {
  const text = String(value || "").trim();
  if (!text) return false;
  return /\b(?:run|perform|execute|start|do)\s+(?:a\s+)?(?:quick\s+)?(?:test|smoke test|regression test|qa check)\b/i.test(text) ||
    /\b(?:test|testing)\s+(?:the|this|all|every)\s+(?:studio|workflow|engine|executor|routing|integration|pipeline|feature|chatbox|app)\b/i.test(text) ||
    /\b(?:debug|regression test|smoke test|qa test|internal test)\b/i.test(text) ||
    /^test(?:ing)?\s*[:—-]/i.test(text);
}

const isInternalStudioConversation = (item) => item?.context?.visibility === "internal" || item?.context?.internalTest === true;

function makeConversationTitle(value) {
  const cleaned = String(value || "")
    .replace(/^(hey|hello|hi)\s+nyx[,.! ]*/i, "")
    .replace(/^(please\s+)?(help me|let's|lets|i want to|can you)\s+/i, "")
    .replace(/[\r\n]+/g, " ")
    .trim();
  const words = (cleaned || "New creative work").split(/\s+/).slice(0, 7);
  let title = words.join(" ").replace(/[.!?]+$/, "");
  if (title.length > 54) title = title.slice(0, 51).trimEnd() + "...";
  return title.charAt(0).toUpperCase() + title.slice(1);
}

/**
 * Keep only the latest substantive creator video brief. Chat follow-ups and
 * repeated copies of the same brief must not be concatenated into the provider
 * prompt: Kling accepts at most 1,000 characters.
 */
export function buildOriginalVideoPrompt(history = [], currentMessage = "") {
  const candidates = [
    ...(Array.isArray(history) ? history : []),
    { role: "user", content: currentMessage }
  ]
    .filter(item => item?.role === "user" && typeof item.content === "string")
    .map(item => item.content.trim())
    .filter(value =>
      value.length >= 80 &&
      /\b(?:video|film|clip|scene|shot)\b/i.test(value) &&
      /\b(?:create|generate|make|render|produce|build|try)\b/i.test(value)
    );
  const unique = [];
  const seen = new Set();
  for (const value of candidates) {
    const key = value.replace(/\s+/g, " ").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(value);
  }
  const latestBrief = unique.at(-1) || String(currentMessage || "").trim();
  return latestBrief.slice(0, 1000).trim();
}

export default function StudioWorkspace({
  studioId,
  onBack,
  onResult,
  onResearch,
  chatOnly = false,
  universalMode = false,
  newProjectOnStart = false,
  initialConversationId = null
}) {
  const studio = getStudio(studioId);
  const [messages, setMessages] = useState([]);
  const [message, setMessage] = useState("");
  const [stagedAttachments, setStagedAttachments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [loadedStudioId, setLoadedStudioId] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [projectConversations, setProjectConversations] = useState([]);
  const [projectConversationsLoading, setProjectConversationsLoading] = useState(false);
  const [projectConversationsError, setProjectConversationsError] = useState("");
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [conversationType, setConversationType] = useState("conversation");
  const [conversationTitle, setConversationTitle] = useState("");
  const [conversationSearch, setConversationSearch] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [studioMenuSection, setStudioMenuSection] = useState("history");
  const [productionStage, setProductionStage] = useState("development");
  const [contextDraft, setContextDraft] = useState("");
  const [contextSaving, setContextSaving] = useState(false);
  const [threadLoading, setThreadLoading] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState(() => {
    if (newProjectOnStart) return "";
    try { return localStorage.getItem("nyx-active-project-id") || ""; } catch { return ""; }
  });
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectAssets, setProjectAssets] = useState([]);
  const [assetsLoading, setAssetsLoading] = useState(false);
  const [assetBusy, setAssetBusy] = useState(false);
  const [assetError, setAssetError] = useState("");
  const [assetNotice, setAssetNotice] = useState("");
  const [directVideoUrl, setDirectVideoUrl] = useState("");
  const [directVideoSourceUrl, setDirectVideoSourceUrl] = useState("");
  const [showDirectVideoImport, setShowDirectVideoImport] = useState(false);
  const [showFilmContinuity, setShowFilmContinuity] = useState(false);
  const [researchPanelOpen, setResearchPanelOpen] = useState(false);
  const [filmEditCommand, setFilmEditCommand] = useState(null);
  const [filmEditCommandStorageKey, setFilmEditCommandStorageKey] = useState("");
  const [filmRenderedVideo, setFilmRenderedVideo] = useState(null);
  const [filmVideoRequest, setFilmVideoRequest] = useState(null);
  const [filmVideoApprovalRequest, setFilmVideoApprovalRequest] = useState(null);
  const filmVideoQueueAssetsRef = useRef({});
  const [studioExecution, setStudioExecution] = useState(null);
  const [creatorSampleReview, setCreatorSampleReview] = useState(null);
  const [creatorSampleFeedback, setCreatorSampleFeedback] = useState("");
  const [songProducerPinnedExecution, setSongProducerPinnedExecution] = useState(null);
  const studioExecutionQueueRef = useRef(null);
  const activeStudioOperationRef = useRef(null);
  const dispatchingStudioOperationRef = useRef(false);
  const studioExecutionTimeoutRef = useRef(null);

  const bottomRef = useRef(null);
  const productionChecklistRef = useRef(null);
  const recognitionRef = useRef(null);

  function getExecutionProjectId() {
    return studioExecutionQueueRef.current?.projectId || studioExecution?.projectId || projectId;
  }

  function clearStudioExecutionTimeout() {
    if (studioExecutionTimeoutRef.current) {
      window.clearTimeout(studioExecutionTimeoutRef.current);
      studioExecutionTimeoutRef.current = null;
    }
  }

  async function persistStudioLedger(queue, operation, patch = {}) {
    if (!queue?.projectId || !queue?.id || !operation?.ledgerExecutionId) return false;
    operation.ledgerState = { ...(operation.ledgerState || {}), ...patch };
    const state = operation.ledgerState;
    // The full run snapshot (base plan, production manifest and Film command)
    // is shared by every operation. Store it once per run, not once per studio
    // row: repeating it inflated the ledger into multi-megabyte responses and
    // caused PostgREST statement timeouts during recovery.
    const snapshotLedgerExecutionId = queue.snapshotLedgerExecutionId ||
      queue.ledgerOperations?.[0]?.ledgerExecutionId ||
      queue.operations?.[0]?.ledgerExecutionId ||
      null;
    const ledgerDetails = {
      ...(state.details || {}),
      schemaVersion: 1,
      executionSupervisor: buildStudioSupervisorSnapshot(queue),
      dependsOn: operation.dependsOn || [],
      optionalDependsOn: operation.optionalDependsOn || [],
      operationSnapshot: {
        studioId: operation.studioId,
        operation: operation.operation,
        executionId: operation.currentExecutionId || null,
        parameters: operation.parameters || {},
        dependsOn: operation.dependsOn || [],
        optionalDependsOn: operation.optionalDependsOn || []
      }
    };
    if (queue.baseExecution && operation.ledgerExecutionId === snapshotLedgerExecutionId) {
      ledgerDetails.runSnapshot = {
        baseExecution: queue.baseExecution,
        productionManifest: queue.productionManifest || queue.baseExecution.productionManifest || null,
        filmCommand: queue.filmCommand || null,
        conversationId: queue.conversationId || null
      };
    } else {
      delete ledgerDetails.runSnapshot;
    }
    const { error: ledgerError } = await supabase
      .from("nyx_studio_execution_ledger")
      .upsert({
        project_id: queue.projectId,
        production_run_id: queue.id,
        execution_id: operation.ledgerExecutionId,
        studio_id: operation.studioId,
        operation: operation.operation,
        status: state.status || "planned",
        execution_mode: state.execution_mode || null,
        error_code: state.error_code || null,
        error_message: state.error_message || null,
        asset_ids: Array.isArray(state.asset_ids) ? state.asset_ids : [],
        handoff_ready: state.handoff_ready === true,
        details: ledgerDetails,
        started_at: state.started_at || null,
        finished_at: state.finished_at || null,
        updated_at: new Date().toISOString()
      }, { onConflict: "project_id,execution_id" });
    if (ledgerError) {
      console.error("NYX execution ledger write failed:", operation.studioId, operation.operation, ledgerError);
      queue.ledgerErrors = [...(queue.ledgerErrors || []), operation.studioId + ": execution status could not be saved"];
      return false;
    }
    return true;
  }

  async function dispatchNextStudioOperation() {
    const entryQueue = studioExecutionQueueRef.current;
    const entryActive = activeStudioOperationRef.current;
    const entryLedger = (entryQueue?.ledgerOperations || []).find(item => item?.ledgerExecutionId === entryActive?.ledgerExecutionId);
    console.info("NYX_GAME_DISPATCH_TRACE", {
      stage: "dispatch-enter",
      alreadyDispatching: dispatchingStudioOperationRef.current,
      activeExecutionId: entryActive?.executionId || null,
      activeLedgerExecutionId: entryActive?.ledgerExecutionId || null,
      activeProductionRunId: entryActive?.workerAssignment?.productionRunId || null,
      queueId: entryQueue?.id || null,
      matchingLedgerStatus: entryLedger?.ledgerState?.status || entryLedger?.status || null,
      matchingLedgerFound: Boolean(entryLedger)
    });
    if (dispatchingStudioOperationRef.current) return;
    dispatchingStudioOperationRef.current = true;
    try {
    const queue = studioExecutionQueueRef.current;
    console.info("NYX_GAME_DISPATCH_TRACE", { stage: "dispatch-queue-read", queuePresent: Boolean(queue), nextIndex: queue?.nextIndex ?? null, operationCount: queue?.operations?.length ?? null, awaitingReview: queue?.awaitingCreatorReview ?? null });
    // Only one specialist engine may own the queue at a time. Multiple save,
    // timeout and completion callbacks can arrive close together on mobile;
    // without this guard they can advance nextIndex concurrently and replace
    // the active operation/timeout, leaving ledger rows stuck as dispatched.
    if (!queue || queue.awaitingCreatorReview) return;
    // The queue is the second durable-in-memory ownership guard. React can
    // remount the chat/workspace tree while a specialist is starting; a lost
    // component ref must never make the dispatcher consume the nextIndex and
    // silently discard a dispatched operation. Restore the exact mounted
    // execution until its owning workspace explicitly completes or fails.
    const queuedOwner = queue.activeExecution;
    console.info("NYX_GAME_DISPATCH_TRACE", {
      stage: "queued-owner-check",
      ownerPresent: Boolean(queuedOwner?.active?.executionId),
      ownerExecutionId: queuedOwner?.active?.executionId || null,
      ownerWorkerState: queuedOwner?.active?.workerState?.state || null,
      ownerRequiresExplicitCompletion: queuedOwner?.active?.requiresExplicitCompletion === true,
      reactExecutionId: activeStudioOperationRef.current?.executionId || null
    });
    if (queuedOwner?.active?.executionId &&
        queuedOwner.active.requiresExplicitCompletion === true) {
      if (!activeStudioOperationRef.current) {
        activeStudioOperationRef.current = queuedOwner.active;
        setStudioExecution(queuedOwner.mountedExecution);
        console.info("NYX_GAME_DISPATCH_TRACE", {
          stage: "active-workspace-owner-restored",
          executionId: queuedOwner.active.executionId,
          studio: queuedOwner.active.studioId,
          operation: queuedOwner.active.operation
        });
      }
      return;
    }
    if (activeStudioOperationRef.current) {
      // Explicit recovery may happen in the same mounted mobile session that
      // owned the interrupted attempt. A stale in-memory ref must not block a
      // run whose durable ledger no longer says that operation is dispatched.
      if (shouldKeepActiveStudioOperation(activeStudioOperationRef.current, queue)) return;
      clearStudioExecutionTimeout();
      console.info("NYX_GAME_DISPATCH_TRACE", { stage: "active-owner-cleared", stack: new Error().stack, owner: { studioId: activeStudioOperationRef.current?.studioId || null, operation: activeStudioOperationRef.current?.operation || null, executionId: activeStudioOperationRef.current?.executionId || null, ledgerExecutionId: activeStudioOperationRef.current?.ledgerExecutionId || null } });
      activeStudioOperationRef.current = null;
      setStudioExecution(null);
    }
    clearStudioExecutionTimeout();
    let sourceOperation = null;
    while (queue.nextIndex < queue.operations.length && !sourceOperation) {
      const candidate = queue.operations[queue.nextIndex++];
      const dependencyCheckOperation = candidate.studioId === "voice" && typeof candidate.parameters?.script === "string" && candidate.parameters.script.trim() ? { ...candidate, dependsOn: (candidate.dependsOn || []).filter(dependency => String(dependency).split(":")[0] !== "books") } : candidate;
      const failedDependency = getFailedStudioDependency(dependencyCheckOperation, queue.failedOperations);
      const canUseLocalAnimationFallback =
        candidate.studioId === "animation" &&
        candidate.operation === "create_animation" &&
        failedDependency &&
        String(failedDependency).split(":")[0] === "characters";
      if (failedDependency && !canUseLocalAnimationFallback) {
        queue.skippedOperations = [...(queue.skippedOperations || []), {
          studioId: candidate.studioId,
          operation: candidate.operation,
          blockedBy: failedDependency
        }];
        queue.failedOperations = [...(queue.failedOperations || []), {
          studioId: candidate.studioId,
          operation: candidate.operation,
          ledgerExecutionId: candidate.ledgerExecutionId,
          reason: "dependency_failed"
        }];
        await persistStudioLedger(queue, candidate, {
          status: "skipped", error_code: "dependency_failed",
          error_message: "Blocked by " + failedDependency, finished_at: new Date().toISOString()
        });
        continue;
      }
      if (canUseLocalAnimationFallback) {
        const parameters = { ...(candidate.parameters || {}) };
        delete parameters.characterAssetId;
        delete parameters.referenceAssetId;
        delete parameters.characterAsset;
        delete parameters.characterReference;
        delete parameters.characterName;
        parameters.useCharacterReference = false;
        parameters.preset = parameters.preset || "bounce";
        queue.errors = [...(queue.errors || []), "animation: Character Studio failed; switched to the local character-independent animation renderer"];
        sourceOperation = { ...candidate, parameters };
      } else {
        sourceOperation = candidate;
      }
    }
    if (!sourceOperation) {
      // Once every approved independent stage has finished, let NYX's semantic
      // planner reconsider only the remaining unmet parts of the original brief.
      // The recovery pass is bounded to one attempt per run and never replays
      // unchanged failed work or any verified saved deliverable.
      if (queue.semanticReplanInProgress) return;
      const adaptivePlan = buildStudioAdaptivePlan(queue);
      const semanticReplanCount = Number(queue.semanticReplanCount) || 0;
      if (
        shouldRunStudioSemanticReplan(queue, adaptivePlan) &&
        semanticReplanCount < MAX_SEMANTIC_REPLANS_PER_RUN &&
        adaptivePlan.originalBrief
      ) {
        queue.semanticReplanCount = semanticReplanCount + 1;
        queue.semanticReplanAttempted = true;
        queue.semanticReplanInProgress = true;
        try {
          const recoveryRequest = buildStudioSemanticReplanRequest(queue);
          const recoveryResult = await runStudioRequest({
            studioId: queue.baseExecution?.studioId || "film",
            universalMode: true,
            message: recoveryRequest.message,
            history: [],
            projectId: queue.projectId || null,
            workspaceContext: recoveryRequest.workspaceContext
          });
          if (studioExecutionQueueRef.current !== queue) return;
          queue.semanticReplanInProgress = false;
          const mergedRecovery = mergeStudioSemanticReplan(
            queue,
            recoveryResult?.executionPlan,
            { preferredOrder: ["characters", "books", "voice", "music", "audio", "animation", "comedy", "games", "audiobooks", "marketing", "research"] }
          );
          if (mergedRecovery.operations.length) {
            const newLedgerOperations = mergedRecovery.operations.map((operation, index) => ({
              ...operation,
              ledgerExecutionId: queue.id + "-replan-" + queue.semanticReplanCount + "-operation-" + index,
              supervisorAttempt: 0,
              needsLedgerInsert: true,
              ledgerState: { status: "planned", error_code: null, error_message: null, asset_ids: [], handoff_ready: false }
            }));
            const supersededKeys = new Set(mergedRecovery.supersededKeys || []);
            const supersededExecutionIds = new Set(mergedRecovery.supersededExecutionIds || []);
            const ledgerOperations = queue.ledgerOperations || [];
            const logicalStageCounts = new Map();
            for (const operation of ledgerOperations) {
              const key = operation.studioId + ":" + operation.operation;
              logicalStageCounts.set(key, (logicalStageCounts.get(key) || 0) + 1);
            }
            const supersededOperations = ledgerOperations.filter(operation => {
              if (operation.ledgerExecutionId && supersededExecutionIds.has(operation.ledgerExecutionId)) return true;
              const key = operation.studioId + ":" + operation.operation;
              // Legacy ledger rows without execution IDs can only be matched by
              // logical key when that key identifies exactly one stage.
              return !operation.ledgerExecutionId && supersededExecutionIds.size === 0 &&
                supersededKeys.has(key) && logicalStageCounts.get(key) === 1;
            });
            for (const previous of supersededOperations) {
              const replacement = newLedgerOperations.find(operation =>
                (previous.ledgerExecutionId && operation.replacesExecutionId === previous.ledgerExecutionId) ||
                operation.replaces === previous.studioId + ":" + previous.operation
              );
              previous.semanticReplacementId = replacement?.ledgerExecutionId || null;
            }
            const supersededRuntimeIds = new Set(supersededOperations
              .flatMap(operation => [operation.ledgerExecutionId, operation.executionId].filter(Boolean)));
            queue.failedOperations = (queue.failedOperations || []).filter(item => {
              const exactIds = [item.ledgerExecutionId, item.executionId].filter(Boolean);
              return !exactIds.some(id => supersededRuntimeIds.has(id));
            });
            queue.operations.push(...newLedgerOperations);
            queue.ledgerOperations.push(...newLedgerOperations);
            queue.baseExecution.plan = {
              ...(queue.baseExecution.plan || {}),
              mode: "create",
              operations: queue.ledgerOperations
            };
            queue.baseExecution.productionManifest = createNYXProductionManifest({
              projectId: queue.projectId,
              productionRunId: queue.id,
              plan: queue.baseExecution.plan,
              leadStudio: queue.baseExecution.plan.leadStudio || queue.baseExecution.studioId || "film",
              brief: queue.originalBrief,
              operations: queue.ledgerOperations,
              knownAssets: [...(queue.knownAssets || []), ...(queue.savedAssets || [])]
            });
            queue.productionManifest = queue.baseExecution.productionManifest;
            await Promise.all([
              ...supersededOperations.map(operation => persistStudioLedger(queue, operation, {
                status: "superseded",
                error_message: "Replaced by a new approved recovery stage: " + (operation.semanticReplacementId || "semantic recovery"),
                finished_at: new Date().toISOString(),
                details: {
                  ...(operation.ledgerState?.details || {}),
                  semanticReplacement: operation.semanticReplacementId || true
                }
              })),
              ...newLedgerOperations.map(operation => persistStudioLedger(queue, operation, { status: "planned" }))
            ]);
            queue.dispatchRequested = true;
            return;
          }
          if (mergedRecovery.error) {
            queue.errors = [...(queue.errors || []), "Semantic recovery plan was rejected: " + mergedRecovery.error];
          }
        } catch (replanError) {
          queue.semanticReplanInProgress = false;
          if (studioExecutionQueueRef.current !== queue) return;
          const message = String(replanError?.message || replanError || "Planner unavailable").slice(0, 300);
          queue.errors = [...(queue.errors || []), "Semantic recovery unavailable: " + message];
          setError("NYX preserved the completed work, but could not safely replan the remaining stages: " + message);
        }
      }
      console.info("NYX_GAME_DISPATCH_TRACE", { stage: "active-owner-cleared", stack: new Error().stack, owner: { studioId: activeStudioOperationRef.current?.studioId || null, operation: activeStudioOperationRef.current?.operation || null, executionId: activeStudioOperationRef.current?.executionId || null, ledgerExecutionId: activeStudioOperationRef.current?.ledgerExecutionId || null } });
      activeStudioOperationRef.current = null;
      studioExecutionQueueRef.current = null;
      setStudioExecution(null);
      if (queue.filmCommand) {
        const filmOperation = (queue.filmCommand.executionPlan?.operations || [])
          .find(operation => operation.studioId === "film");
        const filmLedgerOperation = (queue.ledgerOperations || []).find(operation =>
          operation.studioId === "film" && operation.operation === filmOperation?.operation
        );
        if (filmLedgerOperation) await persistStudioLedger(queue, filmLedgerOperation, {
          status: "dispatched", execution_mode: "film-timeline-editor",
          started_at: new Date().toISOString()
        });
        const animationCompleted =
          (queue.completedOperations || []).some(item =>
            item.studioId === "animation" && item.operation === "create_animation"
          ) ||
          queue.savedAssets.some(asset =>
            asset.studio_id === "animation" &&
            asset.metadata?.deliverableType === "rendered-2d-animation-webm" &&
            Boolean(asset.id)
          );
        const failedSpecialistHandoffs = [...new Set((queue.failedOperations || []).map(item => item.studioId).filter(Boolean))];
        // Specialist studios are all attempted and their saved deliverables are
        // passed through below. A failed optional enrichment must not prevent
        // Film from assembling a valid story from the creator's brief and the
        // verified assets that did succeed. Missing sources are handled by the
        // Film editor's own media/visual validation, never by waiting forever
        // for an unrelated studio callback.
        if (failedSpecialistHandoffs.length) {
          queue.errors = [...(queue.errors || []), "Film continued with available verified handoffs; unavailable studios: " + failedSpecialistHandoffs.join(", ")];
        }
        // Film receives the actual saved outputs from every specialist studio,
        // not only Animation's video. Image/video files become picture-track
        // sources; audio files are handed off separately to the mix.
        const specialistOutputAssets = [
          ...(queue.savedAssets || []),
          ...(queue.knownAssets || []).filter(asset => (queue.characterAssetIds || []).includes(asset.id))
        ].filter((asset, index, all) =>
          asset?.id &&
          asset.metadata?.handoffReady === true &&
          asset.metadata?.qualityStatus === "verified" &&
          asset.metadata?.artifactValidation?.valid !== false &&
          all.findIndex(item => item.id === asset.id) === index
        );
        let generatedVisualAssets = specialistOutputAssets.filter(asset =>
          ["image", "video"].includes(asset.asset_type) &&
          (asset.studio_id === "animation" || (queue.filmCommand?.sourceAssetIds || []).includes(asset.id)) &&
          asset.metadata?.handoffReady === true &&
          asset.metadata?.qualityStatus === "verified" &&
          asset.metadata?.artifactValidation?.valid !== false &&
          Boolean(asset.signedUrl) &&
          asset.id
        );
        // Keep manuscripts, campaign plans, research reports, game specs and
        // audiobook text in their owning studio files. They are production
        // inputs, not footage: never turn every saved document into a still
        // image on the Film picture track. Film receives only actual image/video
        // assets here, while story/script text is passed in the directed command.
        const mixedAudioAsset = queue.savedAssets.find(asset =>
          asset.asset_type === "audio" && asset.studio_id === "audio" &&
          asset.metadata?.deliverableType === "multitrack-stereo-mix-wav" &&
          asset.metadata?.handoffReady === true &&
          asset.metadata?.qualityStatus === "verified" &&
          asset.metadata?.artifactValidation?.valid !== false &&
          Boolean(asset.signedUrl) && asset.id
        );
        const allSpecialistAudioAssets = specialistOutputAssets.filter(asset =>
          asset.asset_type === "audio" &&
          asset.studio_id !== "film" &&
          asset.metadata?.handoffReady === true &&
          asset.metadata?.qualityStatus === "verified" &&
          asset.metadata?.artifactValidation?.valid !== false &&
          Boolean(asset.signedUrl) &&
          asset.id
        );
        const audioAssetIds = mixedAudioAsset
          ? [{ assetId: mixedAudioAsset.id, type: "music", volume: 88, startAt: 0, fadeIn: 0.5, fadeOut: 1.5 }]
          : allSpecialistAudioAssets.map(asset => ({
              assetId: asset.id,
              type: asset.studio_id === "music" ? "music" : asset.studio_id === "voice" || asset.studio_id === "audiobooks" ? "dialogue" : "sfx",
              volume: asset.studio_id === "music" ? 30 : asset.studio_id === "audio" ? 62 : 88,
              startAt: asset.studio_id === "audio" ? 0.2 : 0,
              fadeIn: asset.studio_id === "music" ? 1.2 : asset.studio_id === "audio" ? 0.15 : 0,
              fadeOut: asset.studio_id === "music" ? 2 : asset.studio_id === "audio" ? 0.8 : 0
            }));
        const characterBibleHandoff = specialistOutputAssets
          .filter(asset => asset.studio_id === "characters" && (queue.characterAssetIds || []).includes(asset.id))
          .map((asset, index) => {
            const savedBible = asset.metadata?.characterBible;
            const canon = savedBible && typeof savedBible === "object" && !Array.isArray(savedBible) ? savedBible : {};
            return {
              ...canon,
              id: canon.id || asset.metadata?.characterId || asset.id,
              name: canon.name || asset.metadata?.characterName || String(asset.file_name || "Character " + (index + 1)).replace(/[-_]?reference.*$/i, ""),
              visualDescription: canon.visualDescription || canon.appearance || asset.metadata?.visualPrompt || "",
              referenceAssetId: asset.id,
              identityReference: asset.metadata?.identityReference === true
            };
          });
        setFilmEditCommand({
          ...queue.filmCommand,
          ...(characterBibleHandoff.length ? { characterBible: characterBibleHandoff } : {}),
          productionRunId: queue.id,
          ...(generatedVisualAssets.length ? { sourceAssetIds: generatedVisualAssets.map(asset => asset.id) } : {}),
          createVisuals: generatedVisualAssets.length === 0,
          ...(audioAssetIds.length ? { audioAssetIds } : {})
        });
      }
      return;
    }

    const engineRoute = getStudioExecutionRoute(sourceOperation);
    console.info("NYX_GAME_DISPATCH_TRACE", { stage: "route-resolved", studio: sourceOperation.studioId, operation: sourceOperation.operation, routeReady: Boolean(engineRoute), projectReady: Boolean(queue.projectId) });
    if (!engineRoute) {
      queue.failedOperations = [...(queue.failedOperations || []), {
        studioId: sourceOperation.studioId,
        operation: sourceOperation.operation,
        ledgerExecutionId: sourceOperation.ledgerExecutionId
      }];
      queue.errors = [...(queue.errors || []), sourceOperation.studioId + ": no registered execution engine for " + sourceOperation.operation];
      await persistStudioLedger(queue, sourceOperation, {
        status: "failed", error_code: "engine_not_registered",
        error_message: "No registered execution engine for " + sourceOperation.operation,
        finished_at: new Date().toISOString()
      });
      setError("NYX could not start " + sourceOperation.studioId + ": the operation has no connected execution engine. Dependent stages will be held; independent stages will continue.");
      queue.dispatchRequested = true;
      return;
    }

    const parameters = { ...(sourceOperation.parameters || {}) };
    if (queue.productionManifest) parameters.productionManifest = queue.productionManifest;
    if (sourceOperation.studioId === "animation" && sourceOperation.operation === "create_animation") {
      const filmOperation = (queue.baseExecution?.plan?.operations || []).find(item =>
        item?.studioId === "film" && ["create_timeline", "render_video", "generate_video"].includes(item.operation)
      );
      const filmParameters = filmOperation?.parameters || {};
      const requestedDuration = Number(filmParameters.targetDuration ?? filmParameters.durationSeconds ?? filmParameters.duration);
      if (Number.isFinite(requestedDuration) && requestedDuration > 0) {
        parameters.durationSeconds = Math.min(86400, Math.max(0.25, requestedDuration));
      }
      parameters.title = parameters.title || parameters.sceneTitle || parameters.projectTitle || "NYX Animation";
    }
    const currentRunAssetIds = new Set([
      ...(queue.savedAssets || []).map(asset => asset?.id).filter(Boolean),
      ...(queue.characterAssetIds || []),
      ...(queue.ledgerOperations || []).flatMap(item => Array.isArray(item.ledgerState?.asset_ids) ? item.ledgerState.asset_ids : [])
    ]);
    const upstreamAssets = selectStudioHandoffAssets(
      sourceOperation,
      [...(queue.knownAssets || []), ...(queue.savedAssets || [])],
      { productionRunId: queue.id, currentRunAssetIds: [...currentRunAssetIds] }
    );
    let handoffAssets = upstreamAssets;
    if (sourceOperation.studioId === "animation" && sourceOperation.operation === "create_animation" &&
        !parameters.characterAssetId && !parameters.referenceAssetId) {
      const explicitCharacterIds = new Set([
        ...(Array.isArray(parameters.referenceAssetIds) ? parameters.referenceAssetIds : []),
        ...(parameters.characterAssetId ? [parameters.characterAssetId] : [])
      ]);
      const eligibleCharacterAssets = [...(queue.knownAssets || []), ...(queue.savedAssets || [])].filter(asset =>
        currentRunAssetIds.has(asset?.id) ||
        asset?.metadata?.productionRunId === queue.id ||
        explicitCharacterIds.has(asset?.id)
      );
      const verifiedCharacterAssets = eligibleCharacterAssets.filter(asset =>
        asset.asset_type === "image" &&
        asset.metadata?.identityReference === true &&
        asset.metadata?.qualityStatus === "verified" &&
        asset.metadata?.handoffReady === true &&
        asset.metadata?.imageDecoded === true &&
        asset.id
      );
      const requestedCharacterName = String(parameters.characterName || parameters.characterBible?.name || parameters.characterBible?.characterName || "").trim().toLowerCase();
      const characterAsset = verifiedCharacterAssets.find(asset => explicitCharacterIds.has(asset.id)) ||
        verifiedCharacterAssets.find(asset => parameters.characterId && asset.metadata?.characterId === parameters.characterId) ||
        verifiedCharacterAssets.find(asset => requestedCharacterName && String(asset.metadata?.characterName || "").trim().toLowerCase() === requestedCharacterName) ||
        (verifiedCharacterAssets.length === 1 ? verifiedCharacterAssets[0] : null);
      if (characterAsset) {
        parameters.characterAssetId = characterAsset.id;
        if (!handoffAssets.some(asset => asset.id === characterAsset.id)) handoffAssets = [...handoffAssets, characterAsset];
      }
    }
    const upstreamAssetIds = [...new Set(handoffAssets.map(asset => asset.id))];
    const upstreamAssetManifest = handoffAssets.map(asset => ({
      id: asset.id,
      studioId: asset.studio_id || asset.studioId || "shared",
      assetType: asset.asset_type || asset.assetType || "unknown",
      fileName: asset.file_name || asset.fileName || "project-asset",
      deliverableType: asset.metadata?.deliverableType || null,
      identityReference: asset.metadata?.identityReference === true
    }));
    parameters.upstreamAssetIds = [...new Set([
      ...(Array.isArray(parameters.upstreamAssetIds) ? parameters.upstreamAssetIds.filter(id => typeof id === "string") : []),
      ...upstreamAssetIds
    ])];
    if (sourceOperation.studioId === "audio" && sourceOperation.operation === "mix_audio") {
      const mixSources = selectAudioMixSourceAssets(handoffAssets);
      const completedAudioIds = mixSources.map(asset => asset.id);
      const approvedIds = new Set(completedAudioIds);
      parameters.assetIds = [...new Set([
        ...(Array.isArray(parameters.assetIds) ? parameters.assetIds.filter(id => approvedIds.has(id)) : []),
        ...completedAudioIds
      ])];
    }
    if (sourceOperation.studioId === "audiobooks" && sourceOperation.operation === "assemble_audiobook") {
      const voiceChapterIds = handoffAssets
        .filter(asset => asset.asset_type === "audio" && asset.studio_id === "voice" &&
          asset.metadata?.deliverableType === "voice-performance-wav" && asset.id)
        .map(asset => asset.id);
      if (!voiceChapterIds.length) {
        queue.failedOperations = [...(queue.failedOperations || []), {
          studioId: sourceOperation.studioId,
          operation: sourceOperation.operation,
          ledgerExecutionId: sourceOperation.ledgerExecutionId
        }];
        queue.errors = [...(queue.errors || []), "audiobooks: required saved Voice narration asset was unavailable"];
        setStudioExecution(null);
        setError("Audiobook assembly was skipped because no saved Voice narration was available. Independent studio stages will continue.");
        queue.dispatchRequested = true;
        return;
      }
      parameters.chapterAudioAssetIds = voiceChapterIds;
      parameters.title = parameters.title || parameters.projectTitle || parameters.bookTitle || "NYX Audiobook";
    }
    sourceOperation.ledgerExecutionId = String(
      sourceOperation.ledgerExecutionId ||
      (queue.id + "-operation-" + Math.max(0, queue.nextIndex - 1))
    );
    // Claim the durable stage before mounting any specialist workspace.
    // The conditional status update is an atomic cross-tab/process lock: only
    // one NYX session can move a planned/retryable row into dispatched.
    if (sourceOperation.needsLedgerInsert) {
      const inserted = await persistStudioLedger(queue, sourceOperation, { status: "planned" });
      if (!inserted) {
        setError("NYX could not register the recovered gameplay test. The saved prototype remains untouched.");
        return;
      }
      sourceOperation.needsLedgerInsert = false;
    }
    const claimStartedAt = new Date().toISOString();
    const claimStartedAtMs = performance.now();
    const claimAbortController = new AbortController();
    let claimTimedOut = false;
    let resolveClaimTimeout;
    const claimTimeoutPromise = new Promise(resolve => {
      resolveClaimTimeout = resolve;
    });
    const claimTimeoutId = window.setTimeout(() => {
      claimTimedOut = true;
      claimAbortController.abort();
      // Some PostgREST/fetch failure modes do not settle after AbortSignal.
      // Race the request against a resolving timeout so dispatch cannot hang.
      resolveClaimTimeout({
        data: null,
        error: { message: "Ledger claim timed out after 15000ms." }
      });
    }, 15_000);
    console.info("NYX_GAME_DISPATCH_TRACE", {
      stage: "ledger-claim-start",
      studio: sourceOperation.studioId,
      operation: sourceOperation.operation,
      projectId: queue.projectId,
      executionId: sourceOperation.ledgerExecutionId,
      timeoutMs: 15_000
    });
    let claimResponse;
    try {
      const claimRequest = supabase
        .from("nyx_studio_execution_ledger")
        .update({
          status: "dispatched",
          started_at: claimStartedAt,
          updated_at: claimStartedAt,
          error_code: null,
          error_message: null
        })
        .eq("project_id", queue.projectId)
        .eq("execution_id", sourceOperation.ledgerExecutionId)
        .in("status", ["planned", "failed", "skipped"])
        .select("execution_id")
        .maybeSingle()
        .abortSignal(claimAbortController.signal);
      claimResponse = await Promise.race([claimRequest, claimTimeoutPromise]);
    } catch (error) {
      claimResponse = {
        data: null,
        error: {
          message: error instanceof Error ? error.message : String(error || "Unknown ledger claim failure")
        }
      };
    } finally {
      window.clearTimeout(claimTimeoutId);
    }
    const claimedStage = claimResponse?.data || null;
    const claimError = claimResponse?.error || null;
    const claimElapsedMs = Math.round(performance.now() - claimStartedAtMs);
    console.info("NYX_GAME_DISPATCH_TRACE", {
      stage: "ledger-claim-finished",
      claimed: Boolean(claimedStage?.execution_id),
      error: claimTimedOut
        ? "Ledger claim timed out after 15000ms."
        : claimError?.message || null,
      timedOut: claimTimedOut,
      elapsedMs: claimElapsedMs
    });
    if (claimError || !claimedStage?.execution_id) {
      const message = claimError
        ? "NYX could not claim this stage safely: " + claimError.message
        : "Another NYX session already owns this stage, or its ledger state is not safe to retry. No second execution was started.";
      queue.errors = [...(queue.errors || []), message];
      setError(message);
      return;
    }
    // Mirror the successful atomic database claim into the in-memory queue.
    // A second dispatcher wake-up can run immediately after mounting; if this
    // snapshot still says "planned", the stale-run guard unmounts live work.
    const claimedLedgerOperation = (queue.ledgerOperations || []).find(item =>
      item?.ledgerExecutionId === sourceOperation.ledgerExecutionId
    );
    if (claimedLedgerOperation) {
      claimedLedgerOperation.ledgerState = {
        ...(claimedLedgerOperation.ledgerState || {}),
        status: "dispatched",
        started_at: claimStartedAt,
        updated_at: claimStartedAt
      };
    }
    sourceOperation.ledgerState = {
      ...(sourceOperation.ledgerState || {}),
      status: "dispatched",
      started_at: claimStartedAt,
      updated_at: claimStartedAt
    };
    const executionId = String(sourceOperation.ledgerExecutionId || (queue.id + "-operation-" + Math.max(0, queue.nextIndex - 1))) + (sourceOperation.supervisorAttempt ? "-retry-" + sourceOperation.supervisorAttempt : "");
    sourceOperation.currentExecutionId = executionId;
    const operation = { ...sourceOperation, parameters, currentExecutionId: executionId };
    const workerAssignment = createStudioWorkerAssignment({
      operation, executionId, productionRunId: queue.id, route: engineRoute,
      upstreamAssets: handoffAssets, originalBrief: queue.originalBrief || queue.baseExecution?.originalBrief || queue.baseExecution?.message || "",
      attempt: sourceOperation.supervisorAttempt || 0
    });
    const workerState = transitionStudioWorkerState(createStudioWorkerState(workerAssignment), "running", "Specialist engine mounted and execution started.");
    activeStudioOperationRef.current = { executionId, ledgerExecutionId: operation.ledgerExecutionId, studioId: operation.studioId, operation: operation.operation, engineModule: engineRoute.engineModule, executionMode: engineRoute.executionMode, workerAssignment, workerState, startedAt: Date.now(), requiresExplicitCompletion: ["music", "books", "voice", "audiobooks", "research", "games"].includes(operation.studioId), supervisorAttempt: Number(sourceOperation.supervisorAttempt) || 0 };
    // Keep ownership on the queue itself as well as the React ref. This lets a
    // subsequent dispatcher wake-up restore the same workspace rather than
    // treating a transient missing ref as permission to advance the run.
    const mountedExecution = {
      ...queue.baseExecution,
      id: executionId,
      productionRunId: queue.id,
      studioId: operation.studioId,
      allOperations: queue.baseExecution.plan?.operations || queue.operations,
      engineRoute: { component: engineRoute.component, engineModule: engineRoute.engineModule, executionMode: engineRoute.executionMode },
      plan: { ...queue.baseExecution.plan, operations: [operation] },
      productionManifest: queue.productionManifest || null,
      handoffAssets: upstreamAssetManifest,
      handoffAssetRecords: handoffAssets,
      workerAssignment,
      workerState
    };
    queue.activeExecution = { active: activeStudioOperationRef.current, mountedExecution };
    // Mount the owning workspace and arm its timeout BEFORE waiting for the
    // network-backed ledger write. On mobile, a slow/hung Supabase request must
    // never prevent a studio from starting or leave the shared queue without a
    // timeout. The durable status write still starts before this dispatcher
    // returns, but it is no longer the gate that makes the engine visible.
    if (operation.studioId === "research") setResearchPanelOpen(true);
    console.info("NYX_GAME_DISPATCH_TRACE", { stage: "workspace-mount-requested", studio: operation.studioId, operation: operation.operation });
    setStudioExecution(mountedExecution);
    // Keep Song Producer mounted after the short-lived specialist execution
    // finishes. The chat response alone is not the workspace: this persistent
    // mount is where the creator can connect Suno and continue the song.
    if (["produce_song", "write_song", "create_lyrics"].includes(operation.operation)) {
      setSongProducerPinnedExecution(mountedExecution);
    }

    const operationTimeoutMs = operation.studioId === "games" ? 1800000 : operation.studioId === "film" ? 240000 : operation.studioId === "audiobooks" ? 900000 : operation.studioId === "books" ? 240000 : operation.studioId === "research" ? 180000 : operation.studioId === "voice" ? 140000 : operation.studioId === "audio" ? 600000 : 90000;
    studioExecutionTimeoutRef.current = window.setTimeout(async () => {
      if (activeStudioOperationRef.current?.executionId !== executionId) return;
      const failed = activeStudioOperationRef.current;
      const queue = studioExecutionQueueRef.current;
      console.info("NYX_GAME_DISPATCH_TRACE", { stage: "active-owner-cleared", stack: new Error().stack });
      activeStudioOperationRef.current = null;
      if (queue?.activeExecution?.active?.executionId === executionId) queue.activeExecution = null;
      setStudioExecution(null);
      if (queue) {
        queue.failedOperations = [...(queue.failedOperations || []), {
          studioId: failed.studioId,
          operation: failed.operation,
          executionId: failed.executionId,
          ledgerExecutionId: failed.ledgerExecutionId
        }];
        queue.errors = [...(queue.errors || []), failed.studioId + ": output was not confirmed before timeout"];
        const ledgerOperation = queue.operations.find(item => item.ledgerExecutionId === failed.ledgerExecutionId);
        if (ledgerOperation) await persistStudioLedger(queue, ledgerOperation, {
          status: "failed", error_code: "execution_timeout",
          error_message: "Output was not confirmed before the " + Math.round(operationTimeoutMs / 1000) + "-second execution timeout.",
          details: {
            ...(ledgerOperation.ledgerState?.details || {}),
            workerState: failed.workerState?.state === "running"
              ? transitionStudioWorkerState(failed.workerState, "failed", "The Worker did not confirm a saved output before timeout.")
              : failed.workerState
          },
          finished_at: new Date().toISOString()
        });
        setError("NYX recorded a failed " + failed.studioId + " stage. Independent stages will continue; dependent stages and Film export will be held if they require its output.");
        dispatchNextStudioOperation();
      } else {
        setError("NYX could not confirm the " + failed.studioId + " studio output.");
      }
    }, operationTimeoutMs);

    // Do not make studio execution wait for Supabase. persistStudioLedger
    // handles and records its own errors; the studio has already been mounted
    // and its timeout is now active even if this write is slow.
    void persistStudioLedger(queue, sourceOperation, {
      status: "dispatched", execution_mode: engineRoute.executionMode,
      started_at: new Date().toISOString(), error_code: null, error_message: null
    });
    } finally {
      const activeQueue = studioExecutionQueueRef.current;
      const shouldContinue = activeQueue?.dispatchRequested === true;
      console.info("NYX_GAME_DISPATCH_TRACE", {
        stage: "dispatch-finally",
        shouldContinue,
        queueId: activeQueue?.id || null,
        activeExecutionId: activeStudioOperationRef.current?.executionId || null,
        activeLedgerExecutionId: activeStudioOperationRef.current?.ledgerExecutionId || null
      });
      if (activeQueue) delete activeQueue.dispatchRequested;
      dispatchingStudioOperationRef.current = false;
      if (shouldContinue) void dispatchNextStudioOperation();
    }
  }

  async function handleCreatorSampleReview(action, feedback = "") {
    const queue = studioExecutionQueueRef.current;
    const checkpoint = creatorSampleReview;
    if (!queue || !checkpoint || queue.id !== checkpoint.runId || !queue.awaitingCreatorReview) return;
    const reviewedOperation = (queue.ledgerOperations || []).find(item =>
      item.studioId === checkpoint.studioId &&
      item.operation === checkpoint.operation &&
      item.ledgerExecutionId === queue.reviewCheckpointOperationId
    );
    if (action === "approve") {
      queue.reviewCheckpointCompleted = true;
      queue.awaitingCreatorReview = false;
      if (reviewedOperation) await persistStudioLedger(queue, reviewedOperation, {
        status: "succeeded",
        details: {
          ...(reviewedOperation.ledgerState?.details || {}),
          creatorReview: { status: "approved", artifactId: checkpoint.artifactId, reviewed_at: new Date().toISOString() }
        }
      });
      setCreatorSampleReview(null);
      setCreatorSampleFeedback("");
      dispatchNextStudioOperation();
      return;
    }
    const revision = String(feedback || "").trim();
    if (!revision || !reviewedOperation) return;
    queue.reviewCheckpointRevisionCount = (Number(queue.reviewCheckpointRevisionCount) || 0) + 1;
    queue.awaitingCreatorReview = false;
    queue.reviewCheckpointCompleted = false;
    queue.originalBrief = String(queue.originalBrief || "") +
      "\n\nCREATOR FEEDBACK ON FIRST SAMPLE (revision " + queue.reviewCheckpointRevisionCount + "):\n" + revision;
    if (queue.baseExecution) queue.baseExecution.message = queue.originalBrief;
    const revisionOperation = {
      ...reviewedOperation,
      ledgerExecutionId: queue.id + "-sample-revision-" + queue.reviewCheckpointRevisionCount,
      supervisorAttempt: 0,
      parameters: {
        ...(reviewedOperation.parameters || {}),
        creatorFeedback: revision,
        sampleRevision: queue.reviewCheckpointRevisionCount
      },
      ledgerState: {
        status: "planned",
        error_code: null,
        error_message: null,
        asset_ids: [],
        handoff_ready: false,
        details: {
          creatorReview: {
            status: "revision_requested",
            feedback: revision,
            basedOnArtifactId: checkpoint.artifactId,
            revision: queue.reviewCheckpointRevisionCount
          }
        }
      }
    };
    queue.operations.splice(queue.nextIndex, 0, revisionOperation);
    queue.ledgerOperations.push(revisionOperation);
    queue.reviewCheckpointOperationId = revisionOperation.ledgerExecutionId;
    await persistStudioLedger(queue, revisionOperation, {
      status: "planned",
      details: revisionOperation.ledgerState.details
    });
    setCreatorSampleReview(null);
    setCreatorSampleFeedback("");
    dispatchNextStudioOperation();
  }

  async function handleStudioOperationCompleted(result) {
    const active = activeStudioOperationRef.current;
    if (!isStudioExecutionCallbackCurrent(active, result)) return;
    clearStudioExecutionTimeout();
    console.info("NYX_GAME_DISPATCH_TRACE", { stage: "active-owner-cleared", stack: new Error().stack });
      activeStudioOperationRef.current = null;
    const queue = studioExecutionQueueRef.current;
    if (queue?.activeExecution?.active?.executionId === result.executionId) queue.activeExecution = null;
    let savedArtifacts = [];
    if (queue) {
      savedArtifacts = (queue.savedAssets || []).filter(asset =>
        asset.studio_id === result.studioId &&
        asset.metadata?.studioExecutionId === active.executionId &&
        asset.id &&
        asset.metadata?.artifactValidation?.valid !== false
      );
      // Verification-only operations (for example reopening a previously saved
      // game build) may complete against an existing project asset. Accept only
      // an asset already present in the queue's trusted project inventory and
      // re-check its ownership, size, type, rights and quality metadata.
      const verifiedExistingArtifact = result?.verifiedExistingArtifact === true && result?.verifiedAssetId
        ? (queue.knownAssets || []).find(asset => asset.id === result.verifiedAssetId && asset.studio_id === result.studioId)
        : null;
      const existingArtifactValidation = verifiedExistingArtifact
        ? validateStudioArtifact(verifiedExistingArtifact, result.studioId)
        : null;
      const completionArtifacts = [
        ...savedArtifacts,
        ...(existingArtifactValidation?.valid ? [verifiedExistingArtifact] : [])
      ].filter((asset, index, all) => all.findIndex(item => item.id === asset.id) === index);
      const workerReport = validateStudioWorkerCompletion({
        assignment: active.workerAssignment,
        result,
        artifacts: savedArtifacts,
        verifiedExistingArtifact: existingArtifactValidation?.valid ? verifiedExistingArtifact : null
      });
      const ledgerOperation = queue.operations.find(item =>
        item.studioId === result.studioId && item.operation === result.operation &&
        item.ledgerExecutionId === active.ledgerExecutionId
      );
      if (!workerReport.accepted || !completionArtifacts.length) {
        queue.failedOperations = [...(queue.failedOperations || []), {
          studioId: result.studioId,
          operation: result.operation,
          executionId: active.executionId,
          ledgerExecutionId: active.ledgerExecutionId,
          reason: "no_verified_saved_artifact"
        }];
        queue.errors = [...(queue.errors || []), result.studioId + ": completion callback arrived without a verified saved project artifact"];
        if (ledgerOperation) await persistStudioLedger(queue, ledgerOperation, {
          status: "failed", error_code: "no_verified_saved_artifact",
          error_message: "The Worker report failed verification: " + workerReport.errors.join(", "),
          details: { ...(ledgerOperation?.ledgerState?.details || {}), workerReport, workerState: transitionStudioWorkerState(active.workerState, workerReport.accepted ? "completed" : "failed", workerReport.accepted ? "Saved deliverable passed Executor verification." : workerReport.errors.join(", ")) },
          finished_at: new Date().toISOString()
        });
        setError("NYX did not accept " + result.studioId + " as complete because it did not save a verified deliverable. Dependent studios will not receive a phantom handoff.");
        setStudioExecution(null);
        dispatchNextStudioOperation();
        return;
      }
      const browserQaEvidence = result.browserQaEvidence || result.manualPlaytestEvidence?.browserQaEvidence || null;
      const worldPopulationRequired = getRequiredGameVerificationChecks(finalCreatorMessage).includes("worldPopulationAssets");
      const worldPopulationAssetReadiness = browserQaEvidence?.worldPopulationAssetReadiness ||
        verifiedExistingArtifact?.metadata?.worldPopulationAssetReadiness || null;
      const browserQaPassed = Boolean(browserQaEvidence?.status === "passed" && browserQaEvidence?.passed === true &&
        browserQaEvidence?.runtimeBooted === true && Array.isArray(browserQaEvidence?.adapterQa) &&
        browserQaEvidence.adapterQa.length > 0 && browserQaEvidence.adapterQa.every(item => item.passed === true) &&
        browserQaEvidence?.viewportQa?.viewportMeta === true && browserQaEvidence?.viewportQa?.canvas === true &&
        browserQaEvidence?.viewportQa?.touchTargets === true &&
        browserQaEvidence?.inputBridge?.keyboard === true && browserQaEvidence?.inputBridge?.touchControls === true &&
        (!worldPopulationRequired || (worldPopulationAssetReadiness?.ready === true &&
          Array.isArray(worldPopulationAssetReadiness.required) && worldPopulationAssetReadiness.required.length > 0 &&
          Array.isArray(worldPopulationAssetReadiness.blockers) && worldPopulationAssetReadiness.blockers.length === 0)));
      if (result.studioId === "games" && result?.manualPlaytestEvidence?.creatorConfirmed === true &&
          result.manualPlaytestEvidence.completedFromStartToFinish === true && verifiedExistingArtifact) {
        const requiredChecks = getRequiredGameVerificationChecks(
          queue.originalBrief || queue.baseExecution?.message || ""
        );
        const creatorChecks = requiredChecks.filter(check => !["desktopBrowser", "androidBrowser"].includes(check));
        const attestedChecks = new Set(Array.isArray(result.manualPlaytestEvidence.requiredChecks)
          ? result.manualPlaytestEvidence.requiredChecks.filter(check => typeof check === "string" && check.trim())
          : []);
        if (!creatorChecks.length || !creatorChecks.every(check => attestedChecks.has(check))) {
          if (ledgerOperation) await persistStudioLedger(queue, ledgerOperation, {
            status: "failed", error_code: "game_playtest_checks_missing",
            error_message: "The manual playtest did not include the required gameplay checks.",
            finished_at: new Date().toISOString()
          });
          setError("NYX could not finish the game because the playtest did not confirm its required features.");
          setStudioExecution(null);
          dispatchNextStudioOperation();
          return;
        }
        // A creator-attested playthrough is useful evidence, but it is not
        // NYX browser QA. Keep the saved build as a prototype until the actual
        // desktop/mobile browser checks have run and passed.
        const gameplayVerification = {
          version: 2,
          method: "creator-attested-manual-playthrough",
          passed: browserQaPassed,
          creatorAttested: true,
          requiredChecks,
          creatorConfirmedChecks: [...attestedChecks],
          confirmedAt: result.manualPlaytestEvidence.confirmedAt || new Date().toISOString()
        };
        const finalizedMetadata = {
          ...(verifiedExistingArtifact.metadata || {}),
          deliverableType: "playable-html5-game",
          prototypeOnly: !browserQaPassed,
          finishedGame: browserQaPassed,
          qualityStatus: browserQaPassed ? "verified" : "needs_review",
          handoffReady: browserQaPassed,
          manualPlaytestEvidence: {
            ...result.manualPlaytestEvidence,
            method: "creator-attested-manual-playthrough"
          },
          gameplayVerification,
          ...(worldPopulationRequired ? { worldPopulationAssetReadiness } : {}),
          browserQa: {
            status: browserQaPassed ? "passed" : "pending",
            evidence: browserQaEvidence,
            requiredChecks: requiredChecks.filter(check => ["desktopBrowser", "androidBrowser"].includes(check))
          }
        };
        const { data: finalizedAsset, error: finalizeError } = await supabase
          .from("nyx_project_assets")
          .update({ metadata: finalizedMetadata })
          .eq("id", verifiedExistingArtifact.id)
          .eq("project_id", queue.projectId)
          .select("*")
          .single();
        if (finalizeError || !finalizedAsset) {
          if (ledgerOperation) await persistStudioLedger(queue, ledgerOperation, {
            status: "failed", error_code: "game_playtest_record_failed",
            error_message: finalizeError?.message || "The manual playthrough evidence could not be saved.",
            finished_at: new Date().toISOString()
          });
          setError("The playthrough was reported, but NYX could not save its evidence. The original prototype remains preserved.");
          setStudioExecution(null);
          dispatchNextStudioOperation();
          return;
        }
        // The update response omits the transient signed URL; preserve the
        // already-verified URL so later recovery and Game Library views can
        // still reopen this exact saved build.
        const finalizedAssetWithUrl = { ...finalizedAsset, signedUrl: verifiedExistingArtifact.signedUrl || null };
        const replaceFinalized = asset => asset?.id === finalizedAssetWithUrl.id ? finalizedAssetWithUrl : asset;
        queue.knownAssets = (queue.knownAssets || []).map(replaceFinalized);
        queue.savedAssets = (queue.savedAssets || []).map(replaceFinalized);
        setProjectAssets(current => [finalizedAssetWithUrl, ...(current || []).filter(asset => asset.id !== finalizedAssetWithUrl.id)]);
      }
      if (result.studioId === "games" && result?.manualPlaytestEvidence?.creatorConfirmed === true && !browserQaPassed) {
        if (ledgerOperation) await persistStudioLedger(queue, ledgerOperation, {
          status: "dispatched",
          asset_ids: [verifiedExistingArtifact.id],
          handoff_ready: false,
          error_code: "game_browser_qa_pending",
          error_message: "Creator manual playthrough was recorded, but live browser QA has not passed. The game is not finished or handoff-ready.",
          details: {
            ...(ledgerOperation?.ledgerState?.details || {}),
            workerReport,
            manualPlaytestEvidence: result.manualPlaytestEvidence,
            browserQa: { status: "pending", requiredChecks: requiredChecks.filter(check => ["desktopBrowser", "androidBrowser"].includes(check)) }
          },
          finished_at: null
        });
        setError("Manual playthrough recorded, but live browser QA has not passed. NYX will not mark or hand off this game as finished.");
        setStudioExecution(null);
        dispatchNextStudioOperation();
        return;
      }
      queue.completedOperations = [...(queue.completedOperations || []), {
        studioId: result.studioId,
        operation: result.operation,
        completionType: result?.manualPlaytestEvidence?.method || (savedArtifacts.length ? "verified-saved-artifact" : "verified-existing-artifact")
      }];
      if (ledgerOperation) await persistStudioLedger(queue, ledgerOperation, {
        status: "succeeded",
        asset_ids: completionArtifacts.map(asset => asset.id),
        handoff_ready: completionArtifacts.some(asset => validateStudioArtifact(asset, result.studioId).handoffReady),
        details: { ...(ledgerOperation?.ledgerState?.details || {}), workerReport, workerState: transitionStudioWorkerState(transitionStudioWorkerState(active.workerState, "completed", result?.manualPlaytestEvidence ? "Creator attested a full manual playthrough." : "Studio reported a saved deliverable."), "verified", "Executor verified the saved artifact and recorded the reported completion evidence."), ...(result?.manualPlaytestEvidence ? { manualPlaytestEvidence: result.manualPlaytestEvidence } : {}) },
        finished_at: new Date().toISOString()
      });
    }
    if (queue?.reviewCheckpointRequired && !queue.reviewCheckpointCompleted &&
        !queue.awaitingCreatorReview && savedArtifacts?.length) {
      const firstVerifiedSample = savedArtifacts.find(asset => asset.metadata?.handoffReady === true) || savedArtifacts[0];
      const checkpoint = createCreatorSampleReview({
        runId: queue.id,
        operation: {
          studioId: result.studioId,
          operation: result.operation
        },
        artifact: firstVerifiedSample,
        revision: queue.reviewCheckpointRevisionCount || 0
      });
      if (checkpoint) {
        queue.awaitingCreatorReview = true;
        queue.reviewCheckpointOperationId = active.ledgerExecutionId;
        setCreatorSampleReview(checkpoint);
        setCreatorSampleFeedback("");
        const completedLedgerOperation = queue.ledgerOperations.find(item => item.ledgerExecutionId === active.ledgerExecutionId);
        if (completedLedgerOperation) await persistStudioLedger(queue, completedLedgerOperation, {
          status: "succeeded",
          details: {
            ...(completedLedgerOperation.ledgerState?.details || {}),
            creatorReview: {
              status: "awaiting_creator_review",
              artifactId: checkpoint.artifactId,
              revision: checkpoint.revision,
              requested_at: new Date().toISOString()
            }
          }
        });
        setStudioExecution(null);
        return;
      }
    }
    setStudioExecution(null);
    dispatchNextStudioOperation();
  }

  async function handleStudioOperationFailed(result) {
    const active = activeStudioOperationRef.current;
    // Preserve the original workspace failure evidence before the owner is cleared.
    // This is diagnostic only: it does not bypass readiness gates or alter retry policy.
    console.error("NYX_STUDIO_OPERATION_FAILURE", {
      studioId: result?.studioId || active?.studioId || null,
      operation: result?.operation || active?.operation || null,
      executionId: result?.executionId || active?.executionId || null,
      ledgerExecutionId: active?.ledgerExecutionId || null,
      errorCode: result?.errorCode || result?.code || null,
      message: String(result?.message || result?.error?.message || result?.error || "Studio operation failed without an error message").slice(0, 1200),
      phase: result?.phase || null,
      retryable: typeof result?.retryable === "boolean" ? result.retryable : null,
      sideEffectsStarted: typeof result?.sideEffectsStarted === "boolean" ? result.sideEffectsStarted : null,
      requiredCapabilities: Array.isArray(result?.requiredCapabilities) ? result.requiredCapabilities.slice(0, 40) : [],
      activeOwnerPresent: Boolean(active),
      activeOwnerMatches: Boolean(active && active.studioId === result?.studioId && active.operation === result?.operation && active.executionId === result?.executionId),
      queueId: studioExecutionQueueRef.current?.id || null,
      queueNextIndex: Number.isInteger(studioExecutionQueueRef.current?.nextIndex) ? studioExecutionQueueRef.current.nextIndex : null
    });
    if (!active || active.studioId !== result?.studioId || active.operation !== result?.operation ||
        !result?.executionId || active.executionId !== result.executionId) return;
    clearStudioExecutionTimeout();
    console.info("NYX_GAME_DISPATCH_TRACE", { stage: "active-owner-cleared", stack: new Error().stack });
      activeStudioOperationRef.current = null;
    const owningQueue = studioExecutionQueueRef.current;
    if (owningQueue?.activeExecution?.active?.executionId === result.executionId) owningQueue.activeExecution = null;
    const failureEvidence = normalizeStudioFailureEvidence({
      ...result,
      studioId: result?.studioId || active.studioId,
      operation: result?.operation || active.operation,
      executionId: result?.executionId || active.executionId
    });
    const queue = studioExecutionQueueRef.current;
    if (queue) {
      // A failed create_game stage must not trigger an automatic semantic replan
      // that could submit a duplicate game request. Preserve the blocker and
      // wait for an explicit creator retry after the engine is ready.
      if (failureEvidence.studioId === "games" && failureEvidence.operation === "create_game") {
        queue.stopSemanticReplan = true;
      }
      const failedLedgerOperation = queue.operations.find(item => item.ledgerExecutionId === active.ledgerExecutionId);
      const retryDecision = decideSafeStudioRetry({
        ...failureEvidence,
        attemptCount: active.supervisorAttempt || 0
      });
      if (retryDecision.retry && failedLedgerOperation) {
        const retryOperation = {
          ...failedLedgerOperation,
          supervisorAttempt: retryDecision.attemptCount,
          ledgerState: {
            ...(failedLedgerOperation.ledgerState || {}),
            status: "planned",
            error_code: null,
            error_message: null,
            started_at: null,
            finished_at: null,
            details: {
              ...(failedLedgerOperation.ledgerState?.details || {}),
              supervisor: {
                ...(failedLedgerOperation.ledgerState?.details?.supervisor || {}),
                attempts: retryDecision.attemptCount,
                lastReason: retryDecision.reason,
                failureEvidence
              }
            }
          }
        };
        queue.operations.splice(queue.nextIndex, 0, retryOperation);
        await persistStudioLedger(queue, retryOperation, {
          status: "planned",
          error_code: null,
          error_message: null,
          started_at: null,
          finished_at: null,
          details: retryOperation.ledgerState.details
        });
        setError("NYX detected a temporary failure before any work was started. It is safely retrying this stage once.");
        dispatchNextStudioOperation();
        return;
      }
      if (failedLedgerOperation) {
        failedLedgerOperation.ledgerState = {
          ...(failedLedgerOperation.ledgerState || {}),
          details: {
            ...(failedLedgerOperation.ledgerState?.details || {}),
            supervisor: {
              ...(failedLedgerOperation.ledgerState?.details?.supervisor || {}),
              safeToReplay: failureEvidence.safeToReplay,
              failureEvidence
            }
          }
        };
      }
      const adaptationDecision = buildStudioAdaptationDecision(queue, failedLedgerOperation || active, failureEvidence);
      queue.adaptationHistory = [...(queue.adaptationHistory || []), { ...adaptationDecision, recordedAt: new Date().toISOString() }].slice(-20);
      queue.failedOperations = [...(queue.failedOperations || []), {
        studioId: result.studioId,
        operation: result.operation,
        executionId: active.executionId,
        ledgerExecutionId: active.ledgerExecutionId,
        reason: retryDecision.reason
      }];
      queue.errors = [...(queue.errors || []), result.studioId + ": " + String(result.error || "execution failed").slice(0, 300)];
      const ledgerOperation = queue.operations.find(item => item.ledgerExecutionId === active.ledgerExecutionId);
      if (ledgerOperation) await persistStudioLedger(queue, ledgerOperation, {
        status: "failed", error_code: failureEvidence.errorCode,
        error_message: failureEvidence.message,
        finished_at: new Date().toISOString(),
        details: {
          ...(ledgerOperation.ledgerState?.details || {}),
          supervisor: {
            ...(ledgerOperation.ledgerState?.details?.supervisor || {}),
            safeToReplay: failureEvidence.safeToReplay,
            failureEvidence
          },
          workerState: active.workerState?.state === "running"
            ? transitionStudioWorkerState(active.workerState, "failed", failureEvidence.message)
            : active.workerState
        }
      });
    }
    const failureMessage = failureEvidence.message ||
      ("NYX could not complete " + result.studioId + " " + result.operation + ". Independent stages will continue; dependent stages will be skipped.");
    setStudioExecution(null);
    setError(failureMessage);
    // A terminal Game Creation readiness blocker must survive transient UI
    // state resets and remain visible in the project conversation. It is a
    // blocker notice only: no game, prototype or deliverable is claimed.
    if (queue?.conversationId && result.studioId === "games" &&
        result.operation === "create_game" &&
        /NYX has not generated or saved a game because/i.test(failureMessage)) {
      const blockerNotice = "Game Production stopped before creating or saving a game. " + failureMessage;
      void saveStudioMessage({
        conversationId: queue.conversationId,
        role: "assistant",
        content: blockerNotice,
        metadata: {
          productionStatus: "blocked",
          errorCode: failureEvidence.errorCode || "game_engine_not_ready",
          studioId: "games",
          operation: "create_game"
        }
      }).then(savedMessage => {
        if (savedMessage) setMessages(previous => [...previous, savedMessage]);
      }).catch(saveError => {
        console.warn("NYX could not persist the Game Production blocker notice:", saveError);
      });
    }
    dispatchNextStudioOperation();
  }

  async function handleStudioProjectAssetSaved(asset, sourceExecutionId = null) {
    if (!asset?.id) return false;
    const queue = studioExecutionQueueRef.current;
    const activeProjectId = queue?.projectId || asset.project_id || projectId;
    // Never attach an asset saved under the currently selected project to a
    // different project's still-running production queue.
    if (queue?.projectId && asset.project_id && asset.project_id !== queue.projectId) {
      setProjectAssets(items => [asset, ...items.filter(item => item.id !== asset.id)]);
      setError("A studio file was saved to a different project than its active production run. It was kept in Project Files but was not handed to the wrong project.");
      return false;
    }
    const currentActive = activeStudioOperationRef.current;
    // A late save from an earlier workspace must never inherit the identity of
    // whichever operation happens to be active now.
    const active = isStudioExecutionOwner(currentActive, sourceExecutionId, asset.metadata?.studioExecutionId)
      ? currentActive
      : null;
    const savedStudioId = asset.studio_id || asset.studioId || active?.studioId || "";
    let contractAsset = asset;
    let artifactValidation = validateStudioArtifact({ ...asset, studio_id: savedStudioId }, savedStudioId);
    if (activeProjectId && savedStudioId) {
      const upstreamAssetIds = [...new Set((queue?.savedAssets || [])
        .filter(item => item?.id && (item.studio_id || item.studioId) !== savedStudioId)
        .map(item => item.id))];
      const existingMetadata = asset.metadata && typeof asset.metadata === "object" ? asset.metadata : {};
      const failedBookOperation = savedStudioId === "books"
        ? [...(queue?.failedOperations || [])].reverse().find(item => item.studioId === "books")
        : null;
      const fallbackBookArtifact = savedStudioId === "books" && (
        (active?.studioId === "books" && existingMetadata.studioExecutionId !== active.executionId) ||
        (failedBookOperation && existingMetadata.studioExecutionId !== failedBookOperation.executionId)
      );
      const nextMetadata = {
        ...existingMetadata,
        artifactContractVersion: PRODUCTION_CONTRACT_VERSION,
        ownerStudioId: savedStudioId,
        productionRunId: existingMetadata.productionRunId || (active ? queue?.id : null) || null,
        studioExecutionId: existingMetadata.studioExecutionId || active?.executionId || sourceExecutionId || null,
        studioOperation: existingMetadata.studioOperation || active?.operation || null,
        outputStatus: "needs_review",
        completionStatus: "artifact_saved",
        handoffReady: artifactValidation.handoffReady,
        artifactValidation: { valid: artifactValidation.valid, errors: artifactValidation.errors, deliverableType: artifactValidation.deliverableType, mimeType: artifactValidation.mimeType, sizeBytes: artifactValidation.sizeBytes },
        ...(fallbackBookArtifact ? {
          completionStatus: "fallback_saved_after_operation_failure",
          handoffReady: false
        } : {}),
        version: Math.max(1, Number(existingMetadata.version) || 1),
        upstreamAssetIds
      };
      const { data: updatedAsset, error: contractError } = await supabase
        .from("nyx_project_assets")
        .update({ metadata: nextMetadata })
        .eq("id", asset.id)
        .eq("project_id", activeProjectId)
        .eq("studio_id", savedStudioId)
        .select("id, project_id, studio_id, asset_type, file_name, mime_type, size_bytes, storage_bucket, storage_path, metadata, created_at")
        .single();
      if (contractError || !updatedAsset) {
        if (active) {
          clearStudioExecutionTimeout();
          console.info("NYX_GAME_DISPATCH_TRACE", { stage: "active-owner-cleared", stack: new Error().stack });
      activeStudioOperationRef.current = null;
          const queue = studioExecutionQueueRef.current;
          if (queue?.activeExecution?.active?.executionId === active.executionId) queue.activeExecution = null;
          if (queue) {
            queue.failedOperations = [...(queue.failedOperations || []), {
              studioId: active.studioId,
              operation: active.operation,
              ledgerExecutionId: active.ledgerExecutionId
            }];
            queue.errors = [...(queue.errors || []), active.studioId + ": shared handoff registration failed"];
            setStudioExecution(null);
            setError("NYX could not register the " + active.studioId + " handoff. Independent stages will continue; dependent stages will be skipped.");
            dispatchNextStudioOperation();
          }
        } else {
          setError("The studio created a file, but NYX could not register its shared handoff record.");
        }
        return false;
      }
      contractAsset = updatedAsset;
    }
    let refreshedAssetRecord = contractAsset;
    if (activeProjectId) {
      try {
        // Sign only the newly saved file. Refreshing and signing every asset in
        // a large project after each handoff creates dozens of network calls
        // and can stall the sequential studio queue on mobile connections.
        let signedUrl = contractAsset.signedUrl || null;
        if (!signedUrl && contractAsset.storage_path) {
          let lastSignError = null;
          // Mobile connections occasionally abort a signed-URL request even
          // after the upload and asset row have committed. Retry only transient
          // failures so one interrupted request cannot discard the whole stage.
          for (let attempt = 0; attempt < 3 && !signedUrl; attempt += 1) {
            try {
              const { data: signed, error: signedError } = await supabase.storage
                .from(contractAsset.storage_bucket || "nyx-project-assets")
                .createSignedUrl(contractAsset.storage_path, 60 * 10);
              if (signedError) throw signedError;
              signedUrl = signed?.signedUrl || null;
              if (!signedUrl) throw new Error("The saved file did not receive a secure playback URL.");
            } catch (signError) {
              lastSignError = signError;
              const message = String(signError?.message || signError || "");
              const transient = /abort|network|fetch|timeout|connection|temporar|502|503|504/i.test(message);
              if (!transient || attempt === 2) break;
              await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
            }
          }
          if (!signedUrl) throw lastSignError || new Error("The saved file did not receive a secure playback URL.");
        }
        if (!signedUrl) throw new Error("The saved file did not receive a secure playback URL.");
        refreshedAssetRecord = { ...contractAsset, signedUrl };
        setProjectAssets(items => [refreshedAssetRecord, ...items.filter(item => item.id !== asset.id)]);
      } catch (refreshError) {
        const active = activeStudioOperationRef.current;
        if (active) {
          clearStudioExecutionTimeout();
          console.info("NYX_GAME_DISPATCH_TRACE", { stage: "active-owner-cleared", stack: new Error().stack });
      activeStudioOperationRef.current = null;
          const queue = studioExecutionQueueRef.current;
          if (queue?.activeExecution?.active?.executionId === active.executionId) queue.activeExecution = null;
          if (queue) {
            queue.failedOperations = [...(queue.failedOperations || []), {
              studioId: active.studioId,
              operation: active.operation,
              ledgerExecutionId: active.ledgerExecutionId
            }];
            queue.errors = [...(queue.errors || []), active.studioId + ": saved file refresh failed"];
            setStudioExecution(null);
            const refreshDetail = String(refreshError?.message || "secure URL unavailable").replace(/Bearer\\s+\\S+/gi, "Bearer [redacted]").slice(0, 220);
            setError("The " + active.studioId + " file was saved, but its secure Project Files URL could not be refreshed after retries (" + refreshDetail + "). Independent stages will continue; dependent stages will be skipped.");
            dispatchNextStudioOperation();
          }
        } else {
          setProjectAssets(items => [asset, ...items.filter(item => item.id !== asset.id)]);
        }
        return false;
      }
    } else {
      setProjectAssets(items => [asset, ...items.filter(item => item.id !== asset.id)]);
    }

    const currentOperation = activeStudioOperationRef.current;
    const activeOperation = isStudioExecutionOwner(
      currentOperation,
      sourceExecutionId,
      contractAsset.metadata?.studioExecutionId || asset.metadata?.studioExecutionId || null
    ) ? currentOperation : null;
    const currentQueue = studioExecutionQueueRef.current;
    const savedOwnerStudioId = contractAsset.studio_id || contractAsset.studioId;
    if (!artifactValidation.valid) {
      if (currentQueue && activeOperation && savedOwnerStudioId === activeOperation.studioId) {
        currentQueue.failedOperations = [...(currentQueue.failedOperations || []), { studioId: activeOperation.studioId, operation: activeOperation.operation, ledgerExecutionId: activeOperation.ledgerExecutionId, reason: "artifact_contract_failed" }];
        currentQueue.errors = [...(currentQueue.errors || []), activeOperation.studioId + ": saved output failed artifact validation (" + artifactValidation.errors.join(", ") + ")"];
        console.info("NYX_GAME_DISPATCH_TRACE", { stage: "active-owner-cleared", stack: new Error().stack });
      activeStudioOperationRef.current = null;
        if (currentQueue?.activeExecution?.active?.executionId === activeOperation.executionId) currentQueue.activeExecution = null;
        clearStudioExecutionTimeout();
        setStudioExecution(null);
        setError("The " + activeOperation.studioId + " studio saved a file, but it did not pass NYX's shared artifact checks. It was kept in Project Files and was not handed to dependent studios.");
        dispatchNextStudioOperation();
      }
      return false;
    }
    const failedBookOperation = savedOwnerStudioId === "books"
      ? [...(currentQueue?.failedOperations || [])].reverse().find(item => item.studioId === "books")
      : null;
    const fallbackBookArtifact = savedOwnerStudioId === "books" && (
      (activeOperation?.studioId === "books" && asset.metadata?.studioExecutionId !== activeOperation.executionId) ||
      (failedBookOperation && asset.metadata?.studioExecutionId !== failedBookOperation.executionId)
    );
    if (fallbackBookArtifact) {
      if (currentQueue) {
        currentQueue.fallbackAssets = [...(currentQueue.fallbackAssets || []), contractAsset];
        currentQueue.errors = [...(currentQueue.errors || []), "books: a saved fallback manuscript was retained for review but did not satisfy the failed write operation"];
      }
      setError("A Books fallback file was saved and kept in Project Files for review. It did not count as successful completion of the failed Books operation or as a dependency handoff.");
      return false;
    }
    const savedExecutionId = contractAsset.metadata?.studioExecutionId || asset.metadata?.studioExecutionId || null;
    if (!activeOperation || savedOwnerStudioId !== activeOperation.studioId) return false;
    // Every explicitly identified asset must belong to this exact operation.
    // This protects the ledger and dependency graph from delayed/cross-run saves.
    if (savedExecutionId && savedExecutionId !== activeOperation.executionId) return false;
    if (sourceExecutionId && sourceExecutionId !== activeOperation.executionId) return false;
    if (!currentQueue) return false;
    const refreshedAsset = refreshedAssetRecord || contractAsset;
    currentQueue.savedAssets = [
      ...(currentQueue.savedAssets || []).filter(item => item.id !== refreshedAsset.id),
      refreshedAsset
    ];
    const ledgerOperation = currentQueue.operations.find(item => item.ledgerExecutionId === activeOperation.ledgerExecutionId);
    if (ledgerOperation) await persistStudioLedger(currentQueue, ledgerOperation, {
      status: activeOperation.requiresExplicitCompletion ? "dispatched" : "succeeded",
      asset_ids: currentQueue.savedAssets.filter(item => item.studio_id === savedOwnerStudioId).map(item => item.id),
      handoff_ready: artifactValidation.handoffReady,
      ...(!activeOperation.requiresExplicitCompletion ? { finished_at: new Date().toISOString() } : {})
    });
    // Music and Books can save several deliverables per operation. Wait for
    // their workspace to confirm the complete output set before releasing dependencies.
    if (activeOperation.requiresExplicitCompletion) return true;
    console.info("NYX_GAME_DISPATCH_TRACE", { stage: "active-owner-cleared", stack: new Error().stack });
      activeStudioOperationRef.current = null;
    if (currentQueue?.activeExecution?.active?.executionId === activeOperation.executionId) currentQueue.activeExecution = null;
    clearStudioExecutionTimeout();
    dispatchNextStudioOperation();
    return refreshedAsset;
  }

  // Mobile browsers may suspend timers while NYX is backgrounded. On return,
  // release only an operation that has exceeded the same execution timeout and
  // rebuild it from the durable ledger instead of leaving the queue stuck.
  useEffect(() => {
    const resumeInterruptedRun = () => {
      if (document.visibilityState !== "visible") return;
      const active = activeStudioOperationRef.current;
      const startedAt = Number(active?.startedAt || 0);
      const staleAfterMs = active?.studioId === "games" ? 1800000 : active?.studioId === "film" ? 240000 : active?.studioId === "audiobooks" ? 900000 : active?.studioId === "books" ? 240000 : active?.studioId === "research" && active?.requiresExplicitCompletion ? 180000 : active?.studioId === "voice" ? 140000 : active?.studioId === "audio" ? 600000 : 90000;
      const stale = Boolean(active && startedAt > 0 && Date.now() - startedAt >= staleAfterMs);
      if (stale) {
        clearStudioExecutionTimeout();
        console.info("NYX_GAME_DISPATCH_TRACE", { stage: "active-owner-cleared", stack: new Error().stack });
      activeStudioOperationRef.current = null;
        studioExecutionQueueRef.current = null;
        setStudioExecution(null);
      }
    };
    window.addEventListener("pageshow", resumeInterruptedRun);
    window.addEventListener("online", resumeInterruptedRun);
    document.addEventListener("visibilitychange", resumeInterruptedRun);
    return () => {
      window.removeEventListener("pageshow", resumeInterruptedRun);
      window.removeEventListener("online", resumeInterruptedRun);
      document.removeEventListener("visibilitychange", resumeInterruptedRun);
    };
  }, []);

  // Saved production runs are never dispatched just because a project opens.
  // The creator's next natural-language message decides whether to resume the
  // saved run or start a different task. Explicit continuation is handled in
  // handleSubmit, so unrelated searches and questions cannot be hijacked.

  // Keep a pending production command across refreshes. The command is scoped
  // to its project and is removed only when the editor completes or clears it.
  useEffect(() => {
    const storageKey = projectId ? "nyx-film-edit-command-v1:" + projectId : "";
    setFilmEditCommandStorageKey("");
    if (!storageKey) {
      setFilmEditCommand(null);
      return;
    }
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(storageKey) || "null");
    } catch {
      saved = null;
    }
    // Browser-side rendering cannot continue after a page reload. Resume only
    // a recently-created command; discard legacy or abandoned pending commands
    // so an old task cannot lock the chat or replay against a later project visit.
    const commandAge = Number(saved?.createdAt) > 0 ? Date.now() - Number(saved.createdAt) : Infinity;
    const validCommand = saved && typeof saved === "object" &&
      typeof saved.id === "string" && typeof saved.prompt === "string" &&
      Number.isFinite(commandAge) && commandAge >= 0 && commandAge <= 3 * 60 * 1000
      ? saved
      : null;
    if (saved && !validCommand) {
      try { localStorage.removeItem(storageKey); } catch {}
    }
    setFilmEditCommand(validCommand);
    setFilmEditCommandStorageKey(storageKey);
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    const storageKey = "nyx-film-edit-command-v1:" + projectId;
    if (filmEditCommandStorageKey !== storageKey) return;
    try {
      if (filmEditCommand?.id) {
        localStorage.setItem(storageKey, JSON.stringify(filmEditCommand));
      } else {
        localStorage.removeItem(storageKey);
      }
    } catch (storageError) {
      console.warn("NYX could not persist the pending Film production command.", storageError);
    }
  }, [projectId, filmEditCommand, filmEditCommandStorageKey]);

  useEffect(() => {
    let active = true;
    listUserProjects()
      .then(async items => {
        if (!active) return;
        const visibleProjects = items;
        if (newProjectOnStart) {
          // A new chat is a new production run. Never inherit the browser's
          // previously selected project: its clips, overlays and audio are
          // valid only when the creator explicitly reopens that project.
          try { localStorage.removeItem("nyx-active-project-id"); } catch {}
          setProjects(visibleProjects);
          setProjectId("");
          return;
        }
        // Older builds hid every existing project during a one-time reset.
        // Restore those records once; do not silently hide creator projects.
        if (localStorage.getItem("nyx-app-project-reset-v1") === "1") {
          const hidden = readHiddenIds(APP_HIDDEN_PROJECTS_KEY);
          for (const item of visibleProjects) hidden.delete(item.id);
          try {
            localStorage.setItem(APP_HIDDEN_PROJECTS_KEY, JSON.stringify([...hidden]));
            localStorage.removeItem("nyx-app-project-reset-v1");
          } catch {}
        }
        // Database-owned projects must never disappear because of stale local hidden IDs.
        setProjects(items);

        // Restore only an explicitly selected project. Never infer a project
        // from which one happens to contain the most media: that mixed tests
        // and unrelated productions when browser state was missing.
        const savedProjectId = (() => {
          try { return localStorage.getItem("nyx-active-project-id") || ""; }
          catch { return ""; }
        })();
        const selectedProject = visibleProjects.find(item => item.id === savedProjectId) || null;
        const next = selectedProject?.id || "";
        try {
          if (next) localStorage.setItem("nyx-active-project-id", next);
          else localStorage.removeItem("nyx-active-project-id");
        } catch {}
        setProjectId(next);
      })
      .catch(err => { if (active) setError(err.message || "Could not load saved projects."); })
      .finally(() => { if (active) setProjectsLoading(false); });
    return () => { active = false; };
  }, [newProjectOnStart]);

  useEffect(() => {
    let active = true;
    if (!projectId) {
      setProjectConversations([]);
      setProjectConversationsError("");
      setProjectConversationsLoading(false);
      return () => { active = false; };
    }

    setProjectConversationsLoading(true);
    setProjectConversationsError("");
    listProjectConversations({ projectId })
      .then(items => { if (active) setProjectConversations(items.filter(item => !isInternalStudioConversation(item))); })
      .catch(err => {
        if (active) {
          setProjectConversations([]);
          setProjectConversationsError(err.message || "Could not load this project's conversations.");
        }
      })
      .finally(() => { if (active) setProjectConversationsLoading(false); });

    return () => { active = false; };
  }, [projectId]);

  useEffect(() => {
    let active = true;
    if (!projectId) {
      setProjectAssets([]);
      setAssetError("");
      return () => { active = false; };
    }

    setAssetsLoading(true);
    setAssetError("");
    listProjectAssets({ projectId })
      .then(items => { if (active) setProjectAssets(items); })
      .catch(err => { if (active) setAssetError(err.message || "Could not load project assets."); })
      .finally(() => { if (active) setAssetsLoading(false); });

    return () => { active = false; };
  }, [projectId]);

  useEffect(() => {
    let active = true;
    if (!studio) return () => { active = false; };
    setMessages([]);
    setConversations([]);
    setActiveConversationId(null);
    setError("");
    setLoadedStudioId(null);
    setThreadLoading(true);

    (async () => {
      try {
        const rows = await listStudioConversations({ studioId });
        if (!active) return;
        // A previous one-time reset hid all existing conversations from the
        // History menu. Restore those records once instead of losing visibility.
        const historyResetKey = "nyx-app-history-reset-" + studioId;
        if (localStorage.getItem(historyResetKey) === "1") {
          const hidden = readHiddenIds(APP_HIDDEN_HISTORY_KEY);
          for (const item of rows) hidden.delete(item.id);
          try {
            localStorage.setItem(APP_HIDDEN_HISTORY_KEY, JSON.stringify([...hidden]));
            localStorage.removeItem(historyResetKey);
          } catch {}
        }
        const hiddenHistory = readHiddenIds(APP_HIDDEN_HISTORY_KEY);
        let available = rows.filter(item => !hiddenHistory.has(item.id) && !isInternalStudioConversation(item));

        if (!active) return;
        setConversations(available);
        if (initialConversationId) {
          // Explicit app History selection may target an older conversation
          // hidden from the workspace's default recent list. It remains
          // accessible by its exact saved ID.
          const selected = rows.find(item => item.id === initialConversationId && !isInternalStudioConversation(item));
          if (!selected) {
            setActiveConversationId(null);
            setMessages([]);
            setError("That saved conversation is no longer available in this studio.");
          } else {
            setActiveConversationId(selected.id);
            setProjectId(selected.project_id || (() => {
              try { return localStorage.getItem("nyx-active-project-id") || ""; }
              catch { return ""; }
            })());
            setConversationType(selected.conversation_type || "conversation");
            setConversationTitle(selected.title || "");
            setContextDraft(selected.context?.notes || selected.context?.text || "");
            const history = await listStudioMessages(selected.id);
            if (active) setMessages(history);
          }
        } else if (newProjectOnStart || studioId === "film") {
          // A new chat must never silently resume the latest conversation.
          // Existing project history is reopened only through an explicit
          // project/history selection, not by starting a fresh chat.
          setActiveConversationId(null);
          setConversationType("conversation");
          setConversationTitle("");
          setContextDraft("");
          let pendingMessage = null;
          const pendingKey = "nyx-studio-pending-message-v1-" + studioId;
          // A fresh universal chat is a clean conversation boundary. Keep any
          // interrupted request in its original saved conversation/local
          // recovery slot, but never inject it into the new overall chatbox.
          // Retry remains an explicit action from that original history item.
          const shouldRestorePendingMessage = !(universalMode && newProjectOnStart);
          if (shouldRestorePendingMessage) {
            try {
              const savedPending = JSON.parse(localStorage.getItem(pendingKey) || "null");
              const pendingTimestamp = typeof savedPending?.created_at === "number"
                ? savedPending.created_at
                : Date.parse(String(savedPending?.created_at || ""));
              if (savedPending && typeof savedPending.content === "string" &&
                  Number.isFinite(pendingTimestamp) && Date.now() - pendingTimestamp < 24 * 60 * 60 * 1000 &&
                  ["sending", "failed"].includes(savedPending.metadata?.deliveryStatus)) {
                pendingMessage = {
                  ...savedPending,
                  metadata: {
                    ...(savedPending.metadata || {}),
                    deliveryStatus: "failed",
                    deliveryError: savedPending.metadata?.deliveryError || "The previous request was interrupted. Tap Retry to send it again."
                  }
                };
                localStorage.setItem(pendingKey, JSON.stringify(pendingMessage));
              } else if (savedPending) {
                localStorage.removeItem(pendingKey);
              }
            } catch {}
          }
          if (pendingMessage?.pendingConversationId) {
            setActiveConversationId(pendingMessage.pendingConversationId);
            setConversationType("conversation");
            setConversationTitle(pendingMessage.pendingConversationTitle || "Recovered request");
            if (pendingMessage.pendingProjectId) setProjectId(pendingMessage.pendingProjectId);
            setMessages([pendingMessage]);
            try {
              const recoveredHistory = await listStudioMessages(pendingMessage.pendingConversationId);
              const hasPendingMessage = recoveredHistory.some(item => item.id === pendingMessage.id);
              setMessages([
                ...recoveredHistory.map(item => item.id === pendingMessage.id
                  ? { ...item, metadata: { ...(item.metadata || {}), deliveryStatus: "failed", deliveryError: pendingMessage.metadata.deliveryError } }
                  : item
                ),
                ...(!hasPendingMessage ? [pendingMessage] : [])
              ]);
            } catch {
              // Keep the local message visible if the conversation history is offline.
            }
          } else {
            setMessages(pendingMessage ? [pendingMessage] : []);
          }
        } else {
          // Opening a studio is a clean workspace. Existing work is reopened
          // only when the creator chooses it from History/Projects.
          setActiveConversationId(null);
          setConversationType("conversation");
          setConversationTitle("");
          setContextDraft("");
          setMessages([]);
        }
      } catch (err) {
        if (active) setError(err.message || "Could not load saved conversations.");
      } finally {
        if (active) {
          setLoadedStudioId(studioId);
          setThreadLoading(false);
        }
      }
    })();
    return () => { active = false; };
  }, [studioId, newProjectOnStart, initialConversationId]);

  useEffect(() => {
    if (loadedStudioId !== studioId || !activeConversationId) return;
    // Keep a local recovery copy, while the cloud database remains the source of truth.
    try {
      localStorage.setItem(getStorageKey(studioId), JSON.stringify(messages));
    } catch {}
  }, [messages, loadedStudioId, studioId, activeConversationId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "end"
    });
  }, [messages, loading]);

  useEffect(() => {
    if (historyOpen && studioMenuSection === "production") {
      productionChecklistRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [productionStage, historyOpen, studioMenuSection]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
    };
  }, []);

  if (!studio) {
    return (
      <main className="nyx-studio-workspace">
        <h2>Studio not found</h2>
        <button onClick={onBack}>Go back</button>
      </main>
    );
  }

  function startDictation() {
    const SpeechRecognition =
      window.SpeechRecognition ||
      window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setError(
        "Voice dictation is not supported by this browser. You can still type your message."
      );
      return;
    }

    if (dictating && recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }

    setError("");

    const recognition = new SpeechRecognition();

    recognition.lang = "en-KE";
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onstart = () => {
      setDictating(true);
    };

    recognition.onresult = event => {
      const transcript =
        event.results?.[0]?.[0]?.transcript || "";

      if (transcript) {
        setMessage(previous =>
          previous
            ? `${previous} ${transcript}`
            : transcript
        );
      }
    };

    recognition.onerror = () => {
      setError("Voice input could not be completed. Please try again.");
      setDictating(false);
    };

    recognition.onend = () => {
      setDictating(false);
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    recognition.start();
  }

  async function startNewThread(type) {
    if (loading || threadLoading) return;
    setError("");
    setThreadLoading(true);
    try {
      const row = await createStudioConversation({
        studioId,
        projectId: projectId || null,
        title: type === "task" ? "New task" : "New conversation",
        conversationType: type,
        context: {}
      });
      setConversations(items => [row, ...items]);
      setActiveConversationId(row.id);
      setProjectId(row.project_id || "");
      setConversationType(type);
      setConversationTitle(row.title);
      setContextDraft("");
      setMessages([]);
      setMessage("");
      setHistoryOpen(false);
    } catch (err) {
      setError(err.message || "Could not start a new workspace.");
    } finally {
      setThreadLoading(false);
    }
  }

  async function openThread(row) {
    if (!row || row.id === activeConversationId || loading) return;
    setThreadLoading(true);
    setError("");
    try {
      const history = await listStudioMessages(row.id);
      // Switch the project and conversation as one operation so the previous
      // project's chat, assets, editor command or in-flight run cannot bleed in.
      clearStudioExecutionTimeout();
      console.info("NYX_GAME_DISPATCH_TRACE", { stage: "active-owner-cleared", stack: new Error().stack });
      activeStudioOperationRef.current = null;
      studioExecutionQueueRef.current = null;
      filmVideoQueueAssetsRef.current = {};
      setStudioExecution(null);
      setCreatorSampleReview(null);
      setCreatorSampleFeedback("");
      setFilmEditCommand(null);
      setFilmRenderedVideo(null);
      setFilmVideoRequest(null);
      setProjectAssets([]);
      setAssetError("");
      setActiveConversationId(row.id);
      setProjectId(row.project_id || "");
      try {
        if (row.project_id) localStorage.setItem("nyx-active-project-id", row.project_id);
        else localStorage.removeItem("nyx-active-project-id");
      } catch {}
      setConversationType(row.conversation_type || "conversation");
      setConversationTitle(row.title || "");
      setContextDraft(row.context?.notes || row.context?.text || "");
      setMessages(history);
      setMessage("");
      setHistoryOpen(false);
    } catch (err) {
      setError(err.message || "Could not open this workspace.");
    } finally {
      setThreadLoading(false);
    }
  }

  async function handleCreateProject() {
    if (projectsLoading || threadLoading || loading) return;
    const defaultTitle = studioId === "film" ? "New film project" : "New creative project";
    const enteredTitle = window.prompt("Name your new project:", defaultTitle);
    if (enteredTitle === null || !enteredTitle.trim()) return;
    setProjectsLoading(true);
    setError("");
    try {
      const project = await createUserProject({ title: enteredTitle, leadStudioId: studioId });
      // A newly-created project is an independent production boundary. Clear
      // every transient artifact from the previous project before opening it.
      clearStudioExecutionTimeout();
      console.info("NYX_GAME_DISPATCH_TRACE", { stage: "active-owner-cleared", stack: new Error().stack });
      activeStudioOperationRef.current = null;
      studioExecutionQueueRef.current = null;
      filmVideoQueueAssetsRef.current = {};
      setStudioExecution(null);
      setFilmEditCommand(null);
      setFilmRenderedVideo(null);
      setFilmVideoRequest(null);
      setProjectAssets([]);
      setAssetError("");
      setActiveConversationId(null);
      setConversationType("conversation");
      setConversationTitle("");
      setContextDraft("");
      setMessages([]);
      setMessage("");
      setProjects(items => [project, ...items.filter(item => item.id !== project.id)]);
      setProjectId(project.id);
      try { localStorage.setItem("nyx-active-project-id", project.id); } catch {}
      const conversation = await createStudioConversation({
        studioId,
        projectId: project.id,
        title: "New conversation",
        conversationType: "conversation",
        context: {}
      });
      setConversations(items => [conversation, ...items]);
      setActiveConversationId(conversation.id);
      setConversationType("conversation");
      setConversationTitle(conversation.title);
      setContextDraft("");
      setMessages([]);
      setMessage("");
      setMediaPromptDraft("");
      setHistoryOpen(false);
    } catch (err) {
      setError(err.message || "Could not create this project.");
    } finally {
      setProjectsLoading(false);
    }
  }

  async function handleRenameThread() {
    if (!activeConversationId) return;
    const next = window.prompt("Give this workspace a title:", conversationTitle);
    if (next === null || !next.trim()) return;
    try {
      const title = await renameStudioConversation({ conversationId: activeConversationId, title: next });
      setConversationTitle(title);
      setConversations(items => items.map(item => item.id === activeConversationId ? { ...item, title } : item));
    } catch (err) {
      setError(err.message || "Could not rename this workspace.");
    }
  }

  async function handleSaveContext() {
    if (!activeConversationId || contextSaving) return;
    setContextSaving(true);
    try {
      const context = { notes: contextDraft, routingMode: universalMode ? "universal" : "studio" };
      await updateStudioConversationContext({ conversationId: activeConversationId, context });
      setConversations(items => items.map(item => item.id === activeConversationId ? { ...item, context } : item));
      setError("");
    } catch (err) {
      setError(err.message || "Could not save the workspace context.");
    } finally {
      setContextSaving(false);
    }
  }

  async function handleEditMessage(item) {
    const revised = window.prompt("Edit this message. Previous versions are retained:", item.content);
    if (revised === null || revised === item.content) return;
    try {
      await editStudioMessage({ messageId: item.id, content: revised });
      setMessages(items => items.map(messageItem => messageItem.id === item.id ? { ...messageItem, content: revised } : messageItem));
    } catch (err) {
      setError(err.message || "Could not edit this message.");
    }
  }


  async function handleSubmit(event, overrideMessage) {
    event?.preventDefault?.();
    let creatorMessage = String(overrideMessage ?? message).trim();
    if ((!creatorMessage && stagedAttachments.length === 0) || loading) return;
    // Film-only approval state must never block deterministic continuation
    // in Game, Music, or another studio. StudioWorkspace can retain shared
    // component state during route transitions, so scope this explicitly.
    const hasPendingFilmVideoApproval =
      studioId === "film" && filmVideoRequest?.mode === "ai-generation";
    const activeWorkflowForIntent = {
      hasPendingVideoEstimate: hasPendingFilmVideoApproval,
      hasPendingPaidApproval: hasPendingFilmVideoApproval,
      hasActiveProject: Boolean(projectId),
      hasUnfinishedRun: Boolean(studioExecutionQueueRef.current || activeStudioOperationRef.current || studioExecution)
    };
    // Short acknowledgements belong to the existing brief when the same
    // conversation already contains a substantive creator request and an
    // assistant response. Resolve clear continuations locally; every other
    // ambiguous message goes once to NYX CORE for semantic interpretation.
    let conversationalIntent = resolveDeterministicConversationContinuation({
      message: creatorMessage,
      history: messages,
      activeWorkflow: activeWorkflowForIntent
    });
    // ONE INTAKE CHANNEL: do not make a second network call to classify intent.
    // Clear local continuations/questions are resolved above. Every other
    // natural-language message, including new tests and ambiguous follow-ups,
    // travels once through runStudioRequest -> NYX CORE, where the same
    // authenticated request is interpreted and planned before any work starts.
    // The planner receives the full project/conversation history and the
    // resolved intent (or null); it owns semantic interpretation and routing.
    if (studioId === "film" && filmVideoRequest?.mode === "ai-generation" && conversationalIntent?.intent === "approve" && conversationalIntent.confidence >= 0.8 && stagedAttachments.length === 0) {
      setFilmVideoApprovalRequest({ requestId: filmVideoRequest.id, nonce: Date.now() });
      setMessage("");
      setError("Your approval is understood. NYX is starting production using the estimate already shown.");
      return;
    }
    if (!universalMode && studioId === "film" && filmEditCommand?.id && stagedAttachments.length === 0) {
      setError("NYX is still rendering your current edit. The finished video or the exact export error will appear here when rendering ends.");
      return;
    }
    let finalCreatorMessage = creatorMessage || "Please review the attached file(s) and tell me what you can identify.";

    setMessage("");
    setError("");
    if (studioId === "film") setFilmVideoRequest(null);
    setLoading(true);
    const previousMessages = messages.filter(item =>
      !["sending", "failed"].includes(item.metadata?.deliveryStatus)
    );
    const optimisticMessageId = "pending-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
    const pendingMessageKey = "nyx-studio-pending-message-v1-" + studioId;
    const optimisticMessage = {
      id: optimisticMessageId,
      role: "user",
      content: finalCreatorMessage,
      created_at: Date.now(),
      metadata: {
        deliveryStatus: "sending",
        attachments: stagedAttachments.map(item => ({
          name: item.file.name,
          kind: item.file.type.startsWith("image/") ? "image" : item.file.type.startsWith("video/") ? "video" : item.file.type.startsWith("audio/") ? "audio" : "file",
          status: "Uploading"
        }))
      }
    };
    // Render and locally preserve the creator's message before any network or
    // database work. A slow mobile connection must never make the text vanish.
    setMessages(previous => [...previous, optimisticMessage]);
    try { localStorage.setItem(pendingMessageKey, JSON.stringify(optimisticMessage)); } catch {}
    let persistedUserMessage = null;
    let pendingConversationId = activeConversationId || null;
    let pendingProjectId = projectId || null;
    let pendingConversationTitle = conversationTitle || "";

    try {
      // Every studio gets a private working project automatically so its
      // deliverables, source files and exports have a durable home in NYX.
      // Detect explicit continuation BEFORE creating a default project. A
      // Continue request must locate the saved project/run, never create an
      // empty project and then incorrectly report that no run exists.
      // NYX CORE interprets follow-ups from the conversation and active workflow,
      // not from a list of trigger phrases.
      // A fresh song-creation request must not be swallowed as a semantic
      // continuation merely because another studio queue is active. Keep the
      // old run intact and give the new song its own project when necessary.
      const isNewSongCreationRequest =
        conversationalIntent?.intent !== "question" &&
        /\\b(make|create|produce|generate|compose|record|sing|write)\\b[\\s\\S]{0,60}\\b(song|track)\\b|\\b(full|complete|finished|singable)\\s+(song|track)\\b|\\b(song|track)\\b[\\s\\S]{0,50}\\b(with vocals|with singing|sung vocals|i can sing|to sing|for me to sing)\\b/i.test(String(finalCreatorMessage || ""));
      const explicitResumeRequest =
        conversationalIntent?.intent === "continue" &&
        conversationalIntent.confidence >= 0.8 &&
        !isNewSongCreationRequest;
      const readOnlyConversationQuestion =
        conversationalIntent?.intent === "question" &&
        conversationalIntent.confidence >= 0.8;
      const internalTestRequest = isInternalTestRequest(finalCreatorMessage);
      // Internal studio checks are transient diagnostics, not creator projects.
      // Keep them out of existing projects and normal History while preserving
      // the conversation for the active session and its debugging feedback.
      let projectForRequest = internalTestRequest ? "" : projectId;
      if (internalTestRequest) pendingProjectId = null;
      if (isNewSongCreationRequest && (studioExecutionQueueRef.current || activeStudioOperationRef.current)) {
        projectForRequest = null;
      }
      let createdProjectForRequest = false;
      // A resumed conversation already knows its project even when the
      // browser's active-project cache is empty or points at another project.
      if (!projectForRequest && (explicitResumeRequest || readOnlyConversationQuestion) && activeConversationId) {
        const { data: linkedConversation, error: linkedConversationError } = await supabase
          .from("nyx_conversations")
          .select("project_id")
          .eq("id", activeConversationId)
          .maybeSingle();
        if (linkedConversationError) {
          throw new Error("NYX could not identify the project attached to this conversation: " + linkedConversationError.message);
        }
        projectForRequest = linkedConversation?.project_id || "";
        if (projectForRequest) {
          pendingProjectId = projectForRequest;
          setProjectId(projectForRequest);
          try { localStorage.setItem("nyx-active-project-id", projectForRequest); } catch {}
        }
      }
      if (!projectForRequest && !explicitResumeRequest && !readOnlyConversationQuestion) {
        const quickProject = await createUserProject({
          title: (universalMode ? "NYX Creative Project" : studio.name) + " — " + new Date().toLocaleDateString(),
          leadStudioId: isNewSongCreationRequest ? "music" : universalMode ? null : studioId
        });
        projectForRequest = quickProject.id;
        pendingProjectId = quickProject.id;
        createdProjectForRequest = true;
        setProjects(items => [quickProject, ...items.filter(item => item.id !== quickProject.id)]);
        setProjectId(quickProject.id);
        try { localStorage.setItem("nyx-active-project-id", quickProject.id); } catch {}
      }
      if (explicitResumeRequest) {
        // Named recovery resolves across saved projects even if local storage
        // points at a stale project. Never create a replacement run for a named
        // recovery when its saved run cannot be found.
        const requestedTitle = inferRequestedProjectRunTitle(finalCreatorMessage);
        const requestedRunId = inferRequestedProductionRunId(finalCreatorMessage);
        const namedRecovery = Boolean(requestedTitle);
        // Exact run IDs bypass stale or incomplete project-list caches. Supabase
        // RLS still scopes this lookup to the authenticated creator.
        if (requestedRunId) {
          const { data: exactRunRows, error: exactRunReadError } = await supabase
            .from("nyx_studio_execution_ledger")
            .select("*")
            .eq("production_run_id", requestedRunId)
            .order("created_at", { ascending: true })
            .limit(40);
          if (exactRunReadError) throw new Error("NYX could not open the explicitly named saved production run: " + exactRunReadError.message);
          const exactGroups = new Map();
          for (const row of Array.isArray(exactRunRows) ? exactRunRows : []) {
            if (!row?.project_id || !row?.production_run_id) continue;
            const key = row.project_id + ":" + row.production_run_id;
            if (!exactGroups.has(key)) exactGroups.set(key, []);
            exactGroups.get(key).push(row);
          }
          const exactResolution = resolveRecoverableProjectRun([...exactGroups.values()], requestedTitle);
          if (exactResolution.status !== "selected") {
            setError("NYX found no recoverable saved run matching the exact ID " + requestedRunId + ". No new project or production run was created.");
            return;
          }
          projectForRequest = exactResolution.candidate.projectId;
          pendingProjectId = projectForRequest;
          setProjectId(projectForRequest);
          try { localStorage.setItem("nyx-active-project-id", projectForRequest); } catch {}
        }
        if (!projectForRequest || (namedRecovery && !requestedRunId)) {
          const userProjects = await listUserProjects();
          const projectIds = userProjects.map(item => item.id).filter(Boolean);
          if (!projectIds.length && namedRecovery) {
            setError("NYX could not search saved projects for “" + requestedTitle + "”. No new project or production run was created.");
            return;
          }
          if (projectIds.length) {
            const { data: candidateRows, error: candidateReadError } = await supabase
              .from("nyx_studio_execution_ledger")
              .select("*")
              .in("project_id", projectIds)
              .order("created_at", { ascending: false })
              .limit(600);
            if (candidateReadError) throw new Error("NYX could not search your saved production runs: " + candidateReadError.message);
            const grouped = new Map();
            for (const row of Array.isArray(candidateRows) ? candidateRows : []) {
              if (!row?.production_run_id) continue;
              const key = row.project_id + ":" + row.production_run_id;
              if (!grouped.has(key)) grouped.set(key, []);
              grouped.get(key).push(row);
            }
            const conversationPreferredRuns = prioritizeRecoverableRunsForConversation(
              [...grouped.values()],
              activeConversationId
            );
            const resolution = resolveRecoverableProjectRun(conversationPreferredRuns, requestedTitle);
            if (resolution.status === "selected") {
              projectForRequest = resolution.candidate.projectId;
              pendingProjectId = projectForRequest;
              setProjectId(projectForRequest);
              try { localStorage.setItem("nyx-active-project-id", projectForRequest); } catch {}
            } else if (resolution.status === "ambiguous") {
              const labels = resolution.candidates.slice(0, 3).map(candidate =>
                userProjects.find(item => item.id === candidate.projectId)?.title || "Saved project"
              );
              setError("NYX found multiple equally recent unfinished matches: " + labels.join(" / ") + ". Open the correct project from Projects; no new run was created.");
              return;
            } else if (namedRecovery) {
              setError("NYX could not find a recoverable saved run matching “" + requestedTitle + "”. No new project or production run was created.");
              return;
            }
          }
        }
        if (!projectForRequest) {
          setError("NYX could not identify the saved project for this continuation. No new project or production run was created.");
          return;
        }
        const activeQueue = studioExecutionQueueRef.current;
        if (activeQueue?.projectId === projectForRequest) {
          setError(activeStudioOperationRef.current
            ? "The existing production run is already executing. NYX will continue from its current stage."
            : "Continuing the existing saved production run.");
          if (!activeStudioOperationRef.current) dispatchNextStudioOperation();
          return;
        }
        // First scan compact ledger metadata and small run summaries. Older
        // versions repeated the large runSnapshot on every operation row, so
        // selecting "*" could transfer several megabytes and time out.
        const { data: ledgerRows, error: ledgerReadError } = await supabase
          .from("nyx_studio_execution_ledger")
          .select("project_id,production_run_id,execution_id,studio_id,operation,status,created_at,run_plan_operations:details->runSnapshot->baseExecution->plan->operations,run_title:details->runSnapshot->filmCommand->>title,run_prompt:details->runSnapshot->filmCommand->>prompt,base_title:details->runSnapshot->baseExecution->>title,base_message:details->runSnapshot->baseExecution->>message,run_conversation_id:details->runSnapshot->>conversationId")
          .eq("project_id", projectForRequest)
          .order("created_at", { ascending: false })
          .limit(240);
        if (ledgerReadError) throw new Error("NYX could not read the saved production ledger: " + ledgerReadError.message);
        const groupedRuns = new Map();
        for (const row of Array.isArray(ledgerRows) ? ledgerRows : []) {
          if (!row?.production_run_id) continue;
          if (!groupedRuns.has(row.production_run_id)) groupedRuns.set(row.production_run_id, []);
          groupedRuns.get(row.production_run_id).push(row);
        }
        let recoveredQueue = null;
        let recoveredAssets = [];
        const activeCreatorBrief = [...messages].reverse().find(item =>
          item?.role === "user" && typeof item.content === "string" &&
          item.content.trim().length >= 60 &&
          !["sending", "failed"].includes(item.metadata?.deliveryStatus)
        )?.content?.trim() || "";
        const eligibleRunGroups = requestedRunId
          // The creator supplied the exact saved run ID above. Do not let
          // conversation-preference filtering hide that explicitly requested run.
          ? [...groupedRuns.values()].filter(runRows =>
              runRows.some(row => row.production_run_id === requestedRunId) &&
              hasRecoverableStudioRun(runRows)
            )
          : prioritizeRecoverableRunsForConversation(
              [...groupedRuns.values()].filter(runRows => hasRecoverableStudioRun(runRows)),
              activeConversationId,
              activeCreatorBrief
            );
        const requestedProjectRunTitle = inferRequestedProjectRunTitle(finalCreatorMessage);
        const projectRunResolution = resolveRecoverableProjectRun(eligibleRunGroups, requestedProjectRunTitle);
        if (projectRunResolution.status === "ambiguous") {
          setError("This project has multiple unfinished production runs. Specify the production title to resume; no new run was created.");
          return;
        }
        const selectedRunRows = projectRunResolution.status === "selected"
          ? projectRunResolution.candidate.rows
          : null;
        let selectedRunFullRows = null;
        if (selectedRunRows?.length) {
          const snapshotSummaryRow = selectedRunRows.find(row => Array.isArray(row.run_plan_operations));
          if (snapshotSummaryRow) {
            const { data: operationRows, error: operationReadError } = await supabase
              .from("nyx_studio_execution_ledger")
              .select("project_id,production_run_id,execution_id,studio_id,operation,status,execution_mode,error_code,error_message,asset_ids,handoff_ready,started_at,finished_at,created_at,updated_at,operation_snapshot:details->operationSnapshot,supervisor:details->supervisor,run_snapshot:details->runSnapshot")
              .eq("project_id", projectForRequest)
              .eq("production_run_id", snapshotSummaryRow.production_run_id)
              .order("created_at", { ascending: true });
            if (operationReadError) throw new Error("NYX could not read the selected production operations: " + operationReadError.message);
            selectedRunFullRows = (operationRows || []).map(row => ({
              ...row,
              details: {
                schemaVersion: 1,
                operationSnapshot: row.operation_snapshot || null,
                ...(row.supervisor ? { supervisor: row.supervisor } : {}),
                ...(row.execution_id === snapshotSummaryRow.execution_id && row.run_snapshot
                  ? { runSnapshot: row.run_snapshot }
                  : {})
              }
            }));
          }
        }
        for (const runRows of selectedRunFullRows ? [selectedRunFullRows] : []) {
          const candidate = buildStudioRecoveryQueue({
            rows: runRows, assets: [], projectId: projectForRequest, conversationId: activeConversationId, allowConversationMismatch: Boolean(requestedRunId)
          });
          if (!candidate) continue;
          recoveredAssets = await listProjectAssets({ projectId: projectForRequest });
          const withAssets = buildStudioRecoveryQueue({
            rows: runRows, assets: recoveredAssets, projectId: projectForRequest, conversationId: activeConversationId, allowConversationMismatch: Boolean(requestedRunId)
          });
          if (withAssets && (withAssets.operations.length || withAssets.filmCommand || withAssets.blockedOperations?.length || withAssets.awaitingCreatorReview)) {
            recoveredQueue = withAssets;
            break;
          }
        }
        // If the selected versioned run belongs to this project but its
        // original chat ID differs, explicit Continue may still recover it.
        if (!recoveredQueue && selectedRunFullRows) {
          recoveredAssets = await listProjectAssets({ projectId: projectForRequest });
          const projectScopedQueue = buildStudioRecoveryQueue({
            rows: selectedRunFullRows, assets: recoveredAssets, projectId: projectForRequest,
            conversationId: activeConversationId, allowConversationMismatch: true
          });
          if (projectScopedQueue && (projectScopedQueue.operations.length || projectScopedQueue.filmCommand || projectScopedQueue.blockedOperations?.length || projectScopedQueue.awaitingCreatorReview)) {
            recoveredQueue = projectScopedQueue;
          }
        }
        if (!recoveredQueue) {
          // The saved conversation may contain a complete creator brief even
          // when an earlier planner pass never wrote a versioned run. In that
          // case, start the FIRST run from that brief in the SAME project.
          // Do not silently create another project or send "Continue" to the
          // planner as if it were the film brief.
          const originalCreatorBrief = messages.find(item =>
            item?.role === "user" &&
            typeof item.content === "string" &&
            item.content.trim().length >= 60 &&
            !["sending", "failed"].includes(item.metadata?.deliveryStatus)
          )?.content?.trim();
          if (!originalCreatorBrief) {
            setError("No unfinished, versioned production run or original request was found in this conversation. No duplicate project or run was created.");
            return;
          }
          creatorMessage = originalCreatorBrief;
          finalCreatorMessage = originalCreatorBrief;
          setError("The original request is saved, but its first production run was never created. NYX is starting it in this same project now.");
        } else {
          setProjectAssets(recoveredAssets);
          studioExecutionQueueRef.current = recoveredQueue;
          setCreatorSampleReview(recoveredQueue.reviewCheckpoint || null);
          setCreatorSampleFeedback("");
          setError(recoveredQueue.awaitingCreatorReview
            ? "A saved first sample is waiting for your review. Production remains paused until you approve it or request changes."
            : "Resuming saved production run " + recoveredQueue.id + ". Completed work will be preserved; pending stages will continue." + (recoveredQueue.blockedOperations?.length ? " " + recoveredQueue.blockedOperations.length + " interrupted stage(s) are held for output verification so NYX does not duplicate unfinished work." : ""));
          const rowsByExecutionId = new Map((selectedRunFullRows || []).map(row => [row.execution_id, row]));
          for (const operation of recoveredQueue.ledgerOperations) {
            const previousRow = rowsByExecutionId.get(operation.ledgerExecutionId);
            if (previousRow?.production_run_id === recoveredQueue.id &&
                previousRow.status === "dispatched" &&
                operation.studioId === "games" &&
                operation.operation === "create_game" &&
                operation.ledgerState?.status === "succeeded" &&
                operation.ledgerState?.details?.recovery?.reason === "saved_prototype_reconciled_after_interruption") {
              await persistStudioLedger(recoveredQueue, operation, {
                status: "succeeded",
                asset_ids: operation.ledgerState.asset_ids || previousRow.asset_ids || [],
                handoff_ready: false,
                error_code: null,
                error_message: null,
                finished_at: operation.ledgerState.finished_at || new Date().toISOString()
              });
            } else if (previousRow?.production_run_id === recoveredQueue.id &&
                ["dispatched", "failed"].includes(previousRow.status) && ["interrupted_output_unverified", "saved_output_after_failed_callback", "failure_not_proven_safe_to_replay"].includes(operation.ledgerState?.error_code)) {
              await persistStudioLedger(recoveredQueue, operation, {
                status: "failed",
                error_code: operation.ledgerState?.error_code || "interrupted_output_unverified",
                error_message: operation.ledgerState?.error_code === "saved_output_after_failed_callback" ? "A saved output exists but completion was not verified. NYX is holding it to prevent duplicate work." : "The stage was dispatched before interruption, but no verified completion was recorded. NYX is holding it to prevent duplicate work.",
                started_at: operation.ledgerState.started_at || previousRow.started_at || null,
                finished_at: null
              });
            } else if (previousRow?.production_run_id === recoveredQueue.id &&
                ["dispatched", "failed"].includes(previousRow.status) && operation.ledgerState?.status === "planned") {
              await persistStudioLedger(recoveredQueue, operation, {
                status: "planned",
                error_code: "resumed_after_interruption",
                error_message: "Recovered from an interrupted browser execution; retrying this pending stage.",
                started_at: null,
                finished_at: null
              });
            }
          }
          dispatchNextStudioOperation();
          return;
        }
      }

      let threadId = internalTestRequest ? null : activeConversationId;
      let activeTitle = internalTestRequest ? "" : conversationTitle;
      if (!threadId) {
        // In universal chat, the project-owning lead studio owns the saved thread.
        // Otherwise a Books request routed through the shared Film chat shell is
        // stored as Film history and cannot be found from Books & Writing.
        const conversationStudioId = universalMode ? (routedLeadStudioId || studioId) : studioId;
        const row = await createStudioConversation({
          studioId: conversationStudioId,
          projectId: projectForRequest || null,
          title: conversationType === "task" ? "New task" : "New conversation",
          conversationType,
          context: {
            notes: contextDraft,
            routingMode: universalMode ? "universal" : "studio",
            ...(internalTestRequest ? { internalTest: true, visibility: "internal" } : {})
          }
        });
        threadId = row.id;
        activeTitle = row.title;
        pendingConversationId = row.id;
        pendingConversationTitle = row.title;
        setActiveConversationId(row.id);
        setConversationTitle(row.title);
        if (!internalTestRequest) setConversations(items => [row, ...items]);
      }
      if (threadId) pendingConversationId = threadId;
      if (projectForRequest) pendingProjectId = projectForRequest;
      if (activeTitle) pendingConversationTitle = activeTitle;
      if (createdProjectForRequest && threadId) {
        await updateStudioConversationProject({ conversationId: threadId, projectId: projectForRequest });
      }

      // Keep the active chat thread as the conversation history. Other chats
      // contribute only a labelled, bounded project-memory summary, and only
      // when their database project_id exactly matches this project. This
      // prevents a different project or unrelated chat from becoming the
      // current conversation while still allowing cross-studio continuity.
      const projectHistoryMessages = previousMessages;
      let projectWorkspaceMemory = "";
      if (projectForRequest) {
        const projectThreads = await listProjectConversations({ projectId: projectForRequest });
        const recentThreads = selectProjectMemoryThreads(projectThreads, projectForRequest, threadId, 8);
        const threadMemories = await Promise.all(recentThreads.map(async item => {
          try {
            return formatProjectMemoryThread(item, await listStudioMessages(item.id));
          } catch (historyError) {
            console.warn("NYX could not load a conversation from the active project.", historyError);
            return "";
          }
        }));
        projectWorkspaceMemory = threadMemories.filter(Boolean).join("\n\n").slice(0, 12000);
      }

      const userMessage = await saveStudioMessage({
        conversationId: threadId,
        role: "user",
        content: finalCreatorMessage,
        metadata: { attachments: stagedAttachments.map(item => ({ name: item.file.name, kind: item.file.type.startsWith("image/") ? "image" : item.file.type.startsWith("video/") ? "video" : item.file.type.startsWith("audio/") ? "audio" : "file", status: "Uploading", preview: item.preview })) }
      });
      persistedUserMessage = userMessage;
      setMessages(previous => previous.map(item =>
        item.id === optimisticMessageId ? userMessage : item
      ));
      // Keep a durable local recovery copy until NYX has saved its assistant
      // reply. The user bubble is already in the database, but a failed Edge
      // Function call must still reopen this same conversation after a reload.
      try {
        localStorage.setItem(pendingMessageKey, JSON.stringify({
          ...userMessage,
          created_at: Date.now(),
          pendingConversationId: threadId,
          pendingProjectId: projectForRequest,
          pendingConversationTitle: activeTitle,
          metadata: {
            ...(userMessage.metadata || {}),
            deliveryStatus: "sending",
            attachments: optimisticMessage.metadata.attachments
          }
        }));
      } catch {}
      let uploadedAttachments = [];
      if (stagedAttachments.length) {
        uploadedAttachments = await uploadMessageAttachments(stagedAttachments, threadId);
        const displayFiles = attachmentDisplay(uploadedAttachments);
        const { error: attachmentMetaError } = await supabase.from("nyx_messages")
          .update({ metadata: { attachments: displayFiles } }).eq("id", userMessage.id);
        if (attachmentMetaError) throw new Error("Files uploaded, but NYX could not save their message details: " + attachmentMetaError.message);
        userMessage.metadata = { ...(userMessage.metadata || {}), attachments: uploadedAttachments.map(file => ({ ...file, status: "Uploaded", preview: file.url })) };
        setMessages(previous => previous.map(item => item.id === userMessage.id ? { ...item, metadata: userMessage.metadata } : item));

        // Every studio copies creator-supplied media into the shared project
        // library under the active studio, not only Film.
        if (projectForRequest) {
          const mediaFiles = stagedAttachments
            .map(item => item?.file)
            .filter(file => file && /^(image|video|audio)\//i.test(file.type || ""));
          const savedNames = [];
          const skippedNames = [];
          for (const file of mediaFiles) {
            if (file.size > 50 * 1024 * 1024) {
              skippedNames.push(file.name + " (over 50 MB)");
              continue;
            }
            try {
              await saveProjectAsset({
                projectId: projectForRequest,
                studioId,
                file,
                assetType: file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : "audio",
                metadata: { uploadedFrom: studioId + "-chat", sourceMessageId: userMessage.id }
              });
              savedNames.push(file.name);
            } catch (assetSaveError) {
              skippedNames.push(file.name + " (could not add to project media)");
            }
          }
          if (savedNames.length || skippedNames.length) {
            setAssetNotice(
              (savedNames.length ? savedNames.length + " media file(s) added to the " + studio.name + " project. " : "") +
              (skippedNames.length ? "Not added: " + skippedNames.join(", ") + "." : "")
            );
          }
        }
        setStagedAttachments([]);
      }
      // Keep the latest uploaded chat media available to follow-up questions.
      // Chat attachments are separate from saved project assets. Re-sign their
      // private Storage paths on every request because signed URLs expire.
      let requestAttachments = uploadedAttachments;
      if (!requestAttachments.length) {
        const latestMediaMessage = [...previousMessages].reverse().find(item =>
          item.role === "user" && Array.isArray(item.metadata?.attachments) && item.metadata.attachments.length > 0
        );
        if (latestMediaMessage) {
          requestAttachments = await refreshMessageAttachments(latestMediaMessage.metadata.attachments);
        }
      }

      if (previousMessages.length === 0) {
        const title = makeConversationTitle(finalCreatorMessage);
        await renameStudioConversation({ conversationId: threadId, title });
        activeTitle = title;
        setConversationTitle(title);
        setConversations(items => items.map(item => item.id === threadId ? { ...item, title } : item));
      }

      // Refresh the shared project asset manifest before every studio request.
      // Supporting studios need the same approved references, and signed URLs
      // must be fresh before a renderer or media inspector can read them.
      let requestAssets = projectAssets;
      if (projectForRequest) {
        requestAssets = await listProjectAssets({ projectId: projectForRequest });
        setProjectAssets(requestAssets);
      }

      let continuityBibleContext = "";
      let sceneShotPlanContext = "";
      let sceneShotPlanPrompt = "";
      if (!universalMode && studioId === "film" && projectForRequest) {
        const continuityAsset = requestAssets
          .filter(asset => asset.file_name === "nyx-film-continuity-bible.json" && asset.signedUrl)
          .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))[0];
        if (continuityAsset) {
          try {
            const continuityResponse = await fetch(continuityAsset.signedUrl);
            if (!continuityResponse.ok) throw new Error("Could not read continuity bible.");
            const continuityPayload = await continuityResponse.json();
            if (continuityPayload?.bible && typeof continuityPayload.bible === "object") {
              const canonApproved = continuityPayload.approvalState === "creator-approved";
              continuityBibleContext = (canonApproved
                ? "CREATOR-APPROVED FILM CONTINUITY BIBLE (binding project canon; do not alter without explicit approval):\\n"
                : "UNAPPROVED FILM CONTINUITY DRAFT (reference only; do not treat as canon or override creator instructions):\\n") + JSON.stringify(continuityPayload.bible).slice(0, 10000);
            }
          } catch (continuityError) {
            setAssetNotice("The saved continuity bible could not be loaded for this request. Refresh Project Files and retry before production.");
            throw new Error("NYX could not load the project's continuity bible. No production request was started.");
          }
        }
        const sceneShotAsset = requestAssets
          .filter(asset => asset.file_name === "nyx-film-scene-shot-plan.json" && asset.signedUrl)
          .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))[0];
        if (sceneShotAsset) {
          try {
            const sceneShotResponse = await fetch(sceneShotAsset.signedUrl);
            if (!sceneShotResponse.ok) throw new Error("Could not read the saved scene and shot plan.");
            const sceneShotPayload = await sceneShotResponse.json();
            if (sceneShotPayload?.projectId && sceneShotPayload.projectId !== projectForRequest) {
              throw new Error("The saved scene and shot plan belongs to a different project.");
            }
            if (Array.isArray(sceneShotPayload?.scenes)) {
              sceneShotPlanContext = "SAVED FILM SCENE AND SHOT PLAN (shot statuses are preserved; only READY or COMPLETED shots may guide an original AI-video prompt):\n" + JSON.stringify(sceneShotPayload.scenes).slice(0, 9000);
              const readyShots = sceneShotPayload.scenes.flatMap(scene =>
                (Array.isArray(scene.shots) ? scene.shots : [])
                  .filter(shot => ["READY", "COMPLETED"].includes(String(shot.status || "").toUpperCase()))
                  .map(shot => ({
                    scene: scene.title || "Untitled scene",
                    location: scene.location || "",
                    time: scene.time || "",
                    framing: shot.framing || "",
                    camera: shot.camera || "",
                    movement: shot.movement || "",
                    action: shot.action || "",
                    dialogue: shot.dialogue || "",
                    sound: shot.sound || ""
                  }))
              ).slice(0, 4);
              if (readyShots.length) {
                sceneShotPlanPrompt = readyShots.map(shot =>
                  [shot.scene, shot.location, shot.time, shot.framing, shot.camera, shot.movement, shot.action, shot.dialogue, shot.sound]
                    .filter(Boolean).join(" / ")
                ).join("; ").slice(0, 280);
              }
            }
          } catch (sceneShotError) {
            setAssetNotice("The saved scene and shot plan could not be loaded. Refresh Project Files and retry before production.");
            throw new Error("NYX could not load the project's scene and shot plan. No production request was started.");
          }
        }
      }

      const workspaceContext = [
        universalMode
          ? "UNIVERSAL NYX CHAT: No studio has been selected by the creator. The current workspace is only a compatibility host. Infer the true lead studio from the complete ordinary-language request and route to any of the twelve studios. Add supporting studios only for concrete specialist work. Never assume Film is the lead merely because this workspace hosts the chat."
          : studio.purpose,
        continuityBibleContext,
        sceneShotPlanContext,
        contextDraft ? "CREATOR-EDITED WORKSPACE CONTEXT:\n" + contextDraft : "",
        projectWorkspaceMemory
          ? "SAME-PROJECT MEMORY (reference only; these are separate chats within the exact active project, not the current conversation. Reuse only relevant approved facts and decisions. Never treat unrelated tasks as the current request):\n" + projectWorkspaceMemory
          : "",
        requestAssets.length
          ? [
              "SHARED PROJECT ASSET MANIFEST (metadata only; this is separate from the current chat attachments, which are passed to the media-analysis pipeline independently):",
              ...requestAssets.map(asset => {
                const size = Number(asset.size_bytes || 0);
                const type = asset.asset_type || "file";
                const identity = asset.metadata?.identityReference === true ? ` | CHARACTER IDENTITY REFERENCE: ${JSON.stringify({ characterName: asset.metadata.characterName, characterBible: asset.metadata.characterBible, visualPrompt: asset.metadata.visualPrompt }).slice(0, 1800)}` : "";
                return `- assetId: ${asset.id} | ${asset.file_name || "Unnamed asset"} | type: ${type} | MIME: ${asset.mime_type || "unknown"} | bytes: ${size} | uploaded: ${asset.created_at || "unknown"}${identity}`;
              }),
              "Use this manifest only to refer to saved project files. Do not use it to decide whether a current chat attachment exists. Current chat attachments are supplied separately for analysis. Do not claim to have viewed, heard, transcribed, or edited any asset unless a connected media-analysis or production service actually did so."
            ].join("\n")
          : "No shared project assets are currently attached."
      ].filter(Boolean).join("\n\n");

      let output;
      let importedResearchSources = [];
      const hasVideoProjectAssets = requestAssets.some(asset => asset.asset_type === "video" && asset.signedUrl);
      const hasVisualProjectAssets = requestAssets.some(asset => ["image", "video"].includes(asset.asset_type) && asset.signedUrl);
      const externalVideoLinkCount = (creatorMessage.match(/https?:\/\/(?:www\.)?(?:youtube\.com|youtu\.be|facebook\.com|instagram\.com|tiktok\.com|theguardian\.com)[^\s]*/gi) || []).length;

      // NYX CORE is the sole planner for every Film chat command. The local
      // workspace consumes its structured execution plan; it does not decide
      // independently whether this request is an edit, research task or creation.
      const directVideoSearch = /\b(?:find|search|locate|show|get|look for)\b[\s\S]{0,100}\b(?:videos?|clips?)\b/i.test(finalCreatorMessage) &&
        !/\b(?:create|make|produce|edit|assemble|render|export)\b/i.test(finalCreatorMessage);
      const directMemeSearch = /\b(?:meme|memes|reaction\s*(?:image|gif)|gifs?)\b/i.test(finalCreatorMessage) &&
        !/\b(?:create|make|produce|edit|assemble|render|export)\b/i.test(finalCreatorMessage);
      const directImageSearch = /\b(?:find|search|locate|show|get|look for)\b[\s\S]{0,100}\b(?:images?|pictures?|photos?)\b/i.test(finalCreatorMessage) &&
        !/\b(?:create|make|produce|edit|assemble|render|export)\b/i.test(finalCreatorMessage);
      const directMediaSearch = directVideoSearch || directMemeSearch || directImageSearch;
      const directMediaSearchType = directVideoSearch && directMemeSearch ? "" : directMemeSearch ? "memes" : directVideoSearch ? "videos" : directImageSearch ? "images" : "";
      let coreFilmResponse = null;
      let executionPlan = null;
      let plannedOperations = [];
      if (directMediaSearch) {
        // Discovery requests go straight to live research, not the production planner.
        // Keep media discovery separate from importing footage or creating a timeline.
        const { data: searchData, error: searchError } = await supabase.functions.invoke("nyx-core", {
          body: { action: "studio_research", studioId: universalMode ? "research" : studioId, projectId: projectForRequest || null, message: finalCreatorMessage, searchType: directMediaSearchType }
        });
        if (searchError) throw await getFilmFunctionError(searchError, "NYX media search could not connect.");
        if (!searchData?.success) throw new Error(searchData?.error || "NYX media search did not return results.");
        const allSources = Array.isArray(searchData.sources) ? searchData.sources :
          Array.isArray(searchData.research?.sources) ? searchData.research.sources : [];
        const requestedCount = Math.min(10, Math.max(1, Number(finalCreatorMessage.match(/\b(\d{1,2})\s+(?:videos?|clips?|memes?|images?|pictures?)\b/i)?.[1] || 5)));
        const mediaSources = allSources.filter(source => directMediaSearchType === "videos" ? source?.resourceType === "video" : directMediaSearchType === "memes" ? source?.isMeme === true : directMediaSearchType === "images" ? source?.resourceType === "image" : ["image", "video"].includes(source?.resourceType) || source?.isMeme === true).slice(0, requestedCount);
        const mediaLabel = directMediaSearchType === "videos" ? "video" : directMediaSearchType === "memes" ? "meme/GIF" : directMediaSearchType === "images" ? "image" : "media";
        const sourceLines = mediaSources.map((source, index) => {
          const title = String(source.title || "Untitled " + mediaLabel).replace(/[\r\n]+/g, " ").slice(0, 180);
          const description = String(source.description || "").replace(/[\r\n]+/g, " ").slice(0, 220);
          const publisher = [source.platform, source.creator].filter(Boolean).join(" · ");
          return (index + 1) + ". **[" + title + "](" + source.url + ")**" +
            (publisher ? " — " + publisher : "") +
            (description ? "\n   " + description : "");
        });
        output = {
          response: mediaSources.length
            ? "Found " + mediaSources.length + " relevant " + mediaLabel + " result(s):\n\n" + sourceLines.join("\n\n")
            : "I couldn't find a relevant " + mediaLabel + " result for that request. I won't fill the list with unrelated links. Try a more specific subject or region.",
          sources: mediaSources,
          deliverables: [],
          research: searchData.research || null,
          provider: "NYX Live Research",
          model: "Tavily + open video archives"
        };
        executionPlan = { mode: "research", leadStudio: universalMode ? "research" : studioId, supportingStudios: [], preserveExistingAssets: true, researchRequired: true, operations: [] };
      } else {
        const plannerResult = await (async () => {
          const coreFilmResponse = await runStudioRequest({
            studioId,
            universalMode,
            message: finalCreatorMessage,
            attachments: requestAttachments.map(file => ({ name: file.name, mimeType: file.mimeType, kind: file.kind, url: file.url, frames: file.frames || [], analysisWarning: file.analysisWarning || "" })),
            history: projectHistoryMessages,
            projectId: projectForRequest || null,
            workspaceContext,
            conversationIntent: conversationalIntent
          });
          if (coreFilmResponse) output = coreFilmResponse;
          if (coreFilmResponse?.executionPlan &&
              Number(coreFilmResponse.executionPlan.contractVersion) !== PRODUCTION_CONTRACT_VERSION) {
            throw new Error(
              "NYX planner and studio workers are using different production contract versions. No operation was dispatched. Please retry after the shared execution update finishes deploying."
            );
          }
          let executionPlan = coreFilmResponse?.executionPlan || null;
          let plannedOperations = Array.isArray(executionPlan?.operations) ? executionPlan.operations : [];
          // A high-confidence read-only follow-up must never start a production
          // queue, even if a planner mistakenly returns operations.
          if (conversationalIntent?.intent === "question" && conversationalIntent.confidence >= 0.8) {
            plannedOperations = [];
            executionPlan = executionPlan ? { ...executionPlan, mode: "conversation", operations: [] } : null;
          }
          return { coreFilmResponse, executionPlan, plannedOperations };
        })();
        coreFilmResponse = plannerResult.coreFilmResponse;
        executionPlan = plannerResult.executionPlan;
        plannedOperations = plannerResult.plannedOperations;
      }
      // An intake-only provider recovery preserves the brief but cannot build a
      // game. Stop here instead of letting the generic deterministic Games
      // fallback create a misleading custom prototype from that recovery plan.
      const nonExecutablePlannerFallback = isNonExecutablePlannerFallback(coreFilmResponse);
      if (nonExecutablePlannerFallback) {
        plannedOperations = [];
        executionPlan = executionPlan
          ? { ...executionPlan, mode: "conversation", operations: [], clarification: null }
          : null;
        output = {
          ...(output || {}),
          response: "NYX's AI planner is temporarily unavailable. Your original game brief is preserved, but no placeholder game was created or saved. Retry when the planner connection is restored.",
          productionStatus: "requires_service"
        };
      }
      const intakePlan = executionPlan && executionPlan.mode === "clarification" && !executionPlan.clarification
        ? { ...executionPlan, clarification: output?.followUpQuestion || "" }
        : executionPlan;
      const intakeGate = enforceStudioIntakeGate(intakePlan);
      executionPlan = intakeGate.plan;
      plannedOperations = intakeGate.operations;
      let plannerNeedsClarification = intakeGate.required;
      // A model's intake question cannot override a complete creator brief.
      // The deterministic Games executor validates whether the supplied brief
      // is sufficient; if it is, the same shared run proceeds despite a bad
      // planner clarification. Truly incomplete game requests still clarify.
      const hasGameBuildOperation = plannedOperations.some(operation =>
        operation?.studioId === "games" &&
        ["create_game", "create_level", "implement_mechanics"].includes(operation.operation)
      );
      const deterministicGameOperation = !nonExecutablePlannerFallback && !hasGameBuildOperation
        ? buildDeterministicGameCreationOperation(finalCreatorMessage, { studioId, universalMode })
        : null;
      if (deterministicGameOperation) {
        plannerNeedsClarification = false;
        plannedOperations = [...plannedOperations, deterministicGameOperation];
        executionPlan = {
          ...(executionPlan || {}),
          mode: "create",
          leadStudio: "games",
          supportingStudios: [...new Set([
            ...(executionPlan?.supportingStudios || []),
            ...plannedOperations.filter(operation => operation.studioId !== "games").map(operation => operation.studioId)
          ])],
          preserveExistingAssets: executionPlan?.preserveExistingAssets === true,
          operations: plannedOperations
        };
        output = {
          ...(output || {}),
          response: "NYX has created an executable Games Studio work order from your brief. Game production will begin now; the game will not be marked finished until its saved build passes verification."
        };
      }
      if (plannerNeedsClarification && output && typeof output.response === "string") {
        const question = String(executionPlan?.clarification || "").trim();
        if (question && !output.response.includes(question)) {
          output = { ...output, response: output.response.trim() + "\n\n" + question };
        }
      }
      // Legacy NYX CORE remains manual-deploy only during the Brain migration.
      // Route complete-song requests locally as a safe additive fallback so the
      // Music Song Producer can run without deploying the legacy planner.
      const completeSongRequest =
        /\b(make|create|produce|generate|compose|record|sing|write)\b[\s\S]{0,60}\b(song|track)\b|\b(full|complete|finished|singable)\s+(song|track)\b|\b(song|track)\b[\s\S]{0,50}\b(with vocals|with singing|sung vocals|i can sing|to sing|for me to sing)\b/i.test(String(creatorMessage || finalCreatorMessage || "")) &&
        conversationalIntent?.intent !== "question" &&
        (universalMode || studioId === "music");
      const hasSongProducerOperation = plannedOperations.some(operation =>
        operation?.studioId === "music" && operation?.operation === "produce_song"
      );
      if (!plannerNeedsClarification && completeSongRequest && !hasSongProducerOperation) {
        const musicOperations = plannedOperations.filter(operation => operation?.studioId === "music");
        let lyricOperation = musicOperations.find(operation =>
          ["write_song", "create_lyrics"].includes(operation.operation)
        );
        const lyricDeliverable = (Array.isArray(output?.deliverables) ? output.deliverables : []).find(item =>
          /lyric|song/i.test(String(item?.type || "") + " " + String(item?.title || "")) &&
          [item?.content, item?.text, item?.markdown, item?.body].some(value => typeof value === "string" && value.trim())
        );
        // Song preferences must be confirmed before NYX writes any lyrics.
        const lyrics = "";
        {
          const parameters = lyricOperation?.parameters || {};
          const songOperation = {
            studioId: "music",
            operation: "produce_song",
            parameters: {
              ...parameters,
              title: parameters.title || lyricDeliverable?.title || "Untitled song",
              lyrics,
              genre: parameters.genre || "afrobeat",
              mood: parameters.mood || "emotional",
              intakeRequired: !String(lyrics || "").trim(),
              durationMinutes: Number(parameters.durationMinutes) || (Number(parameters.durationSeconds) > 0 ? Number(parameters.durationSeconds) / 60 : 2.5)
            },
            dependsOn: []
          };
          plannedOperations = [
            ...plannedOperations.filter(operation => operation?.studioId !== "music"),
            songOperation
          ];
          executionPlan = {
            ...(executionPlan || {}),
            mode: "create",
            leadStudio: "music",
            supportingStudios: [...new Set([...(executionPlan?.supportingStudios || []), ...plannedOperations.filter(operation => operation.studioId !== "music").map(operation => operation.studioId)])],
            preserveExistingAssets: true,
            operations: plannedOperations
          };
          output = {
            ...(output || {}),
            response: lyrics.trim()
              ? "NYX has routed your complete-song request to Music Studio's Song Producer. It will save the lyrics and use the official Suno connection for two sung takes when you authorize it in NYX."
              : "NYX has opened Music Studio's Song Producer. Choose the genre, subject, mood, language and vocal direction first. NYX will write the lyrics after you confirm your brief; no song has been generated and no Suno credits have been used."
          };
        }
      }
      // A direct natural-language image request must reach Character Studio's real
      // Workers AI renderer even when the planner returns a prose-only roster.
      // This is a deterministic executor fallback, not a fake generated result.
      const explicitImageRequest =
        /\b(create|generate|make|draw|render)\b/i.test(finalCreatorMessage) &&
        /\b(image|picture|photo|photograph|illustration|artwork)\b/i.test(finalCreatorMessage) &&
        !/\b(video|movie|film)\b/i.test(finalCreatorMessage);
      const hasCharacterImageOperation = plannedOperations.some(operation =>
        operation?.studioId === "characters" && operation?.operation === "generate_character"
      );
      if (!plannerNeedsClarification && explicitImageRequest && !hasCharacterImageOperation) {
        const imageOperation = {
          studioId: "characters",
          operation: "generate_character",
          parameters: {
            characterName: "NYX visual",
            prompt: finalCreatorMessage,
            visualPrompt: finalCreatorMessage,
            imageMode: "creative",
            width: 1024,
            height: 576,
            characterBible: { title: "Creator-requested visual", imageMode: "creative" }
          },
          dependsOn: []
        };
        plannedOperations = [imageOperation];
        executionPlan = {
          mode: "create",
          leadStudio: universalMode ? "characters" : studioId,
          supportingStudios: universalMode ? [] : ["characters"],
          preserveExistingAssets: true,
          researchRequired: false,
          operations: plannedOperations
        };
        output = {
          ...(output || {}),
          response: "NYX has routed your image request to Character Studio's image renderer. It will save the actual image to this project's files; no paid video service will be used."
        };
      }
      // Original AI-video work orders stay on the real video-provider route; local image composition is never a substitute.
      const originalFilmBrief = buildOriginalVideoPrompt(projectHistoryMessages, creatorMessage);
      const durationBriefs = [
        ...(Array.isArray(projectHistoryMessages) ? projectHistoryMessages : []),
        { role: "user", content: creatorMessage }
      ].filter(item => item?.role === "user" && typeof item.content === "string").map(item => item.content);
      const requestedBriefDuration = [...durationBriefs].reverse()
        .map(brief => parseRequestedFilmDuration(brief))
        .find(duration => Number.isFinite(duration) && duration > 0)
        ?? parseRequestedFilmDuration(originalFilmBrief);
      const locallyRoutedVideoOperations = plannedOperations.map(operation => {
        const routed = routeFilmVideoOperationToLocal(operation, requestedBriefDuration || 30);
        if (routed !== operation && requestedBriefDuration > 0) {
          return { ...routed, parameters: { ...routed.parameters, targetDuration: requestedBriefDuration, durationSeconds: requestedBriefDuration } };
        }
        return routed;
      });
      const didRouteLocalVideo = locallyRoutedVideoOperations.some((operation, index) => operation !== plannedOperations[index]);
      if (didRouteLocalVideo) {
        plannedOperations = locallyRoutedVideoOperations;
        executionPlan = { ...executionPlan, operations: plannedOperations };
        output = { ...output, response: "NYX has routed this video request to the local Film production pipeline. It will create the visual, build the editable timeline, compose local audio, and attempt MP4 export without starting a paid video service." };
      }
      // A supporting Research operation must never suppress the creator's
      // explicit Film production request. Add the local timeline operation
      // alongside existing research/specialist work when the planner omitted it.
      const hasFilmTimelineOperation = plannedOperations.some(operation =>
        operation?.studioId === "film" && ["create_timeline", "generate_video"].includes(operation.operation)
      );
      const routedLeadStudioId = getStudio(executionPlan?.leadStudio)?.id || (universalMode ? "" : studioId);
      if (universalMode && (plannedOperations.length > 0 || ["create", "edit", "research", "handoff"].includes(executionPlan?.mode)) && !routedLeadStudioId) {
        throw new Error("NYX could not identify the responsible lead studio from your request. No production was started; please retry in ordinary language.");
      }
      // Save the semantic lead selected by NYX, after deterministic routing
      // fallbacks have had a chance to correct the plan.
      if (universalMode && routedLeadStudioId && projectForRequest) {
        const { error: leadStudioSaveError } = await supabase.from("nyx_projects")
          .update({ lead_studio_id: routedLeadStudioId })
          .eq("id", projectForRequest);
        if (leadStudioSaveError) throw new Error("NYX could not save the selected lead studio for this project: " + leadStudioSaveError.message);
      }
      if (!plannerNeedsClarification && routedLeadStudioId === "film" && isExplicitFilmVideoCreationRequest(finalCreatorMessage) && !hasFilmTimelineOperation) {
        const fallbackOperation = createFilmVideoGenerationFallbackOperation(
          originalFilmBrief || finalCreatorMessage,
          requestedBriefDuration || 30
        );
        if (fallbackOperation) {
          if (!projectForRequest) {
            const filmProject = await createUserProject({ title: fallbackOperation.parameters.title, leadStudioId: "film" });
            projectForRequest = filmProject.id;
            setProjects(items => [filmProject, ...items.filter(item => item.id !== filmProject.id)]);
            setProjectId(projectForRequest);
            try { localStorage.setItem("nyx-active-project-id", projectForRequest); } catch {}
            if (threadId) await updateStudioConversationProject({ conversationId: threadId, projectId: projectForRequest });
          }
          plannedOperations = [...plannedOperations, fallbackOperation];
          executionPlan = {
            ...(executionPlan || {}),
            mode: "create",
            leadStudio: "film",
            supportingStudios: [...new Set([...(executionPlan?.supportingStudios || []), ...plannedOperations.filter(operation => operation.studioId !== "film").map(operation => operation.studioId)])],
            preserveExistingAssets: executionPlan?.preserveExistingAssets === true,
            researchRequired: executionPlan?.researchRequired === true || plannedOperations.some(operation => operation.studioId === "research"),
            operations: plannedOperations
          };
          output = { ...(output || {}), response: "NYX has prepared an original video-generation task. Review the provider estimate before approving any paid render; no still-image substitute will be used." };
        }
      }
      if (!plannerNeedsClarification && !plannedOperations.length && /###\s*Operations|\*\*Operation:\*\*|asset:\/\//i.test(String(output?.response || ""))) {
        throw new Error("NYX returned a planning roster instead of an executable work order. No studio operations were started and no MP4 was rendered.");
      }

      // NYX CORE has already completed any authorised research as part of
      // the shared plan. The Research workspace displays and imports those
      // results; do not issue a second paid/duplicate search from the client.

      // Character creation needs a persistent project to store the approved
      // identity reference. Create one only when the planner actually requests
      // a character render; ordinary chat does not create empty projects.
      // Every specialist operation is durably tracked in the project execution ledger.
      // A first-time chat can have a conversation but no project yet; create its
      // owning project before building the queue, otherwise persistStudioLedger
      // rejects the first stage and the worker is never mounted.
      if (plannedOperations.length > 0 && !projectForRequest) {
        const leadStudioForProject = routedLeadStudioId || studioId;
        const requestedTitle = plannedOperations.find(operation =>
          typeof operation.parameters?.title === "string" && operation.parameters.title.trim()
        )?.parameters?.title || finalCreatorMessage;
        const project = await createUserProject({
          title: String(requestedTitle || "New creative production").replace(/[\\r\\n]+/g, " ").trim().slice(0, 100) || "New creative production",
          leadStudioId: leadStudioForProject
        });
        projectForRequest = project.id;
        setProjects(items => [project, ...items.filter(item => item.id !== project.id)]);
        setProjectId(project.id);
        try { localStorage.setItem("nyx-active-project-id", project.id); } catch {}
        if (threadId) await updateStudioConversationProject({ conversationId: threadId, projectId: project.id });
      }

      const requestsCharacterRender = plannedOperations.some(operation =>
        operation?.operation === "generate_character" && operation?.studioId === "characters"
      );
      if (requestsCharacterRender && !projectForRequest) {
        const characterProject = await createUserProject({
          title: "Character creation — " + new Date().toLocaleDateString(),
          leadStudioId: "characters"
        });
        projectForRequest = characterProject.id;
        setProjects(items => [characterProject, ...items.filter(item => item.id !== characterProject.id)]);
        setProjectId(characterProject.id);
        try { localStorage.setItem("nyx-active-project-id", characterProject.id); } catch {}
        if (threadId) {
          await updateStudioConversationProject({ conversationId: threadId, projectId: projectForRequest });
        }
      }

      // Character Studio generates the visual identity before Film assembles
      // scenes. The planner supplies canon and a visual brief; the generated
      // image is saved into the same project so other studios can reuse it.
      // Character Studio owns image generation even when another studio leads the project.
      // Character Studio owns identity creation. Execute every distinct
      // character job in the plan before dependent Animation stages begin.
      const characterJobResults = [];
      const characterMessages = [];
      for (const [operationIndex, characterJob] of plannedOperations.entries()) {
        if (characterJob?.operation !== "generate_character" || characterJob?.studioId !== "characters") continue;
        const parameters = characterJob.parameters || {};
        const characterName = String(parameters.characterName || "Original character").slice(0, 120);
        const suppliedCharacterBible = parameters.characterBible && typeof parameters.characterBible === "object"
          ? parameters.characterBible : { description: String(parameters.characterBible || parameters.prompt || "").slice(0, 5000) };
        const characterPrompt = String(parameters.visualPrompt || parameters.prompt || parameters.description || suppliedCharacterBible?.visualDescription || suppliedCharacterBible?.description || "").slice(0, 6500);
        const characterBible = Object.keys(suppliedCharacterBible).length
          ? suppliedCharacterBible
          : { description: characterPrompt, visualDescription: characterPrompt };
        const imageMode = parameters.imageMode === "creative" ? "creative" : "character-reference";
        if (!projectForRequest || !characterPrompt.trim()) {
          const reason = !projectForRequest
            ? "Character Studio needs a saved project before generating an identity."
            : "Character Studio received no usable visual design brief.";
          characterJobResults.push({ operationIndex, characterName, characterCreated: false, characterIdentityVerified: false, characterAssetId: null, error: reason });
          characterMessages.push(reason + " This character stage remains incomplete.");
          continue;
        }
        const explicitCharacterReferenceIds = new Set(
          Array.isArray(parameters.referenceAssetIds) ? parameters.referenceAssetIds : []
        );
        const requestedCharacterNames = new Set([
          characterName,
          characterBible.name,
          characterBible.characterName,
          ...(Array.isArray(characterBible.characters) ? characterBible.characters.map(item => item?.name) : [])
        ].filter(value => typeof value === "string" && value.trim() && value.trim().toLowerCase() !== "original character")
          .map(value => value.trim().toLowerCase()));
        const priorCharacterReferences = requestAssets.filter(asset =>
          asset.asset_type === "image" &&
          asset.metadata?.identityReference === true &&
          asset.metadata?.qualityStatus === "verified" &&
          asset.metadata?.handoffReady === true &&
          asset.metadata?.imageDecoded === true &&
          (explicitCharacterReferenceIds.has(asset.id) ||
            requestedCharacterNames.has(String(asset.metadata?.characterName || "").trim().toLowerCase()))
        ).slice(0, 4).map(asset => asset.id);
        try {
          const generatedCharacter = await generateCharacterReference({
            projectId: projectForRequest,
            characterName,
            prompt: characterPrompt,
            characterBible,
            referenceAssetIds: priorCharacterReferences,
            imageMode,
            width: Number(parameters.width) || 1024,
            height: Number(parameters.height) || 576
          });
          requestAssets = await listProjectAssets({ projectId: projectForRequest });
          setProjectAssets(requestAssets);
          const imageVerified = generatedCharacter.metadata?.qualityStatus === "verified" &&
            generatedCharacter.metadata?.handoffReady === true &&
            generatedCharacter.metadata?.imageDecoded === true;
          const verifiedIdentity = imageMode !== "creative" &&
            imageVerified &&
            generatedCharacter.metadata?.identityReference === true;
          const characterOperationCompleted = imageVerified && (imageMode === "creative" || verifiedIdentity);
          const message = imageMode === "creative"
            ? "Character Studio generated, reopened and verified the requested image."
            : verifiedIdentity
              ? "Character Studio generated, reopened and verified the identity for " + characterName + ". Its canon metadata is saved for dependent studios."
              : "Character Studio saved a local concept reference for " + characterName + " only. It is not an approved identity and will not be handed to Animation.";
          characterMessages.push(message);
          characterJobResults.push({
            operationIndex, characterName, characterCreated: characterOperationCompleted,
            characterIdentityVerified: verifiedIdentity, characterAssetId: generatedCharacter.id || null,
            characterReferenceOnly: imageMode !== "creative" && !verifiedIdentity, imageMode
          });
        } catch (characterError) {
          const reason = String(characterError?.message || "Character generation or identity verification failed.");
          characterMessages.push("Character Studio could not verify " + characterName + ": " + reason + ". No unverified identity will be handed to Animation.");
          characterJobResults.push({
            operationIndex, characterName, characterCreated: false,
            characterIdentityVerified: false, characterAssetId: null, error: reason, imageMode
          });
        }
      }
      if (characterJobResults.length) {
        const verifiedCharacterAssetIds = characterJobResults
          .filter(result => result.characterIdentityVerified === true && result.characterAssetId)
          .map(result => result.characterAssetId);
        const savedCharacterAssetIds = characterJobResults
          .filter(result => result.characterAssetId)
          .map(result => result.characterAssetId);
        output = {
          ...(output || {}),
          response: [String(output?.response || "Character Studio is preparing the required visual identities."), ...characterMessages].filter(Boolean).join("\n\n"),
          characterCreated: characterJobResults.every(result => result.characterCreated === true),
          characterIdentityVerified: characterJobResults.length > 0 && characterJobResults.every(result => result.characterIdentityVerified === true),
          characterAssetIds: [...new Set(verifiedCharacterAssetIds)],
          characterAssetId: verifiedCharacterAssetIds[0] || savedCharacterAssetIds[0] || null,
          characterReferenceOnly: characterJobResults.some(result => result.characterReferenceOnly === true)
        };
      }

      // NYX CORE's structured plan is the sole authority for Film creation,
      // editing and research. Do not reconstruct jobs from regex/keyword guesses
      // or launch a second client-side research request.
      // A creator's explicit request to make a film is authoritative. The
      // planner may return scripts/storyboards/timeline work but omit the
      // generate_video operation; that omission must never downgrade the job
      // into a text-only production. Add the real provider operation before
      // any specialist work is dispatched.
      const explicitlyRequestedVideo = !plannerNeedsClarification &&
        routedLeadStudioId === "film" &&
        isExplicitFilmVideoCreationRequest(creatorMessage);
      if (explicitlyRequestedVideo && !plannedOperations.some(operation =>
        operation.studioId === "film" && operation.operation === "generate_video"
      )) {
        const videoOperation = createFilmVideoGenerationFallbackOperation(
          originalFilmBrief || creatorMessage,
          requestedBriefDuration || 30
        );
        if (!videoOperation) throw new Error("NYX could not prepare the requested moving-video production operation.");
        plannedOperations = [...plannedOperations, videoOperation];
      }
      if (explicitlyRequestedVideo) {
        // A clear creator command outranks an incorrect planner mode such as
        // clarification or a generic work-order response.
        executionPlan = { ...executionPlan, mode: "create", leadStudio: "film", operations: plannedOperations };
      }
      const isVideoCreationRequest = explicitlyRequestedVideo &&
        plannedOperations.some(operation => operation.studioId === "film" && operation.operation === "generate_video");
      const asksForRealMedia = routedLeadStudioId === "film" &&
        executionPlan?.researchRequired === true &&
        plannedOperations.some(operation => operation.studioId === "film" &&
          (operation.operation === "search_videos" ||
           operation.operation === "import_media" && operation.parameters?.mediaType === "video"));
      const asksForAudioTrack = routedLeadStudioId === "film" &&
        plannedOperations.some(operation => operation.studioId === "film" &&
          (operation.operation === "prepare_audio" ||
           operation.parameters?.mediaType === "audio" ||
           operation.parameters?.assetType === "audio"));
      const filmDocumentOperations = plannedOperations.filter(operation => operation.studioId === "film");
      const isTextOnlyProductionRequest = routedLeadStudioId === "film" &&
        filmDocumentOperations.length > 0 &&
        filmDocumentOperations.every(operation =>
          ["develop_script", "create_storyboard", "create_document"].includes(operation.operation)
        ) &&
        !asksForRealMedia;
      const isVagueFilmFeedback = executionPlan?.mode === "clarification";
      const isRealFootageOnlyRequest = asksForRealMedia && !isVideoCreationRequest;
      const isRunwayConnectionQuestion = routedLeadStudioId === "film" &&
        /(?:is\s+runway\s+connected|check\s+runway(?:'s)?\s+(?:connection|status|credentials)|runway\s+(?:connection|status|credentials)\s+(?:check|status))/i.test(creatorMessage);

      if (executionPlan?.mode === "create" && isVideoCreationRequest) {
        const recentCreatorBrief = buildOriginalVideoPrompt(projectHistoryMessages, creatorMessage);
        const videoPromptWithShotPlan = sceneShotPlanPrompt
          ? (recentCreatorBrief.slice(0, Math.max(1, 1000 - sceneShotPlanPrompt.length - 18)) + "\nShot direction: " + sceneShotPlanPrompt).slice(0, 1000)
          : recentCreatorBrief;
        output = {
          response: "I’ve routed this as an original AI-generated video, not a footage search. Review the generation estimate below; NYX will not spend credits until you explicitly approve it.",
          sources: [],
          provider: "NYX Film Generator",
          deliverables: [],
          videoPrompt: videoPromptWithShotPlan
        };
      } else if (isRunwayConnectionQuestion) {
        if (!projectForRequest) {
          output = {
            response: "I can check the video-production connection once a saved NYX project is selected in the studio menu. No video has been generated and no credits have been spent.",
            sources: [],
            provider: "NYX",
            deliverables: []
          };
        } else {
          try {
            const { data, error: checkError } = await supabase.functions.invoke("nyx-core", {
              body: { action: "video_check", studioId: "film", projectId: projectForRequest }
            });
            if (checkError || !data) throw checkError || new Error("Connection check unavailable.");
            if (data.success && data.credentialVerified) {
              output = {
                response: "Runway is connected and its credentials have been verified. I have not generated a video or spent any credits. We can continue planning the first scene; I will ask for your approval before any paid render.",
                sources: [],
                provider: "NYX",
                deliverables: []
              };
            } else if (data.secretPresent) {
              const providerStatus = Number.isFinite(data.providerStatus)
                ? " (Runway HTTP " + data.providerStatus + ")"
                : "";
              output = {
                response: (data.message || "Runway credentials are present, but verification did not succeed.") + providerStatus + " No video was generated and no credits were spent. I can keep developing the film while this is resolved.",
                sources: [],
                provider: "NYX",
                deliverables: []
              };
            } else {
              output = {
                response: "The video-production connection is not configured yet. Its secure setup is handled in the app configuration, not in this chat. No video was generated and no credits were spent. I can continue preparing the film in the meantime.",
                sources: [],
                provider: "NYX",
                deliverables: []
              };
            }
          } catch (checkFailure) {
            // Preserve a useful diagnostic without exposing request headers or secrets.
            let diagnostic = checkFailure?.message || "Unknown connection-check error.";
            try {
              const response = checkFailure?.context;
              if (response && typeof response.clone === "function") {
                const body = await response.clone().text();
                if (body) {
                  const parsed = JSON.parse(body);
                  const safeMessage = parsed?.message || parsed?.error;
                  if (typeof safeMessage === "string" && safeMessage.trim()) {
                    diagnostic = safeMessage.trim();
                  }
                }
              }
            } catch {
              // Keep the safe SDK error message if the response body is unavailable.
            }
            diagnostic = String(diagnostic)
              .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
              .replace(/(api[_-]?key|secret|token)\s*[:=]\s*\S+/gi, "$1=[redacted]")
              .slice(0, 500);
            output = {
              response: "The Runway connection check could not be completed. No video was generated and no credits were spent. Diagnostic: " + diagnostic,
              sources: [],
              provider: "NYX",
              deliverables: []
            };
          }
        }
      } else if (isRealFootageOnlyRequest && !hasVideoProjectAssets && !asksForRealMedia) {
        const sourceNote = externalVideoLinkCount
          ? ` I can see ${externalVideoLinkCount} video reference link(s), but links are not editable video files.`
          : "";
        output = {
          response: "These are reference links, not editable footage." + sourceNote + " Upload the actual video files. I won't use Runway/Kling, generate footage, or spend credits.",
          sources: [],
          provider: "NYX",
          deliverables: []
        };
       } else if (executionPlan?.mode === "edit" && !asksForRealMedia) {
         // The authoritative CORE plan decides this is an editor operation.
         output = coreFilmResponse;
       } else if (executionPlan?.mode === "clarification" || isVagueFilmFeedback) {
         output = coreFilmResponse;
      } else if (executionPlan?.researchRequired && asksForRealMedia && !directMediaSearch) {
        // Reuse the single research result already produced by NYX CORE.
        // Do not launch a second independent research request from the browser.
        const filmResearch = {
          sources: output?.sources || [],
          research: output?.research || { available: false, sources: [] }
        };
        const filmResearchError = filmResearch.research?.available ? "" : "NYX CORE returned no available research sources.";
        const allResearchSources = filmResearch.research?.sources || [];
        // Search snippets can contain unrelated links, tags and page chrome.
        // A named city and requested subject must be supported by source evidence.
        const researchSources = allResearchSources.filter(source => {
          const platform = String(source.platform || "");
          const sourceUrl = String(source.url || "");
          const title = String(source.title || "");
          const description = String(source.description || "");
          const content = String(source.contentEvidence || "");
          const playerOnlySource = /youtube\\.com|youtu\\.be|facebook\\.com|instagram\\.com|tiktok\\.com|vimeo\\.com/i.test(platform + " " + sourceUrl);
          const isArchiveFile = ["Wikimedia Commons", "Internet Archive"].includes(platform);
          const isDirectPublisherFile = source.resourceType === "video" && Boolean(source.downloadUrl) && !playerOnlySource;
          const fileSize = Number(source.fileSizeBytes || 0);
          const sizeValid = isArchiveFile
            ? fileSize > 0 && fileSize <= 50 * 1024 * 1024
            : isDirectPublisherFile && (!fileSize || fileSize <= 50 * 1024 * 1024);
          // NYX CORE already evaluated subject and named-place relevance.
          // The client only enforces direct-file, source and size safety; it
          // must not invent extra phrase filters or reject missing GPS metadata.
          return (isArchiveFile || isDirectPublisherFile) &&
            Boolean(source.contentEvidence) &&
            Boolean(source.downloadUrl) &&
            sizeValid;
        });
        // Player-only previews remain reference leads. Direct downloadable
        // files enter a private working draft when source metadata matches the
        // requested subject; location and public-reuse rights are tracked separately.
        const referenceLeads = allResearchSources.filter(source =>
          Boolean(source.contentEvidence) &&
          !researchSources.some(eligible => eligible.url === source.url)
        );
        importedResearchSources = [];
        const importFailures = [];
        const selectedResearchSources = [];
        const selectedSourceUrls = new Set();
        // Source relevance and location evidence are already assessed by
        // NYX CORE. Keep the strongest returned direct-file candidates; never
        // infer a coverage mode from words in the browser.
        for (const source of researchSources.slice(0, 5)) {
          if (selectedSourceUrls.has(source.url)) continue;
          selectedResearchSources.push(source);
          selectedSourceUrls.add(source.url);
        }
        for (const source of selectedResearchSources) {
          const alreadySaved = requestAssets.find(asset =>
            asset.metadata?.sourceUrl === source.url ||
            asset.metadata?.downloadUrl === source.downloadUrl
          );
          try {
            let savedAsset = alreadySaved;
            if (!savedAsset) {
              savedAsset = await importResearchMedia({
                projectId: projectForRequest,
                studioId: "film",
                mediaType: "video",
                source: {
                  url: source.url,
                  downloadUrl: source.downloadUrl,
                  title: source.title || "",
                  platform: source.platform || "",
                  creator: source.creator || "",
                  license: source.license || "",
                  licenseUrl: source.licenseUrl || "",
                  attribution: source.attribution || "",
                  locationEvidence: source.locationEvidence || "",
                  contentEvidence: source.contentEvidence || "",
                  reuseStatus: source.reuseStatus || "unverified"
                }
              });
            }
            // A successful storage response is not proof of a usable video.
            // Decode and seek the stored object before it enters the edit plan.
            if (savedAsset.metadata?.playbackVerified !== true) {
              savedAsset = await verifyResearchMediaPlayback(savedAsset);
            }
            importedResearchSources.push(source);
          } catch (importError) {
            importFailures.push(source.title + ": " + (importError.message || "download unavailable"));
          }
        }
        if (importedResearchSources.length) {
          const refreshedAssets = await listProjectAssets({ projectId: projectForRequest });
          setProjectAssets(refreshedAssets);
          requestAssets = refreshedAssets;
        }
        const sourceNotes = [
          ...researchSources.slice(0, 5).map(source => "[DOWNLOADABLE VIDEO — RIGHTS STATUS SEPARATE] " + [source.title, source.description, source.locationEvidence || "Filming location unverified"].filter(Boolean).join(" — ")),
          ...referenceLeads.slice(0, 3).map(source => "[REFERENCE ONLY — RIGHTS/LOCATION REVIEW] " + [source.title, source.description].filter(Boolean).join(" — "))
        ].join("\n");
        const researchPrompt = [
          creatorMessage,
          filmResearch?.response ? "NYX visual direction: " + filmResearch.response.slice(0, 300) : "",
          sourceNotes ? "Verified downloadable video files: " + sourceNotes : ""
        ].filter(Boolean).join("\n\n").slice(0, 900);
        const researchStatus = filmResearchError
          ? "\n\nLive research is temporarily unavailable (" + filmResearchError + "). The local editor remains available; no source files were invented or imported."
          : filmResearch?.research?.available
            ? "\n\nDownloadable footage candidates: " + researchSources.length + ". International/news/reference leads requiring location, segment and rights review: " + referenceLeads.length + ". Imported: " + importedResearchSources.length + "."
            : "\n\nFootage search is unavailable. Nothing was imported.";
        const conciseFootageResponse = !projectForRequest
          ? "Select a project first so NYX can save the footage. No clips were imported."
          : importedResearchSources.length
          ? "Downloaded, playback-checked and saved " + importedResearchSources.length + " subject-matched video file(s) to Project Files. Location and reuse rights remain separate checks; NYX will add only playable footage to the timeline."
          : researchSources.length
            ? "Found " + researchSources.length + " subject-matched downloadable video file(s), but none could be imported. " + (importFailures[0] || "Check the source download permissions.")
            : "No downloadable video files matched the requested subject closely enough to import. " +
              (referenceLeads.length ? " NYX also found " + referenceLeads.length + " reference lead(s). They may contain relevant footage, but no direct video file was available." : " No additional reference leads were returned.");
        const honestMediaStatus = asksForAudioTrack
          ? " Soundtrack: no verified audio file was retrieved or added. The current automatic importer handles video files only; no soundtrack sync or completed edit is being claimed."
          : "";

        output = {
          response: asksForRealMedia ? conciseFootageResponse + (filmResearchError ? " Live research is temporarily unavailable; the editor has kept the task open." : "") + honestMediaStatus : (filmResearch?.response || "NYX prepared the video request.") + researchStatus + (
            !projectForRequest
              ? "\n\nSelect a NYX project before editing so I can use and save its media."
              : !hasVisualProjectAssets && importedResearchSources.length === 0 && asksForRealMedia
                ? "\n\nReview the video sources below. NYX imported any direct downloadable files it could access; other posts must be saved through their platform's official download option before they can be edited."
                : !hasVisualProjectAssets && importedResearchSources.length === 0 && !isVideoCreationRequest
                  ? "\n\nNo editable video files are in Project Files yet. NYX has shown the research results, but it cannot edit a post page as if it were a video file."
                  : importedResearchSources.length > 0
                    ? "\n\nNYX downloaded and playback-checked " + importedResearchSources.length + " direct video file(s) into Project Files. They are ready for the Film timeline; publication rights remain a separate check."
                    : !hasVisualProjectAssets
                      ? "\n\nYour researched visual direction is ready. Review the render estimate below before spending credits."
                      : "\n\nYour research references have been attached to this editing brief. NYX is preparing the edit."
          ),
          sources: asksForRealMedia ? [...researchSources.slice(0, 5), ...referenceLeads.slice(0, 3)] : [...(filmResearch?.sources || []).slice(0, 5), ...researchSources.slice(0, 5), ...referenceLeads.slice(0, 3)],
          research: filmResearch?.research || null,
          provider: filmResearch?.provider || "NYX Film + Research",
          deliverables: filmResearch?.deliverables || [],
          videoPrompt: researchPrompt
        };
      } else {
        // The shared planner already ran above for every studio. Reuse its
        // structured response rather than making a second, inconsistent AI call.
        output = output || coreFilmResponse;
        if (routedLeadStudioId === "film" && asksForRealMedia && Array.isArray(output?.research?.sources)) {
          const candidates = output.research.sources.filter(source => {
            const platform = String(source.platform || "");
            const sourceUrl = String(source.url || "");
            const playerOnlySource = /youtube\\.com|youtu\\.be|facebook\\.com|instagram\\.com|tiktok\\.com|vimeo\\.com/i.test(platform + " " + sourceUrl);
            const isArchiveFile = ["Wikimedia Commons", "Internet Archive"].includes(platform);
            const isDirectPublisherFile = source.resourceType === "video" && Boolean(source.downloadUrl) && !playerOnlySource;
            const fileSize = Number(source.fileSizeBytes || 0);
            const sizeValid = isArchiveFile
              ? fileSize > 0 && fileSize <= 50 * 1024 * 1024
              : isDirectPublisherFile && (!fileSize || fileSize <= 50 * 1024 * 1024);
            // Location evidence is displayed separately, not used to hide a
            // subject-matched direct file. The importer still verifies HTTPS,
            // the actual video response and NYX's 50 MB limit.
            return (isArchiveFile || isDirectPublisherFile) &&
              Boolean(source.contentEvidence) &&
              Boolean(source.downloadUrl) &&
              sizeValid;
          }).slice(0, 5);          for (const source of candidates) {
            const alreadySaved = requestAssets.some(asset =>
              asset.metadata?.sourceUrl === source.url ||
              asset.metadata?.downloadUrl === source.downloadUrl
            );
            if (alreadySaved) continue;
            try {
              await importDirectVideoUrl({
                projectId: projectForRequest,
                studioId: "film",
                url: source.downloadUrl,
                sourceUrl: source.url,
                sourceTitle: source.title || "",
                description: source.description || "",
                creator: source.creator || "",
                license: source.license || "",
                licenseUrl: source.licenseUrl || "",
                attribution: source.attribution || "",
                locationEvidence: source.locationEvidence || "",
                contentEvidence: source.contentEvidence || ""
              });
              importedResearchSources.push(source);
            } catch {
              // The source card remains available for the creator to open or retry.
            }
          }
          if (importedResearchSources.length) {
            const refreshedAssets = await listProjectAssets({ projectId: projectForRequest });
            setProjectAssets(refreshedAssets);
            output.response += "\n\nNYX imported " + importedResearchSources.length + " directly downloadable video file(s) into Project Files. Source links and creator details were preserved; reuse rights still need review.";
          }
        }
      }

      // Film chat visual research: find scene-matched still photographs and landmarks
      // in the same conversation as footage and written research.
      const asksForFilmVisualResearch = routedLeadStudioId === "film" &&
        executionPlan?.mode === "research" && executionPlan?.researchRequired === true &&
        plannedOperations.some(operation => operation.studioId === "film" && operation.operation === "search_images");
      if (asksForFilmVisualResearch) {
        try {
          const visualSources = await searchFilmVisualReferences(finalCreatorMessage);
          const existing = Array.isArray(output.sources) ? output.sources : [];
          output.sources = [...existing, ...visualSources]
            .filter((source, index, all) => all.findIndex(item => item.url === source.url) === index)
            .slice(0, 45);
          output.response += visualSources.length
            ? "\n\nVisual references: NYX found " + visualSources.length + " scene-related image candidate(s) from Wikimedia Commons. Preview them below; only images with a compatible licence and direct file are eligible for import."
            : "\n\nVisual references: the image search returned no matching Commons photographs. No images were imported.";
        } catch (visualError) {
          output.response += "\n\nVisual image search could not be completed: " + (visualError?.message || "source unavailable") + ". The written research and any video results are still shown above.";
        }
      }

      // Save only deliverables owned by the active lead studio. Supporting
      // studios persist their own outputs through their real workspace callbacks;
      // copying every shared deliverable into Film would create false ownership.
      const documentOwnerStudioId = universalMode ? routedLeadStudioId : studioId;
      const activeDocumentOperation = plannedOperations.some(operation =>
        operation?.studioId === documentOwnerStudioId && isStudioDocumentOperation(operation)
      );
      const studioDocumentDeliverables = universalMode
        ? !activeDocumentOperation && Array.isArray(output.deliverables)
          ? output.deliverables.filter(item => {
              if (typeof item?.content !== "string" || !item.content.trim()) return false;
              const owner = item.studioId ||
                (plannedOperations.length === 1 ? plannedOperations[0].studioId :
                  plannedOperations.length === 0 ? routedLeadStudioId : "");
              if (owner !== routedLeadStudioId) return false;
              if (item.operation && !plannedOperations.some(operation =>
                operation.studioId === owner && operation.operation === item.operation
              )) return false;
              return true;
            })
          : []
        : studioId === "film" && !activeDocumentOperation && Array.isArray(output.deliverables)
          ? output.deliverables.filter(item => {
              if (typeof item?.content !== "string" || !item.content.trim()) return false;
              if (item.studioId && item.studioId !== "film") return false;
              const label = String(item.type || "") + " " + String(item.title || "");
              const ownershipPattern = /storyboard|shot.?list|scene.?breakdown|director.?bible|continuity|film.?brief/i;
              const filmOperationIds = plannedOperations.filter(operation => operation.studioId === "film").map(operation => operation.operation);
              if (plannedOperations.length > 1) return item.studioId === "film" && filmOperationIds.includes(item.operation);
              return item.studioId === "film" || ownershipPattern.test(label);
            })
          : [];
      const shouldSaveStudioDocuments = Boolean(projectForRequest) && studioDocumentDeliverables.length > 0;
      const savedStudioAssets = [];
      if (shouldSaveStudioDocuments) {
        const docsToSave = studioDocumentDeliverables.map((item, index) => ({
          name: String(item.title || "nyx-" + documentOwnerStudioId + "-deliverable-" + (index + 1))
            .replace(/[^a-z0-9._-]+/gi, "-").slice(0, 90) + ".md",
          content: item.content,
          type: item.type || "studio-document"
        }));
        let savedDocs = 0;
        const savedDocNames = [];
        for (const doc of docsToSave) {
          if (!doc.content) continue;
          try {
            const file = new File([doc.content], doc.name, { type: "text/markdown;charset=utf-8" });
            const savedAsset = await saveProjectAsset({
              projectId: projectForRequest,
              studioId: documentOwnerStudioId,
              file,
              assetType: "document",
              metadata: { createdBy: "nyx-studio-deliverable", studioId: documentOwnerStudioId, deliverableType: doc.type }
            });
            if (savedAsset?.id) {
              savedStudioAssets.push(savedAsset);
              await handleStudioProjectAssetSaved(savedAsset);
            }
            savedDocs += 1;
            savedDocNames.push(doc.name);
          } catch (saveError) {
            console.error("NYX studio document save failed:", studioId, saveError);
          }
        }
        output.response += savedDocs
          ? "\n\nSaved " + savedDocs + " deliverable(s) to Project Files: " + savedDocNames.join(", ") + "."
          : "\n\nNYX generated the deliverables, but could not save them to Project Files.";
      }

      // Resolve cross-studio references against real project assets before any
      // specialist workspace receives the plan. The planner's asset:// paths
      // are descriptive placeholders, never storage IDs.
      const savedAssetInventory = [...requestAssets, ...savedStudioAssets];
      const knownAssetIds = new Set(savedAssetInventory.map(asset => asset?.id).filter(Boolean));
      const completeScriptDeliverable = (output.deliverables || []).find(item =>
        typeof item?.content === "string" &&
        isUsableNarrationScript(item.content) &&
        /script|narration|voiceover|voice-over|chapter|story/i.test(String(item.type || "") + " " + String(item.title || ""))
      );
      const completeScriptText = isUsableNarrationScript(completeScriptDeliverable?.content)
        ? String(completeScriptDeliverable.content).trim()
        : "";
      if (executionPlan?.operations?.length) {
        executionPlan = {
          ...executionPlan,
          operations: executionPlan.operations.map(operation => {
            let normalizedOperation = normalizeStudioOperationName(operation.studioId, operation.operation);
            const parameters = { ...(operation.parameters || {}) };

            if (operation.studioId === "audiobooks" && normalizedOperation === "assemble_audiobook") {
              parameters.title = parameters.title || parameters.projectTitle || parameters.bookTitle || "NYX Audiobook";
            }
            if (operation.studioId === "audiobooks" && normalizedOperation === "narrate_chapter") {
              const suppliedText = String(parameters.script || parameters.text || parameters.chapterText || "").trim();
              if ((!suppliedText || /^asset:\/\//i.test(suppliedText)) && completeScriptText) {
                parameters.script = completeScriptText.slice(0, 12000);
              }
              parameters.title = parameters.title || parameters.projectTitle || parameters.bookTitle || "NYX Audiobook";
              parameters.chapterTitle = parameters.chapterTitle || parameters.chapterNumber && ("Chapter " + parameters.chapterNumber) || "Chapter";
            }
            if (operation.studioId === "voice" && ["generate_voice", "direct_performance"].includes(normalizedOperation)) {
              const suppliedScript = String(parameters.script || parameters.text || parameters.narrationScript || "").trim();
              if ((!suppliedScript || /^asset:\/\//i.test(suppliedScript)) && completeScriptText) {
                parameters.script = completeScriptText.slice(0, 3000);
              }
            }
            if (operation.studioId === "audio" && normalizedOperation === "create_sound_effect") {
              const requestedLayers = Array.isArray(parameters.layers) ? parameters.layers
                : Array.isArray(parameters.effects) ? parameters.effects
                : Array.isArray(parameters.effectsList) ? parameters.effectsList : [];
              if (requestedLayers.length) parameters.layers = requestedLayers
                .map(item => typeof item === "string" ? item : item?.name || item?.type || "")
                .filter(Boolean);
              if (parameters.durationSeconds == null && Number.isFinite(Number(parameters.duration))) {
                parameters.durationSeconds = Number(parameters.duration);
              }
            }
            if (operation.studioId === "music" && normalizedOperation === "create_beat") {
              const requestedSeconds = Number(parameters.durationSeconds || parameters.duration);
              const tempo = Math.max(40, Math.min(240, Number(parameters.bpm || parameters.tempoBpm) || 84));
              if (parameters.arrangement === true && Number.isFinite(requestedSeconds) && requestedSeconds > 0 && parameters.bars == null) {
                parameters.bars = Math.max(4, Math.min(64, Math.ceil(requestedSeconds * tempo / 240)));
              }
              if (parameters.bpm == null && Number.isFinite(Number(parameters.tempoBpm))) parameters.bpm = Number(parameters.tempoBpm);
            }
            if (operation.studioId === "animation" && normalizedOperation === "create_animation") {
              if (parameters.durationSeconds == null && Number.isFinite(Number(parameters.duration))) parameters.durationSeconds = Number(parameters.duration);
              if (parameters.storyboard == null && parameters.storyboardSource != null) parameters.storyboard = parameters.storyboardSource;
            }
            if (operation.studioId === "audio" && normalizedOperation === "mix_audio") {
              const requestedIds = Array.isArray(parameters.assetIds) ? parameters.assetIds : [];
              // Keep only exact IDs that exist in this project. An empty list
              // intentionally means "do not mix"; Audio Studio must not guess
              // by mixing every unrelated audio file in the project.
              parameters.assetIds = requestedIds.filter(id => typeof id === "string" && knownAssetIds.has(id));
            }
            if (operation.studioId === "animation" && normalizedOperation === "create_animation") {
              const requestedCharacterId = String(parameters.characterAssetId || parameters.referenceAssetId || "");
              const resolvedCharacterId = requestedCharacterId && knownAssetIds.has(requestedCharacterId)
                ? requestedCharacterId
                : output.characterAssetId && knownAssetIds.has(output.characterAssetId)
                  ? output.characterAssetId
                  : "";
              if (resolvedCharacterId) {
                parameters.characterAssetId = resolvedCharacterId;
                parameters.referenceAssetId = resolvedCharacterId;
              } else {
                // asset:// is a planner placeholder, not an identity image.
                // Fall back to the local procedural animation renderer instead
                // of stalling the whole film because Character image service is unavailable.
                delete parameters.characterAssetId;
                delete parameters.referenceAssetId;
                delete parameters.characterAsset;
                delete parameters.characterReference;
                delete parameters.characterName;
                parameters.useCharacterReference = false;
                parameters.preset = parameters.preset || "bounce";
              }
            }
            if (operation.studioId === "film" && normalizedOperation === "render_video") {
              const creatorBrief = String(creatorMessage || "");
              const explicitlyRequestsWebm = /\bwebm\b/i.test(creatorBrief) && !/\bmp4\b/i.test(creatorBrief);
              // MP4 is NYX's default delivery format. Only choose WebM when the
              // creator explicitly asks for WebM instead of MP4.
              parameters.outputFormat = explicitlyRequestsWebm ? "webm" : "mp4";
            }
            return { ...operation, operation: normalizedOperation, parameters };
          }).concat(
            executionPlan.mode === "create" &&
            executionPlan.operations.some(item => item.studioId === "film" && ["create_timeline", "render_video", "generate_video"].includes(item.operation)) &&
            executionPlan.operations.some(item =>
              (item.studioId === "music" && item.operation === "create_beat") ||
              (item.studioId === "voice" && ["generate_voice", "direct_performance"].includes(item.operation)) ||
              (item.studioId === "audio" && item.operation === "create_sound_effect")
            ) &&
            !executionPlan.operations.some(item => item.studioId === "audio" && item.operation === "mix_audio")
              ? [{ studioId: "audio", operation: "mix_audio", parameters: { assetIds: [] }, dependsOn: ["music", "voice", "audio"] }]
              : []
          ).map(item => {
            // A mixer must run after this run's generated sound effects, even
            // when the planner listed mix_audio before create_sound_effect.
            // Use a concrete operation dependency so topological ordering is
            // independent of the model's operation array order.
            if (item.studioId !== "audio" || item.operation !== "mix_audio") return item;
            const hasGeneratedEffects = executionPlan.operations.some(candidate =>
              candidate.studioId === "audio" && candidate.operation === "create_sound_effect"
            );
            if (!hasGeneratedEffects) return item;
            const dependencies = Array.isArray(item.dependsOn) ? item.dependsOn : [];
            return {
              ...item,
              dependsOn: [...new Set([
                ...dependencies.filter(dependency => dependency !== "audio"),
                "audio:create_sound_effect"
              ])]
            };
          })
        };
        executionPlan = prepareStudioExecutionPlan(executionPlan);
        plannedOperations = executionPlan.operations;
      }

      // A conversation + project + unchanged creator brief is one logical
      // request. Recover its durable run before creating any new queue so a
      // retry after a lost response cannot start duplicate production.
      const stableProductionRunId = projectForRequest && threadId && !internalTestRequest
        ? createStableProductionRunId({
            conversationId: threadId,
            projectId: projectForRequest,
            brief: finalCreatorMessage
          })
        : null;
      if (stableProductionRunId && Array.isArray(executionPlan?.operations) && executionPlan.operations.length) {
        const { data: existingRunRows, error: existingRunError } = await supabase
          .from("nyx_studio_execution_ledger")
          .select("*")
          .eq("project_id", projectForRequest)
          .eq("production_run_id", stableProductionRunId)
          .order("created_at", { ascending: true });
        if (existingRunError) throw new Error("NYX could not check whether this request already has a production run: " + existingRunError.message);
        if (Array.isArray(existingRunRows) && existingRunRows.length) {
          const existingAssets = await listProjectAssets({ projectId: projectForRequest });
          const recoveredExistingRun = buildStudioRecoveryQueue({
            rows: existingRunRows,
            assets: existingAssets,
            projectId: projectForRequest,
            conversationId: threadId,
            allowConversationMismatch: true
          });
          if (!recoveredExistingRun) {
            setError("NYX found the existing request record but could not safely reconstruct its production state. It has not created a duplicate run; the saved files and ledger remain untouched.");
            return;
          }
          setProjectAssets(existingAssets);
          studioExecutionQueueRef.current = recoveredExistingRun;
          setCreatorSampleReview(recoveredExistingRun.reviewCheckpoint || null);
          setCreatorSampleFeedback("");
          const recoveryMessage = recoveredExistingRun.operations.length
            ? "NYX recovered the existing production run. Completed work is preserved and only its remaining safe stages will continue."
            : "This exact request already has a saved production run. NYX reopened its existing result instead of creating duplicate work.";
          const recoveryReply = await saveStudioMessage({
            conversationId: threadId,
            role: "assistant",
            content: recoveryMessage,
            metadata: { productionRunId: recoveredExistingRun.id, idempotentRecovery: true }
          });
          setMessages(previous => [...previous, recoveryReply]);
          setError(recoveryMessage);
          if (recoveredExistingRun.operations.length) dispatchNextStudioOperation();
          return;
        }
      }

      const baseExecution = {
        id: stableProductionRunId || (Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8)),
        requestIdentity: stableProductionRunId ? {
          version: 1,
          fingerprint: stableProductionRunId,
          conversationId: threadId,
          projectId: projectForRequest
        } : null,
        projectId: projectForRequest,
        studioId,
        requestingStudioId: studioId,
        message: finalCreatorMessage,
        plan: executionPlan,
        output,
        productionManifest: createNYXProductionManifest({
          projectId: projectForRequest,
          productionRunId: null,
          plan: executionPlan,
          leadStudio: getStudio(executionPlan?.leadStudio)?.id || studioId,
          brief: finalCreatorMessage,
          operations: executionPlan?.operations || [],
          knownAssets: savedAssetInventory
        })
      };
      baseExecution.productionManifest = { ...baseExecution.productionManifest, productionRunId: baseExecution.id };
      const specialistOperations = (executionPlan?.operations || []).filter(operation =>
        (operation.studioId !== "film" || isStudioDocumentOperation(operation)) &&
        !(operation.studioId === "characters" && operation.operation === "generate_character")
      );
      if (specialistOperations.length) {
        const studioOrder = ["characters", "books", "voice", "music", "audio", "animation", "comedy", "games", "audiobooks", "marketing", "research", "film"];
        // Respect the actual dependency graph first; use the preferred studio
        // sequence only to break ties between independent operations.
        const ledgerOperations = (executionPlan?.operations || []).map((operation, index) => ({
          ...operation,
          ledgerExecutionId: baseExecution.id + "-operation-" + index
        }));
        executionPlan = { ...executionPlan, operations: ledgerOperations };
        baseExecution.plan = executionPlan;
        const orderedOperations = orderStudioOperations(
          ledgerOperations.filter(operation =>
            operation.studioId !== "film" &&
            !(operation.studioId === "characters" && operation.operation === "generate_character")
          ),
          studioOrder
        );
        const explicitlyReferencedCharacterAssetIds = new Set((plannedOperations || []).flatMap(operation => [
          ...(Array.isArray(operation.parameters?.referenceAssetIds) ? operation.parameters.referenceAssetIds : []),
          ...(operation.parameters?.characterAssetId ? [operation.parameters.characterAssetId] : [])
        ]));
        const verifiedExplicitCharacterAssetIds = (savedAssetInventory || []).filter(asset =>
          explicitlyReferencedCharacterAssetIds.has(asset.id) &&
          asset.asset_type === "image" &&
          asset.metadata?.identityReference === true &&
          asset.metadata?.qualityStatus === "verified" &&
          asset.metadata?.handoffReady === true &&
          asset.metadata?.imageDecoded === true
        ).map(asset => asset.id);
        // Persist only the first runnable stage before dispatch. Every later
        // stage is inserted immediately before its own atomic claim, so a slow
        // database cannot make the creator wait for the entire production plan.
        // Keep the objects shared with ledgerOperations so status updates remain
        // visible to recovery and completion callbacks.
        orderedOperations.forEach((operation, index) => {
          operation.needsLedgerInsert = index > 0;
        });
        const ledgerQueue = {
          id: baseExecution.id,
          baseExecution,
          originalBrief: finalCreatorMessage,
          semanticReplanCount: 0,
          semanticReplanAttempted: false,
          semanticReplanInProgress: false,
          snapshotLedgerExecutionId: orderedOperations[0]?.ledgerExecutionId || ledgerOperations[0]?.ledgerExecutionId || null,
          ledgerOperations,
          requireAllStudioOutputs: new Set(ledgerOperations.map(operation => operation.studioId)).size === 12,
          operations: orderedOperations,
          reviewCheckpointRequired: shouldRequireCreatorSampleReview({
            operations: ledgerOperations,
            brief: finalCreatorMessage,
            plan: executionPlan
          }),
          reviewCheckpointCompleted: false,
          reviewCheckpointRevisionCount: 0,
          awaitingCreatorReview: false,
          nextIndex: 0,
          savedAssets: [],
          // Character Studio runs before the specialist queue so its image can
          // be handed to dependent stages. Record a failed character render
          // explicitly; never let dependent work assume a missing image exists.
          failedOperations: characterJobResults
            .filter(result => result.characterCreated !== true)
            .map(result => ({
              studioId: "characters",
              operation: "generate_character",
              executionId: ledgerOperations[result.operationIndex]?.ledgerExecutionId || null,
              ledgerExecutionId: ledgerOperations[result.operationIndex]?.ledgerExecutionId || null,
              characterName: result.characterName
            })),
          knownAssets: savedAssetInventory,
          productionManifest: baseExecution.productionManifest,
          characterAssetIds: [...new Set([
            ...verifiedExplicitCharacterAssetIds,
            ...characterJobResults.filter(result => result.characterIdentityVerified === true && result.characterAssetId).map(result => result.characterAssetId)
          ])],
          projectId: projectForRequest,
          conversationId: threadId,
          filmCommand: null
        };
        studioExecutionQueueRef.current = ledgerQueue;
        const firstRunnableOperation = orderedOperations[0] || null;
        console.info("NYX_GAME_DISPATCH_TRACE", { stage: "queue-created", operationCount: orderedOperations.length, firstStudio: firstRunnableOperation?.studioId || null, firstOperation: firstRunnableOperation?.operation || null, projectReady: Boolean(projectForRequest), conversationReady: Boolean(threadId) });
        if (firstRunnableOperation) {
          console.info("NYX_GAME_DISPATCH_TRACE", { stage: "initial-ledger-write-start", studio: firstRunnableOperation.studioId, operation: firstRunnableOperation.operation });
          const registered = await persistStudioLedger(ledgerQueue, firstRunnableOperation, { status: "planned" });
          console.info("NYX_GAME_DISPATCH_TRACE", { stage: "initial-ledger-write-finished", registered });
          if (!registered) {
            throw new Error("NYX could not register the first production stage. No specialist engine was started; the request remains recoverable.");
          }
          firstRunnableOperation.needsLedgerInsert = false;
        }
        for (const result of characterJobResults) {
          const characterLedgerOperation = ledgerOperations[result.operationIndex];
          if (!characterLedgerOperation || characterLedgerOperation.studioId !== "characters" ||
              characterLedgerOperation.operation !== "generate_character") continue;
          await persistStudioLedger(ledgerQueue, characterLedgerOperation, result.characterCreated === true
            ? {
                status: "succeeded",
                asset_ids: result.characterAssetId ? [result.characterAssetId] : [],
                handoff_ready: result.characterCreated === true,
                finished_at: new Date().toISOString()
              }
            : {
                status: "failed",
                asset_ids: result.characterAssetId ? [result.characterAssetId] : [],
                handoff_ready: false,
                error_code: "character_output_not_verified",
                error_message: result.error || ("Character Studio did not save a verified identity for " + result.characterName + "."),
                finished_at: new Date().toISOString()
              });
        }
        // Start only after the Film editor command has been attached to this
        // queue. Dispatching here races the async planner response and can
        // drain specialist work before Film's final command is registered.
      } else {
        setStudioExecution(baseExecution);
      }
      // CORE's planner can describe the intended export, but it cannot know
      // that a browser render has completed. Suppress premature "ready for
      // export" claims here; only FilmTimelineEditor's verified save callback
      // may announce a finished video.
      const plannerResponse = String(output?.response || "");
      const safePlannerResponse = studioId === "film" &&
        (/\bready\s+for\s+export\b/i.test(plannerResponse) ||
         /\b(?:final|finished|complete|completed)\s+(?:video|film)\s+(?:is|has been|was)\s+(?:ready|complete|completed|finished|exported|rendered)\b/i.test(plannerResponse))
        ? "NYX has completed the planning stage only. No rendered video has been verified or saved yet. Film production must still pass through the editor, render successfully, and save a playable MP4 to Project Files before NYX can call it ready for export."
        : plannerResponse;
      const assistantMessage = await saveStudioMessage({
        conversationId: threadId,
        role: "assistant",
        content: safePlannerResponse,
        metadata: { sources: output.sources || [], provider: output.provider || null, model: output.model || null, deliverables: output.deliverables || [], research: output.research || null }
      });
      setMessages(previous => [...previous, assistantMessage]);
      try { localStorage.removeItem(pendingMessageKey); } catch {}
      if (isVideoCreationRequest && studioId === "film" && projectForRequest) {
        const videoPlanOperation = (executionPlan?.operations || []).find(operation =>
          operation.studioId === "film" && [
            operation.parameters?.scenePlan, operation.parameters?.scenes,
            operation.parameters?.shotList, operation.parameters?.sceneDirections,
            operation.parameters?.storyboard
          ].some(value => Array.isArray(value) && value.length)
        );
        let videoPlanParameters = videoPlanOperation?.parameters || {};
        // The creator's explicit runtime is authoritative. Planner metadata may
        // contain a stale/default 30-second value and must never silently shorten
        // a requested film.
        const requestedDurationFromBrief = parseRequestedFilmDuration(creatorMessage);
        const videoTargetDuration = Number(
          requestedDurationFromBrief || output.targetDuration ||
          videoPlanParameters.targetDuration || videoPlanParameters.durationSeconds || 30
        );
        let videoScenePlan = extractFilmDirectorScenePlan(output);
        let directorValidation = validateFilmDirectorScenePlan(videoScenePlan, videoTargetDuration);

        // A complete film always receives a story-specific, shot-level director
        // plan. This shared path applies to every brief, genre and runtime; it
        // never fills a failed AI plan with the editor's generic sample beats.
        if (!directorValidation.valid) {
          const directorPrompt = [
            "INTERNAL FILM DIRECTOR PASS — planning only. Do not generate media, call a video provider or spend credits.",
            "Create a complete, original, story-specific director plan for the creator's exact film brief.",
            "Return the plan in the required NYX JSON response schema, with executionPlan.mode=create, executionPlan.leadStudio=film, and one film operation named create_timeline whose parameters contain targetDuration and scenePlan.",
            "The scenePlan must be an array of distinct story scenes. Every scene requires id, title, storyPurpose, description, location, timeOfDay, durationSeconds, shotType, cameraMovement, cameraLens, framing, lighting, continuityNotes, transitionIn, transitionOut, props, soundCues and characters.",
            "Each character entry requires a stable id, name, visualDescription, wardrobe, action and emotion. Reuse the exact same identity and wardrobe canon across all scenes unless the story explicitly changes it.",
            "Every scene longer than 30 seconds MUST contain a shots array. Every shot requires id, title, durationSeconds, description, action, shotType, cameraMovement, cameraLens, framing and lighting. Every generated shot must be 3–30 seconds. Scene shot durations must add up to that scene's duration.",
            "All scene durations must add up to exactly " + videoTargetDuration + " seconds. Do not make scenes equal-length merely for convenience. Direct the complete beginning, middle, ending and resolution/twist from this brief.",
            "Do not use DEFAULT_BEATS, generic templates, unrelated prior projects, placeholder descriptions or a single still image. If the story has no characters, explicitly use an empty characters array.",
            "CREATOR'S ORIGINAL BRIEF:\n" + creatorMessage
          ].join("\n");
          const directorContext = "Internal Film Director planning pass for all Film video creation requests. Return a complete scenePlan in executionPlan.operations[].parameters.scenePlan using the required NYX response schema. Planning only; no media generation, paid provider calls or credit use.";
          let directorPass = await runStudioRequest({
            studioId: "film", universalMode: false, message: directorPrompt,
            history: [], projectId: projectForRequest || null, workspaceContext: directorContext
          });
          videoScenePlan = extractFilmDirectorScenePlan(directorPass);
          directorValidation = validateFilmDirectorScenePlan(videoScenePlan, videoTargetDuration);

          // One structured repair attempt handles incomplete or envelope-mismatched
          // model output before returning a blocker to the creator.
          if (!directorValidation.valid) {
            const repairPass = await runStudioRequest({
              studioId: "film", universalMode: false,
              message: [
                "REPAIR THE FILM DIRECTOR PLAN. The previous plan was incomplete or not machine-readable.",
                "Return a valid NYX structured response with executionPlan.mode=create and a Film create_timeline operation.",
                "Put the complete story-specific scene array in operation.parameters.scenePlan. Use the same original creator brief and exact target runtime.",
                "Every scene must have story purpose, visual action, camera/lens/framing, lighting, continuity, stable character canon and positive duration. Every generated shot must be 3–30 seconds; use nested shots arrays when a scene needs multiple shots.",
                "Scene and shot durations must total exactly " + videoTargetDuration + " seconds. Do not substitute a generic template or start paid generation.",
                "Original creator brief:\n" + creatorMessage,
                "Validation issues to repair:\n" + directorValidation.errors.join("\n")
              ].join("\n"),
              history: [], projectId: projectForRequest || null,
              workspaceContext: directorContext + " This is the final structured repair attempt; the output must include Film operation parameters.scenePlan."
            });
            const repairedPlan = extractFilmDirectorScenePlan(repairPass);
            const repairedValidation = validateFilmDirectorScenePlan(repairedPlan, videoTargetDuration);
            if (repairedValidation.valid) {
              directorPass = repairPass;
              videoScenePlan = repairedPlan;
              directorValidation = repairedValidation;
            }
          }
          if (!directorValidation.valid) {
            throw new Error("NYX's Film Director could not produce a valid story-specific shot plan after two planning attempts. No provider credits were spent. " + directorValidation.errors.slice(0, 4).join(" "));
          }
          const directorOperation = (directorPass.executionPlan?.operations || []).find(operation =>
            operation.studioId === "film" && operation.parameters && typeof operation.parameters === "object"
          );
          videoPlanParameters = { ...videoPlanParameters, ...(directorOperation?.parameters || {}), scenePlan: videoScenePlan };
        }
        setFilmVideoRequest({
          id: "film-video-" + Date.now().toString(36),
          productionRunId: baseExecution.id,
          prompt: output.videoPrompt || creatorMessage,
          scenePlan: videoScenePlan,
          characterBible: output.characterBible || videoPlanParameters.characterBible || [],
          locationBible: output.locationBible || videoPlanParameters.locationBible || [],
          propBible: output.propBible || videoPlanParameters.propBible || [],
          aspectRatio: output.aspectRatio || videoPlanParameters.aspectRatio || undefined,
          targetDuration: Number.isFinite(videoTargetDuration) && videoTargetDuration > 0 ? videoTargetDuration : undefined,
          mode: "ai-generation"
        });
      }
      // Start Film production after research even when no direct file has imported yet. The editor can run independent audio/narration stages and keep the same command waiting for footage.
      // A create request must enter the real Film editor pipeline when its
      // work order includes any executable production stage, not only the
      // three final timeline verbs. Otherwise plans containing script,
      // storyboard, narration/audio or research dependencies never reach the
      // Auto Director and the chat returns a studio roster instead of work.
      const filmOperations = (executionPlan?.operations || [])
        .filter(operation => operation.studioId === "film" &&
          ["edit_timeline", "create_timeline", "render_video", "prepare_audio",
           "create_storyboard", "develop_script", "create_document", "search_audio"].includes(operation.operation));
      const asksForLocalEdit = (executionPlan?.mode === "create" && filmOperations.length > 0) ||
        (["edit", "handoff"].includes(executionPlan?.mode) && filmOperations.length > 0);
      if (asksForLocalEdit && !isTextOnlyProductionRequest) {
        // Only concrete editor-capable Film operations enter the timeline.
        // A research/import task or an empty plan must never masquerade as an edit.
        const filmPlanParameters = filmOperations
          .reduce((combined, operation) => ({ ...combined, ...(operation.parameters || {}) }), {});
        const allowedFilmParameterKeys = [
          "title", "subtitle", "captions", "narrationScript", "audioRequests", "audioSearchBrief", "memeOverlayRequested", "memeSearchBrief", "aspectRatio", "colour", "resolution", "outputFormat", "createVisuals", "requiresCharacterAnimation", "visualSpec", "studioShowcase", "studioShowcaseSegments", "scenePlan", "sceneDirections", "storyboard", "characterBible", "characters", "characterDirections", "shotList", "directorNotes",
          "frameRate", "videoBitrate", "targetDuration", "clipDuration", "trimStartSeconds",
          "trimEndSeconds", "splitAtSeconds", "reorderClips", "playbackRate", "musicPlaybackRate",
          "zoom", "panX", "panY", "rotation", "blur", "fitMode", "mirrorX", "mirrorY",
          "clipEffect", "vignette", "freezeFrame", "freezeFrameAt", "chromaKeyColor",
          "autoReframe", "stabilize", "motionTrack", "backgroundRemoval", "opticalFlow",
          "motionKeyframes", "overlayRequested", "overlayText", "overlayStartSeconds", "overlayDurationSeconds", "overlayOpacity",
          "overlayScale", "overlayBlur", "overlayPosition", "overlayMotion", "overlayEffect",
          "overlayBlendMode", "overlayChromaKey", "requestedTransition", "musicVolume",
          "dialogueVolume", "sfxVolume", "audioFadeIn", "audioFadeOut", "muteDialogue",
          "muteMusic", "muteSfx", "beatSync", "brightness", "contrast", "saturation"
        ];
        const safeFilmPlanParameters = Object.fromEntries(
          Object.entries(filmPlanParameters).filter(([key]) => allowedFilmParameterKeys.includes(key))
        );
        const scriptDeliverable = completeScriptDeliverable ||
          (output.deliverables || []).find(item =>
            typeof item?.content === "string" && item.content.trim() &&
            /script|narration|voiceover|voice-over/i.test(String(item.type || "") + " " + String(item.title || ""))
          );
        if (filmPlanParameters.memeOverlayRequested === true && projectForRequest) {
          try {
            const memeBrief = String(filmPlanParameters.memeSearchBrief || creatorMessage).slice(0, 500);
            const memeReferences = await searchFilmVisualReferences(memeBrief);
            const reusableMemeImages = memeReferences
              .filter(source => canImportFilmImageReference(source) && source.reuseStatus === "reuse-cleared")
              .slice(0, 2);
            for (const source of reusableMemeImages) {
              await importFilmImageReference({
                projectId: projectForRequest,
                source: { ...source, memeOverlay: true }
              });
            }
            if (reusableMemeImages.length) {
              const refreshed = await listProjectAssets({ projectId: projectForRequest });
              setProjectAssets(refreshed);
            }
          } catch (memeResearchError) {
            console.warn("NYX could not import a reusable meme visual:", memeResearchError);
          }
        }
        const suppliedFilmNarrationScript = String(filmPlanParameters.narrationScript || "").trim();
        const plannedNarrationScript = isUsableNarrationScript(suppliedFilmNarrationScript)
          ? suppliedFilmNarrationScript
          : String(completeScriptText || (isUsableNarrationScript(scriptDeliverable?.content) ? scriptDeliverable.content : ""));
        // A creator's short confirmation (for example, "Yes") must continue the
        // original production brief. An explicit timeline/render operation is
        // a new assembly request, even when CORE labels the follow-up as handoff.
        const requestsFreshFilmTimeline = filmOperations.some(operation =>
          ["create_timeline", "render_video"].includes(operation.operation)
        );
        const filmProductionPrompt = requestsFreshFilmTimeline
          ? buildOriginalVideoPrompt(projectHistoryMessages, creatorMessage)
          : creatorMessage;
        const plannedFilmDuration = Number(
          filmPlanParameters.targetDuration ?? filmPlanParameters.durationSeconds ?? filmPlanParameters.timelineDuration ?? filmPlanParameters.duration
        );
        const requestedFilmDuration = Number.isFinite(requestedBriefDuration) && requestedBriefDuration > 0
          ? requestedBriefDuration
          : plannedFilmDuration;
        const studioShowcaseScenePlan = Array.isArray(filmPlanParameters.studioShowcaseSegments)
          ? filmPlanParameters.studioShowcaseSegments.slice(0, 12).map((segment, index) => ({
              id: "studio-showcase-" + String(segment.studioId || index + 1),
              title: String(segment.studioName || "NYX Studio").slice(0, 100),
              description: String(segment.deliverable || "The studio completes its assigned production work.").slice(0, 500),
              visualPrompt: "Show the actual saved work from " + String(segment.studioName || "this NYX studio") + ". " + String(segment.deliverable || "").slice(0, 350),
              shotType: ["wide", "medium", "close-up", "overhead"][index % 4],
              cameraMovement: ["slow push-in", "lateral tracking", "restrained orbit", "slow pull-back"][index % 4],
              sceneType: "cinematic",
              lighting: ["soft key light", "cool studio light", "warm practical light", "dramatic rim light"][index % 4],
              action: "Reveal and demonstrate the studio's saved production output; keep the sequence focused on its actual contribution.",
              emotion: ["curiosity", "focus", "creative momentum", "confidence"][index % 4]
            }))
          : [];
        const normalizedFilmParameters = {
          ...safeFilmPlanParameters,
          ...(!safeFilmPlanParameters.scenePlan && studioShowcaseScenePlan.length
            ? { scenePlan: studioShowcaseScenePlan }
            : {}),
          ...(Number.isFinite(requestedFilmDuration) && requestedFilmDuration > 0
            ? { targetDuration: Math.min(86400, Math.max(0.25, requestedFilmDuration)) }
            : {})
        };
        const nextFilmEditCommand = {
          productionManifest: baseExecution.productionManifest,
          createdAt: Date.now(),
          id: "film-edit-" + Date.now().toString(36),
          productionRunId: baseExecution.id,
          studioExecutionLedgerId: filmOperations.find(operation => operation.studioId === "film")?.ledgerExecutionId || null,
          controllerStudio: executionPlan?.leadStudio || studioId,
          controllerAssignments: [executionPlan?.leadStudio || studioId, ...(executionPlan?.supportingStudios || [])],
          controllerResponse: String(output?.response || "").slice(0, 3000),
          prompt: filmProductionPrompt,
          executionPlan,
          sourceSearchCompleted: executionPlan?.researchRequired === true,
          // An explicit create_timeline/render_video operation always replaces
          // the edit sequence, but never deletes source files from Project Files.
          preserveTimeline: executionPlan?.mode !== "create" && executionPlan?.preserveExistingAssets !== false && !requestsFreshFilmTimeline,
          autoDirector: executionPlan?.mode === "create" || requestsFreshFilmTimeline,
          ...normalizedFilmParameters,
          ...(plannedNarrationScript ? { narrationScript: plannedNarrationScript.slice(0, 12000) } : {})
        };
        if (studioExecutionQueueRef.current) {
          studioExecutionQueueRef.current.filmCommand = nextFilmEditCommand;
          const activeQueue = studioExecutionQueueRef.current;
          // The run snapshot is stored on one ledger row. Updating that row is
          // sufficient to persist the attached Film command; do not block the
          // queue on a network write for every planned studio operation.
          const snapshotOperation = (activeQueue.ledgerOperations || []).find(operation =>
            operation.ledgerExecutionId === activeQueue.snapshotLedgerExecutionId
          );
          if (snapshotOperation) {
            await persistStudioLedger(activeQueue, snapshotOperation, {
              details: snapshotOperation.ledgerState?.details || {}
            });
          }
        } else {
          setFilmEditCommand(nextFilmEditCommand);
        }
      }
      console.info("NYX_GAME_DISPATCH_TRACE", { stage: "dispatch-condition", queuePresent: Boolean(studioExecutionQueueRef.current), activeOperation: Boolean(activeStudioOperationRef.current), directMediaSearch: Boolean(directMediaSearch) });
      if (studioExecutionQueueRef.current && !activeStudioOperationRef.current && !directMediaSearch) {
        dispatchNextStudioOperation();
      }
      setConversations(items => items.map(item => item.id === threadId ? { ...item, title: activeTitle, updated_at: new Date().toISOString() } : item));

      if (onResult) onResult(output);
    } catch (err) {
      setMessages(previous => previous.map(item => item.role === "user" && item.metadata?.attachments?.some(file => file.status === "Uploading")
        ? { ...item, metadata: { ...item.metadata, attachments: item.metadata.attachments.map(file => file.status === "Uploading" ? { ...file, status: "Upload failed" } : file) } }
        : item));
      const rawError = String(err?.message || "");
      const conciseError = /429|rate.?limit|tokens per minute|TPM/i.test(rawError)
        ? "NYX couldn't finish because its AI service hit a temporary usage limit. Your project is saved; try again shortly."
        : rawError || "NYX could not complete that request.";
      if (persistedUserMessage) {
        // The creator's message is already durable. A later planner/provider
        // failure must not relabel it as "Not saved" or invite a duplicate retry.
        setMessages(previous => previous.map(item =>
          item.id === optimisticMessageId || item.id === persistedUserMessage.id
            ? { ...persistedUserMessage, metadata: { ...(persistedUserMessage.metadata || {}), deliveryStatus: "saved" } }
            : item
        ));
        // Keep the local recovery copy so NYX can restore this saved message
        // and conversation after a mobile browser interruption.
      } else {
        const failedMessage = {
          ...optimisticMessage,
          created_at: Date.now(),
          pendingConversationId,
          pendingProjectId,
          pendingConversationTitle,
          metadata: {
            ...(optimisticMessage.metadata || {}),
            deliveryStatus: "failed",
            deliveryError: conciseError,
            attachments: optimisticMessage.metadata.attachments
          }
        };
        setMessages(previous => previous.map(item =>
          item.id === optimisticMessageId ? failedMessage : item
        ));
        try { localStorage.setItem(pendingMessageKey, JSON.stringify(failedMessage)); } catch {}
      }
      setError(conciseError);
    } finally {
      setLoading(false);
    }
  }

  async function handleAssetUpload(event) {
    const files = Array.from(event.target.files || []);    event.target.value = "";
    if (files.length === 0 || assetBusy) return;
    if (!projectId) {
      setError("Create or select a NYX project first, then attach your photos, videos or audio here.");
      return;
    }

    if (files.length > 10) {
      setAssetError("Please upload up to 10 files at a time.");
      return;
    }

    setAssetBusy(true);
    setAssetError("");
    setAssetNotice("");
    const failures = [];
    let savedCount = 0;

    try {
      // Upload sequentially to avoid overwhelming mobile connections.
      for (const file of files) {
        try {
          const assetType = file.type.startsWith("image/") ? "image" :
            file.type.startsWith("audio/") ? "audio" :
            file.type.startsWith("video/") ? "video" : "document";
          await saveProjectAsset({
            projectId,
            studioId,
            file,
            assetType,
            metadata: {
              uploadedFrom: "studio-workspace",
              originalLastModified: file.lastModified || null
            }
          });
          savedCount += 1;
        } catch (err) {
          failures.push(`${file.name}: ${err.message || "upload failed"}`);
        }
      }

      const refreshed = await listProjectAssets({ projectId });
      setProjectAssets(refreshed);

      if (failures.length) {
        setAssetError(
          `${savedCount} of ${files.length} files uploaded. ${failures.join(" | ")}`
        );
      } else if (savedCount > 0) {
        setAssetNotice(`${savedCount} file${savedCount === 1 ? "" : "s"} uploaded to this project Files.`);
      }
    } catch (err) {
      setAssetError(err.message || "Could not refresh project assets.");
    } finally {
      setAssetBusy(false);
    }
  }

  async function handleDirectVideoImport(event) {
    event?.preventDefault?.();
    if (!projectId || assetBusy || !directVideoUrl.trim()) return;
    setAssetBusy(true); setAssetError(""); setAssetNotice("");
    try {
      await importDirectVideoUrl({ projectId, studioId: "film", url: directVideoUrl, sourceUrl: directVideoSourceUrl });
      const refreshed = await listProjectAssets({ projectId });
      setProjectAssets(refreshed); setDirectVideoUrl(""); setDirectVideoSourceUrl("");
      setAssetNotice("Video imported to Project Files. It is now available in the Film timeline media library.");
    } catch (err) { setAssetError(err.message || "NYX could not import this video URL."); }
    finally { setAssetBusy(false); }
  }

  async function handleResearchSourceImport(source) {
    if (!projectId || assetBusy || !source?.downloadUrl) return;
    setAssetBusy(true); setAssetError(""); setAssetNotice("");
    try {
      const mediaType = source.isMeme === true || source.resourceType === "image" || source.mediaType === "image" ? "image" : "video";
      if (mediaType === "image") {
        await importResearchMedia({ projectId, studioId, mediaType: "image", source });
      } else {
        await importDirectVideoUrl({
          projectId, studioId, url: source.downloadUrl, sourceUrl: source.url || "",
          sourceTitle: source.title || "", description: source.description || "",
          creator: source.creator || "", license: source.license || "",
          licenseUrl: source.licenseUrl || "", attribution: source.attribution || "",
          locationEvidence: source.locationEvidence || "", contentEvidence: source.contentEvidence || ""
        });
      }
      const refreshed = await listProjectAssets({ projectId });
      setProjectAssets(refreshed);
      setAssetNotice(mediaType === "image"
        ? "Image or meme imported to Project Files with its original source details."
        : "Video imported to Project Files and browser playback verified.");
    } catch (err) {
      setAssetError(err.message || "This source did not expose a verifiable media file.");
    } finally {
      setAssetBusy(false);
    }
  }
  async function handleAssetDelete(asset) {
    if (!asset || assetBusy) return;
    setAssetBusy(true);
    setAssetError("");
    try {
      await deleteProjectAsset(asset);
      setProjectAssets(items => items.filter(item => item.id !== asset.id));
    } catch (err) {
      setAssetError(err.message || "Could not delete this asset.");
    } finally {
      setAssetBusy(false);
    }
  }

  function useQuickIdea(idea) {
    setMessage(idea);
  }

  const quickIdeas = QUICK_IDEAS[studioId] || [
    "Help me develop a creative idea",
    "Let's plan a new project",
    "Help me bring my concept to life"
  ];

  return (
    <main className={`nyx-studio-workspace ${historyOpen ? "nyx-studio-menu-open" : ""} ${chatOnly ? "nyx-chat-only" : ""}`}>
      <style>{`
        .nyx-studio-workspace {
          min-height: 100vh;
          height: 100vh;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          background: #08080d;
          color: #f5f0ff;
          font-family: inherit;
        }

        .nyx-studio-workspace * {
          box-sizing: border-box;
        }
        /* Chat-only entry points keep every specialist engine mounted for
           execution, while the creator sees one conversational control. */
        .nyx-studio-workspace.nyx-chat-only .nyx-research-shortcut { display: none !important; }
        .nyx-studio-workspace.nyx-chat-only .nyx-chat-content > :not(.nyx-chat-scroll):not(.nyx-chat-composer):not(.nyx-chat-error):not(.nyx-thread-meta) { display: none !important; }
        .nyx-studio-workspace.nyx-chat-only .nyx-chat-content { min-height: 0; flex: 1 1 auto; }
        .nyx-studio-workspace.nyx-chat-only .nyx-chat-scroll { flex: 1 1 auto; min-height: 0; }
        .nyx-studio-workspace.nyx-chat-only .nyx-chat-composer { flex: 0 0 auto; }

        /* The studio menu is a real full-screen page, not a drawer over the chat. */
        .nyx-studio-workspace.nyx-studio-menu-open {
          position: fixed !important;
          inset: 0 !important;
          width: 100vw !important;
          height: 100dvh !important;
          min-height: 100dvh !important;
          padding: 0 !important;
          z-index: 99999 !important;
        }
        .nyx-studio-workspace.nyx-studio-menu-open > .nyx-chat-header,
        .nyx-studio-workspace.nyx-studio-menu-open > .nyx-chat-content {
          display: none !important;
        }
        .nyx-studio-workspace.nyx-studio-menu-open .nyx-history-backdrop {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
        }
        .nyx-studio-workspace.nyx-studio-menu-open .nyx-history-drawer {
          width: 100%;
          height: 100%;
          min-height: 100%;
          overflow-y: auto;
          overscroll-behavior: contain;
        }

        .nyx-chat-header {
          flex-shrink: 0;
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 13px 16px;
          background: #100d18;
          border-bottom: 1px solid #30213e;
        }

        .nyx-history-toggle { flex:0 0 auto !important; display:inline-flex !important; align-items:center !important; justify-content:center !important; width:auto !important; min-width:76px !important; height:40px !important; padding:0 12px !important; border:1px solid #9b70c8 !important; border-radius:11px !important; background:#39234f !important; color:#fff !important; font-size:13px !important; font-weight:700 !important; cursor:pointer !important; visibility:visible !important; opacity:1 !important; position:relative !important; z-index:2 !important; }
        .nyx-history-backdrop { position:absolute; inset:0; z-index:2; display:flex; width:100%; height:100%; background:#0b0712; }
        .nyx-history-drawer { width:100%; height:100%; min-height:0; display:flex; flex-direction:column; gap:12px; padding: max(16px, env(safe-area-inset-top)) 14px calc(18px + env(safe-area-inset-bottom)); background:#0b0712; overflow:hidden; }
        .nyx-history-top { display:flex; flex:0 0 auto; align-items:center; justify-content:space-between; gap:12px; color:#fff; font-size:15px; }
        .nyx-menu-back { border:1px solid #49315e; border-radius:10px; background:#1b1427; color:#eadcff; padding:8px 11px; font-size:12px; }
        .nyx-menu-spacer { width:70px; }
        .nyx-history-new { width:100%; padding:12px; border:1px solid #8053b5; border-radius:12px; background:linear-gradient(135deg,#8b5cf6,#6d28d9); color:white; font-weight:700; text-align:left; }
        .nyx-history-task { width:100%; padding:10px 12px; border:1px solid #49315e; border-radius:12px; background:#1b1427; color:#eadcff; text-align:left; }
        .nyx-history-search { width:100%; padding:11px 12px; border:1px solid #49315e; border-radius:11px; background:#17121f; color:white; font:inherit; font-size:12px; outline:none; }
        .nyx-history-label { color:#a99bb7; font-size:10px; letter-spacing:1px; font-weight:800; }
        .nyx-history-items { flex:1; min-height:0; overflow-y:auto; display:flex; flex-direction:column; gap:5px; }
        .nyx-history-item { width:100%; padding:11px 12px; border:1px solid transparent; border-radius:10px; background:transparent; color:#d9cbe7; text-align:left; font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .nyx-history-item.active { background:#2a1d39; border-color:#65458a; color:white; }
        .nyx-history-options { border-top:1px solid #30213e; padding-top:10px; color:#d8b4fe; font-size:12px; }
        .nyx-history-options textarea { width:100%; min-height:76px; margin-top:8px; padding:9px; border:1px solid #49315e; border-radius:9px; background:#17121f; color:white; font:inherit; font-size:11px; }
        .nyx-history-options button { margin:7px 7px 0 0; padding:8px 10px; border:1px solid #68429a; border-radius:9px; background:#34204b; color:white; }
        .nyx-chat-back {
          background: #21172d;
          color: #e9d5ff;
          border: 1px solid #49315e;
          border-radius: 10px;
          padding: 9px 12px;
          cursor: pointer;
        }

        .nyx-chat-heading {
          min-width: 0;
          flex: 1;
        }

        .nyx-chat-heading small {
          display: block;
          color: #c084fc;
          font-size: 9px;
          letter-spacing: 1.5px;
          font-weight: 800;
        }

        .nyx-chat-heading h1 {
          font-size: 17px;
          margin: 3px 0;
          color: white;
        }

        .nyx-chat-heading p {
          margin: 0;
          color: #a99bb7;
          font-size: 11px;
        }

        .nyx-film-workflow-shortcut { display:flex; flex-shrink:0; align-items:center; justify-content:space-between; gap:10px; padding:9px 13px; border-bottom:1px solid #30213e; background:#100d18; color:#c9b8d8; font-size:11px; line-height:1.4; }
        .nyx-film-workflow-shortcut button { flex:0 0 auto; border:1px solid #8053b5; border-radius:9px; background:#34204b; color:#fff; padding:8px 10px; font-size:11px; font-weight:700; }
        .nyx-chat-content {
          flex: 1;
          min-height: 0;
          display: flex;
          flex-direction: column;
          overflow: hidden;
        }

        .nyx-thread-bar {
          flex-shrink: 0;
          padding: 10px 13px;
          background: #100d18;
          border-bottom: 1px solid #30213e;
        }
        .nyx-thread-actions {
          display: flex;
          gap: 8px;
          margin-bottom: 9px;
        }
        .nyx-thread-actions button, .nyx-thread-chip {
          border: 1px solid #49315e;
          border-radius: 13px;
          background: #1b1427;
          color: #eadcff;
          padding: 9px 12px;
          font-size: 11px;
          font-weight: 700;
          cursor: pointer;
        }
        .nyx-thread-actions button.primary {
          background: linear-gradient(135deg, #8b5cf6, #6d28d9);
          border-color: #a78bfa;
          color: white;
        }
        .nyx-thread-search {
          width: 100%;
          margin: 0 0 8px;
          padding: 8px 11px;
          border: 1px solid #382849;
          border-radius: 11px;
          background: #17121f;
          color: #f5f0ff;
          font: inherit;
          font-size: 11px;
          outline: none;
        }
        .nyx-thread-search::placeholder { color: #91869e; }
        .nyx-thread-list {
          display: flex;
          flex-direction: column;
          gap: 5px;
          max-height: 190px;
          overflow-y: auto;
          padding: 2px 0 5px;
        }
        .nyx-thread-chip {
          display: block;
          width: 100%;
          max-width: none;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          text-align: left;
          font-weight: 500;
          border-radius: 10px;
          padding: 11px 13px;
          background: transparent;
          border-color: transparent;
        }
        .nyx-thread-chip.active {
          background: #241a30;
          border-color: #65458a;
          color: white;
        }
        .nyx-thread-chip:active {
          background: #34204b;
        }
        .nyx-thread-meta {
          color: #aa9bb9;
          font-size: 9px;
          margin-left: 5px;
        }
        .nyx-thread-context {
          margin-top: 7px;
          color: #d8b4fe;
          font-size: 11px;
        }
        .nyx-thread-context textarea {
          width: 100%;
          min-height: 65px;
          margin-top: 7px;
          padding: 9px;
          border: 1px solid #49315e;
          border-radius: 10px;
          background: #17121f;
          color: white;
          font: inherit;
          font-size: 12px;
        }
        .nyx-thread-context button {
          margin-top: 7px;
          border: 1px solid #68429a;
          border-radius: 9px;
          background: #34204b;
          color: white;
          padding: 7px 11px;
        }
        .nyx-message-edit {
          display: block;
          margin-top: 8px;
          border: 0;
          background: transparent;
          color: #c4a1f1;
          font-size: 10px;
          cursor: pointer;
          padding: 2px 0;
        }
        .nyx-chat-tools {
          flex-shrink: 0;
          padding: 10px 14px;
          background: #0d0b13;
          border-bottom: 1px solid #211a2b;
        }

        .nyx-chat-tools details {
          color: #cfc2dd;
        }

        .nyx-chat-tools summary {
          cursor: pointer;
          font-size: 12px;
          font-weight: 700;
          color: #d8b4fe;
          padding: 3px 0;
        }

        .nyx-chat-tool-content {
          padding-top: 12px;
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
        }

        .nyx-chat-tool-content h3 {
          color: #c084fc;
          font-size: 11px;
          margin: 0 0 7px;
        }

        .nyx-chat-tool-content p {
          color: #a99fb2;
          font-size: 11px;
          line-height: 1.5;
          margin: 4px 0;
        }

        .nyx-chat-tool-tags {
          display: flex;
          flex-wrap: wrap;
          gap: 5px;
        }

        .nyx-chat-tool-tags span {
          background: #21172d;
          border: 1px solid #39264b;
          border-radius: 20px;
          color: #d8c2ee;
          font-size: 10px;
          padding: 5px 8px;
        }

        .nyx-chat-scroll {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          padding: 18px 14px 25px;
          display: flex;
          flex-direction: column;
          gap: 15px;
        }

        .nyx-chat-welcome {
          margin: auto auto 12px;
          width: 100%;
          max-width: 520px;
          text-align: center;
          padding: 20px 8px;
        }

        .nyx-chat-orb {
          width: 52px;
          height: 52px;
          margin: 0 auto 15px;
          display: grid;
          place-items: center;
          border-radius: 17px;
          background: linear-gradient(135deg, #54217a, #241332);
          border: 1px solid #70449a;
          color: #e9d5ff;
          font-size: 25px;
        }

        .nyx-chat-welcome h2 {
          color: white;
          font-size: 21px;
          margin: 0 0 9px;
        }

        .nyx-chat-welcome p {
          color: #a99fb2;
          font-size: 13px;
          line-height: 1.6;
          margin: 0 auto;
          max-width: 390px;
        }

        .nyx-quick-ideas {
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 8px;
          margin-top: 19px;
        }

        .nyx-quick-ideas button {
          background: #17121f;
          border: 1px solid #49315e;
          color: #d9c4ec;
          border-radius: 20px;
          padding: 9px 12px;
          font-size: 11px;
          cursor: pointer;
        }

        .nyx-chat-message {
          max-width: 88%;
          padding: 12px 14px;
          border-radius: 15px;
          font-size: 13px;
          line-height: 1.65;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        .nyx-chat-message.user {
          align-self: flex-end;
          background: #512779;
          color: white;
          border-bottom-right-radius: 4px;
        }

        .nyx-chat-message.assistant {
          align-self: flex-start;
          background: #17131f;
          border: 1px solid #342640;
          color: #eee6f7;
          border-bottom-left-radius: 4px;
        }

        .nyx-chat-message small {
          display: block;
          color: #a98bbf;
          font-size: 9px;
          margin-top: 9px;
        }

        .nyx-chat-deliverables { margin: 10px 0; display: grid; gap: 8px; }
        .nyx-chat-deliverable { border: 1px solid #49365f; border-radius: 9px; padding: 9px 11px; background: #171020; }
        .nyx-chat-deliverable summary { cursor: pointer; color: #d9c2ee; font-size: 12px; font-weight: 600; }
        .nyx-chat-deliverable p { color: #b9a9c8; font-size: 11px; margin: 7px 0; }
        .nyx-chat-deliverable pre { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 520px; overflow: auto; color: #eee6f7; font: inherit; font-size: 12px; line-height: 1.6; margin: 8px 0 0; }
        .nyx-chat-sources {
          margin-top: 12px;
          padding-top: 9px;
          border-top: 1px solid #392b45;
        }

        .nyx-chat-sources strong {
          display: block;
          font-size: 10px;
          color: #d8b4fe;
          margin-bottom: 6px;
        }

        .nyx-chat-sources a {
          display: block;
          color: #c4a1f1;
          font-size: 11px;
          margin: 5px 0;
          overflow-wrap: anywhere;
        }

        .nyx-chat-typing {
          align-self: flex-start;
          color: #c084fc;
          font-size: 12px;
          padding: 10px 13px;
          background: #17131f;
          border: 1px solid #342640;
          border-radius: 13px;
        }

        .nyx-chat-error {
          flex-shrink: 0;
          margin: 0 14px 8px;
          padding: 10px 12px;
          border: 1px solid #713b52;
          border-radius: 10px;
          background: #28131e;
          color: #ffb4c5;
          font-size: 12px;
        }

        .nyx-chat-composer {
          flex-shrink: 0;
          padding: 10px 12px calc(12px + env(safe-area-inset-bottom));
          background: #100d18;
          border-top: 1px solid #30213e;
        }

        .nyx-chat-composer form {
          display: flex;
          align-items: flex-end;
          gap: 8px;
          max-width: 900px;
          margin: 0 auto;
        }

        .nyx-chat-composer textarea {
          flex: 1;
          min-width: 0;
          resize: none;
          min-height: 45px;
          max-height: 120px;
          padding: 13px;
          border-radius: 14px;
          background: #1a1522;
          color: white;
          border: 1px solid #49315e;
          outline: none;
          font: inherit;
          font-size: 13px;
        }

        .nyx-chat-composer textarea:focus {
          border-color: #a855f7;
        }

        .nyx-chat-composer textarea::placeholder {
          color: #91869e;
        }

        .nyx-chat-action {
          width: 45px;
          height: 45px;
          flex-shrink: 0;
          display: grid;
          place-items: center;
          border-radius: 13px;
          border: 1px solid #563477;
          background: #241832;
          color: #e9d5ff;
          font-size: 18px;
          cursor: pointer;
        }

        .nyx-chat-action.send {
          background: #9333ea;
          border-color: #a855f7;
          color: white;
        }

        .nyx-chat-action:disabled {
          opacity: .4;
          cursor: not-allowed;
        }

        .nyx-chat-hint {
          max-width: 900px;
          margin: 7px auto 0;
          color: #81758d;
          font-size: 9px;
          text-align: center;
        }

        @media (min-width: 800px) {
          .nyx-chat-scroll {
            padding-left: 7%;
            padding-right: 7%;
          }

          .nyx-chat-message {
            max-width: 72%;
          }

          .nyx-chat-composer {
            padding-left: 7%;
            padding-right: 7%;
          }
        }

        /* ChatGPT-style transcript: assistant replies are flowing text, not cards. */
        .nyx-chat-scroll .nyx-chat-message.assistant {
          display: block;
          align-self: stretch;
          width: 100%;
          max-width: 760px;
          margin: 0 auto;
          padding: 5px 2px 18px;
          border: 0;
          border-radius: 0;
          background: transparent;
          box-shadow: none;
          color: #eee6f7;
          font-size: 14px;
          line-height: 1.8;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }
        .nyx-chat-scroll .nyx-chat-message.user {
          width: fit-content;
          max-width: 88%;
          padding: 12px 15px;
          border-radius: 17px 17px 4px 17px;          background: #512779;
          color: #fff;
          box-shadow: none;
        }
        .nyx-chat-scroll .nyx-chat-message.assistant small {
          color: #81758d;
          font-size: 9px;
        }
        .nyx-chat-scroll .nyx-chat-message.assistant .nyx-chat-sources {
          max-width: 100%;
          border-top: 1px solid #30213e;
        }
        .nyx-chat-scroll .nyx-chat-message.assistant .nyx-message-edit {
          opacity: .7;
          margin-top: 5px;
        }
        @media (max-width: 600px) {
          .nyx-chat-scroll .nyx-chat-message.assistant {
            max-width: 100%;
            padding-left: 1px;
            padding-right: 1px;
            font-size: 14px;
          }
          .nyx-chat-scroll .nyx-chat-message.user {
            max-width: 88%;
          }
        }

        .nyx-studio-menu-list { display:flex; flex:0 0 auto; flex-direction:column; align-items:stretch; gap:7px; margin:4px 0 8px; padding:0 0 12px; border-bottom:1px solid #30213e; overflow:visible; }
        .nyx-studio-menu-list button { display:flex; flex:0 0 auto; flex-direction:row; align-items:center; justify-content:flex-start; gap:12px; width:100%; min-width:0; min-height:48px; padding:10px 13px; text-align:left; border:1px solid #382a47; border-radius:11px; background:#15101d; color:#d9cbe5; cursor:pointer; }
        .nyx-studio-menu-list button.active { background:#2a1b38; border-color:#9a70c3; box-shadow:inset 3px 0 #b78ae8; color:#fff; }
        .nyx-menu-item-icon { display:grid; flex:0 0 28px; place-items:center; width:28px; height:28px; border-radius:8px; background:#281b35; color:#d8b4fe; font-size:17px; }
        .nyx-studio-menu-list strong { display:block; font-size:12px; line-height:1.25; white-space:normal; }
        .nyx-history-items a.nyx-history-item { display:block; text-decoration:none; }
        .nyx-film-menu-intro { margin:0 0 12px; color:#b8a9c5; font-size:12px; line-height:1.55; }
        .nyx-film-production-menu { flex:1; min-height:0; overflow-y:auto; padding-bottom:18px; overscroll-behavior:contain; }
        .nyx-film-production-menu .nyx-film-production-map-content { grid-template-columns:1fr; padding:0; }
        .nyx-film-menu-checklist { margin-top:14px; padding:12px; border:1px solid #30263d; border-radius:11px; background:#17121f; }
        .nyx-film-menu-checklist p { margin:7px 0; color:#bcaec9; font-size:11px; line-height:1.45; }
        .nyx-film-menu-checklist .nyx-film-production-note { margin-top:12px; color:#a99bb7; }
        /* Mobile-safe film workspace and compact production overview. */
        .nyx-studio-workspace { height: calc(100vh - 76px); height: calc(100dvh - 76px); min-height: 0; padding-bottom: env(safe-area-inset-bottom, 0px); }
        .nyx-chat-header { display: grid; grid-template-columns: auto auto minmax(0, 1fr) auto; gap: 9px; padding: 11px 14px; }
        .nyx-research-shortcut { display:inline-flex; align-items:center; justify-content:center; gap:5px; min-width:42px; white-space:nowrap; color:#e9d5ff; border-color:#70449a; background:#241832; font-size:12px; }
        .nyx-research-shortcut span { font-size:11px; font-weight:700; }
        .nyx-chat-heading { min-width: 0; overflow: hidden; }
        .nyx-chat-heading h1 { font-size: clamp(14px, 4vw, 17px); line-height: 1.2; overflow-wrap: anywhere; }
        .nyx-chat-heading p { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .nyx-history-toggle { min-width: 68px !important; padding: 0 9px !important; }
        .nyx-chat-back { min-width: 40px; min-height: 40px; padding: 8px; }
        .nyx-film-production-map { flex-shrink: 0; margin: 9px 12px 0; border: 1px solid #392849; border-radius: 13px; background: #100d18; color: #e9ddf5; overflow: hidden; }
        .nyx-film-production-map summary { padding: 11px 13px; color: #d8b4fe; font-size: 11px; font-weight: 750; cursor: pointer; list-style-position: inside; }
        .nyx-film-production-map[open] summary { border-bottom: 1px solid #30213e; }
        .nyx-film-production-map-content { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; padding: 11px; }
        .nyx-film-stage { min-width: 0; width: 100%; padding: 10px; border: 1px solid #30263d; border-radius: 10px; background: #17121f; color: inherit; text-align: left; font: inherit; cursor: pointer; } .nyx-film-stage[aria-pressed="true"] { border-color: #9a70c3; background: #241832; box-shadow: inset 3px 0 #b78ae8; }
        .nyx-film-stage strong { display: block; margin-bottom: 5px; color: #e9d5ff; font-size: 10px; }
        .nyx-film-stage span { display: block; color: #a99bb7; font-size: 10px; line-height: 1.55; }
        .nyx-film-production-note { grid-column: 1 / -1; margin: 0; color: #a99bb7; font-size: 10px; line-height: 1.5; }
        @media (max-width: 390px) { .nyx-chat-header { gap: 7px; padding: 10px 11px; } .nyx-history-toggle { min-width: 64px !important; font-size: 12px !important; } .nyx-film-production-map-content { grid-template-columns: 1fr; } }
/* Film chat composer: keep the message field visible; tools live in the + menu. */
.nyx-chat-composer { position:relative; z-index:5; }
.nyx-chat-composer form { display:flex; flex-direction:row; align-items:center; gap:7px; width:100%; min-width:0; }
.nyx-chat-composer form > textarea { flex:1 1 auto; width:0; min-width:0; min-height:44px; max-height:110px; box-sizing:border-box; }
.nyx-chat-composer .nyx-attachment-picker { position:relative; flex:0 0 40px; width:40px; min-width:40px; }
.nyx-chat-composer .nyx-attachment-plus { width:40px; height:44px; border-radius:13px; }
.nyx-chat-composer .nyx-chat-action { width:40px; height:44px; flex:0 0 40px; }
.nyx-attachment-menu { position:absolute; z-index:30; bottom:calc(100% + 10px); left:0; width:min(260px, calc(100vw - 32px)); max-height:min(65vh,420px); overflow-y:auto; padding:7px; border:1px solid #59416f; border-radius:13px; background:#171020; box-shadow:0 12px 35px #0009; }
.nyx-attachment-menu button,.nyx-attachment-menu-action { display:flex; align-items:center; gap:10px; width:100%; min-height:40px; box-sizing:border-box; padding:10px 11px; border:0; border-radius:8px; background:transparent; color:#eadcff; text-align:left; font:inherit; font-size:12px; }
.nyx-attachment-menu button:active,.nyx-attachment-menu-action:active { background:#30203f; }
.nyx-attachment-menu-divider { height:1px; margin:6px 4px; background:#49365f; }
.nyx-attachment-staging { position:absolute; z-index:29; bottom:calc(100% + 9px); left:0; width:min(280px, calc(100vw - 32px)); max-height:38vh; overflow-y:auto; padding:8px; border:1px solid #49365f; border-radius:11px; background:#171020; box-shadow:0 10px 28px #0009; }
.nyx-film-import-panel { display:flex; flex-direction:column; gap:8px; margin:0 12px 8px; padding:11px; border:1px solid #49365f; border-radius:12px; background:#100d18; }
.nyx-film-import-heading { display:flex; align-items:center; justify-content:space-between; color:#eadcff; font-size:12px; }
.nyx-film-import-heading button { border:0; background:transparent; color:#cdb9df; font-size:22px; }
.nyx-film-import-panel input { width:100%; min-width:0; box-sizing:border-box; padding:10px; border:1px solid #49365f; border-radius:8px; background:#0b0712; color:white; font:inherit; font-size:11px; }
.nyx-film-import-panel>button { border:1px solid #76539a; border-radius:8px; background:#6d28d9; color:white; padding:10px; font-size:11px; }
.nyx-film-import-panel small { color:#a99bb7; font-size:9px; line-height:1.4; }
@media(max-width:380px){ .nyx-chat-composer { padding-left:8px; padding-right:8px; } .nyx-chat-composer form { gap:5px; } .nyx-chat-composer .nyx-attachment-picker { flex-basis:36px; width:36px; min-width:36px; } .nyx-chat-composer .nyx-attachment-plus,.nyx-chat-composer .nyx-chat-action { width:36px; flex-basis:36px; } }
      `}</style>

      <header className="nyx-chat-header">
        <button type="button" className="nyx-history-toggle" onClick={() => { setStudioMenuSection("history"); setHistoryOpen(true); }} aria-label="Open studio menu">☰ Menu</button>
        <button
          type="button"
          className="nyx-chat-back"
          onClick={onBack}
        >
          ←
        </button>

        <div className="nyx-chat-heading">
          <small>NYX CREATIVE STUDIO</small>
          <h1>{chatOnly ? "NYX" : studio.name}</h1>
          <p>{studio.category}</p>
        </div>
        <button
          type="button"
          className="nyx-chat-back nyx-research-shortcut"
          onClick={() => setResearchPanelOpen(true)}
          aria-label={`Research for ${studio.name}`}
          title={`Research for ${studio.name}`}
        >
          ⌕ <span>Research</span>
        </button>

      </header>

      {historyOpen && (
        <div className="nyx-history-backdrop">
          <aside className="nyx-history-drawer">
            <div className="nyx-history-top">
              <button type="button" className="nyx-menu-back" onClick={() => setHistoryOpen(false)} aria-label="Back to studio">← Studio</button>
              <strong>{studio.name}</strong>
              <span className="nyx-menu-spacer" />
            </div>
            <nav className="nyx-studio-menu-list" aria-label="Studio sections">
              <button type="button" className={studioMenuSection === "history" ? "active" : ""} onClick={() => setStudioMenuSection("history")} aria-pressed={studioMenuSection === "history"}>
                <span className="nyx-menu-item-icon">◷</span><strong>History</strong>
              </button>
              <button type="button" className={studioMenuSection === "projects" ? "active" : ""} onClick={() => setStudioMenuSection("projects")} aria-pressed={studioMenuSection === "projects"}>
                <span className="nyx-menu-item-icon">▣</span><strong>Projects</strong>
              </button>
              <button type="button" onClick={() => { setHistoryOpen(false); setResearchPanelOpen(true); }} aria-label="Open research inside this studio">
                <span className="nyx-menu-item-icon">⌕</span><strong>Research</strong>
              </button>
              {studioId === "film" && <button type="button" className={studioMenuSection === "production" ? "active" : ""} onClick={() => setStudioMenuSection("production")} aria-pressed={studioMenuSection === "production"}>
                <span className="nyx-menu-item-icon">🎬</span><strong>Film Workspace</strong>
              </button>}
            </nav>
            {studioMenuSection === "history" ? <>
              <button type="button" className="nyx-history-new" onClick={() => startNewThread("conversation")} disabled={threadLoading || loading}>＋ New chat</button>
              <button type="button" className="nyx-history-task" onClick={() => startNewThread("task")} disabled={threadLoading || loading}>✦ New task</button>
              <button type="button" className="nyx-history-task" onClick={() => { if (!window.confirm("Clear the History shown in this app? Supabase records will remain untouched.")) return; hideIdsInApp(APP_HIDDEN_HISTORY_KEY, conversations.map(item => item.id)); try { localStorage.setItem(APP_HIDE_LEGACY_KEY, "1"); } catch {} setConversations([]); setMessages([]); setActiveConversationId(null); setConversationTitle(""); }} disabled={!conversations.length}>Clear app History</button>
              <input className="nyx-history-search" value={conversationSearch} onChange={event => setConversationSearch(event.target.value)} placeholder="Search conversations..." aria-label="Search conversations" />
              <div className="nyx-history-label">PAST CONVERSATIONS · {conversations.length}</div>
              <div className="nyx-history-items">
                {threadLoading && <span className="nyx-thread-meta">Loading your work...</span>}
                {conversations.filter(item => (item.title || "").toLowerCase().includes(conversationSearch.toLowerCase())).map(item => (
                  <button type="button" key={item.id} className={`nyx-history-item ${item.id === activeConversationId ? "active" : ""}`} onClick={() => openThread(item)} title={item.title}>
                    {item.conversation_type === "task" ? "✦ " : "◌ "}{item.title || "Untitled conversation"}
                  </button>
                ))}
                {!threadLoading && conversations.length === 0 && <span className="nyx-thread-meta">Your conversations will appear here.</span>}
              </div>
              {activeConversationId && (
                <details className="nyx-history-options">
                  <summary>⋯ Conversation options</summary>
                  <button type="button" onClick={handleRenameThread}>Rename chat</button>
                  <textarea value={contextDraft} onChange={event => setContextDraft(event.target.value)} placeholder="Conversation context and project notes..." />
                  <button type="button" onClick={handleSaveContext} disabled={contextSaving}>{contextSaving ? "Saving..." : "Save context"}</button>
                </details>
              )}
            </> : studioMenuSection === "projects" ? <>
              <button type="button" className="nyx-history-new" onClick={handleCreateProject} disabled={projectsLoading || threadLoading || loading}>＋ New project</button>
              <div className="nyx-history-label">MAJOR PROJECTS · {projects.length}</div>
              {projectsLoading && <span className="nyx-thread-meta">Loading projects...</span>}
              {!projectsLoading && projects.length === 0 && <span className="nyx-thread-meta">No saved projects yet.</span>}
              {projects.map(item => (
                <button type="button" key={item.id} className={`nyx-history-item ${item.id === projectId ? "active" : ""}`} onClick={() => {
                  if (item.id === projectId) { setHistoryOpen(false); return; }
                  clearStudioExecutionTimeout();
                  console.info("NYX_GAME_DISPATCH_TRACE", { stage: "active-owner-cleared", stack: new Error().stack });
      activeStudioOperationRef.current = null;
                  studioExecutionQueueRef.current = null;
                  filmVideoQueueAssetsRef.current = {};
                  setStudioExecution(null);
                  setFilmEditCommand(null);
                  setFilmRenderedVideo(null);
                  setFilmVideoRequest(null);
                  setActiveConversationId(null);
                  setConversationType("conversation");
                  setConversationTitle("");
                  setContextDraft("");
                  setMessages([]);
                  setMessage("");
                  setProjectAssets([]);
                  setAssetError("");
                  setProjectId(item.id);
                  try { localStorage.setItem("nyx-active-project-id", item.id); } catch {}
                  setHistoryOpen(false);
                }}>
                  {item.id === projectId ? "✓ " : "▣ "}{item.title || "Untitled project"}
                </button>
              ))}
              {projectId && <>
                <div className="nyx-history-label">PROJECT WORK · {projectConversations.length}</div>
                {projectConversationsLoading && <span className="nyx-thread-meta">Loading work from all studios...</span>}
                {projectConversationsError && <span className="nyx-thread-meta" role="alert">{projectConversationsError}</span>}
                {!projectConversationsLoading && !projectConversationsError && projectConversations.length === 0 && <span className="nyx-thread-meta">No conversations have been saved to this project yet.</span>}
                {projectConversations.map(item => (
                  <button type="button" key={item.id} className={`nyx-history-item ${item.id === activeConversationId ? "active" : ""}`} onClick={() => openThread(item)}>
                    {item.conversation_type === "task" ? "✦ " : "◌ "}{item.title || "Untitled work"} <small style={{ opacity: 0.7, marginLeft: 5 }}>{item.studio_id || "Shared"}</small>
                  </button>
                ))}
                <div className="nyx-history-label" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <span>PROJECT FILES · {projectAssets.length}</span>
                  <button type="button" className="nyx-history-task" disabled={assetsLoading} onClick={async () => {
                    setAssetsLoading(true); setAssetError("");
                    try {
                      const refreshed = await listProjectAssets({ projectId });
                      setProjectAssets(refreshed);
                    } catch (err) {
                      setAssetError(err.message || "Could not refresh this project's files.");
                    } finally {
                      setAssetsLoading(false);
                    }
                  }}>{assetsLoading ? "Refreshing…" : "Refresh files"}</button>
                </div>
                {assetsLoading && <span className="nyx-thread-meta" role="status">Loading every studio's saved project files…</span>}
                {assetError && <span className="nyx-thread-meta" role="alert">{assetError}</span>}
                {projectAssets.map(asset => asset.signedUrl ? <div key={asset.id} className="nyx-project-file-item">
                  <a className="nyx-history-item" href={asset.signedUrl} target="_blank" rel="noreferrer">↗ {asset.file_name || "Open project file"}</a>
                  <small className="nyx-thread-meta" style={{ display: "block", padding: "0 10px 4px" }}>{String(asset.studio_id || "shared").toUpperCase()} · {asset.asset_type || "file"}</small>
                  {asset.asset_type === "audio" ? <audio controls preload="metadata" src={asset.signedUrl} aria-label={"Play " + (asset.file_name || "project audio")} style={{ width: "100%", maxWidth: 300, margin: "4px 0 9px" }} /> : null}
                </div> : <span key={asset.id} className="nyx-thread-meta">{asset.file_name} · secure link unavailable</span>)}
                {!assetsLoading && !assetError && !projectAssets.length && <span className="nyx-thread-meta">No saved files were found for this project yet. Use Refresh files to check again.</span>}
              </>}
            </> : studioMenuSection === "media" ? (
              <div className="nyx-film-menu-checklist">
                <div className="nyx-history-label">NYX CONVERSATIONAL PRODUCTION</div>
                <p>Describe the film, edit, soundtrack, visual effects or changes in the chat. NYX handles the production workflow; you do not need to operate a manual timeline.</p>
              </div>
            ) : (
              <div className="nyx-film-production-menu">
                <div className="nyx-history-label">FILM PRODUCTION WORKSPACE</div>
                <p className="nyx-film-menu-intro">A complete filmmaking pipeline for any genre or format. Choose a stage to open its working tools, then ask NYX to help you carry out the next task.</p>
                <div className="nyx-film-production-map-content">
                  {[
                    { id:"development", title:"01 · Development", icon:"✎", summary:"Concept, story and screenplay", detail:"Shape the film before production begins.", tasks:["Film concept, genre, format and tone","World-building and story bible","Character arcs and relationships","Screenplay, dialogue and revisions","Scene breakdowns and story structure"], prompt:"Open Film Development. Help me develop the concept, genre, story bible, characters and screenplay. Ask me one essential question at a time and keep confirmed decisions separate from suggestions." },
                    { id:"preproduction", title:"02 · Pre-production", icon:"◈", summary:"Cast, locations and planning", detail:"Prepare every element needed before filming.", tasks:["Cast and character reference sheets","Locations, sets, costumes and props","Crew roles and production schedule","Budget and resource plan","Storyboards and shot preparation"], prompt:"Open Film Pre-production. Help me prepare casting, locations, sets, costumes, props, crew, schedule, budget and storyboards. Track what is confirmed and what still needs approval." },
                    { id:"production", title:"03 · Production", icon:"🎥", summary:"Scenes, shots and filming", detail:"Plan and track the capture or generation of every shot.", tasks:["Scene-by-scene production breakdown","Shot list with stable shot IDs","Camera, lens, movement and framing","Lighting, blocking and performance direction","Reference images, prompts and render approvals"], prompt:"Open Film Production. Break the selected scene into numbered shots with camera, lens, framing, movement, lighting, blocking, duration, references and continuity notes. Track each shot's status and never claim a render happened unless it did." },
                    { id:"editing", title:"04 · Editing & VFX", icon:"▤", summary:"Assembly, effects and picture", detail:"Plan the edit and visual finishing of the film.", tasks:["Footage and take organisation","Scene assembly and sequence order","Trim points, transitions and pacing","Colour correction and grading","Visual effects, titles and credits"], prompt:"Open Film Editing & VFX. Use the built-in editor to organise footage, trim, split, reorder and build a main sequence; add multiple image/video overlay layers; set layer timing, stack order, position, scale, rotation, opacity, blend modes, blur, green/blue chroma key and simple motion presets; create titles and precisely timed captions; grade brightness, contrast and saturation; mix separate music, dialogue and SFX tracks with mute, solo, fades and master output; use undo/redo and save the editable project to NYX. Export MP4 when supported, otherwise WebM. Clearly identify advanced features still requiring a specialist engine, such as motion tracking, rotoscoping, node compositing and professional GPU effects." },
                    { id:"sound", title:"05 · Sound & Music", icon:"♫", summary:"Dialogue, score and final mix", detail:"Build the complete sound world and audio plan.", tasks:["Dialogue and voice performance","Narration, ADR and lip-sync checks","Foley, ambience and sound effects","Original score and music cues","Audio sync, levels and final mix"], prompt:"Open Film Sound & Music. Build the dialogue, voice, ADR, Foley, ambience, sound effects and score plan with cue IDs and timing. Include audio-sync and mix checks; do not claim audio was mixed unless a connected tool did it." },
                    { id:"audit", title:"06 · Audits & Delivery", icon:"✓", summary:"Quality control and release", detail:"Check the finished film before delivery.", tasks:["Story, logic and historical/world audit","Character, costume, prop and location continuity","Shot coverage, screen direction and pacing","Image defects, lip-sync, audio and subtitles","Rights, export settings and final QC"], prompt:"Open Film Audits & Delivery. Create a full quality-control audit covering story logic, continuity, shot coverage, image/video defects, lip-sync, audio, subtitles, rights and delivery specifications. Mark issues by severity and do not mark the film complete until verified." }
                  ].map(stage => (
                    <button type="button" key={stage.id} className="nyx-film-stage" onClick={() => setProductionStage(stage.id)} aria-pressed={productionStage === stage.id}>
                      <strong>{stage.icon} {stage.title}</strong><span>{stage.summary}</span>
                    </button>
                  ))}
                </div>
                {(() => {
                  const stages = {
                    development:{title:"Development",detail:"Shape the film before production begins.",tasks:["Film concept, genre, format and tone","World-building and story bible","Character arcs and relationships","Screenplay, dialogue and revisions","Scene breakdowns and story structure"],prompt:"Open Film Development. Help me develop the concept, genre, story bible, characters and screenplay. Ask me one essential question at a time and keep confirmed decisions separate from suggestions."},
                    preproduction:{title:"Pre-production",detail:"Prepare every element needed before filming.",tasks:["Cast and character reference sheets","Locations, sets, costumes and props","Crew roles and production schedule","Budget and resource plan","Storyboards and shot preparation"],prompt:"Open Film Pre-production. Help me prepare casting, locations, sets, costumes, props, crew, schedule, budget and storyboards. Track what is confirmed and what still needs approval."},
                    production:{title:"Production",detail:"Plan and track the capture or generation of every shot.",tasks:["Scene-by-scene production breakdown","Shot list with stable shot IDs","Camera, lens, movement and framing","Lighting, blocking and performance direction","Reference images, prompts and render approvals"],prompt:"Open Film Production. Break the selected scene into numbered shots with camera, lens, framing, movement, lighting, blocking, duration, references and continuity notes. Track each shot's status and never claim a render happened unless it did."},
                    editing:{title:"Editing & VFX",detail:"Plan the edit and visual finishing of the film.",tasks:["Footage and take organisation","Scene assembly and sequence order","Trim points, transitions and pacing","Colour correction and grading","Visual effects, titles and credits"],prompt:"Open Film Editing & VFX. Use the built-in editor to organise footage, trim, split, reorder and build a main sequence; add multiple image/video overlay layers; set layer timing, stack order, position, scale, rotation, opacity, blend modes, blur, green/blue chroma key and simple motion presets; create titles and precisely timed captions; grade brightness, contrast and saturation; mix separate music, dialogue and SFX tracks with mute, solo, fades and master output; use undo/redo and save the editable project to NYX. Export MP4 when supported, otherwise WebM. Clearly identify advanced features still requiring a specialist engine, such as motion tracking, rotoscoping, node compositing and professional GPU effects."},
                    sound:{title:"Sound & Music",detail:"Build the complete sound world and audio plan.",tasks:["Dialogue and voice performance","Narration, ADR and lip-sync checks","Foley, ambience and sound effects","Original score and music cues","Audio sync, levels and final mix"],prompt:"Open Film Sound & Music. Build the dialogue, voice, ADR, Foley, ambience, sound effects and score plan with cue IDs and timing. Include audio-sync and mix checks; do not claim audio was mixed unless a connected tool did it."},
                    audit:{title:"Audits & Delivery",detail:"Check the finished film before delivery.",tasks:["Story, logic and historical/world audit","Character, costume, prop and location continuity","Shot coverage, screen direction and pacing","Image defects, lip-sync, audio and subtitles","Rights, export settings and final QC"],prompt:"Open Film Audits & Delivery. Create a full quality-control audit covering story logic, continuity, shot coverage, image/video defects, lip-sync, audio, subtitles, rights and delivery specifications. Mark issues by severity and do not mark the film complete until verified."}
                  };
                  const selected = stages[productionStage] || stages.development;
                  return <div className="nyx-film-menu-checklist" ref={productionChecklistRef}>
                    <div className="nyx-history-label">{selected.title.toUpperCase()} · WORKSPACE</div>
                    <p>{selected.detail}</p>
                    {selected.tasks.map((task,index) => <p key={index}>• {task}</p>)}
                  </div>;
                })()}
                <p className="nyx-film-production-note">Workflow statuses: PROPOSED · NEEDS CREATOR APPROVAL · READY · CONNECTED · IN PROGRESS · COMPLETED · BLOCKED. The built-in browser editor supports a primary video sequence, additional image/video compositing layers, layer transforms, opacity, blend modes, blur, green/blue chroma key, simple motion presets, split/trim/reorder, transitions, titles, timed captions, colour controls, separate audio tracks, master mix, undo/redo, editable project snapshots and browser export. Export uses MP4 only when supported by the browser, otherwise WebM. Advanced motion tracking, rotoscoping, node compositing, professional GPU effects and specialist codec pipelines still require additional engines. Plans and prompts are not rendered footage.</p>
              </div>
            )}
          </aside>
        </div>
      )}


      <div className="nyx-chat-content">
        {studioId === "film" && projectId && (
          <details
            className="nyx-film-production-workspace"
            style={{
              flex: "0 0 auto",
              maxHeight: "48%",
              overflowY: "auto",
              margin: "8px 12px 0",
              border: "1px solid #392849",
              borderRadius: 13,
              background: "#100d18",
              color: "#f5f0ff"
            }}
          >
            <summary style={{ cursor: "pointer", padding: "12px 14px", color: "#d8b4fe", fontSize: 12, fontWeight: 750 }}>
              Production workspace
              <span style={{ display: "block", marginTop: 4, color: "#a99bb7", fontSize: 10, fontWeight: 400 }}>
                Footage · storyboard · editing · sound · subtitles · export
              </span>
            </summary>
            <div style={{ padding: "0 10px 12px" }}>
              <details className="nyx-film-manager-panel" open={showFilmContinuity} onToggle={event => setShowFilmContinuity(event.currentTarget.open)}>
                <summary style={{ cursor: "pointer", padding: "10px 12px", color: "#d8b4fe", fontSize: 11, fontWeight: 700 }}>
                  Continuity Bible
                  <span style={{ display: "block", marginTop: 3, color: "#a99bb7", fontSize: 10, fontWeight: 400 }}>Characters · canon · props · performance · approvals</span>
                </summary>
                <FilmContinuityManager
                  projectId={studioExecution?.projectId || projectId}
                  projectAssets={projectAssets}
                  onSave={async (file, metadata) => {
                    const saved = await saveProjectAsset({ projectId: getExecutionProjectId(), studioId: "film", file, assetType: "document", metadata });
                    await handleStudioProjectAssetSaved(saved);
                    const refreshed = await listProjectAssets({ projectId: getExecutionProjectId() });
                    setProjectAssets(refreshed);
                  }}
                  onSendToChat={prompt => handleSubmit(null, prompt)}
                />
              </details>
              <details className="nyx-film-manager-panel">
                <summary style={{ cursor: "pointer", padding: "10px 12px", color: "#d8b4fe", fontSize: 11, fontWeight: 700 }}>
                  Scene & Shot Manager
                  <span style={{ display: "block", marginTop: 3, color: "#a99bb7", fontSize: 10, fontWeight: 400 }}>Scenes · shot coverage · camera · dialogue · sound · continuity</span>
                </summary>
                <FilmSceneShotManager
                  projectId={studioExecution?.projectId || projectId}
                  projectAssets={projectAssets}
                  onSavePlan={async (file, metadata) => {
                    await saveProjectAsset({ projectId: getExecutionProjectId(), studioId: "film", file, assetType: "document", metadata });
                    const refreshed = await listProjectAssets({ projectId: getExecutionProjectId() });
                    setProjectAssets(refreshed);
                  }}
                  onSendToChat={prompt => handleSubmit(null, prompt)}
                />
              </details>
              <FilmWorkspaceErrorBoundary label="Footage retrieval"><VideoRetrievalEngine projectId={studioExecution?.projectId || projectId} onImported={async () => {
                const knownIds = new Set(projectAssets.map(asset => asset.id));
                const refreshed = await listProjectAssets({ projectId: getExecutionProjectId() });
                for (const importedAsset of refreshed.filter(asset => !knownIds.has(asset.id))) {
                  await handleStudioProjectAssetSaved(importedAsset);
                }
                const latest = await listProjectAssets({ projectId: getExecutionProjectId() });
                setProjectAssets(latest);
              }} /></FilmWorkspaceErrorBoundary>
              <FilmWorkspaceErrorBoundary label="Timeline editor">
              <React.Suspense fallback={<div className="nyx-workspace-loading" role="status">Loading production workspace…</div>}><FilmTimelineEditor
                assets={projectAssets}
                assetsReady={!assetsLoading}
                projectId={studioExecution?.projectId || projectId}
                autoCommand={filmEditCommand}
                onGenerateNarration={async payload => {
                  const { data, error } = await supabase.functions.invoke("nyx-core", {
                    body: { action: "film_narration", projectId: getExecutionProjectId(), ...payload }
                  });
                  if (error) {
                    let detail = error.message || "NYX narration request failed.";
                    const response = error.context;
                    if (response && typeof response.clone === "function") {
                      try {
                        const raw = await response.clone().text();
                        if (raw) {
                          try {
                            const body = JSON.parse(raw);
                            detail = body?.error || body?.message || detail;
                          } catch { detail = raw.slice(0, 500); }
                        }
                      } catch { /* Preserve the SDK diagnostic when no response body is readable. */ }
                    }
                    throw new Error(String(detail).replace(/Bearer\s+\S+/gi, "Bearer [redacted]").slice(0, 500));
                  }
                  if (!data?.success) throw new Error(data?.error || "NYX could not generate narration.");
                  return data;
                }}
                onTranscribeMedia={async payload => {
                  const { data, error } = await supabase.functions.invoke("nyx-core", {
                    body: { action: "film_transcribe", projectId: getExecutionProjectId(), ...payload }
                  });
                  if (error) throw new Error(await getFilmFunctionError(error, "NYX transcription request failed."));
                  if (!data?.success) throw new Error(data?.error || "NYX could not transcribe this media.");
                  return data;
                }}
                onSearchMusic={async payload => {
                  const { data, error } = await supabase.functions.invoke("nyx-core", {
                    body: { action: "film_music_search", projectId: getExecutionProjectId(), ...payload }
                  });
                  if (error) throw new Error(await getFilmFunctionError(error, "NYX music research request failed."));
                  if (!data?.success) throw new Error(data?.error || "NYX could not search for the requested music.");
                  return data;
                }}
                onAnalyzeShots={async payload => {
                  const { data, error } = await supabase.functions.invoke("nyx-core", {
                    body: { action: "film_analyze_shots", projectId: getExecutionProjectId(), ...payload }
                  });
                  if (error) throw new Error(await getFilmFunctionError(error, "NYX visual scene-analysis request failed."));
                  if (!data?.success) throw new Error(data?.error || "NYX could not understand the source scenes.");
                  return data;
                }}
                onSaveExport={async file => {
                  const saved = await saveProjectAsset({ projectId: getExecutionProjectId(),
                    studioId: "film",
                    file,
                    assetType: "video",
                    metadata: {
                      createdBy: "nyx-conversational-film-editor",
                      exportFormat: file.type,
                      productionRunId: filmEditCommand?.productionRunId || filmEditCommand?.id || null
                    }
                  });
                  await handleStudioProjectAssetSaved(saved);
                  const productionRunId = filmEditCommand?.productionRunId;
                  if (productionRunId && String(file.type || "").toLowerCase() === "video/mp4") {
                    const { error: filmLedgerError } = await supabase
                      .from("nyx_studio_execution_ledger")
                      .update({
                        status: "succeeded",
                        asset_ids: [saved.id],
                        handoff_ready: true,
                        finished_at: new Date().toISOString(),
                        updated_at: new Date().toISOString()
                      })
                      .eq("project_id", getExecutionProjectId())
                      .eq("production_run_id", productionRunId)
                      .eq("studio_id", "film")
                      .eq("execution_id", filmEditCommand?.studioExecutionLedgerId || "");
                    if (filmLedgerError) console.error("NYX Film export ledger update failed:", filmLedgerError);
                  }
                  const refreshed = await listProjectAssets({ projectId: getExecutionProjectId() });
                  setProjectAssets(refreshed);
                }}
                onSaveVisual={async (file, metadata) => {
                  const activeProjectId = getExecutionProjectId();
                  if (metadata?.providerAssetId) {
                    const refreshed = await listProjectAssets({ projectId: activeProjectId });
                    setProjectAssets(refreshed);
                    const providerAsset = refreshed.find(asset => asset.id === metadata.providerAssetId);
                    if (!providerAsset || providerAsset.studio_id !== "film" || providerAsset.asset_type !== "image") {
                      throw new Error("The generated Film scene was not saved under the active Film project. NYX will not create a duplicate or add an unverified asset.");
                    }
                    await handleStudioProjectAssetSaved(providerAsset);
                    return providerAsset;
                  }
                  const saved = await saveProjectAsset({ projectId: activeProjectId, studioId: "film", file, assetType: "image", metadata });
                  await handleStudioProjectAssetSaved(saved);
                  const refreshed = await listProjectAssets({ projectId: activeProjectId });
                  setProjectAssets(refreshed);
                  return refreshed.find(asset => asset.id === saved.id) || saved;
                }}
                onImportAudio={async item => {
                  const saved = await importResearchMedia({ projectId: getExecutionProjectId(),
                    studioId: "film",
                    mediaType: "audio",
                    source: {
                      url: item.foreign_landing_url,
                      downloadUrl: item.url,
                      title: item.title,
                      platform: "Openverse",
                      creator: item.creator,
                      license: item.license,
                      licenseUrl: item.license_url,
                      attribution: item.attribution,
                      reuseStatus: "reuse-cleared"
                    }
                  });
                  await handleStudioProjectAssetSaved(saved);
                  const refreshed = await listProjectAssets({ projectId: getExecutionProjectId() });
                  setProjectAssets(refreshed);
                  return refreshed.find(asset => asset.id === saved.id) || null;
                }}
                onSaveAudio={async (file, metadata) => {
                  const saved = await saveProjectAsset({ projectId: getExecutionProjectId(), studioId: "film", file, assetType: "audio", metadata });
                  await handleStudioProjectAssetSaved(saved);
                  const refreshed = await listProjectAssets({ projectId: getExecutionProjectId() });
                  setProjectAssets(refreshed);
                  return refreshed.find(asset => asset.id === saved.id) || null;
                }}
                onSaveProject={async (file, metadata) => {
                  const saved = await saveProjectAsset({ projectId: getExecutionProjectId(), studioId: "film", file, assetType: "document", metadata });
                  await handleStudioProjectAssetSaved(saved);
                  const refreshed = await listProjectAssets({ projectId: getExecutionProjectId() });
                  setProjectAssets(refreshed);
                }}
                onAutoResult={async result => {
                  // Ignore delayed callbacks from an earlier chat command.
                  if (!result?.message || !filmEditCommand?.id || result.id !== filmEditCommand.id) return;
                  if (filmEditCommand.productionRunId) {
                    const runId = filmEditCommand.productionRunId;
                    if (!result.success) {
                      const { error: ledgerError } = await supabase
                        .from("nyx_studio_execution_ledger")
                        .update({
                          status: "failed",
                          error_code: "film_export_failed",
                          error_message: String(result.message || "Film export failed.").slice(0, 500),
                          finished_at: new Date().toISOString(),
                          updated_at: new Date().toISOString()
                        })
                        .eq("project_id", getExecutionProjectId())
                        .eq("production_run_id", runId)
                        .eq("studio_id", "film")
                        .eq("execution_id", filmEditCommand.studioExecutionLedgerId);
                      if (ledgerError) console.error("NYX Film failure ledger update failed:", ledgerError);
                    } else if (result.videoUrl) {
                      const { data: filmLedgerRow, error: ledgerReadError } = await supabase
                        .from("nyx_studio_execution_ledger")
                        .select("status,asset_ids")
                        .eq("project_id", getExecutionProjectId())
                        .eq("production_run_id", runId)
                        .eq("studio_id", "film")
                        .eq("execution_id", filmEditCommand.studioExecutionLedgerId)
                        .maybeSingle();
                      if (ledgerReadError || filmLedgerRow?.status !== "succeeded" || !filmLedgerRow?.asset_ids?.length) {
                        const { error: ledgerError } = await supabase
                          .from("nyx_studio_execution_ledger")
                          .update({
                            status: "failed",
                            error_code: "film_mp4_not_saved",
                            error_message: "The browser reported a render, but NYX did not confirm a saved MP4 in Project Files.",
                            finished_at: new Date().toISOString(),
                            updated_at: new Date().toISOString()
                          })
                          .eq("project_id", getExecutionProjectId())
                          .eq("production_run_id", runId)
                          .eq("studio_id", "film")
                          .eq("execution_id", filmEditCommand.studioExecutionLedgerId);
                        if (ledgerError) console.error("NYX Film unsaved-export ledger update failed:", ledgerError);
                      }
                    }
                  }
                  if (result.success && result.videoUrl) setFilmRenderedVideo({ url: result.videoUrl, fileName: result.fileName || "nyx-edited-video" });
                  const item = {
                    id: "film-edit-result-" + result.id,
                    role: "assistant",
                    content: result.success ? (result.videoUrl ? "I've finished the edit. " : "I've completed that production request. ") + result.message : "I couldn't complete that production request. " + result.message,
                    metadata: { provider: "NYX Film Editor", sources: [] }
                  };
                  setMessages(current => [...current, item]);
                  setFilmEditCommand(current => current?.id === result.id ? null : current);
                  if (activeConversationId) {
                    try {
                      await saveStudioMessage({
                        conversationId: activeConversationId,
                        role: "assistant",
                        content: item.content,
                        metadata: { provider: "NYX Film Editor", sources: [], filmEditCommandId: result.id }
                      });
                    } catch (saveError) {
                      setError("The edit completed, but its chat result could not be saved: " + (saveError.message || "save error"));
                    }
                  }
                }}
              /></React.Suspense>
              </FilmWorkspaceErrorBoundary>
            </div>
          </details>
        )}
        {studioId === "books" && <React.Suspense fallback={<div className="nyx-workspace-loading" role="status">Loading book workspace…</div>}><BookProductionWorkspace
          execution={studioExecution && hasStudioExecutionOperation(studioExecution, "books") ? {...studioExecution, studioId: "books"} : null}
          projectId={studioExecution?.projectId || projectId}
          onProjectSaved={handleStudioProjectAssetSaved}
          onOperationCompleted={result => handleStudioOperationCompleted({ ...result, executionId: result?.executionId || studioExecution?.id || null })}
          onOperationFailed={result => handleStudioOperationFailed({ ...result, executionId: result?.executionId || studioExecution?.id || null })}
        /></React.Suspense>}
        {studioExecution && hasStudioExecutionOperation(studioExecution, "audiobooks") && <React.Suspense fallback={<div className="nyx-workspace-loading" role="status">Loading production workspace…</div>}><AudiobookProductionWorkspace
          execution={{...studioExecution, studioId: "audiobooks"}}
          projectId={studioExecution?.projectId || projectId}
          onProjectSaved={handleStudioProjectAssetSaved}
          onOperationCompleted={result => handleStudioOperationCompleted({ ...result, executionId: studioExecution?.id || null })}
          onOperationFailed={result => handleStudioOperationFailed({ ...result, executionId: studioExecution?.id || null })}
        /></React.Suspense>}
        {studioExecution && hasStudioExecutionOperation(studioExecution, "music") && !(studioExecution.plan?.operations || []).some(item => item.studioId === "music" && ["produce_song", "write_song", "create_lyrics"].includes(item.operation)) && <React.Suspense fallback={<div className="nyx-workspace-loading" role="status">Loading production workspace…</div>}><BeatMakerWorkspace
          execution={{...studioExecution, studioId: "music"}}
          projectId={studioExecution?.projectId || projectId}
          onProjectSaved={handleStudioProjectAssetSaved}
          onOperationCompleted={result => handleStudioOperationCompleted({ ...result, executionId: studioExecution?.id || null })}
          onOperationFailed={result => handleStudioOperationFailed({ ...result, executionId: studioExecution?.id || null })}
          onCreatorRequest={brief => handleSubmit(null, brief)}
        /></React.Suspense>}
        {songProducerPinnedExecution && <section className="nyx-pinned-song-producer" aria-label="Music Studio Song Producer">
          <div className="nyx-pinned-song-producer-heading">
            <strong>Music Studio · Song Producer</strong>
            <button type="button" onClick={() => setSongProducerPinnedExecution(null)} aria-label="Close Song Producer">Close</button>
          </div>
          <React.Suspense fallback={<div className="nyx-workspace-loading" role="status">Loading Song Producer…</div>}>
            <SongProducerWorkspace
              execution={{...songProducerPinnedExecution, studioId: "music"}}
              projectId={songProducerPinnedExecution.projectId || projectId}
              onProjectSaved={handleStudioProjectAssetSaved}
              onOperationCompleted={result => handleStudioOperationCompleted({ ...result, executionId: songProducerPinnedExecution.id || null })}
              onOperationFailed={result => handleStudioOperationFailed({ ...result, executionId: songProducerPinnedExecution.id || null })}
              onCreatorRequest={brief => { setSongProducerPinnedExecution(null); return handleSubmit(null, brief); }}
            />
          </React.Suspense>
        </section>}
        {studioId === "games" && !(studioExecution && hasStudioExecutionOperation(studioExecution, "games")) && <React.Suspense fallback={<div className="nyx-workspace-loading" role="status">Loading creator guidance…</div>}><GameCreatorCompass brief={messages.filter(item => item.role === "user").slice(-1)[0]?.content || ""}/></React.Suspense>}
        {studioExecution && hasStudioExecutionOperation(studioExecution, "games") && <React.Suspense fallback={<div className="nyx-workspace-loading" role="status">Loading production workspace…</div>}><GameProductionWorkspace
          execution={{...studioExecution, studioId: "games"}}
          projectId={studioExecution?.projectId || projectId}
          onProjectSaved={handleStudioProjectAssetSaved}
          onOperationCompleted={result => handleStudioOperationCompleted({ ...result, executionId: studioExecution?.id || null })}
          onOperationFailed={result => handleStudioOperationFailed({ ...result, executionId: studioExecution?.id || null })}
        /></React.Suspense>}
        {studioExecution && hasStudioExecutionOperation(studioExecution, "voice") && <React.Suspense fallback={<div className="nyx-workspace-loading" role="status">Loading production workspace…</div>}><VoiceProductionWorkspace
          execution={{...studioExecution, studioId: "voice"}}
          projectId={studioExecution?.projectId || projectId}
          onProjectSaved={handleStudioProjectAssetSaved}
          onOperationCompleted={result => handleStudioOperationCompleted({ ...result, executionId: studioExecution?.id || null })}
          onOperationFailed={result => handleStudioOperationFailed({ ...result, executionId: studioExecution?.id || null })}
        /></React.Suspense>}
        <details className="nyx-universal-research" open={researchPanelOpen || studioId === "research" || Boolean(studioExecution && hasStudioExecutionOperation(studioExecution, "research"))} onToggle={event => setResearchPanelOpen(event.currentTarget.open)}>
          <summary>{studio.name} Research & Production Intelligence</summary>
          <React.Suspense fallback={<div className="nyx-workspace-loading" role="status">Loading production workspace…</div>}><ResearchProductionWorkspace
            execution={studioExecution && hasStudioExecutionOperation(studioExecution, "research") ? { ...studioExecution, studioId: "research" } : null}
            studioId="research"
            requestingStudioId={studioExecution?.requestingStudioId || studioId}
            projectId={studioExecution?.projectId || projectId}
            onProjectSaved={handleStudioProjectAssetSaved}
            onResearchAnswer={async ({executionId,research,targetStudioId}) => {
              if (!activeConversationId || !research?.summary) return;
              if (messages.some(item => item.metadata?.researchExecutionId === executionId)) return;
              const answer = await saveStudioMessage({
                conversationId: activeConversationId,
                role: "assistant",
                content: research.summary,
                metadata: { researchExecutionId: executionId, requestingStudioId: targetStudioId, sources: research.sources || [], provider: research.summaryProvider || "NYX Research", research }
              });
              setMessages(previous => previous.some(item => item.metadata?.researchExecutionId === executionId) ? previous : [...previous, answer]);
            }}
            onOperationCompleted={result => handleStudioOperationCompleted({ ...result, executionId: studioExecution?.studioId === "research" ? studioExecution.id : null })}
            onOperationFailed={result => handleStudioOperationFailed({ ...result, executionId: studioExecution?.studioId === "research" ? studioExecution.id : null })}
          /></React.Suspense>
        </details>
        {(studioId === "audio" || (studioExecution && hasStudioExecutionOperation(studioExecution, "audio"))) && <React.Suspense fallback={<div className="nyx-workspace-loading" role="status">Loading production workspace…</div>}><AudioProductionWorkspace
          execution={studioExecution && hasStudioExecutionOperation(studioExecution, "audio") ? {...studioExecution, studioId: "audio"} : null}
          projectId={studioExecution?.projectId || projectId}
          onProjectSaved={handleStudioProjectAssetSaved}
          onOperationCompleted={result => handleStudioOperationCompleted({ ...result, executionId: studioExecution?.id || null })}
          onOperationFailed={result => handleStudioOperationFailed({ ...result, executionId: studioExecution?.id || null })}
        /></React.Suspense>}
        {studioExecution && hasStudioExecutionOperation(studioExecution, "animation") && <React.Suspense fallback={<div className="nyx-workspace-loading" role="status">Loading production workspace…</div>}><AnimationProductionWorkspace
          execution={{...studioExecution, studioId: "animation"}}
          projectId={studioExecution?.projectId || projectId}
          projectAssets={projectAssets}
          onProjectSaved={handleStudioProjectAssetSaved}
          onOperationCompleted={result => handleStudioOperationCompleted({ ...result, executionId: studioExecution?.id || null })}
          onOperationFailed={result => handleStudioOperationFailed({ ...result, executionId: studioExecution?.id || null })}
        /></React.Suspense>}
        {studioExecution && hasStudioExecutionOperation(studioExecution, "marketing") && <React.Suspense fallback={<div className="nyx-workspace-loading" role="status">Loading production workspace…</div>}><MarketingProductionWorkspace
          execution={{...studioExecution, studioId: "marketing"}}
          projectId={studioExecution?.projectId || projectId}
          onProjectSaved={handleStudioProjectAssetSaved}
          onOperationCompleted={result => handleStudioOperationCompleted({ ...result, executionId: studioExecution?.id || null })}
          onOperationFailed={result => handleStudioOperationFailed({ ...result, executionId: studioExecution?.id || null })}
        /></React.Suspense>}
        {studioExecution && hasStudioExecutionOperation(studioExecution, "comedy") && <React.Suspense fallback={<div className="nyx-workspace-loading" role="status">Loading production workspace…</div>}><ComedyProductionWorkspace
          execution={{...studioExecution, studioId: "comedy"}}
          projectId={studioExecution?.projectId || projectId}
          onProjectSaved={handleStudioProjectAssetSaved}
          onOperationCompleted={result => handleStudioOperationCompleted({ ...result, executionId: studioExecution?.id || null })}
          onOperationFailed={result => handleStudioOperationFailed({ ...result, executionId: studioExecution?.id || null })}
        /></React.Suspense>}
        {studioExecution && isStudioDocumentOperation(studioExecution.plan?.operations?.[0]) && <StudioDocumentWorkspace
          execution={studioExecution}
          projectId={studioExecution?.projectId || projectId}
          onProjectSaved={(asset, sourceExecutionId) => handleStudioProjectAssetSaved(asset, sourceExecutionId || studioExecution?.id || null)}
          onOperationCompleted={result => handleStudioOperationCompleted({ ...result, executionId: studioExecution?.id || null })}
          onOperationFailed={result => handleStudioOperationFailed({ ...result, executionId: studioExecution?.id || null })}
        />}
        <style>{`.nyx-universal-research{margin:8px 12px;border:1px solid #49365f;border-radius:12px;background:#100b17;color:#eee6f7}.nyx-universal-research>summary{padding:11px 13px;cursor:pointer;font-size:12px;font-weight:600}.nyx-universal-research .nyx-research-workspace{margin:0;border:0;border-top:1px solid #382a47;border-radius:0}`}</style>
        <section className="nyx-chat-scroll">
          {messages.length === 0 && (
            <div className="nyx-chat-welcome">
              <div className="nyx-chat-orb">✦</div>

              <h2>Welcome to {studio.name}</h2>

              <p>
                {studio.purpose} Tell NYX what you have in mind.
                We can develop the idea together, one step at a time.
              </p>

              {studioId !== "film" && <div className="nyx-quick-ideas">
                {quickIdeas.map((idea, index) => (
                  <button
                    key={index}
                    type="button"
                    onClick={() => useQuickIdea(idea)}
                  >
                    {idea}
                  </button>
                ))}
              </div>}
            </div>
          )}

          {messages.map(item => (
            <article
              className={`nyx-chat-message ${item.role}`}
              key={item.id}
              style={item.role === "assistant" ? {
                display: "block",
                alignSelf: "stretch",
                width: "100%",
                maxWidth: 760,
                margin: "0 auto",
                padding: "5px 2px 18px",
                border: "0",
                borderRadius: 0,
                background: "transparent",
                boxShadow: "none",
                color: "#eee6f7",
                fontSize: 14,
                lineHeight: 1.8,
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere"
              } : undefined}
            >
              {item.role === "assistant" ? <MessageContent content={item.content} /> : item.content}
              {item.role === "user" && ["sending", "failed"].includes(item.metadata?.deliveryStatus) && (
                <small style={{ display: "block", marginTop: 6, color: item.metadata.deliveryStatus === "failed" ? "#ffc0ce" : "#d7c3e8", fontSize: 10 }}>
                  {item.metadata.deliveryStatus === "sending" ? "Sending…" : "Not saved — your message is kept on this device."}
                  {item.metadata.deliveryStatus === "failed" && <button type="button" onClick={() => { setMessages(previous => previous.filter(messageItem => messageItem.id !== item.id)); handleSubmit(null, item.content); }} style={{ marginLeft: 8, border: 0, background: "transparent", color: "#e9d5ff", textDecoration: "underline" }}>Retry</button>}
                </small>
              )}
              {item.metadata?.attachments?.map((file, index) => (
                <div className="nyx-message-attachment" key={index}>
                  {file.kind === "image" && file.preview ? <img src={file.preview} alt={file.name} /> :
                    file.kind === "video" && file.preview ? <video src={file.preview} controls playsInline /> :
                    file.kind === "audio" && file.preview ? <audio src={file.preview} controls /> :
                    <Paperclip size={14} />}
                  <span>{file.name}{file.status ? <small> · {file.status}</small> : null}</span>
                </div>
              ))}

              {(item.sources || item.metadata?.sources || []).length > 0 && (
                <details className="nyx-chat-sources">
                  <summary>Research sources, images & playable previews ({(item.sources || item.metadata?.sources || []).filter(source => source.url).length})</summary>

                  {(item.sources || item.metadata?.sources || []).map((source, index) => (
                    source.url ? <MediaSourceCard key={index} source={source} onImport={handleResearchSourceImport} importing={assetBusy} /> : null
                  ))}
                </details>
              )}

              {Array.isArray(item.metadata?.deliverables) && item.metadata.deliverables.length > 0 && (
                <div className="nyx-chat-deliverables">
                  {item.metadata.deliverables.map((deliverable, index) => (
                    <details key={deliverable.id || index} className="nyx-chat-deliverable" open={index === 0}>
                      <summary>{deliverable.title || "NYX deliverable"} · {deliverable.status || "draft"}</summary>
                      {deliverable.description && <p>{deliverable.description}</p>}
                      {deliverable.content && <pre>{deliverable.content}</pre>}
                    </details>
                  ))}
                </div>
              )}
              {item.provider && studioId !== "film" && (
                <small>Processed by {item.provider}</small>
              )}
              {activeConversationId && (
                <>
                  <button type="button" className="nyx-message-edit" onClick={() => handleEditMessage(item)}>✎ Edit message</button>
                  {item.metadata?.revisions?.length > 0 && (
                    <details style={{ marginTop: 5, color: "#bda6d2", fontSize: 10 }}>
                      <summary>Previous versions ({item.metadata.revisions.length})</summary>
                      {item.metadata.revisions.map((revision, index) => (
                        <p key={index} style={{ whiteSpace: "pre-wrap", opacity: 0.8 }}>{revision.content}</p>
                      ))}
                    </details>
                  )}
                </>
              )}
            </article>
          ))}

          {getChatAudioDeliveries(projectAssets, messages, studioId).length > 0 && (
            <div className="nyx-chat-audio-delivery" style={{ margin: "4px auto 18px", maxWidth: 760, padding: 12, border: "1px solid #49365f", borderRadius: 12, background: "#120d1a" }}>
              <strong style={{ display: "block", marginBottom: 8, color: "#eee6f7", fontSize: 13 }}>Recorded audio</strong>
              {getChatAudioDeliveries(projectAssets, messages, studioId).map(asset => (
                <div key={asset.id} style={{ marginBottom: 10 }}>
                  <div style={{ marginBottom: 5, color: "#cbb9db", fontSize: 11 }}>{asset.file_name || "NYX audio recording"}</div>
                  <audio controls preload="metadata" src={asset.signedUrl} style={{ width: "100%" }} aria-label={"Play " + (asset.file_name || "NYX audio recording")} />
                  <a href={asset.signedUrl} download={asset.file_name || "nyx-audio.wav"} style={{ display: "inline-block", marginTop: 5, color: "#d8b7ff", fontSize: 11 }}>Download recording</a>
                </div>
              ))}
            </div>
          )}

          {studioId === "film" && filmVideoRequest && (
            <FilmChatVideoGenerator
              request={filmVideoRequest}
              approvalRequest={filmVideoApprovalRequest}
              projectId={studioExecution?.projectId || projectId}
              assets={projectAssets}
              onSaveVideo={async (savedAsset, savedDuration, savedPrompt, sceneMeta = {}) => {
                const refreshed = await listProjectAssets({ projectId: getExecutionProjectId() });
                setProjectAssets(refreshed);
                if (!savedAsset?.id) throw new Error("The generated shot was saved without a project asset ID.");
                const queueKey = sceneMeta.queueId || savedAsset.id;
                const previous = filmVideoQueueAssetsRef.current[queueKey] || [];
                const nextAssets = previous.some(item => item.id === savedAsset.id)
                  ? previous
                  : [...previous, { id: savedAsset.id, duration: Number(savedDuration) || 0, title: sceneMeta.sceneTitle || savedPrompt || "Film shot" }];
                filmVideoQueueAssetsRef.current[queueKey] = nextAssets;
                if (sceneMeta.isLast !== true) return;
                const sourceAssetIds = nextAssets.map(item => item.id);
                const completeDuration = nextAssets.reduce((sum, item) => sum + item.duration, 0);
                const sceneBrief = String(filmVideoRequest?.prompt || savedPrompt || "").trim().slice(0, 900);
                const activeQueue = studioExecutionQueueRef.current;
                const requestRunId = filmVideoRequest?.productionRunId;
                const queueCommandMatches = Boolean(requestRunId) &&
                  activeQueue?.projectId === getExecutionProjectId() &&
                  activeQueue?.filmCommand?.productionRunId === requestRunId;
                const savedCommandMatches = Boolean(requestRunId) && filmEditCommand?.productionRunId === requestRunId;
                const pendingFilmCommand = queueCommandMatches ? activeQueue.filmCommand : savedCommandMatches ? filmEditCommand : {};
                const finalFilmCommand = {
                  ...pendingFilmCommand,
                  id: "film-ai-assembly-" + queueKey,
                  prompt: "Assemble the complete approved AI-generated moving-video shots in their directed scene order. Preserve the actual generated footage; do not replace it with still images or procedural illustrations. Build a coherent film edit with natural transitions and pacing. Complete the soundtrack using licensed music and scene-matched sound effects; preserve original clip audio where useful, balance levels and apply gentle fades. Preserve the planned dialogue, narration and subtitle instructions from the director's production command. Film brief: " + sceneBrief,
                  autoDirector: true,
                  autoAudioOnly: false,
                  autoAudioWithEdit: true,
                  preserveTimeline: false,
                  targetDuration: Math.max(3, completeDuration),
                  sourceAssetIds,
                  requireVideoOnlySources: true
                };
                if (studioExecutionQueueRef.current) studioExecutionQueueRef.current.filmCommand = finalFilmCommand;
                setFilmEditCommand(finalFilmCommand);
              }}
            />
          )}

          {studioId === "film" && filmRenderedVideo && (
            <div className="nyx-film-inline-preview">
              <strong>Your edited video</strong>
              <video src={filmRenderedVideo.url} controls playsInline preload="metadata" />
              <a href={filmRenderedVideo.url} download={filmRenderedVideo.fileName}>Download video</a>
            </div>
          )}

          {loading && (
            <div className="nyx-chat-typing">
              NYX is thinking...
            </div>
          )}

          <div ref={bottomRef} />
        </section>

        {error && (
          <div className="nyx-chat-error">
            {error}
          </div>
        )}
        {assetBusy && (
          <div className="nyx-thread-meta" role="status">Uploading your file to Project Files…</div>
        )}
        {assetNotice && (
          <div className="nyx-thread-meta" role="status">{assetNotice}</div>
        )}
        {assetError && (
          <div className="nyx-chat-error" role="alert">{assetError}</div>
        )}

        {studioId === "film" && showDirectVideoImport && (
          <div className="nyx-film-import-panel">
            <div className="nyx-film-import-heading">
              <strong>Import downloadable video</strong>
              <button type="button" onClick={() => setShowDirectVideoImport(false)} aria-label="Close video import">×</button>
            </div>
            <input aria-label="Direct video download URL" type="url" value={directVideoUrl} onChange={event => setDirectVideoUrl(event.target.value)} placeholder="Direct video-file URL…" disabled={assetBusy || !projectId} />
            <input aria-label="Original source post URL" type="url" value={directVideoSourceUrl} onChange={event => setDirectVideoSourceUrl(event.target.value)} placeholder="Original post URL (for creator credit)" disabled={assetBusy || !projectId} />
            <button type="button" onClick={handleDirectVideoImport} disabled={assetBusy || !projectId || !directVideoUrl.trim()}>{assetBusy ? "Importing…" : "Import to project"}</button>
            <small>A post link alone is not a video file. Use an official creator-enabled download URL.</small>
          </div>
        )}
        {creatorSampleReview && (
          <section className="nyx-creator-sample-review" aria-live="polite" aria-label="Review first production sample" style={{ margin: "12px", padding: "16px", border: "1px solid #7355a5", borderRadius: "14px", background: "#120c1c", color: "#f4efff" }}>
            <div style={{ fontSize: "12px", letterSpacing: ".08em", color: "#bca5ee", fontWeight: 700 }}>CREATOR REVIEW · PRODUCTION PAUSED</div>
            <h3 style={{ margin: "8px 0" }}>Your first sample is ready</h3>
            <p style={{ margin: "0 0 10px", color: "#d5cbe8" }}>
              {getStudio(creatorSampleReview.studioId)?.name || creatorSampleReview.studioId} has saved a verified sample. Review it before NYX continues the remaining stages.
            </p>
            {creatorSampleReview.signedUrl && creatorSampleReview.mimeType.startsWith("image/") && (
              <img src={creatorSampleReview.signedUrl} alt="First production sample" style={{ display: "block", width: "100%", maxHeight: "320px", objectFit: "contain", borderRadius: "10px", background: "#08060d" }} />
            )}
            {creatorSampleReview.signedUrl && creatorSampleReview.mimeType.startsWith("audio/") && (
              <audio controls src={creatorSampleReview.signedUrl} style={{ width: "100%" }}>Audio sample preview</audio>
            )}
            {creatorSampleReview.signedUrl && creatorSampleReview.mimeType.startsWith("video/") && (
              <video controls src={creatorSampleReview.signedUrl} style={{ width: "100%", maxHeight: "320px", borderRadius: "10px", background: "#08060d" }}>Video sample preview</video>
            )}
            {creatorSampleReview.signedUrl && (
              <p style={{ margin: "8px 0" }}><a href={creatorSampleReview.signedUrl} target="_blank" rel="noreferrer" style={{ color: "#c7aaff" }}>Open saved sample: {creatorSampleReview.fileName}</a></p>
            )}
            <label style={{ display: "block", margin: "12px 0 6px", fontWeight: 600 }} htmlFor="nyx-creator-sample-feedback">What should NYX change? (optional if approving)</label>
            <textarea id="nyx-creator-sample-feedback" rows={3} value={creatorSampleFeedback} onChange={event => setCreatorSampleFeedback(event.target.value)} placeholder="Describe the changes you want…" style={{ width: "100%", boxSizing: "border-box", borderRadius: "9px", padding: "10px", color: "#fff", background: "#0b0712", border: "1px solid #55416d" }} />
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "10px" }}>
              <button type="button" onClick={() => handleCreatorSampleReview("approve")} style={{ padding: "10px 14px", borderRadius: "9px", border: 0, background: "#7653b7", color: "#fff", fontWeight: 700 }}>Approve sample & continue</button>
              <button type="button" onClick={() => handleCreatorSampleReview("revise", creatorSampleFeedback)} disabled={!creatorSampleFeedback.trim()} style={{ padding: "10px 14px", borderRadius: "9px", border: "1px solid #7355a5", background: "transparent", color: "#eee5ff", opacity: creatorSampleFeedback.trim() ? 1 : .5 }}>Request changes</button>
            </div>
          </section>
        )}
        <footer className="nyx-chat-composer">
          <form onSubmit={handleSubmit}>
            <AttachmentPicker
              files={stagedAttachments}
              onChange={setStagedAttachments}
              disabled={loading || assetBusy}
              actions={studioId === "film" ? [
                { label: "Upload photos to project", accept: "image/*", multiple: true, onChange: handleAssetUpload },
                { label: "Upload videos to project", accept: "video/*", multiple: true, onChange: handleAssetUpload },
                { label: "Upload music to project", accept: "audio/*", multiple: true, onChange: handleAssetUpload },
                { label: "Import downloadable video URL", onClick: () => setShowDirectVideoImport(value => !value) },
                { label: "New movie scene", onClick: () => setMessage("Develop the next movie scene. Continue from the established story, characters and continuity. Give me the scene in a production-ready format.") },
                { label: "Storyboard & shot list", onClick: () => setMessage("Create a storyboard and numbered shot list for the selected movie scene, with camera framing, movement, lighting, blocking and continuity.") },
                { label: "Director continuity bible", onClick: () => setShowFilmContinuity(value => !value) },
                { label: "Film production stages", onClick: () => { setStudioMenuSection("production"); setHistoryOpen(true); } },
                { label: "Project files", onClick: () => { setStudioMenuSection("projects"); setHistoryOpen(true); } }
              ] : []}
            />
            <textarea
              rows={1}
              value={message}
              onChange={event => setMessage(event.target.value)}
              placeholder={studioId === "film" ? "Tell NYX what to create or edit…" : `Ask ${studio.name} anything…`}
              disabled={loading}
              onKeyDown={event => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form.requestSubmit();
                }
              }}
            />
            <button
              type="button"
              className="nyx-chat-action"
              onClick={startDictation}
              title="Use voice dictation"
              aria-label="Use voice dictation"
              disabled={loading}
            >
              {dictating ? "■" : "🎙"}
            </button>
            <button
              type="submit"
              className="nyx-chat-action send"
              disabled={loading || (!message.trim() && stagedAttachments.length === 0)}
              aria-label="Send message"
              title="Send message"
            >
              ➤
            </button>
          </form>
          <p className="nyx-chat-hint">Enter to send · Shift + Enter for a new line · Microphone uses voice dictation where supported</p>
        </footer>
      </div>
    </main>
  );
}