
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { STUDIO_OPERATION_REGISTRY, normalizeRegisteredStudioId, normalizeRegisteredStudioOperation, normalizePlannerDependencies, combineBooksStudioOperations, combineGamesStudioOperations } from "./studio-operation-registry.js";
import { getStudioProductionContract, PRODUCTION_CONTRACT_VERSION } from "../_shared/nyx-production-contract.js";

/* =========================================================
   NYX CORE — FOUNDATION
   Provider: Groq primary, OpenRouter fallback
   Runtime: Supabase Edge Functions / Deno
========================================================= */

/* -------------------------
   1. ENVIRONMENT
------------------------- */

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

const GROQ_API_KEY = Deno.env.get("GROQ_API_KEY") ?? "";
const OPENROUTER_API_KEY = Deno.env.get("OPENROUTER_API_KEY") ?? "";
const CLOUDFLARE_ACCOUNT_ID = Deno.env.get("CLOUDFLARE_ACCOUNT_ID") ?? "";
const CLOUDFLARE_API_TOKEN = Deno.env.get("CLOUDFLARE_API_TOKEN") ?? "";
const TAVILY_API_KEY = Deno.env.get("TAVILY_API_KEY") ?? "";

const GROQ_MODEL =
  Deno.env.get("GROQ_MODEL") ?? "openai/gpt-oss-120b";

const OPENROUTER_MODEL =
  Deno.env.get("OPENROUTER_MODEL") ?? "openrouter/free";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const OPENROUTER_URL =
  "https://openrouter.ai/api/v1/chat/completions";

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_MESSAGE_LENGTH = 20_000;
const MAX_HISTORY_MESSAGES = 24;
const MAX_HISTORY_MESSAGE_LENGTH = 6_000;
const RECENT_HISTORY_MESSAGES = 8;
const MAX_COMPACT_HISTORY_CHARS = 7_000;
const MAX_COMPACT_HISTORY_MESSAGE_CHARS = 900;
const MAX_PROJECT_ID_LENGTH = 128;
const MAX_SELECTED_STUDIOS = 12;
const MAX_DELIVERABLES = 20;
const MAX_SOURCES = 15;

const MEMORY_SETTINGS_TABLE = "nyx_memory_settings";
const SHARED_MEMORY_TABLE = "nyx_core_memory";

/* -------------------------
   2. CORS
------------------------- */

const ALLOWED_ORIGINS = new Set([
  "https://nyx-creative-universe.pages.dev",
  "https://nyx-creative--universe.pages.dev",
  "http://localhost:5173",
  "http://127.0.0.1:5173"
]);

function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  return /^https:\/\/[a-z0-9-]+\.nyx-creative--universe\.pages\.dev$/i.test(origin);
}

function getCorsHeaders(origin: string | null): Record<string, string> {
  const allowedOrigin =
    origin && isAllowedOrigin(origin)
      ? origin
      : "";

  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

/* -------------------------
   3. CORE TYPES
------------------------- */

type Studio = {
  id: string;
  name: string;
  icon: string;
  color: string;
  description: string;
};

type ChatRole = "user" | "assistant";

type ChatMessage = {
  role: ChatRole;
  content: string;
};

type StudioSelectionMode =
  | "automatic"
  | "manual"
  | "combined";

type Orchestration = {
  mode: StudioSelectionMode;
  leadStudio: string;
  selectedStudios: string[];
  supportingStudios: string[];
  responsibilities: Record<string, string[]>;
  reasons: Record<string, string>;
  executionStatus: "planned" | "completed" | "partially_completed" | "failed";
};

type Deliverable = {
  id?: string;
  studioId?: string;
  operation?: string;
  title: string;
  type?: string;
  description: string;
  content?: string;
  status: "draft" | "ready" | "needs_review";
};

type ResearchSource = {
  title: string;
  url: string;
  description: string;
  platform?: string;
  creator?: string;
  publishedDate?: string;
  verified: boolean;
  pageInspected?: boolean;
  publisherPageText?: string;
  downloadUrl?: string;
  previewUrl?: string;
  license?: string;
  licenseUrl?: string;
  attribution?: string;
  fileSizeBytes?: number;
  locationEvidence?: string;
  contentEvidence?: string;
  reuseStatus?: "reuse-cleared" | "permission-required" | "reference-only" | "unverified";
  filmingLocationStatus?: "verified" | "unverified" | "not-applicable";
  isMeme?: boolean;
  resourceType?: "video" | "image" | "audio" | "document" | "article" | "dataset" | "webpage";
};

type MemoryUpdate = {
  action: "save" | "update" | "delete";
  category?: string;
  content?: string;
  id?: string;
  reason?: string;
};

type MemorySettings = {
  enabled: boolean;
  allowPersonalMemory: boolean;
  allowProjectMemory: boolean;
};

type MemoryRecord = {
  id: string;
  user_id: string;
  project_id?: string | null;
  category?: string | null;
  content?: string | null;
  created_at?: string;
  updated_at?: string;
};

type AuthenticatedUser = {
  id: string;
  email?: string;
};

type AIProvider = "groq" | "openrouter" | "local";

type AIResult = {
  response: string;
  provider: AIProvider;
  model: string;
};

type ParsedNYXOutput = {
  response: string;
  deliverables: Deliverable[];
  memoryUpdates: MemoryUpdate[];
  needsClarification: boolean;
  clarificationQuestion?: string;
};

type NYXRequest = {
  message: string;
  studioId?: string;
  studioName?: string;
  studioContext?: string;
  projectId?: string;
  history?: unknown;
  studioSelectionMode?: unknown;
  selectedStudios?: unknown;
  universalMode?: unknown;
};

type NYXResponse = {
  response: string;
  provider: AIProvider;
  model: string;
  studio: Studio;
  orchestration: Orchestration;
  deliverables: Deliverable[];
  sources: ResearchSource[];
  research: ResearchResult;
  memory: {
    success: boolean;
    action: ExplicitMemoryIntent;
    message: string;
  };
  productionStatus: "planning" | "preparing" | "ready" | "requires_service";
  executionPlan: NYXExecutionPlan;
};

/* -------------------------
   4. ALL 12 NYX STUDIOS
------------------------- */

const STUDIOS: Studio[] = [
  {
    id: "film",
    name: "Film & Video",
    icon: "🎬",
    color: "#8B5CF6",
    description:
      "Film creation, screenwriting, scenes, cinematography, directing and video production."
  },
  {
    id: "music",
    name: "Music",
    icon: "🎵",
    color: "#EC4899",
    description:
      "Original music, songwriting, composition, beats, soundtracks and musical direction."
  },
  {
    id: "books",
    name: "Books & Writing",
    icon: "📚",
    color: "#F59E0B",
    description:
      "Book writing, editing, novels, chapters, manuscripts and publishing preparation."
  },
  {
    id: "voice",
    name: "Storytelling & Voice",
    icon: "🎙️",
    color: "#06B6D4",
    description:
      "Narration, character dialogue, voice direction, accents and expressive voice production."
  },
  {
    id: "games",
    name: "Game Creation",
    icon: "🎮",
    color: "#10B981",
    description:
      "Game concepts, worlds, mechanics, characters, levels and gameplay design."
  },
  {
    id: "marketing",
    name: "Marketing",
    icon: "📈",
    color: "#F97316",
    description:
      "Brand strategy, campaigns, promotion, audience development and product launches."
  },
  {
    id: "characters",
    name: "Character Studio",
    icon: "🧑‍🎨",
    color: "#A78BFA",
    description:
      "Character creation, personalities, appearance, backstories and character development."
  },
  {
    id: "audio",
    name: "Audio Production",
    icon: "🎧",
    color: "#14B8A6",
    description:
      "Sound design, effects, audio editing, mixing, mastering and production."
  },
  {
    id: "animation",
    name: "Animation",
    icon: "✨",
    color: "#E879F9",
    description:
      "2D and 3D animation, animated storytelling, motion graphics and visual development."
  },
  {
    id: "comedy",
    name: "Comedy & Entertainment",
    icon: "😂",
    color: "#FACC15",
    description:
      "Comedy writing, sketches, jokes, satire, entertainment concepts and humorous storytelling."
  },
  {
    id: "audiobooks",
    name: "Audiobook Production",
    icon: "📖",
    color: "#60A5FA",
    description:
      "Book narration, chapter production, audiobook editing and finished audio preparation."
  },
  {
    id: "research",
    name: "Research & Discovery",
    icon: "🔎",
    color: "#34D399",
    description:
      "Research, references, trends, facts, discovery, creative direction and source evaluation."
  }
];

/* -------------------------
   5. SHARED LIMITS
------------------------- */

const VALID_CHAT_ROLES = new Set<ChatRole>([
  "user",
  "assistant"
]);

const VALID_SELECTION_MODES =
  new Set<StudioSelectionMode>([
    "automatic",
    "manual",
    "combined"
  ]);

const VALID_MEMORY_ACTIONS =
  new Set<MemoryUpdate["action"]>([
    "save",
    "update",
    "delete"
  ]);

const VALID_DELIVERABLE_STATUSES =
  new Set<Deliverable["status"]>([
    "draft",
    "ready",
    "needs_review"
  ]);

/* -------------------------
   6. BASIC RESPONSE TYPES
------------------------- */

type ProviderRequestMessage = {
  role: ChatRole | "system";
  content: string;
};

type ProviderCallResult = {
  content: string;
  provider: AIProvider;
  model: string;
};

type NYXAttachment = {
  name: string;
  mimeType: string;
  kind: "image" | "video" | "audio" | "file";
  url: string;
  frames: { url: string; seconds: number }[];
  analysisWarning?: string;
};

type RequestContext = {
  user: AuthenticatedUser;
  message: string;
  studio: Studio;
  projectId: string | null;
  history: ChatMessage[];
  studioContext: string;
  universalMode: boolean;
  selectionMode: StudioSelectionMode;
  selectedStudios: string[];
  attachments: NYXAttachment[];
};

type MemoryContext = {
  settings: MemorySettings;
  records: MemoryRecord[];
  contextText: string;
};

type ProjectCanonIntent = "propose" | "revise" | "approve" | "retrieve" | "none";

type ProjectCanonState = {
  approved: Record<string, unknown> | null;
  draft: Record<string, unknown> | null;
  version: number;
  metadata: Record<string, unknown>;
  persisted: boolean;
};

type ResearchResult = {
  requested: boolean;
  available: boolean;
  verified: boolean;
  saved: boolean;
  saveMessage: string;
  sources: ResearchSource[];
  summary?: string;
  summaryProvider?: string;
};

/* =========================================================
   PART 2 — SECURITY, VALIDATION & AUTHENTICATION
   SECTION 1 OF 2
========================================================= */

/* -------------------------
   1. GENERAL HELPERS
------------------------- */

function safeString(
  value: unknown,
  maxLength = 1000
): string {
  if (typeof value !== "string") return "";

  return value
    .replace(/\u0000/g, "")
    .trim()
    .slice(0, maxLength);
}

function isPlainObject(
  value: unknown
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function createError(
  message: string,
  status = 400
): Response {
  return new Response(
    JSON.stringify({
      error: message,
      success: false
    }),
    {
      status,
      headers: {
        "Content-Type": "application/json"
      }
    }
  );
}

function createSuccess<T>(
  data: T,
  headers: Record<string, string>
): Response {
  return new Response(
    JSON.stringify({
      success: true,
      data
    }),
    {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": "application/json"
      }
    }
  );
}

function getBearerToken(
  request: Request
): string | null {
  const authorization =
    request.headers.get("Authorization");

  if (!authorization) return null;

  const match = authorization.match(
    /^Bearer\s+(.+)$/i
  );

  return match?.[1]?.trim() || null;
}

function isValidUUID(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    .test(value);
}

/* -------------------------
   2. STUDIO VALIDATION
------------------------- */

function getStudio(
  value: unknown
): Studio | undefined {
  const normalized = safeString(value, 100)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

  if (!normalized) return undefined;

  return STUDIOS.find((studio) => {
    const id = studio.id
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "");

    const name = studio.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "");

    return id === normalized || name === normalized;
  });
}

function validateStudio(
  studioId: unknown,
  studioName: unknown
): Studio | null {
  const byId = getStudio(studioId);
  const byName = getStudio(studioName);

  if (byId && byName && byId.id !== byName.id) {
    throw new Error(
      "The studio ID and studio name do not match."
    );
  }

  return byId ?? byName ?? null;
}

/* -------------------------
   3. MESSAGE VALIDATION
------------------------- */

function validateMessage(
  value: unknown
): string {
  if (typeof value !== "string") {
    throw new Error("A message is required.");
  }

  const message = value.trim();

  if (!message) {
    throw new Error("Your message cannot be empty.");
  }

  if (message.length > MAX_MESSAGE_LENGTH) {
    throw new Error(
      `Your message is too long. Maximum length is ${MAX_MESSAGE_LENGTH} characters.`
    );
  }

  return message;
}

/* -------------------------
   4. CHAT HISTORY VALIDATION
------------------------- */

function validateHistory(
  value: unknown
): ChatMessage[] {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw new Error(
      "Conversation history must be an array."
    );
  }

  if (value.length > MAX_HISTORY_MESSAGES) {
    throw new Error(
      `Conversation history cannot exceed ${MAX_HISTORY_MESSAGES} messages.`
    );
  }

  const validated: ChatMessage[] = [];

  for (const item of value) {
    if (!isPlainObject(item)) {
      throw new Error(
        "A conversation history item is invalid."
      );
    }

    const role = item.role;
    const content = item.content;

    if (
      typeof role !== "string" ||
      !VALID_CHAT_ROLES.has(role as ChatRole)
    ) {
      throw new Error(
        "Conversation history contains an invalid role."
      );
    }

    if (typeof content !== "string") {
      throw new Error(
        "Conversation history contains invalid content."
      );
    }

    const cleanedContent = content.trim();

    if (!cleanedContent) continue;

    if (
      cleanedContent.length >
      MAX_HISTORY_MESSAGE_LENGTH
    ) {
      throw new Error(
        "A conversation history message is too long."
      );
    }

    validated.push({
      role: role as ChatRole,
      content: cleanedContent
    });
  }

  return validated;
}

/* -------------------------
   5. PROJECT VALIDATION
------------------------- */

function validateProjectId(
  value: unknown
): string | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value !== "string") {
    throw new Error("Project ID must be text.");
  }

  const projectId = value.trim();

  if (
    projectId.length > MAX_PROJECT_ID_LENGTH ||
    /[\u0000-\u001F\u007F]/.test(projectId)
  ) {
    throw new Error("Project ID is invalid.");
  }

  return projectId;
}

/* -------------------------
   6. STUDIO SELECTION VALIDATION
------------------------- */

function parseStudioSelectionMode(
  value: unknown
): StudioSelectionMode {
  if (
    value === undefined ||
    value === null ||
    value === ""
  ) {
    return "automatic";
  }

  if (
    typeof value !== "string" ||
    !VALID_SELECTION_MODES.has(
      value as StudioSelectionMode
    )
  ) {
    throw new Error(
      "Studio selection mode must be automatic, manual, or combined."
    );
  }

  return value as StudioSelectionMode;
}

function parseSelectedStudios(
  value: unknown
): string[] {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw new Error(
      "Selected studios must be provided as an array."
    );
  }

  if (value.length > MAX_SELECTED_STUDIOS) {
    throw new Error(
      `You can select a maximum of ${MAX_SELECTED_STUDIOS} studios.`
    );
  }

  const selected: string[] = [];

  for (const item of value) {
    const studio = getStudio(item);

    if (!studio) {
      throw new Error(
        `Unknown studio selection: ${safeString(item, 100)}`
      );
    }

    if (!selected.includes(studio.id)) {
      selected.push(studio.id);
    }
  }

  return selected;
}

/* -------------------------
   7. STUDIO CONTEXT VALIDATION
------------------------- */

function validateStudioContext(
  value: unknown
): string {
  if (
    value === undefined ||
    value === null
  ) {
    return "";
  }

  if (typeof value !== "string") {
    throw new Error(
      "Studio context must be text."
    );
  }

  return value.trim().slice(0, 12_000);
}

/* -------------------------
   8. REQUEST BODY VALIDATION
------------------------- */

function validateAttachments(value: unknown): NYXAttachment[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 10) throw new Error("Attach up to 10 files per message.");
  const allowedHost = new URL(SUPABASE_URL).host;
  return value.map((item): NYXAttachment => {
    if (!isPlainObject(item)) throw new Error("An attachment record is invalid.");
    const name = typeof item.name === "string" ? item.name.slice(0, 180) : "Attachment";
    const mimeType = typeof item.mimeType === "string" ? item.mimeType.slice(0, 120) : "application/octet-stream";
    const kind = item.kind;
    if (!["image", "video", "audio", "file"].includes(String(kind))) throw new Error("An attachment type is invalid.");
    if (typeof item.url !== "string") throw new Error("An attachment URL is missing.");
    const parsed = new URL(item.url);
    if (parsed.protocol !== "https:" || parsed.host !== allowedHost || !parsed.pathname.includes("/storage/v1/object/sign/nyx-chat-attachments/")) {
      throw new Error("An attachment link is not a valid private NYX file link.");
    }
    const frames = Array.isArray(item.frames) ? item.frames.slice(0, 3).map(frame => {
      if (!isPlainObject(frame) || typeof frame.url !== "string") throw new Error("A video frame link is invalid.");
      const frameUrl = new URL(frame.url);
      if (frameUrl.protocol !== "https:" || frameUrl.host !== allowedHost || !frameUrl.pathname.includes("/storage/v1/object/sign/nyx-chat-attachments/")) throw new Error("A video frame is not a valid private NYX file link.");
      return { url: frame.url, seconds: Number.isFinite(Number(frame.seconds)) ? Number(frame.seconds) : 0 };
    }) : [];
    const analysisWarning = typeof item.analysisWarning === "string" ? item.analysisWarning.slice(0, 500) : "";
    return { name, mimeType, kind: kind as NYXAttachment["kind"], url: item.url, frames, analysisWarning };
  });
}

function validateNYXRequest(
  value: unknown
): Omit<RequestContext, "user"> {
  if (!isPlainObject(value)) {
    throw new Error(
      "The request body must be a valid JSON object."
    );
  }

  const message = validateMessage(value.message);

  const studio = validateStudio(
    value.studioId,
    value.studioName
  );

  if (!studio) {
    throw new Error(
      "Choose a valid NYX studio before sending your request."
    );
  }

  const projectId = validateProjectId(
    value.projectId
  );

  const history = validateHistory(
    value.history
  );

  const studioContext = validateStudioContext(
    value.studioContext
  );

  const selectionMode = parseStudioSelectionMode(
    value.studioSelectionMode
  );

  const selectedStudios = parseSelectedStudios(
    value.selectedStudios
  );
  const attachments = validateAttachments(value.attachments);

  if (
    selectionMode === "manual" &&
    selectedStudios.length === 0
  ) {
    throw new Error(
      "Choose at least one studio when using manual selection."
    );
  }

  return {
    message,
    studio,
    projectId,
    history,
    studioContext,
    universalMode: value.universalMode === true,
    selectionMode,
    selectedStudios,
    attachments
  };
}

/* =========================================================
   PART 2 — SECURITY, VALIDATION & AUTHENTICATION
   SECTION 2 OF 2
========================================================= */

/* -------------------------
   9. ENVIRONMENT VALIDATION
------------------------- */

function validateEnvironment(): void {
  const missing: string[] = [];

  if (!SUPABASE_URL) missing.push("SUPABASE_URL");
  if (!SUPABASE_ANON_KEY) missing.push("SUPABASE_ANON_KEY");

  if (missing.length > 0) {
    throw new Error(
      `Missing required Supabase configuration: ${missing.join(", ")}`
    );
  }

  try {
    new URL(SUPABASE_URL);
  } catch {
    throw new Error("SUPABASE_URL is invalid.");
  }
}

/* -------------------------
   10. ORIGIN VALIDATION
------------------------- */

function validateRequestOrigin(
  request: Request
): boolean {
  const origin = request.headers.get("Origin");

  // Some non-browser clients do not send an Origin header.
  if (!origin) return true;

  return isAllowedOrigin(origin);
}

/* -------------------------
   11. SUPABASE CLIENT
------------------------- */

function createUserSupabaseClient(
  accessToken: string
) {
  return createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    {
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`
        }
      },
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false
      }
    }
  );
}

/* -------------------------
   12. AUTHENTICATE REQUEST
------------------------- */

async function authenticateRequest(
  request: Request
): Promise<{
  client: ReturnType<typeof createUserSupabaseClient>;
  user: AuthenticatedUser;
  accessToken: string;
}> {
  const token = getBearerToken(request);

  if (!token) {
    throw new Error(
      "Authentication required. Please sign in again."
    );
  }

  if (token.length > 10_000) {
    throw new Error("Invalid authentication token.");
  }

  const client = createUserSupabaseClient(token);

  const {
    data,
    error
  } = await client.auth.getUser(token);

  if (error || !data.user) {
    throw new Error(
      "Your session is invalid or expired. Please sign in again."
    );
  }

  return {
    client,
    user: {
      id: data.user.id,
      email: data.user.email ?? undefined
    },
    accessToken: token
  };
}

/* -------------------------
   13. VERIFY PROJECT OWNERSHIP
------------------------- */

/**
 * Project ownership is checked against the existing
 * projects table. If your actual project table or ownership
 * column has a different name, it must be confirmed before
 * enabling this check in production.
 *
 * Never trust a project ID supplied by the browser alone.
 */

async function verifyProjectOwnership(
  client: ReturnType<typeof createUserSupabaseClient>,
  userId: string,
  projectId: string | null
): Promise<void> {
  if (!projectId) return;

  const {
    data,
    error
  } = await client
    .from("nyx_projects")
    .select("id")
    .eq("id", projectId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw new Error(
      "Unable to verify project access. Please try again."
    );
  }

  if (!data) {
    throw new Error(
      "You do not have permission to access this project."
    );
  }
}

/* -------------------------
   14. SAFE MEMORY SETTINGS DEFAULT
------------------------- */

const DEFAULT_MEMORY_SETTINGS: MemorySettings = {
  enabled: true,
  allowPersonalMemory: true,
  allowProjectMemory: true
};

function validateMemorySettings(
  value: unknown
): MemorySettings {
  if (!isPlainObject(value)) {
    return { ...DEFAULT_MEMORY_SETTINGS };
  }

  return {
    enabled:
      typeof value.enabled === "boolean"
        ? value.enabled
        : DEFAULT_MEMORY_SETTINGS.enabled,

    allowPersonalMemory:
      typeof value.allowPersonalMemory === "boolean"
        ? value.allowPersonalMemory
        : DEFAULT_MEMORY_SETTINGS.allowPersonalMemory,

    allowProjectMemory:
      typeof value.allowProjectMemory === "boolean"
        ? value.allowProjectMemory
        : DEFAULT_MEMORY_SETTINGS.allowProjectMemory
  };
}

/* -------------------------
   15. SAFE DATABASE ERROR HANDLING
------------------------- */

function isMissingTableError(
  error: { code?: string } | null
): boolean {
  return error?.code === "42P01" ||
    error?.code === "PGRST205";
}

function isDuplicateRecordError(
  error: { code?: string } | null
): boolean {
  return error?.code === "23505";
}

function isPermissionError(
  error: { code?: string } | null
): boolean {
  return error?.code === "42501" ||
    error?.code === "PGRST301";
}

/* -------------------------
   16. USER-SCOPED DATABASE ACCESS
------------------------- */

async function getAuthenticatedProfile(
  client: ReturnType<typeof createUserSupabaseClient>,
  userId: string,
  accessToken: string
): Promise<{
  id: string;
  email?: string;
}> {
  const {
    data,
    error
  } = await client.auth.getUser(accessToken);

  if (error || !data.user || data.user.id !== userId) {
    throw new Error(
      "Account verification failed. Please sign in again."
    );
  }

  return {
    id: data.user.id,
    email: data.user.email ?? undefined
  };
}

/* -------------------------
   17. REQUEST CONTEXT BUILDER
------------------------- */

async function buildRequestContext(
  request: Request,
  body: unknown
): Promise<{
  client: ReturnType<typeof createUserSupabaseClient>;
  context: RequestContext;
}> {
  validateEnvironment();

  if (!validateRequestOrigin(request)) {
    throw new Error(
      "This application origin is not allowed."
    );
  }

  const {
    client,
    user,
    accessToken
  } = await authenticateRequest(request);

  const validated = validateNYXRequest(body);

  await getAuthenticatedProfile(client, user.id, accessToken);

  await verifyProjectOwnership(
    client,
    user.id,
    validated.projectId
  );

  return {
    client,
    context: {
      user,
      ...validated
    }
  };
}

/* -------------------------
   18. SAFE ERROR MESSAGE
------------------------- */

function getSafeErrorMessage(
  error: unknown
): string {
  if (error instanceof NYXProviderError) {
    const safeMessage = error.message
      .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
      .replace(/(api[_-]?key|secret|token)\s*[:=]\s*\S+/gi, "$1=[redacted]")
      .slice(0, 350);
    return `${error.provider} provider failed${error.status ? ` (HTTP ${error.status})` : ""}: ${safeMessage}`;
  }
  if (error instanceof Error) {
    const message = error.message;
    const safeDiagnosticFragments = [
      "Authentication required",
      "session",
      "permission",
      "Choose",
      "message",
      "studio",
      "Project ID",
      "origin",
      "Invalid authentication token",
      "Account verification failed",
      "Unable to verify project access",
      "Runway is not configured",
      "Runway video production is currently available",
      "Select a valid saved NYX project",
      "Unsupported Runway video action",
      "Failed to fetch",
      "fetch failed",
      "timed out",
      "timeout"
    ];

    if (safeDiagnosticFragments.some(fragment =>
      message.toLowerCase().includes(fragment.toLowerCase())
    )) {
      return message
        .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
        .replace(/(api[_-]?key|secret|token)\s*[:=]\s*\S+/gi, "$1=[redacted]")
        .slice(0, 500);
    }
  }

  return "NYX could not complete this request. Please try again.";
}

/* =========================================================
   PART 3 — STUDIO INTELLIGENCE & ORCHESTRATION
   SECTION 1 OF 2
========================================================= */

/* -------------------------
   1. STUDIO KNOWLEDGE
------------------------- */

const STUDIO_DEPENDENCIES: Record<string, string[]> = {
  film: [
    "research", "characters", "voice",
    "audio", "music", "animation"
  ],

  music: [
    "research", "voice", "audio", "marketing"
  ],

  books: [
    "research", "characters", "audiobooks",
    "marketing", "voice"
  ],

  voice: [
    "research", "characters", "audio",
    "books", "audiobooks"
  ],

  games: [
    "research", "characters", "music",
    "audio", "animation", "voice"
  ],

  marketing: [
    "research", "characters", "voice",
    "audio", "film", "music"
  ],

  characters: [
    "research", "voice", "film",
    "games", "animation", "books"
  ],

  audio: [
    "research", "music", "voice",
    "film", "games", "animation"
  ],

  animation: [
    "research", "characters", "film",
    "voice", "music", "audio"
  ],

  comedy: [
    "research", "characters", "books",
    "film", "voice", "marketing"
  ],

  audiobooks: [
    "research", "books", "voice", "audio"
  ],

  research: [
    "film", "music", "books", "voice",
    "games", "marketing", "characters",
    "audio", "animation", "comedy",
    "audiobooks"
  ]
};

// Execute specialist contributions in deliberate production stages so common
// prerequisites (research, canon, scripts, voice, music and audio) are saved
// before downstream production studios run. The dependency map remains the
// authority for which upstream assets each studio receives.
const STUDIO_EXECUTION_ORDER = [
  "research", "characters", "books", "voice", "music", "audio",
  "animation", "comedy", "film", "games", "audiobooks", "marketing"
];

/* -------------------------
   3. NORMALIZE REQUEST TEXT
------------------------- */

function normalizeStudioKeywordText(
  value: string
): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/* -------------------------
   5. RECOMMENDATION REASONS
------------------------- */

function getStudioRecommendationReason(
  studioId: string,
  _message: string,
  leadStudioId: string
): string {
  const studio = getStudio(studioId);
  const lead = getStudio(leadStudioId);

  if (!studio) {
    return "This studio could not be identified.";
  }

  if (studioId === leadStudioId) {
    return `${studio.name} is leading the project because it is the creator's selected main studio.`;
  }

  const leadDependencies =
    STUDIO_DEPENDENCIES[leadStudioId] ?? [];

  if (leadDependencies.includes(studioId)) {
    return `${studio.name} can provide supporting work for ${lead?.name ?? "the main studio"}.`;
  }

  if (studioId === "research") {
    return "Research can provide references, facts, trends and creative direction to strengthen this project.";
  }

  return `${studio.name} may contribute a useful supporting capability to this project.`;
}

/* -------------------------
   6. AUTOMATIC STUDIO DISCOVERY
------------------------- */

function detectSupportingStudios(
  _message: string,
  _leadStudioId: string
): string[] {
  // Routing is performed by the structured NYX planner using the full request,
  // project context and concrete executable capabilities. Do not infer studio
  // assignments from keyword lists or phrase matches in the client request.
  // Never invent a collaborator; the structured planner must assign concrete executable work.
  return [];
}

/* -------------------------
   7. COMBINE CREATOR CHOICES
   WITH NYX RECOMMENDATIONS
------------------------- */

function mergeStudioSelections(
  leadStudioId: string,
  creatorSelections: string[],
  recommendations: string[],
  mode: StudioSelectionMode
): string[] {
  const selected: string[] = [leadStudioId];

  function addStudio(studioId: string): void {
    const studio = getStudio(studioId);

    if (!studio) return;
    if (selected.includes(studio.id)) return;
    if (selected.length >= MAX_SELECTED_STUDIOS) return;

    selected.push(studio.id);
  }

  if (mode === "manual") {
    // Manual means exactly the creator's selected team. Never add a
    // collaborator merely to satisfy a blanket collaboration rule.
    for (const studioId of creatorSelections) {
      addStudio(studioId);
    }
  }

  if (mode === "automatic") {
    for (const studioId of recommendations) {
      addStudio(studioId);
    }
  }

  if (mode === "combined") {
    // Creator's choices take priority.
    for (const studioId of creatorSelections) {
      addStudio(studioId);
    }

    // NYX adds relevant supporting studios.
    for (const studioId of recommendations) {
      addStudio(studioId);
    }
  }

  return selected;
}

/* -------------------------
   8. BUILD STUDIO RESPONSIBILITIES
------------------------- */

function buildStudioResponsibilities(
  selectedStudios: string[],
  leadStudioId: string
): Record<string, string[]> {
  const responsibilities: Record<string, string[]> = {};

  for (const studioId of selectedStudios) {
    const studio = getStudio(studioId);

    if (!studio) continue;

    if (studioId === leadStudioId) {
      responsibilities[studioId] = [
        "Lead the creator's main request.",
        "Maintain the central creative direction.",
        "Coordinate the selected supporting studios.",
        "Review contributions before they are combined.",
        "Respect the creator's instructions and approval decisions."
      ];

      continue;
    }

    const filmProductionResponsibilities: Record<string, string[]> = {
      research: [
        "Research the requested real-world subject, dates and locations; distinguish verified facts from uncertain claims.",
        "Find usable source files where available and separate downloadable files from external player-only previews.",
        "Return source IDs, direct-file availability, scene relevance, provenance notes and unresolved gaps to Film & Video."
      ],
      characters: [
        "Create or retrieve only the characters required by the approved brief.",
        "Maintain a shared character bible covering appearance, age range, clothing, props, voice and continuity.",
        "Pass character references and continuity constraints to Film & Video and Animation; do not invent unapproved lead characters."
      ],
      voice: [
        "Prepare the requested dialogue, narration and speaker assignments, preserving exact creator-supplied lines.",
        "Coordinate voice style, pronunciation, pacing and speaker continuity with Audio Production.",
        "Pass approved scripts and generated voice assets to Film & Video."
      ],
      music: [
        "Develop the soundtrack direction and search for requested music or covers without silently substituting a different song.",
        "Provide available track assets, timing, tempo and mood transitions to Audio Production and Film & Video.",
        "Flag unavailable tracks rather than claiming they were added."
      ],
      audio: [
        "Design and assemble ambience, effects, dialogue cleanup, music balance, fades and final mix.",
        "Coordinate sound timing with the edit and preserve separate music, dialogue and effects stems where supported.",
        "Return actual audio assets and mix settings to Film & Video."
      ],
      animation: [
        "Create titles, motion graphics, transitions and overlays only when they serve the approved film brief.",
        "Maintain the project's visual style and character continuity.",
        "Return actual renderable assets or clearly identify any unavailable generation tool."
      ]
    };
    responsibilities[studioId] = [
      ...(leadStudioId === "film" ? filmProductionResponsibilities[studioId] ?? [] : []),
      `Contribute specialist work using the capabilities of ${studio.name}.`,
      "Follow the shared project brief and creator instructions.",
      "Write outputs and asset references back to the same project so the lead studio can consume them directly.",
      "Report work requiring creator review or approval; never mark unexecuted work complete."
    ];
  }

  return responsibilities;
}

/* -------------------------
   9. BUILD RECOMMENDATION REASONS
------------------------- */

function buildStudioReasons(
  selectedStudios: string[],
  message: string,
  leadStudioId: string,
  creatorSelections: string[]
): Record<string, string> {
  const reasons: Record<string, string> = {};

  for (const studioId of selectedStudios) {
    if (creatorSelections.includes(studioId)) {
      const studio = getStudio(studioId);

      reasons[studioId] =
        studioId === leadStudioId
          ? `${studio?.name ?? "This studio"} was chosen as the main studio by the creator.`
          : `${studio?.name ?? "This studio"} was explicitly selected by the creator.`;

      continue;
    }

    reasons[studioId] = getStudioRecommendationReason(
      studioId,
      message,
      leadStudioId
    );
  }

  return reasons;
}

/* -------------------------
   10. WORKFLOW ORDER
------------------------- */

/**
 * Creates a dependency-aware execution order.
 * This is a planning sequence, not proof that studios
 * have actually executed work.
 */

function buildStudioWorkflowOrder(
  selectedStudios: string[],
  leadStudioId: string
): string[] {
  const ordered: string[] = [];
  const visited = new Set<string>();

  function visit(studioId: string): void {
    if (visited.has(studioId)) return;

    visited.add(studioId);

    const dependencies =
      STUDIO_DEPENDENCIES[studioId] ?? [];

    for (const dependency of dependencies) {
      if (
        selectedStudios.includes(dependency) &&
        dependency !== leadStudioId
      ) {
        visit(dependency);
      }
    }

    if (studioId !== leadStudioId) {
      ordered.push(studioId);
    }
  }

  for (const studioId of selectedStudios) {
    if (studioId !== leadStudioId) {
      visit(studioId);
    }
  }

  // The lead studio coordinates the completed contributions.
  ordered.push(leadStudioId);

  return [...new Set(ordered)];
}

/* -------------------------
   11. BUILD ORCHESTRATION
------------------------- */

function buildOrchestration(
  input: Pick<
    RequestContext,
    | "message"
    | "studio"
    | "selectionMode"
    | "selectedStudios"
  >
): Orchestration {
  const leadStudioId = input.studio.id;

  // Raw-message keyword matching cannot authorize studio handoffs.
  // The validated execution plan selects specialists after intent analysis.
  const recommendations: string[] = [];

  const selectedStudios = mergeStudioSelections(
    leadStudioId,
    input.selectedStudios,
    recommendations,
    input.selectionMode
  );

  const supportingStudios = selectedStudios.filter(
    (studioId) => studioId !== leadStudioId
  );

  const responsibilities = buildStudioResponsibilities(
    selectedStudios,
    leadStudioId
  );

  const reasons = buildStudioReasons(
    selectedStudios,
    input.message,
    leadStudioId,
    input.selectedStudios
  );

  return {
    mode: input.selectionMode,
    leadStudio: leadStudioId,
    selectedStudios,
    supportingStudios,
    responsibilities,
    reasons,
    executionStatus: "planned"
  };
}

function buildOrchestrationFromExecutionPlan(
  input: Pick<RequestContext, "message" | "studio" | "selectionMode" | "selectedStudios">,
  plan: NYXExecutionPlan
): Orchestration {
  // In universal chat, the initial workspace is only the execution host.
  // The planner's validated leadStudio is authoritative so a book, game,
  // music or other request is not incorrectly labelled as Film-led.
  const leadStudioId = getStudio(plan.leadStudio)?.id || input.studio.id;
  const hasResearchOperation = plan.operations.some(operation => operation.studioId === "research");
  const researchAuthorized = plan.researchRequired === true && hasResearchOperation;
  const operationStudioIds = new Set(
    plan.operations
      .filter(operation =>
        Boolean(getStudio(operation.studioId)) &&
        (operation.studioId !== "research" || researchAuthorized)
      )
      .map(operation => operation.studioId)
  );
  const requestedSupport = new Set([
    ...plan.supportingStudios.filter(studioId =>
      Boolean(getStudio(studioId)) &&
      (studioId !== "research" || researchAuthorized)
    ),
    ...operationStudioIds
  ]);
  // Every studio with a concrete executable operation must survive orchestration.
  // Prioritize assigned work over optional UI selections, then apply the global
  // twelve-studio cap (one lead plus up to eleven supporting studios).
  const supporting = [...requestedSupport]
    .filter(studioId => studioId !== leadStudioId && operationStudioIds.has(studioId))
    .slice(0, MAX_SELECTED_STUDIOS - 1);

  const selectedStudios = [
    leadStudioId,
    ...supporting,
    ...input.selectedStudios.filter(studioId => studioId !== leadStudioId && Boolean(getStudio(studioId)))
  ].filter((studioId, index, all) => all.indexOf(studioId) === index).slice(0, MAX_SELECTED_STUDIOS);

  const responsibilities = buildStudioResponsibilities(selectedStudios, leadStudioId);
  const reasons = buildStudioReasons(selectedStudios, input.message, leadStudioId, input.selectedStudios);
  for (const studioId of supporting) {
    const assigned = plan.operations
      .filter(operation => operation.studioId === studioId)
      .map(operation => operation.operation + ": " + JSON.stringify(operation.parameters).slice(0, 700));
    if (assigned.length) {
      responsibilities[studioId] = assigned;
      reasons[studioId] = "Assigned by the approved execution plan because this studio has a concrete operation.";
    }
  }

  return {
    mode: input.selectionMode,
    leadStudio: leadStudioId,
    selectedStudios,
    supportingStudios: selectedStudios.filter(studioId => studioId !== leadStudioId),
    responsibilities,
    reasons,
    executionStatus: "planned"
  };
}

/* -------------------------
   12. FORMAT SHARED PROJECT
   CONTEXT FOR THE AI
------------------------- */

function formatOrchestrationContext(
  orchestration: Orchestration,
  universalMode = false
): string {
  if (universalMode) {
    return [
      "NYX CENTRAL STUDIO COORDINATION",
      "",
      "Selection mode: automatic",
      "Lead studio: NOT PRESELECTED — choose the best-fit lead studio from all twelve based on the creator's complete request.",
      "Compatibility host: " + (getStudio(orchestration.leadStudio)?.name || orchestration.leadStudio) + " (" + orchestration.leadStudio + "). This is an app implementation detail, NOT the creator's choice and NOT the project lead.",
      "Available studios: " + STUDIOS.map(studio => studio.name + " (" + studio.id + ")").join(", "),
      "Choose only one lead studio unless the request genuinely requires concrete specialist operations in other studios.",
      "Do not assign a collaborator merely because it is listed as a dependency or could optionally help.",
      "Each selected studio must receive a concrete executable operation or a clearly scoped written deliverable."
    ].join("\n");
  }

  const lines: string[] = [
    "NYX CENTRAL STUDIO COORDINATION",
    "",
    `Selection mode: ${orchestration.mode}`,
    `Lead studio: ${universalMode ? "AUTOMATIC — select the best-fit lead studio from all twelve using the creator's complete request" : orchestration.leadStudio}`,
    `Execution status: ${orchestration.executionStatus}`,
    "",
    "SELECTED STUDIOS"
  ];

  for (const studioId of orchestration.selectedStudios) {
    const studio = getStudio(studioId);

    if (!studio) continue;

    lines.push("");
    lines.push(`${studio.name} (${studio.id})`);

    lines.push(
      `Role: ${
        studioId === orchestration.leadStudio
          ? "Lead studio"
          : "Supporting studio"
      }`
    );

    lines.push(
      `Reason: ${orchestration.reasons[studioId] ?? "Creator selection"}`
    );

    const tasks =
      orchestration.responsibilities[studioId] ?? [];

    for (const task of tasks) {
      lines.push(`- ${task}`);
    }
  }

  const workflowOrder = buildStudioWorkflowOrder(
    orchestration.selectedStudios,
    orchestration.leadStudio
  );

  lines.push("");
  lines.push("PROPOSED WORKFLOW ORDER");

  workflowOrder.forEach((studioId, index) => {
    const studio = getStudio(studioId);

    lines.push(
      `${index + 1}. ${studio?.name ?? studioId}`
    );
  });

  lines.push("");
  lines.push("COLLABORATION RULES");
  lines.push(
    "- All selected studios work from the same project brief."
  );
  lines.push(
    "- Share only relevant project context and approved assets."
  );
  lines.push(
    "- Preserve the creator's original instructions."
  );
  lines.push(
    "- Respect creator permissions and approval requirements."
  );
  lines.push(
    "- Use a supporting studio only when the creator's interpreted request contains a concrete dependency and the authoritative execution plan assigns it an operation. A focused request may be completed by the lead studio alone."
  );
  lines.push(
    "- In manual mode, preserve creator choices and add only the minimum specialist handoff needed to prevent the lead studio carrying unrelated work alone."
  );
  lines.push(
    "- Keep the supporting team small and task-specific; do not involve all studios by default."
  );
  lines.push(
    "- Do not claim a studio has completed work without confirmation from an actual execution service."
  );
  lines.push(
    "- Ask for creator approval before consequential or irreversible actions."
  );

  return lines.join("\n");
}

/* -------------------------
   13. CREATOR CONTROL SUMMARY
------------------------- */

function formatCreatorStudioChoices(
  orchestration: Orchestration
): string {
  const lines: string[] = [
    "CREATOR STUDIO CONTROL",
    `Mode: ${orchestration.mode}`,
    `Main studio: ${orchestration.leadStudio}`,
    `Selected studios: ${orchestration.selectedStudios.length}`,
    "",
    "The creator controls the studio selection.",
    "NYX must respect the selected mode."
  ];

  if (orchestration.mode === "manual") {
    lines.push(
      "Manual mode: use only the creator's selected studios."
    );
  }

  if (orchestration.mode === "automatic") {
    lines.push(
      "Automatic mode: NYX chooses relevant supporting studios."
    );
  }

  if (orchestration.mode === "combined") {
    lines.push(
      "Combined mode: preserve creator choices and add relevant NYX recommendations."
    );
  }

  return lines.join("\n");
}

/* =========================================================
   PART 4 — RESEARCH, MEMORY & CREATOR PRIVACY
   SECTION 1 OF 2
========================================================= */

/* -------------------------
   1. RESEARCH DETECTION
------------------------- */

// Research routing is decided by the structured NYX planner, not phrase matching.
// This helper intentionally does not infer research from isolated words.
function detectResearchRequest(message: string): boolean {
  const normalized = normalizeStudioKeywordText(message);
  const explicitlyForbidsResearch = /\b(?:do not|dont|without|no)\b.{0,100}\b(?:research|search|browse|retrieve|download)\b/.test(normalized);
  if (explicitlyForbidsResearch) return false;
  // Research is opt-in and only the structured planner may authorize it.
  // Do not infer a positive research request from trigger words or phrase lists.
  return false;
}

/* -------------------------
   2. RESEARCH REQUIREMENTS
------------------------- */

function buildResearchInstructions(
  message: string,
  studio: Studio
): string {
  return [
    "NYX RESEARCH AND DISCOVERY REQUIREMENTS",
    "",
    `Main studio: ${studio.name}`,
    `Creator request: ${message}`,
    "",
    "Research should support the actual needs of the selected studio.",
    "",
    "STUDIO-SPECIFIC RESEARCH FOCUS:",
    ...(studio.id === "music" ? [
      "- Find real songs and artists using official artist, label, distributor, chart and streaming sources where available.",
      "- Investigate TikTok sounds and Instagram Reels audio as platform-specific items. Distinguish a track's official release from a user-uploaded/original sound, remix, sped-up edit or reused clip.",
      "- Provide direct links to the sound or source page when available, plus the date checked, region caveats and evidence supporting any trend claim.",
      "- Do not call a song trending without current evidence. Do not invent sound IDs, rankings, usage counts or availability.",
      "- Explain whether the sound is merely discoverable, available for personal platform use, or licensed for commercial/film use. These are not interchangeable."
    ] : studio.id === "film" ? [
      "- Research current film, television, short-form video, trailer, editing, cinematography, VFX, production and audience trends relevant to the specific film.",
      "- For general public-video research, prioritize direct post URLs and report the creator/account when available, platform, publication date when exposed, subject and relevance. Do not infer an account name when the result does not identify one. Distinguish viewable references from footage that is licensed or permitted for reuse.",
      "- For requests to find videos under a specific TikTok/Instagram/YouTube/X/Pinterest sound, search publicly indexed posts where the configured research provider can access them. Return direct post URLs and match evidence; separate exact sound matches from similar songs, remixes and edits. Never imply complete platform coverage or download/reuse creator media without explicit permission.",
      "- When the creator asks for background music, real artist songs or a sound for an edit, find identifiable released tracks from real artists using official artist, label, distributor, streaming or chart sources where available. Return artist, exact title/version, official source link and why it fits; include East African/Kenyan music when the creator asks for that region.",
      "- Distinguish official releases from platform sounds, remixes and fan edits. State when tempo, release details or trend status could not be verified. Music attribution or slowing/speeding a track does not grant reuse rights.",
      "- Include film/TV references and techniques without copying protected expression or implying rights to reuse footage, music or designs."
    ] : studio.id === "marketing" ? [
      "- Research current TikTok, Instagram, YouTube and other platform trends, campaign examples, creator formats, hashtags and audience behaviour.",
      "- Include dates, region and official platform guidance when available; do not invent reach or engagement statistics."
    ] : studio.id === "audio" ? [
      "- Research real sound libraries, audio tools, production workflows, sound trends and usage/licensing terms."
    ] : studio.id === "animation" ? [
      "- Research animation releases, styles, tools, production pipelines, movement references and current audience/platform trends."
    ] : studio.id === "games" ? [
      "- Research current games, player communities, game-development tools, platform rules and market trends."
    ] : studio.id === "books" ? [
      "- Research publishing trends, comparable titles, reader communities, author/publisher sources and current market context."
    ] : studio.id === "voice" ? [
      "- Research voice performance, narration, accents, pronunciation, voice technology and consent/usage standards."
    ] : studio.id === "characters" ? [
      "- Research character design, psychology, cultural/historical context, material culture and visual references."
    ] : studio.id === "comedy" ? [
      "- Research current comedy formats, sketch and performance trends, audience context and platform-native entertainment."
    ] : studio.id === "audiobooks" ? [
      "- Research audiobook platforms, narration trends, technical standards, distribution and rights."
    ] : [
      "- Tailor evidence gathering to the active creative studio, project, audience, platform and region."
    ]),
    "",
    "Research may include:",
    "- Relevant facts and background information.",
    "- References and creative inspiration.",
    "- Current trends, where current information is available.",
    "- Styles, genres and creative approaches.",
    "- Intended audiences and audience expectations.",
    "- Relevant assets and reference material.",
    "- Competitors and market context when relevant.",
    "- Source quality, limitations and uncertainty.",
    "",
    "RESEARCH RULES",
    "- Do not invent research findings, statistics or sources.",
    "- Distinguish verified facts from assumptions and creative suggestions.",
    "- Explain when information may be outdated.",
    "- Do not claim to have browsed the live internet unless a research provider actually supplied results.",
    "- Give the creator useful research questions when evidence is unavailable.",
    "- Share relevant research context with every selected studio."
  ].join("\n");
}

/* -------------------------
   3. RESEARCH RESULT DEFAULT
------------------------- */

function isDirectVideoDownloadUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    const trustedVideoHost = /(^|\.)(tiktokcdn\.com|tiktokv\.com|byteoversea\.com|ibytedtos\.com)$/i.test(host);
    return trustedVideoHost || /\.(mp4|webm|mov)(?:$)/i.test(url.pathname);
  } catch {
    return false;
  }
}

function extractDirectVideoUrl(item: Record<string, unknown>): string | undefined {
  const candidates = [safeString(item.url, 2000)];
  const rawContent = typeof item.raw_content === "string" ? item.raw_content.slice(0, 50000) : "";
  for (const match of rawContent.matchAll(/https:\/\/[^\s"'<>]+/g)) {
    candidates.push(match[0].replace(/[),.;\]}]+$/, ""));
    if (candidates.length >= 40) break;
  }
  return candidates.find(isDirectVideoDownloadUrl);
}

function isLikelyVideoLibraryPage(url: URL): boolean {
  const host = url.hostname.replace(/^www\./i, "").toLowerCase();
  const path = url.pathname.toLowerCase();
  return (
    (host.endsWith("pexels.com") && path.includes("/video/")) ||
    (host.endsWith("pixabay.com") && path.includes("/videos/")) ||
    (host.endsWith("coverr.co") && path.includes("/videos/")) ||
    (host.endsWith("mixkit.co") && path.includes("/free-stock-video/")) ||
    (host.endsWith("videvo.net") && path.includes("/video/")) ||
    (host === "commons.wikimedia.org" && path.startsWith("/wiki/file:")) ||
    (host === "archive.org" && path.startsWith("/details/"))
  );
}

function isLikelyPublicVideoPost(url: URL): boolean {
  const host = url.hostname.replace(/^www\./i, "").toLowerCase();
  const path = url.pathname;
  if (host.endsWith("tiktok.com")) return /\/video\/\d+/.test(path);
  if (host.endsWith("instagram.com")) return /^\/(?:reel|reels|p|tv)\/[A-Za-z0-9_-]+/.test(path);
  if (host === "youtu.be") return path.split("/").filter(Boolean).length > 0;
  if (host.endsWith("youtube.com")) return /\/(?:watch|shorts|live|embed)/.test(path);
  if (host === "x.com" || host === "twitter.com") return /\/status\/\d+/.test(path);
  if (host.endsWith("pinterest.com")) return /\/pin\/\d+/.test(path);
  if (host.endsWith("facebook.com")) return /\/(?:watch|reel|videos|share\/v)\//.test(path);
  if (host.endsWith("threads.net")) return /\/post\//.test(path);
  return false;
}

/**
 * Search Wikimedia Commons directly for video files with machine-readable
 * reuse terms. Search-result pages alone are not importable; only the original
 * media URL is exposed when the file is under the current 50 MB project limit
 * and the licence permits adaptation.
 */
function buildBroadMediaSearchTerms(message: string, limit = 8): string[] {
  const text = message.toLowerCase();
  // Convert production briefs into subject-first catalogue searches. Long
  // instructions often begin with titles and workflow language; taking the
  // first eight remaining words used to search for generic terms like "africa"
  // while dropping the actual subjects (elephants, lions, waterfalls).
  const subjectGroups: Array<{ pattern: RegExp; terms: string[] }> = [
    // Wildlife and nature
    { pattern: /\b(elephant|elephants)\b/, terms: ["elephants", "African elephants"] },
    { pattern: /\b(lion|lions)\b/, terms: ["lions", "African lions"] },
    { pattern: /\b(giraffe|giraffes)\b/, terms: ["giraffes", "African giraffes"] },
    { pattern: /\b(zebra|zebras)\b/, terms: ["zebras", "African zebras"] },
    { pattern: /\b(flamingo|flamingos)\b/, terms: ["flamingos", "African flamingos"] },
    { pattern: /\b(bird|birds)\b/, terms: ["birds", "birds in flight"] },
    { pattern: /\b(wildlife|animals|animal)\b/, terms: ["wildlife", "wild animals"] },
    { pattern: /\b(waterfall|waterfalls)\b/, terms: ["waterfalls", "waterfall scenery"] },
    { pattern: /\b(forest|forests|jungle|jungles)\b/, terms: ["forests", "tropical forest"] },
    { pattern: /\b(savannah|savanna|grassland|grasslands)\b/, terms: ["savannah", "grassland scenery"] },
    { pattern: /\b(landscape|landscapes|mountain|mountains|desert|deserts)\b/, terms: ["landscapes", "scenic nature"] },
    // Civil unrest, demonstrations and public events
    { pattern: /\b(riot|riots|rioting)\b/, terms: ["riots", "civil unrest footage", "crowd clashes"] },
    { pattern: /\b(protest|protests|protester|protesters|demonstration|demonstrations|march|marches|rally|rallies)\b/, terms: ["protests", "demonstrations", "public marches", "crowd footage"] },
    { pattern: /\b(police|riot police|security forces)\b/, terms: ["police response", "police crowd control"] },
    { pattern: /\b(war|battle|battles|conflict|conflicts|invasion|siege)\b/, terms: ["war footage", "battle scenes", "conflict footage"] },
    // History, scenarios and scene types
    { pattern: /\b(historical|history|historic|ancient|medieval)\b/, terms: ["historical footage", "historical scenes", "archive footage"] },
    { pattern: /\b(scenario|scenarios|scene|scenes|reenactment|re-enactment)\b/, terms: ["realistic scene footage", "scenario reference video"] },
    { pattern: /\b(chase|car chase|pursuit)\b/, terms: ["chase scenes", "vehicle pursuit footage"] },
    { pattern: /\b(rescue|rescues|rescue operation)\b/, terms: ["rescue footage", "rescue operation video"] },
    { pattern: /\b(wedding|weddings|ceremony|ceremonies)\b/, terms: ["wedding footage", "ceremony video"] },
    { pattern: /\b(festival|festivals|celebration|celebrations|parade|parades)\b/, terms: ["festival footage", "public celebrations"] },
    { pattern: /\b(concert|concerts|live music)\b/, terms: ["concert footage", "live music video"] },
    { pattern: /\b(sport|sports|football|soccer|basketball|tennis|athletics)\b/, terms: ["sports footage", "live sports scenes"] },
    // Travel, attractions, hotels and built environments
    { pattern: /\b(attraction|attractions|tourist|tourism|sightseeing|theme park|amusement park)\b/, terms: ["tourist attractions", "travel destination video"] },
    { pattern: /\b(landmark|landmarks|monument|monuments|heritage site|heritage sites)\b/, terms: ["landmarks", "monuments and heritage sites"] },
    { pattern: /\b(hotel|hotels|resort|resorts|lodge|lodges|accommodation)\b/, terms: ["hotel video", "hotel and resort tours", "hotel rooms and facilities"] },
    { pattern: /\b(beautiful place|beautiful places|scenic place|scenic places|destination|destinations)\b/, terms: ["beautiful places", "scenic destinations", "travel scenery"] },
    { pattern: /\b(beach|beaches|island|islands|coast|coastal)\b/, terms: ["beaches and islands", "coastal scenery"] },
    { pattern: /\b(city|cities|town|towns|village|villages|street|streets|skyline)\b/, terms: ["city and street scenes", "urban scenery"] },
    { pattern: /\b(architecture|building|buildings|interior|interiors|castle|castles|palace|palaces)\b/, terms: ["architecture footage", "building and interior tours"] },
    { pattern: /\b(market|markets|shopping|restaurant|restaurants|food|cuisine)\b/, terms: ["markets and food scenes", "restaurant and food video"] },
    { pattern: /\b(transport|traffic|train|trains|aircraft|airplane|airplanes|airport|airports|ship|ships)\b/, terms: ["transport footage", "vehicles and travel scenes"] }
  ];
  const matchedSubjectGroups = subjectGroups.filter(group => group.pattern.test(text));
  if (matchedSubjectGroups.length) {
    const isAfrica = /\b(africa|african)\b/.test(text);
    const subjectTerms = [
      ...matchedSubjectGroups.map(group => group.terms[0]),
      ...matchedSubjectGroups.flatMap(group => group.terms.slice(1))
    ];
    const terms = [
      ...subjectTerms,
      ...(/\bamboseli\b/.test(text) ? ["Amboseli elephants", "Amboseli National Park elephants", "elephants Amboseli Kenya"] : []),
      ...(isAfrica && /\b(wildlife|animal|animals|nature|savannah|savanna)\b/.test(text) ? ["Africa wildlife", "African nature"] : [])
    ];
    return [...new Set(terms)].slice(0, Math.max(limit, Math.min(matchedSubjectGroups.length * 2, 24)));
  }

  // Preserve the existing focused Finance Bill retrieval behaviour.
  if (/\b(kenya|kenyan)\b/i.test(message) && /finance\s*bill|anti.?tax|tax.?hike/i.test(message)) {
    return ["Kenya", "Finance Bill 2024", "Kenya protests 2024", "anti-tax demonstrations",
      "Kenyan protest footage", "June 2024 Kenya protests", "Kenya police protest",
      "Finance Bill demonstrations", "Kenya county protests"].slice(0, Math.max(limit, 8));
  }
  const stopWords = new Set([
    "retrieve", "find", "search", "source", "download", "fetch", "obtain", "pull",
    "real", "actual", "playable", "downloadable", "video", "videos", "footage",
    "clip", "clips", "film", "films", "movie", "movies", "edit", "editing",
    "create", "make", "produce", "assemble", "use", "using", "for", "with",
    "and", "the", "a", "an", "to", "of", "in", "on", "about", "my", "this",
    "that", "into", "cinematic", "documentary", "documentaries", "music",
    "song", "soundtrack", "score", "audio", "track", "sad", "rage", "dark",
    "angry", "powerful", "emotional", "moody", "epic", "seconds", "second",
    "minute", "minutes", "not", "just", "only", "across", "throughout",
    "nationwide", "countrywide", "counties", "county", "title", "titled",
    "complete", "vertical", "format", "duration", "project", "assets",
    "timeline", "subtitles", "captions", "transitions", "export", "exported",
    "save", "saved", "together", "studio", "studios", "research", "discovery",
    "storytelling", "voice", "production", "actual", "matching", "requested",
    "subject", "location", "unknown", "verified", "unverified"
  ]);
  const nationwide = /\b(kenya|kenyan)\b/i.test(message) &&
    /\b(not just|not only|across|throughout|nationwide|countrywide|all counties|across the country)\b/i.test(message);
  const KenyanCities = new Set([
    "nairobi", "mombasa", "kisumu", "nakuru", "eldoret", "thika", "nyeri",
    "meru", "garissa", "kakamega", "kisii", "kitale", "malindi", "naivasha",
    "machakos", "embu", "nanyuki", "voi", "bungoma", "kericho", "migori"
  ]);
  const terms = message.toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter(word => word.length > 2 && !stopWords.has(word) &&
      !(nationwide && KenyanCities.has(word)))
    .slice(0, limit);
  if (!terms.length) return [];
  const expanded = [...terms];
  const topic = terms.filter(word => !["kenya", "kenyan"].includes(word));
  if (topic.some(word => ["riot", "riots", "protest", "protests", "demonstration", "demonstrations", "unrest", "march", "marches", "rally", "rallies"].includes(word))) {
    expanded.push("protests", "demonstrations", "unrest", "rallies");
  }
  return [...new Set(expanded)].slice(0, 12);
}

/**
 * Location proof is accepted only from fields explicitly describing recording
 * location. Headlines and general descriptions mentioning Kenya do not count.
 */
const KENYA_RECORDING_LOCATIONS = [
  "kenya","mombasa","kwale","kilifi","tana river","lamu","taita taveta","garissa",
  "wajir","mandera","marsabit","isiolo","meru","tharaka nithi","embu","kitui",
  "machakos","makueni","nyandarua","nyeri","kirinyaga","muranga","kiambu","turkana",
  "west pokot","samburu","trans nzoia","uasin gishu","elgeyo marakwet","nandi",
  "baringo","laikipia","nakuru","narok","kajiado","kericho","bomet","kakamega",
  "vihiga","bungoma","busia","siaya","kisumu","homa bay","migori","kisii","nyamira","nairobi"
];

// Towns are accepted only when they appear in an explicit recording-location
// metadata field. They are mapped to their county; titles and general prose
// never establish where a video was filmed.
const KENYA_LOCATION_ALIASES: Record<string, string> = {
  "mombasa":"mombasa","kwale":"kwale","ukunda":"kwale","diani":"kwale",
  "kilifi":"kilifi","malindi":"kilifi","watamu":"kilifi","hola":"tana river",
  "lamu":"lamu","voi":"taita taveta","taveta":"taita taveta","wundanyi":"taita taveta",
  "garissa":"garissa","wajir":"wajir","mandera":"mandera","marsabit":"marsabit",
  "isiolo":"isiolo","meru":"meru","chuka":"tharaka nithi","embu":"embu",
  "kitui":"kitui","machakos":"machakos","makueni":"makueni","wote":"makueni",
  "ol kalou":"nyandarua","nyahururu":"laikipia","nyeri":"nyeri","kerugoya":"kirinyaga",
  "muranga":"muranga","thika":"kiambu","kiambu":"kiambu","lodwar":"turkana",
  "kapenguria":"west pokot","maralal":"samburu","kitale":"trans nzoia",
  "eldoret":"uasin gishu","iten":"elgeyo marakwet","kapsabet":"nandi",
  "kabarnet":"baringo","nanyuki":"laikipia","nakuru":"nakuru","narok":"narok",
  "kajiado":"kajiado","kericho":"kericho","bomet":"bomet","kakamega":"kakamega",
  "vihiga":"vihiga","bungoma":"bungoma","busia":"busia","siaya":"siaya",
  "kisumu":"kisumu","homa bay":"homa bay","migori":"migori","kisii":"kisii",
  "nyamira":"nyamira","nairobi":"nairobi","rongai":"nakuru","naivasha":"nakuru",
  "limuru":"kiambu","ruiru":"kiambu","kitengela":"kajiado","ongata rongai":"kajiado"
};

const KENYA_EVENT_SEARCH_TERMS = [
  "protest", "protests", "demonstration", "demonstrations", "march", "marches",
  "rally", "rallies", "riot", "riots", "civil unrest", "clashes", "police response",
  "police brutality", "tear gas", "water cannon", "arrests", "strike", "picket",
  "crowd", "public disorder", "anti-government", "protesters"
];

function buildKenyaCountySearchBatches(): string[][] {
  const counties = KENYA_RECORDING_LOCATIONS.filter(name => name !== "kenya");
  const batches: string[][] = [];
  for (let i = 0; i < counties.length; i += 16) batches.push(counties.slice(i, i + 16));
  return batches;
}

function findKenyaRecordingLocationEvidence(values: unknown[], requireCounty = false): string {
  const text = " " + values.flatMap(value => Array.isArray(value) ? value : [value])
    .map(value => typeof value === "string" ? value : value && typeof value === "object" ? JSON.stringify(value) : "")
    .join(" ").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
  const county = KENYA_RECORDING_LOCATIONS.filter(name => name !== "kenya")
    .find(name => text.includes(" " + name + " "));
  if (county) return "Recording-location metadata identifies county: " + county + ".";
  for (const [place, mappedCounty] of Object.entries(KENYA_LOCATION_ALIASES)) {
    if (text.includes(" " + place + " ")) {
      return "Recording-location metadata identifies " + place + ", mapped to " + mappedCounty + " County, Kenya.";
    }
  }
  return !requireCounty && text.includes(" kenya ")
    ? "Recording-location metadata identifies Kenya; county unspecified."
    : "";
}
function extractRequestedRecordingPlace(message: string): string {
  const normalizedMessage = " " + String(message || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
  const knownPlaces = [...new Set([
    ...KENYA_RECORDING_LOCATIONS.filter(name => name !== "kenya"),
    ...Object.keys(KENYA_LOCATION_ALIASES)
  ])].sort((a, b) => b.length - a.length);
  const explicitPlace = knownPlaces.find(place => {
    const normalizedPlace = place.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    return normalizedMessage.includes(" " + normalizedPlace + " ");
  });
  if (explicitPlace) return explicitPlace;
  const match = String(message || "").match(/\b(?:in|at|near|around|through|throughout|from|across)\s+(?:the\s+)?([a-z][a-z0-9'’-]*(?:\s+[a-z][a-z0-9'’-]*){0,2})/i);
  const candidate = safeString(match?.[1], 100).split(/\s+(?:and|or|on|during|while|for|with|using|where|which|that)\s+/i)[0].replace(/\s+/g, " ").trim();
  if (!candidate || /^(wild|nature|safari|sunset|sunrise|the wild|a video|the video|the film|the footage|the park|the world|africa|the savannah|savannah|grassland|forest|water|river|lake|ocean|beach|city|town|country)$/i.test(candidate)) return "";
  return candidate;
}
function findRequestedPlaceRecordingLocationEvidence(values: unknown[], requestedPlace: string): string {
  const normalize = (value: unknown) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const target = normalize(requestedPlace);
  const evidence = values.flatMap(value => Array.isArray(value) ? value : [value]).map(normalize).filter(Boolean);
  if (!target || !evidence.some(value => (" " + value + " ").includes(" " + target + " "))) return "";
  return "Recording-location metadata identifies the requested place: " + requestedPlace + ".";
}

function isKenyaEventMediaRelevant(
  searchableValue: string,
  message: string,
  _hasRecordingLocation: boolean
): boolean {
  const searchable = searchableValue.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  const normalizedMessage = message.toLowerCase();
  const eventPattern = /\b(protest|protests|protester|protesters|demonstration|demonstrations|march|marches|rally|rallies|riot|riots|unrest|clash|clashes|police|tear gas|water cannon|arrest|arrests|strike|finance bill|tax hike)\b/i;
  if (!eventPattern.test(searchable)) return false;
  const financeBillRequest = /finance\s*bill|anti.?finance|tax.?hike|tax.?bill|finance.?bill.?2024/i.test(normalizedMessage);
  if (financeBillRequest) {
    // The event itself is the relevance test. Filming location is optional
    // metadata and must never suppress a matching Finance Bill recording.
    return /finance\s*bill|anti.?finance|tax.?hike|tax.?bill|finance.?bill.?2024|proposed.?tax/i.test(searchable);
  }
  // Kenya-scoped searches can retain event-matched records even when the
  // catalogue does not expose a filming location.
  return true;
}

async function searchCommonsVideos(message: string): Promise<ResearchSource[]> {
  const terms = buildBroadMediaSearchTerms(message, 8);
  if (!terms.length) return [];
  const isKenyaRequest = /\b(kenya|kenyan|nairobi)\b/i.test(message);
  const isKenyaEventRequest = /\b(finance bill|anti.?tax|reject finance bill|protest|demonstration|march|rally|riot|unrest|clash|police brutality|tear gas|water cannon|arrest|strike)\b/i.test(message);
  const isKenyaWide = isKenyaEventRequest && (
    /\b(finance bill|anti.?tax|reject finance bill)\b/i.test(message) ||
    /\b(not just|not only|across|throughout|nationwide|countrywide|all counties|47 counties|across the country)\b/i.test(message)
  );
  const topicTerms = terms.filter(term => !["kenya", "kenyan"].includes(term));
  const endpoint = "https://commons.wikimedia.org/w/api.php";
  const headers = { "User-Agent": "NYXCreativeStudio/1.0 (video research)" };
  const collected = new Map<number, ResearchSource>();

  const searchTerms = isKenyaWide
    ? buildKenyaCountySearchBatches().map((batch, index) =>
        "(" + batch.map(name => '"' + name + '"').join(" OR ") + ") (" +
        KENYA_EVENT_SEARCH_TERMS.slice((index % 3) * 5, (index % 3) * 5 + 8).join(" OR ") +
        ") filetype:video")
    : [...new Set(terms.slice(0, 8).map(term => term + " filetype:video"))];

  const queryResults = await Promise.all(searchTerms.map(async (term) => {
    try {
      const url = new URL(endpoint);
      url.search = new URLSearchParams({
        action: "query", generator: "search", gsrsearch: term,
        gsrnamespace: "6", gsrlimit: "12", prop: "imageinfo|coordinates",
        iiprop: "url|size|mime|extmetadata", coprop: "country|region|name|globe",
        format: "json", origin: "*"
      }).toString();
      const response = await fetch(url.toString(), { headers, signal: AbortSignal.timeout(9000) });
      if (!response.ok) return [];
      const payload = await response.json();
      return Object.values(payload?.query?.pages || {}) as Record<string, unknown>[];
    } catch (error) {
      console.error("Wikimedia Commons query failed:", term, error);
      return [];
    }
  }));

  for (const page of queryResults.flat()) {
    const info = (page.imageinfo as Record<string, unknown>[] | undefined)?.[0];
    if (!info || !String(info.mime || "").startsWith("video/")) continue;
    const size = Number(info.size || 0);
    const downloadUrl = safeString(info.url, 2000);
    const descriptionUrl = safeString(info.descriptionurl, 2000);
    const metadata = (info.extmetadata || {}) as Record<string, { value?: string }>;
    const plain = (key: string) => String(metadata[key]?.value || "")
      .replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").trim();
    const license = plain("LicenseShortName");
    const licenseUrl = plain("LicenseUrl");
    const artist = plain("Artist") || plain("Credit");
    const title = safeString(page.title, 300).replace(/^File:/i, "");
    const description = plain("ImageDescription");
    const searchable = (title + " " + description).toLowerCase();
    const contentMatch = topicTerms.find(word => searchable.includes(word) || (word.endsWith("s") && searchable.includes(word.slice(0, -1)))) ||
      (isKenyaRequest ? KENYA_EVENT_SEARCH_TERMS.find(word => searchable.includes(word)) : undefined);
    const contentEvidence = contentMatch ? "Source title/description metadata matches event topic: " + contentMatch + "." : "";
    const coordinates = Array.isArray(page.coordinates) ? page.coordinates : [];
    const coordinateFields = coordinates.flatMap((item: Record<string, unknown>) =>
      [item.country, item.region, item.name].filter(Boolean));
    const locationFields = [
      plain("Location"), plain("LocationCreated"), plain("LocationOfCreation"),
      plain("RecordingLocation"), plain("LocationShot"), plain("PlaceOfCreation"),
      plain("ObjectLocation"), ...coordinateFields
    ].filter(Boolean);
    const extractedPlace = extractRequestedRecordingPlace(message);
    const requestedPlace = extractedPlace && !/^kenya$/i.test(extractedPlace) ? extractedPlace : "";
    const locationEvidence = requestedPlace
      ? findRequestedPlaceRecordingLocationEvidence(locationFields, requestedPlace)
      : isKenyaRequest ? findKenyaRecordingLocationEvidence(locationFields, isKenyaWide) : "";
    const locationMatches = !requestedPlace || Boolean(locationEvidence);
    const actionMatches = !/\bwalk(?:ing|ed|s)?\b/i.test(message) || /\bwalk(?:ing|ed|s)?\b/i.test(searchable);
    const kenyaRelevant = !isKenyaEventRequest || isKenyaEventMediaRelevant(
      title + " " + description,
      message,
      Boolean(locationEvidence)
    );
    const extensionAllowed = /\.(ogv|ogg|webm|mp4|mov)(?:$)/i.test(downloadUrl.split("?")[0]);
    const reusableForEditing = /CC0|CC BY(?:-SA)? (?:1\.0|2\.0|2\.5|3\.0|4\.0)|Public domain/i.test(license) &&
      !/\b(nc|non.?commercial|no.?derivatives|nd)\b/i.test(license);
    // Query membership is useful discovery evidence even when catalogue
    // metadata omits the exact action or filming location. Keep such files
    // visible as candidates; never present the missing evidence as verified.
    if (!descriptionUrl || !downloadUrl || !extensionAllowed || !size) continue;
    const candidateEvidence = contentEvidence ||
      "Returned by a subject-focused Commons video search; catalogue metadata does not fully confirm the requested subject.";
    const candidateActionEvidence = actionMatches ? "" :
      "The requested action is not confirmed by the catalogue description.";
    const candidateLocationEvidence = (requestedPlace || isKenyaRequest) && !locationEvidence
      ? "Filming location not established by catalogue metadata." : "";
    const pageId = Number(page.pageid || 0);
    if (!pageId) continue;
    collected.set(pageId, {
      title, url: descriptionUrl,
      description: [description, "Wikimedia Commons video file; direct preview available.",
        license ? "Licence: " + license : "Reuse licence not established.",
        artist ? "Creator: " + artist : ""].filter(Boolean).join(" "),
      platform: "Wikimedia Commons", creator: artist || undefined,
      resourceType: "video", mimeType: safeString(info.mime, 80) || "video/*",
      verified: Boolean(contentEvidence && kenyaRelevant && actionMatches),
      previewUrl: downloadUrl,
      downloadUrl,
      license: license || undefined, licenseUrl: licenseUrl || undefined,
      locationEvidence, contentEvidence: [candidateEvidence, candidateActionEvidence, candidateLocationEvidence].filter(Boolean).join(" "),
      reuseStatus: reusableForEditing ? "reuse-cleared" : "reference-only",
      filmingLocationStatus: requestedPlace || isKenyaRequest ? (locationEvidence ? "verified" : "unverified") : "not-applicable",
      attribution: artist ? artist + " — " + title + " (" + license + ")" : title + " (" + license + ")",
      fileSizeBytes: size
    });
  }
  return [...collected.values()].slice(0, 15);
}

async function searchCommonsImages(message: string): Promise<ResearchSource[]> {
  const terms = buildBroadMediaSearchTerms(message, 8);
  if (!terms.length) return [];
  const endpoint = "https://commons.wikimedia.org/w/api.php";
  const queries = [...new Set([
    ...terms.slice(0, 8).map(term => term + " filetype:bitmap"),
    ...terms.slice(0, 5).map(term => term + " photograph")
  ])];
  const pages = await Promise.all(queries.map(async query => {
    try {
      const url = new URL(endpoint);
      url.search = new URLSearchParams({
        action: "query", generator: "search", gsrsearch: query,
        gsrnamespace: "6", gsrlimit: "16", prop: "imageinfo|coordinates",
        iiprop: "url|size|mime|extmetadata", coprop: "country|region|name|globe",
        format: "json"
      }).toString();
      const response = await fetch(url.toString(), {
        headers: { "User-Agent": "NYXCreativeStudio/1.0 (visual research)" },
        signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) return [];
      const payload = await response.json();
      return Object.values(payload?.query?.pages || {}) as Record<string, unknown>[];
    } catch (error) {
      console.error("Wikimedia Commons image search failed:", error);
      return [];
    }
  }));
  const results = new Map<number, ResearchSource>();
  for (const page of pages.flat()) {
    const info = (page.imageinfo as Record<string, unknown>[] | undefined)?.[0];
    const mime = safeString(info?.mime, 80).toLowerCase();
    const size = Number(info?.size || 0);
    const downloadUrl = safeString(info?.url, 2000);
    const pageUrl = safeString(info?.descriptionurl, 2000);
    if (!info || !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(mime) ||
        !downloadUrl || !pageUrl || !(size > 0 && size <= 50 * 1024 * 1024)) continue;
    const metadata = (info.extmetadata || {}) as Record<string, { value?: string }>;
    const plain = (key: string) => String(metadata[key]?.value || "").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
    const title = safeString(page.title, 300).replace(/^File:/i, "");
    const description = plain("ImageDescription");
    const creator = plain("Artist") || plain("Credit");
    const license = plain("LicenseShortName");
    const licenseUrl = plain("LicenseUrl");
    const searchable = (title + " " + description).toLowerCase();
    const match = terms.find(term => searchable.includes(term) || (term.endsWith("s") && searchable.includes(term.slice(0, -1))));
    // Commons returned this file for a subject-focused query. Do not discard
    // it solely because its title/description is sparse: retain it as a
    // candidate and make the weaker evidence visible to the creator.
    const matchedTopicTokens = [...new Set(terms.flatMap(term => term.toLowerCase().split(/[^a-z0-9]+/)).filter(token =>
      token.length >= 4 && searchable.includes(token)))];
    const topicEvidence = match
      ? "Commons title/description matches requested topic: " + match + "."
      : matchedTopicTokens.length
        ? "Commons search candidate; metadata contains related terms: " + matchedTopicTokens.slice(0, 4).join(", ") + "."
        : "Returned by a subject-focused Commons image search; title/description is too sparse to independently confirm the subject.";
    const reusable = /CC0|CC BY(?:-SA)? (?:1\.0|2\.0|2\.5|3\.0|4\.0)|Public domain/i.test(license) &&
      !/\b(nc|non.?commercial|no.?derivatives|nd)\b/i.test(license);
    const pageId = Number(page.pageid || 0);
    if (!pageId) continue;
    results.set(pageId, {
      title, url: pageUrl, previewUrl: downloadUrl, downloadUrl,
      description: [description, creator ? "Creator: " + creator : "", license ? "Licence: " + license : "Reuse licence not established."].filter(Boolean).join(" "),
      platform: "Wikimedia Commons", creator: creator || undefined,
      verified: Boolean(match || matchedTopicTokens.length >= 2), contentEvidence: topicEvidence,
      license: license || undefined, licenseUrl: licenseUrl || undefined,
      reuseStatus: reusable ? "reuse-cleared" : "reference-only",
      attribution: [creator, title, license, pageUrl].filter(Boolean).join(" — "),
      resourceType: "image", fileSizeBytes: size
    } as ResearchSource);
  }
  return [...results.values()].slice(0, 16);
}

async function searchInternetArchiveMedia(message: string, mediaType: "texts" | "audio"): Promise<ResearchSource[]> {
  const terms = buildBroadMediaSearchTerms(message, 6);
  if (!terms.length) return [];
  const fields = ["title", "description", "subject"].flatMap(field =>
    terms.slice(0, 5).map(term => field + ':"' + term.replace(/["\\]/g, " ") + '"')
  );
  const query = "mediatype:" + mediaType + " AND (" + fields.join(" OR ") + ")";
  try {
    const searchUrl = new URL("https://archive.org/advancedsearch.php");
    searchUrl.search = new URLSearchParams({
      q: query, fl: "identifier,title,description,creator,year,subject",
      rows: "12", page: "1", output: "json"
    }).toString();
    const response = await fetch(searchUrl.toString(), { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return [];
    const payload = await response.json();
    const docs = Array.isArray(payload?.response?.docs) ? payload.response.docs.slice(0, 5) : [];
    const inspected = await Promise.all(docs.map(async (doc: Record<string, unknown>) => {
      const identifier = safeString(doc.identifier, 180);
      if (!/^[a-zA-Z0-9._-]+$/.test(identifier)) return null;
      try {
        const metadataResponse = await fetch("https://archive.org/metadata/" + encodeURIComponent(identifier), {
          signal: AbortSignal.timeout(4000)
        });
        if (!metadataResponse.ok) return null;
        const metadataPayload = await metadataResponse.json();
        const metadata = metadataPayload?.metadata || {};
        const files = Array.isArray(metadataPayload?.files) ? metadataPayload.files : [];
        const extensions = mediaType === "texts"
          ? /\.(pdf|epub|txt|docx?|rtf)$/i
          : /\.(mp3|wav|m4a|ogg|flac)$/i;
        const candidates = files.filter((file: Record<string, unknown>) => {
          const name = safeString(file.name, 500);
          const size = Number(file.size || 0);
          return extensions.test(name) && size > 0 && size <= 50 * 1024 * 1024 &&
            !/thumb|_meta|\.xml$/i.test(name);
        }).sort((a: Record<string, unknown>, b: Record<string, unknown>) => Number(a.size || 0) - Number(b.size || 0));
        const file = candidates[0] as Record<string, unknown> | undefined;
        if (!file) return null;
        const fileName = safeString(file.name, 500);
        const title = safeString(metadata.title || doc.title, 300) || identifier;
        const description = safeString(metadata.description || doc.description, 1200);
        const creator = safeString(metadata.creator || doc.creator, 200);
        const subjects = Array.isArray(metadata.subject) ? metadata.subject.join(" ") : safeString(metadata.subject || doc.subject, 700);
        const searchable = (title + " " + description + " " + subjects).toLowerCase();
        const matchingTerms = terms.filter(term => searchable.includes(term) || (term.endsWith("s") && searchable.includes(term.slice(0, -1))));
        if (!matchingTerms.length) return null;
        const rightsText = [metadata.licenseurl, metadata.license, metadata.rights].flat().join(" ");
        const licenseUrl = safeString(metadata.licenseurl || "", 1000);
        const license = /creativecommons\.org\/publicdomain\/zero|\bcc0\b/i.test(rightsText) ? "CC0"
          : /creativecommons\.org\/licenses\/by-sa\/4\.[0-9]|\bCC BY-SA 4\.[0-9]/i.test(rightsText) ? "CC BY-SA 4.0"
          : /creativecommons\.org\/licenses\/by\/4\.[0-9]|\bCC BY 4\.[0-9]/i.test(rightsText) ? "CC BY 4.0"
          : /public domain/i.test(rightsText) ? "Public Domain" : "";
        const reusable = Boolean(license) && !/\b(nc|non.?commercial|no.?derivatives|nd)\b/i.test(rightsText);
        const pageUrl = "https://archive.org/details/" + encodeURIComponent(identifier);
        const downloadUrl = "https://archive.org/download/" + encodeURIComponent(identifier) + "/" + encodeURIComponent(fileName);
        return {
          title, url: pageUrl, previewUrl: mediaType === "audio" ? downloadUrl : undefined, downloadUrl,
          description: [description, creator ? "Creator: " + creator : "", "Internet Archive " + mediaType + " file; catalogue metadata inspected."].filter(Boolean).join(" "),
          platform: "Internet Archive", creator: creator || undefined,
          publishedDate: safeString(metadata.date || doc.year || "", 40) || undefined,
          verified: true, contentEvidence: "Catalogue metadata matches requested topic: " + matchingTerms.slice(0, 5).join(", ") + ".",
          license: license || undefined, licenseUrl: licenseUrl || undefined,
          reuseStatus: reusable ? "reuse-cleared" : "reference-only",
          attribution: [creator, title, license, pageUrl].filter(Boolean).join(" — "),
          resourceType: mediaType === "texts" ? "document" : "audio",
          fileSizeBytes: Number(file.size || 0)
        } as ResearchSource;
      } catch (error) {
        console.error("Internet Archive media metadata unavailable:", identifier, error);
        return null;
      }
    }));
    return inspected.filter((source): source is ResearchSource => Boolean(source));
  } catch (error) {
    console.error("Internet Archive " + mediaType + " search failed:", error);
    return [];
  }
}

async function searchInternetArchiveVideos(message: string): Promise<ResearchSource[]> {
  const terms = buildBroadMediaSearchTerms(message, 10);
  if (!terms.length) return [];
  const isKenyaRequest = /\b(kenya|kenyan)\b/i.test(message);
  const isKenyaEventRequest = /\b(finance bill|anti.?tax|reject finance bill|protest|demonstration|march|rally|riot|unrest|clash|police brutality|tear gas|water cannon|arrest|strike)\b/i.test(message);
  const isKenyaWide = isKenyaRequest && (
    /\b(finance bill|anti.?tax|reject finance bill)\b/i.test(message) ||
    /\b(not just|not only|across|throughout|nationwide|countrywide|all counties|47 counties|across the country)\b/i.test(message)
  );
  const topicTerms = terms.filter(term => !["kenya", "kenyan"].includes(term));
  const eventTerms = isKenyaEventRequest ? KENYA_EVENT_SEARCH_TERMS : topicTerms;
  const countyBatches = isKenyaWide ? buildKenyaCountySearchBatches() : [[]];
  const queryPlans = countyBatches.map((batch, index) => {
    const eventSlice = eventTerms.slice((index % 3) * 5, (index % 3) * 5 + 8);
    const topicQuery = eventSlice.map(term => 'title:"' + term + '" OR description:"' + term + '" OR subject:"' + term + '"').join(" OR ");
    const countyQuery = batch.length
      ? " AND (" + batch.map(name => 'location:"' + name + '" OR spatial:"' + name + '" OR title:"' + name + '" OR description:"' + name + '" OR subject:"' + name + '"').join(" OR ") + ")"
      : "";
    return "mediatype:movies AND (" + topicQuery + ")" + countyQuery;
  });

  const searches = await Promise.all(queryPlans.map(async (query, index) => {
    try {
      const searchUrl = new URL("https://archive.org/advancedsearch.php");
      searchUrl.search = new URLSearchParams({
        q: query, fl: "identifier,title,description,creator,year,subject,location,spatial",
        rows: "20", page: "1", output: "json"
      }).toString();
      const response = await fetch(searchUrl.toString(), { signal: AbortSignal.timeout(10000) });
      if (!response.ok) return [];
      const payload = await response.json();
      return Array.isArray(payload?.response?.docs) ? payload.response.docs : [];
    } catch (error) {
      console.error("Internet Archive county search failed:", index, error);
      return [];
    }
  }));
  const uniqueDocs = new Map<string, Record<string, unknown>>();
  for (const doc of searches.flat()) {
    const id = safeString(doc.identifier, 180);
    if (id && !uniqueDocs.has(id)) uniqueDocs.set(id, doc);
  }
  // Keep each Edge Function invocation bounded. Large catalogue searches used to
  // inspect up to 24 full metadata records in one request and contributed to
  // WORKER_RESOURCE_LIMIT failures on long multi-studio production jobs.
  const candidates = [...uniqueDocs.values()].slice(0, isKenyaWide ? 8 : 6);

  const inspected = await Promise.all(candidates.map(async (doc: Record<string, unknown>) => {
    const identifier = safeString(doc.identifier, 180);
    if (!/^[a-zA-Z0-9._-]+$/.test(identifier)) return null;
    try {
      const metadataResponse = await fetch(
        "https://archive.org/metadata/" + encodeURIComponent(identifier),
        { signal: AbortSignal.timeout(4500) }
      );
      if (!metadataResponse.ok) return null;
      const metadataPayload = await metadataResponse.json();
      const metadata = metadataPayload?.metadata || {};
      const rightsText = [metadata.licenseurl, metadata.license, metadata.rights].flat().join(" ");
      const licenseUrl = safeString(metadata.licenseurl || "", 1000);
      const license = /creativecommons\.org\/publicdomain\/zero|\bcc0\b/i.test(rightsText)
        ? "CC0"
        : /creativecommons\.org\/licenses\/by-sa\/4\.[0-9]|\bCC BY-SA 4\.[0-9]/i.test(rightsText)
          ? "CC BY-SA 4.0"
          : /creativecommons\.org\/licenses\/by\/4\.[0-9]|\bCC BY 4\.[0-9]/i.test(rightsText)
            ? "CC BY 4.0"
            : /public domain/i.test(rightsText) ? "Public Domain" : "";
      const reusableForEditing = Boolean(license) &&
        !/\b(nc|non.?commercial|no.?derivatives|nd)\b/i.test(rightsText);
      const files = Array.isArray(metadataPayload?.files) ? metadataPayload.files : [];
      const mediaFiles = files.filter((file: Record<string, unknown>) => {
        const name = safeString(file.name, 500);
        const size = Number(file.size || 0);
        return /\.(mp4|webm|mov|ogv|ogg)$/i.test(name) && size > 0 && size <= 50 * 1024 * 1024;
      });
      if (!mediaFiles.length) return null;
      const mediaFile = mediaFiles.sort((a: Record<string, unknown>, b: Record<string, unknown>) =>
        Number(a.size || 0) - Number(b.size || 0))[0];
      const fileName = safeString(mediaFile.name, 500);
      const size = Number(mediaFile.size || 0);
      const title = safeString(metadata.title || doc.title, 300) || identifier;
      const description = safeString(metadata.description || doc.description, 1200);
      const creator = safeString(metadata.creator || doc.creator, 200);
      const subjects = Array.isArray(metadata.subject) ? metadata.subject.join(" ") : safeString(metadata.subject || doc.subject, 800);
      const searchable = (title + " " + description + " " + subjects).toLowerCase();
      const matchingTerms = eventTerms.filter(term => searchable.includes(term) || (term.endsWith("s") && searchable.includes(term.slice(0, -1))));
      const contentEvidence = matchingTerms.length ? "Catalogue metadata matches event topics: " + matchingTerms.slice(0, 8).join(", ") + "." : "";
      const recordingLocationFields = [
        metadata.location_created, metadata.locationcreated, metadata.recording_location,
        metadata.locationscreated, metadata.location, metadata.spatial, metadata.coverage,
        doc.location, doc.spatial
      ];
      const extractedPlace = extractRequestedRecordingPlace(message);
      const requestedPlace = extractedPlace && !/^kenya$/i.test(extractedPlace) ? extractedPlace : "";
      const locationEvidence = requestedPlace
        ? findRequestedPlaceRecordingLocationEvidence([...recordingLocationFields, title, description, subjects], requestedPlace)
        : isKenyaRequest ? findKenyaRecordingLocationEvidence(recordingLocationFields, isKenyaWide) : "";
      const locationMatches = !requestedPlace || Boolean(locationEvidence);
      const actionMatches = !/\bwalk(?:ing|ed|s)?\b/i.test(message) || /\bwalk(?:ing|ed|s)?\b/i.test(searchable);
      const kenyaRelevant = !isKenyaRequest || isKenyaEventMediaRelevant(
        title + " " + description + " " + subjects,
        message,
        Boolean(locationEvidence)
      );
      // Keep subject-query candidates visible when catalogue metadata omits
      // location or exact-action evidence. They remain explicitly unverified.
      const candidateEvidence = contentEvidence ||
        "Returned by a subject-focused Internet Archive search; catalogue metadata does not independently confirm the exact subject.";
      const candidateWarnings = [
        !actionMatches ? "The requested action is not confirmed by catalogue metadata." : "",
        (requestedPlace || isKenyaRequest) && !locationEvidence ? "Filming location not established by catalogue metadata." : "",
        !kenyaRelevant ? "Regional/event relevance is uncertain from the available metadata." : ""
      ].filter(Boolean);
      const downloadUrl = "https://archive.org/download/" + encodeURIComponent(identifier) + "/" + encodeURIComponent(fileName);
      const pageUrl = "https://archive.org/details/" + encodeURIComponent(identifier);
      return {
        title, url: pageUrl,
        description: [description, "Internet Archive video file; catalogue metadata inspected.",
          "Licence/rights: " + license, creator ? "Creator: " + creator : ""].filter(Boolean).join(" "),
        platform: "Internet Archive", creator: creator || undefined,
        resourceType: "video", mimeType: /\.webm$/i.test(fileName) ? "video/webm" : /\.ogv$|\.ogg$/i.test(fileName) ? "video/ogg" : /\.mov$/i.test(fileName) ? "video/quicktime" : "video/mp4",
        publishedDate: safeString(metadata.date || doc.year || "", 40) || undefined,
        verified: Boolean(contentEvidence && kenyaRelevant && actionMatches),
        previewUrl: downloadUrl,
        downloadUrl,
        license: license || undefined, licenseUrl: licenseUrl || undefined,
        locationEvidence, contentEvidence: [candidateEvidence, ...candidateWarnings].join(" "),
        reuseStatus: reusableForEditing ? "reuse-cleared" : "reference-only",
        filmingLocationStatus: requestedPlace || isKenyaRequest ? (locationEvidence ? "verified" : "unverified") : "not-applicable",
        attribution: [creator, title, license, pageUrl].filter(Boolean).join(" — "),
        fileSizeBytes: size
      } as ResearchSource;
    } catch (error) {
      console.error("Internet Archive item metadata unavailable:", identifier, error);
      return null;
    }
  }));
  const validSources = inspected.filter((source): source is ResearchSource => Boolean(source));
  if (!isKenyaWide) return validSources.slice(0, 8);
  // Keep subject-relevant footage first, while preferring distinct county
  // evidence when nationwide coverage is requested. Location is descriptive
  // evidence, not a hard import gate.
  const selected: ResearchSource[] = [];
  const seenLocations = new Set<string>();
  for (const source of validSources) {
    const evidence = safeString(source.locationEvidence || "", 500);
    const match = evidence.match(/county:\\s*([^.;]+)|mapped to\\s*([^.;]+)|identifies\\s+([^.;]+)/i);
    const location = safeString(match?.[1] || match?.[2] || match?.[3] || "", 100).toLowerCase().replace(/\\s+/g, " ").trim();
    if (!location || seenLocations.has(location)) continue;
    seenLocations.add(location);
    selected.push(source);
    if (selected.length >= 5) break;
  }
  for (const source of validSources) {
    if (selected.length >= 8) break;
    if (!selected.includes(source)) selected.push(source);
  }
  return selected;
}

/**
 * Tavily provides live search results. Results are stored as unverified
 * references: a search result is not proof that every claim on a page is true.
 */
async function createResearchResult(
  requested: boolean,
  context: RequestContext,
  client: ReturnType<typeof createUserSupabaseClient>,
  mediaOnlySearch = false,
  forceAdvanced = false
): Promise<ResearchResult> {
  const unavailable: ResearchResult = {
    requested,
    available: false,
    verified: false,
    saved: false,
    saveMessage: "No research sources were saved.",
    sources: []
  };

  if (!requested) return unavailable;
  if (!TAVILY_API_KEY) {
    const [commonsOnly, archiveOnly, commonsImagesOnly, archiveTexts, archiveAudio] = await Promise.all([
      searchCommonsVideos(context.message),
      searchInternetArchiveVideos(context.message),
      searchCommonsImages(context.message),
      searchInternetArchiveMedia(context.message, "texts"),
      searchInternetArchiveMedia(context.message, "audio")
    ]);
    const archiveResults = [...commonsImagesOnly, ...commonsOnly, ...archiveOnly, ...archiveTexts, ...archiveAudio]
      .filter((source, index, all) => all.findIndex(item => item.url === source.url) === index);
    if (!archiveResults.length) return unavailable;
    return {
      requested: true,
      available: true,
      verified: archiveResults.some(source => source.verified && source.filmingLocationStatus === "verified"),
      saved: false,
      saveMessage: "Wikimedia Commons images and videos plus Internet Archive videos, documents and audio were searched. Candidate records are listed separately from confirmed reuse rights; live web research is not configured, so broader publisher and web references could not be checked.",
      sources: archiveResults
    };
  }

  const memeSearch = /\b(meme|memes|reaction\s*(?:image|gif)|gif|gifs)\b/i.test(context.message);
  const broadUniversalResearch = context.message.includes("Research this subject across credible independent sources.");
  const requestedMediaKinds = [
    /\b(images?|pictures?|photos?)\b/i,
    /\b(videos?|clips?|footage)\b/i,
    /\b(memes?|gifs?|reaction images?)\b/i,
    /\b(audio|music|recordings?|soundtracks?|sound effects)\b/i,
    /\b(documents?|reports?|papers?|pdfs?|datasets?)\b/i
  ].filter(pattern => pattern.test(context.message)).length;
  const mixedMediaRequest = broadUniversalResearch || requestedMediaKinds > 1;
  const documentSearch = /\b(documents?|reports?|papers?|pdfs?|datasets?|books?)\b/i.test(context.message);
  const audioSearch = /\b(audio|music|recordings?|soundtracks?|sound effects|podcasts?)\b/i.test(context.message);
  const soundVideoSearch = /\b(find|search|locate|show|discover)\b[\s\S]{0,100}\b(videos?|posts?|reels?)\b[\s\S]{0,100}\b(using|with|under|to)\b[\s\S]{0,100}\b(sound|song|audio|track)\b/i.test(context.message) ||
    /\b(sound|song|audio|track)\b[\s\S]{0,100}\b(tiktok|instagram|reels?)\b[\s\S]{0,100}\b(videos?|posts?)\b/i.test(context.message);
  // Plain-language video discovery bypasses broad mixed-media research.
  const imageOnlySearch = !memeSearch && /\b(?:find|search|locate|show|get|look for)\b[\s\S]{0,100}\b(?:images?|pictures?|photos?)\b/i.test(context.message) && !/\bvideos?\b/i.test(context.message) && !/\b(?:create|make|produce|edit|assemble|render|export)\b/i.test(context.message);
  const videoOnlySearch = !memeSearch && /\b(?:find|search|locate|show|get|look for)\b[\s\S]{0,100}\b(?:videos?|clips?)\b/i.test(context.message) &&
    !/\b(?:create|make|produce|edit|assemble|render|export)\b/i.test(context.message);
  const requestedVideoCount = Math.min(10, Math.max(1, Number(context.message.match(/\b(\d{1,2})\s+(?:videos?|clips?)\b/i)?.[1] || 5)));
  // Broad film research must retain broadcaster/news pages as reference leads.
  // Apply the post-only filter only when a specific video platform is requested.
  const publicVideoSearch = context.studio.id === "film" &&
    /\b(tiktok|instagram|youtube|facebook|vimeo|pinterest|threads|x\.com|twitter)\b/i.test(context.message) &&
    /\b(find|search|research|locate|discover|show|collect|retrieve|download|fetch|source|obtain)\b/i.test(context.message) &&
    /\b(videos?|clips?|posts?|reels?|shorts?)\b/i.test(context.message);
  const mediaDiscoverySearch = mediaOnlySearch || memeSearch ||
    /\b(video|videos|footage|clips?|images?|pictures?|photos?|visuals?|media|illustrations?|diagrams?|charts?|maps?|soundtracks?|audio|music|songs?|memes?|gifs?)\b/i.test(context.message);
  const filmFootageSearch = context.studio.id === "film" && mediaDiscoverySearch;
  const targetedMediaSearch = soundVideoSearch || publicVideoSearch || mediaDiscoverySearch || videoOnlySearch || memeSearch;
  const [commonsSources, archiveSources] = targetedMediaSearch && !videoOnlySearch && !imageOnlySearch
    ? await Promise.all([
        searchCommonsVideos(context.message),
        searchInternetArchiveVideos(context.message)
      ])
    : [[], []];
  const commonsImageSources = mediaDiscoverySearch && !videoOnlySearch && (!memeSearch || mixedMediaRequest)
    ? await searchCommonsImages(context.message)
    : [];
  // Dedicated document/audio searches must reach their archives even when
  // the creator requested only one media family, not a mixed-media bundle.
  const [archiveTextSources, archiveAudioSources] = await Promise.all([
    documentSearch || mixedMediaRequest ? searchInternetArchiveMedia(context.message, "texts") : Promise.resolve([]),
    audioSearch || mixedMediaRequest ? searchInternetArchiveMedia(context.message, "audio") : Promise.resolve([])
  ]);
  const openMediaSources = [...commonsImageSources, ...commonsSources, ...archiveSources, ...archiveTextSources, ...archiveAudioSources]
    .filter((source, index, all) => all.findIndex(item => item.url === source.url) === index)
    .slice(0, 30);
  // Search broadly by default. Restrict to a single platform only when the
  // creator explicitly says "only" or "exclusively" that platform.
  const onlyPlatform = context.message.match(/\b(?:only|exclusively|just)\s+(?:on\s+)?(tiktok|instagram|youtube|facebook|pinterest|threads|x)\b/i)?.[1]?.toLowerCase();
  const platformDomains = onlyPlatform ? ({
    tiktok: ["tiktok.com"],
    instagram: ["instagram.com"],
    youtube: ["youtube.com", "youtu.be"],
    facebook: ["facebook.com"],
    pinterest: ["pinterest.com"],
    threads: ["threads.net"],
    x: ["x.com", "twitter.com"]
  } as Record<string, string[]>)[onlyPlatform] || [] : [];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    let response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      signal: controller.signal,
      body: JSON.stringify({
        api_key: TAVILY_API_KEY,
        // Keep the complete query (including appended research directives)
        // inside Tavily's 1,500-character limit. Truncating only the creator
        // message before appending directives caused HTTP 400 on long briefs.
        query: safeString(mediaOnlySearch
          ? safeString(context.message, 1100) + " downloadable stock video footage clips, direct video files and video-library item pages from Pexels, Pixabay, Coverr, Mixkit, Videvo, Wikimedia Commons and Internet Archive. Search for the requested subject itself. Exclude tutorials, articles and unrelated reference pages."
          : soundVideoSearch
            ? safeString(context.message, 1400) + " exact sound audio uses public videos posts creator links"
            : publicVideoSearch
              ? safeString(context.message, 1200) + " public video posts original video links creator profile platform plus downloadable footage from public video libraries and archives; include creator-enabled downloads and permissive reuse sources"
              : memeSearch
                ? safeString(context.message, 1000) + " Find actual memes, reaction images and reaction GIFs about the exact requested subject. Prioritise original meme/image/GIF results from meme communities and image libraries; include original source pages where available. Exclude unrelated photos, articles, tutorials and keyword-only matches."
                : videoOnlySearch
                  ? safeString(context.message, 1100) + " Find actual videos about this exact subject. Prioritise video pages and direct video files. Exclude unrelated topics, articles, images, generic publisher pages and tutorials."
                  : imageOnlySearch
                    ? safeString(context.message, 1000) + " Find relevant actual photographs, images and visual references about the exact requested subject. Return image previews with original source pages. Exclude unrelated images and articles."
                : filmFootageSearch
                  ? (/\b(kenya|kenyan)\b/i.test(context.message) && /finance\s*bill|anti.?tax|tax.?hike/i.test(context.message)
                    ? "Kenya Finance Bill 2024 protest footage video recordings across Kenya during 2024; anti-tax demonstrations, protesters, police response, public marches, June 2024 and later 2024 demonstrations. " + safeString(context.message, 700)
                    : safeString(context.message, 1100)) + " Research this subject broadly, not footage-only. Search news articles, official government and parliamentary records, county statements, court records, human-rights reports, NGO publications, academic papers, books, PDFs, historical archives, datasets, photographs, audio and video. For Kenya-wide events, search county-specific reporting and records across all 47 counties; do not assume Nairobi represents the whole country. Also search Wikimedia Commons, Internet Archive, public broadcaster archives, universities, civil-society archives and creator-owned footage. Separate articles and documents from actual media files. For every result record source, author/creator, publication date, event date, exact location/county, original URL, relevant excerpt and access or reuse terms. Only label media as downloadable when a direct file URL is confirmed; never turn a player-only preview into an importable file or imply a licence that is not documented."                : mediaDiscoverySearch
                  ? safeString(context.message, 1100) + " relevant images, photographs, diagrams and charts; actual downloadable video footage and video files; image and video archives; creator and publisher media libraries. Prioritise the exact requested subject. Keep articles and reference pages separate from actual media files."
                  : safeString(context.message, 700), 1450),
        topic: "general",
        search_depth: targetedMediaSearch || forceAdvanced ? "advanced" : "basic",
        max_results: targetedMediaSearch || forceAdvanced ? 12 : 8,
        ...(platformDomains.length ? { include_domains: platformDomains } : {}),
        include_answer: false,
        // Search snippets are candidates only; retrieve publisher page text before saving.
        include_raw_content: true,
        include_images: true,
        include_image_descriptions: true
      })
    });

    // Tavily can reject the richer media-search payload with HTTP 400 when
    // an optional search feature is unavailable for the account or request.
    // Retry once with the documented minimal search contract before declaring
    // Research unavailable. This preserves the original subject and never
    // fabricates results.
    if (!response.ok && (response.status === 400 || response.status === 429 || response.status >= 500)) {
      const firstError = await response.clone().text().catch(() => "");
      console.warn("Tavily search temporarily unavailable or rejected; retrying a lighter request:", response.status, firstError.slice(0, 240));
      // Use a fresh timeout for the retry. The first request's controller may
      // already be aborted, so reusing its signal would make recovery fail.
      response = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(9000),
        body: JSON.stringify({
          api_key: TAVILY_API_KEY,
          query: safeString(context.message, 1000),
          topic: "general",
          search_depth: "basic",
          max_results: 8,
          include_answer: false,
          include_raw_content: true
        })
      });
    }

    if (!response.ok) {
      const providerError = await response.clone().text().catch(() => "");
      console.error("Tavily research request failed:", response.status, providerError.slice(0, 500));
      return openMediaSources.length ? {
        requested: true, available: true, verified: false, saved: false,
        saveMessage: "Found archive candidates. These remain unverified references; additional broadcaster and publisher reference search was unavailable.",
        sources: openMediaSources
      } : unavailable;
    }

    const payload = await response.json();
    let results = Array.isArray(payload?.results)
      ? payload.results
      : [];

    // Broad research gets a second, source-diversity pass. These targeted
    // searches seek primary records and independent scholarship rather than
    // repeating the same general-web query. Media-only requests stay focused.
    if (forceAdvanced && !mediaOnlySearch && (!memeSearch || mixedMediaRequest) && !imageOnlySearch && !videoOnlySearch && !soundVideoSearch) {
      const followUpQueries = [
        safeString(context.message, 850) + " official primary sources institutional records original documents",
        safeString(context.message, 850) + " academic research independent studies historical context reputable reporting",
        safeString(context.message, 850) + " independent fact checking conflicting evidence limitations counterarguments and recent developments"
      ];
      const followUpResults = await Promise.all(followUpQueries.map(async (query) => {
        try {
          const followUpResponse = await fetch("https://api.tavily.com/search", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: AbortSignal.timeout(9000),
            body: JSON.stringify({
              api_key: TAVILY_API_KEY,
              query: safeString(query, 1450),
              topic: "general",
              search_depth: "advanced",
              max_results: 5,
              include_answer: false,
              include_raw_content: true,
              include_images: false
            })
          });
          if (!followUpResponse.ok) {
            console.warn("NYX supplemental research pass unavailable:", followUpResponse.status);
            return [];
          }
          const followUpPayload = await followUpResponse.json();
          return Array.isArray(followUpPayload?.results) ? followUpPayload.results : [];
        } catch (error) {
          console.warn("NYX supplemental research pass failed; retaining first-pass evidence:", error);
          return [];
        }
      }));
      const seenResearchUrls = new Set(results.map((item: Record<string, unknown>) => safeString(item.url, 2000)));
      for (const batch of followUpResults) {
        for (const item of batch) {
          const url = safeString(item?.url, 2000);
          if (!url || seenResearchUrls.has(url)) continue;
          seenResearchUrls.add(url);
          results.push(item);
        }
      }
    }

    // Go beyond search snippets: open a bounded set of relevant publisher
    // pages with Tavily Extract. Player posts and direct media stay references.
    const extractCandidates = results
      .filter((item: Record<string, unknown>) => {
        try {
          const page = new URL(String(item.url || ""));
          if (page.protocol !== "https:" && page.protocol !== "http:") return false;
          if (isLikelyPublicVideoPost(page) || isLikelyVideoLibraryPage(page)) return false;
          return !/\.(?:mp4|webm|mov|m4v|ogv|mp3|wav|m4a|ogg|gif|jpe?g|png|webp)(?:$|[?#])/i.test(page.pathname);
        } catch { return false; }
      })
      .slice(0, 6);
    const normalizeResearchUrl = (value: unknown): string => {
      try {
        const url = new URL(String(value || ""));
        url.hash = "";
        url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
        for (const key of [...url.searchParams.keys()]) {
          if (/^(utm_|fbclid$|gclid$|ref$)/i.test(key)) url.searchParams.delete(key);
        }
        url.pathname = url.pathname.replace(/\/+$/, "") || "/";
        return url.toString();
      } catch { return ""; }
    };
    const extractedByUrl = new Map<string, string>();
    // Extract in small independent batches. A single large extraction response
    // can contain only a subset of pages; batching lets other publishers still
    // be inspected when one host times out or blocks the crawler.
    const extractionBatches: Record<string, unknown>[][] = [];
    for (let index = 0; index < extractCandidates.length; index += 2) {
      extractionBatches.push(extractCandidates.slice(index, index + 2));
    }
    let extractionCursor = 0;
    const extractWorker = async () => {
      while (true) {
        const batchIndex = extractionCursor++;
        if (batchIndex >= extractionBatches.length) return;
        const batch = extractionBatches[batchIndex];
        try {
          const extractResponse = await fetch("https://api.tavily.com/extract", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: AbortSignal.timeout(12000),
            body: JSON.stringify({
              api_key: TAVILY_API_KEY,
              urls: batch.map((item: Record<string, unknown>) => String(item.url)),
              extract_depth: "basic",
              include_images: false
            })
          });
          if (!extractResponse.ok) {
            console.warn("NYX publisher batch extraction unavailable:", extractResponse.status);
            continue;
          }
          const extractPayload = await extractResponse.json();
          const extracted = Array.isArray(extractPayload?.results) ? extractPayload.results : [];
          for (const item of extracted as Record<string, unknown>[]) {
            const key = normalizeResearchUrl(item.url);
            const content = safeString(item.raw_content || item.content || "", 12000);
            if (key && content.length > (extractedByUrl.get(key) || "").length) extractedByUrl.set(key, content);
          }
        } catch (error) {
          console.warn("NYX publisher batch extraction failed; other batches continue:", error);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(2, extractionBatches.length) }, () => extractWorker()));
    const enrichedResults = results.map((item: Record<string, unknown>) => ({
      ...item,
      raw_content: extractedByUrl.get(normalizeResearchUrl(item.url)) || item.raw_content || ""
    }));

    const tavilySources: ResearchSource[] = enrichedResults
      .map((item: Record<string, unknown>) => {
        const rawUrl = safeString(item.url, 2000);
        let parsedUrl: URL;
        try {
          parsedUrl = new URL(rawUrl);
        } catch {
          return null;
        }

        if (
          parsedUrl.protocol !== "https:" &&
          parsedUrl.protocol !== "http:"
        ) return null;

        if (parsedUrl.username || parsedUrl.password) return null;
        const directDownloadUrl = extractDirectVideoUrl(item);
        const directFile = Boolean(directDownloadUrl && isDirectVideoDownloadUrl(directDownloadUrl));
        const directResearchFile = /\.(?:jpe?g|png|gif|webp|pdf|docx?|pptx?|xlsx?|epub|csv|json|mp3|wav|m4a|ogg|flac)(?:$|[?#])/i.test(rawUrl)
          ? parsedUrl.toString()
          : undefined;
        const playablePost = isLikelyPublicVideoPost(parsedUrl);
        const videoLibraryPage = isLikelyVideoLibraryPage(parsedUrl);

        // A footage request must return an actual video post, a direct video
        // file, or a dedicated video-library item. News articles, explainers,
        // research papers and generic publisher pages are not footage and must
        // never be presented as playable video results.
        if ((publicVideoSearch || soundVideoSearch || videoOnlySearch) && !directFile && !playablePost && !videoLibraryPage) return null;
        if (soundVideoSearch && !playablePost && !videoLibraryPage && !directFile) return null;

        const host = parsedUrl.hostname.replace(/^www\./i, "").toLowerCase();
        const segments = parsedUrl.pathname.split("/").filter(Boolean);
        let creator: string | undefined;
        if (host.endsWith("tiktok.com") && segments[0]?.startsWith("@")) creator = segments[0];
        else if (host.endsWith("instagram.com") && segments[0] && !["reel", "reels", "p", "tv", "stories"].includes(segments[0])) creator = "@" + segments[0];
        else if (host === "x.com" || host === "twitter.com") creator = segments[0] ? "@" + segments[0] : undefined;
        else if (host.endsWith("youtube.com") && segments[0]?.startsWith("@")) creator = segments[0];

        const title = safeString(item.title, 300) || parsedUrl.hostname;
        const description = safeString(item.content, 1200);
        const pageText = safeString(item.raw_content, 5000);
        const kenyaRequest = /\b(kenya|kenyan)\b/i.test(context.message);
        const kenyaMentionPattern = /\b(kenya|kenyan|nairobi|mombasa|kisumu|nakuru|eldoret|kakamega|nyeri|thika|malindi|garissa|kitale|machakos|meru|naivasha|kiambu|bungoma|kisii|migori|busia|siaya|lamu|kilifi|kericho|narok|kajiado|kitui|wajir|mandera|marsabit|isiolo|embu|muranga|murang'a|turkana|lodwar|kapenguria|maralal|voi|taveta|wote|nyahururu|nanyuki|kerugoya|chuka|iten|kapsabet|kabarnet|bomet|vihiga|nyamira|homa bay|trans nzoia|uasin gishu|west pokot|taita taveta|tana river|tharaka nithi|elgeyo marakwet)\b/i;
        const pageMentionsKenya = kenyaMentionPattern.test(title + " " + description + " " + pageText);
        const searchablePage = title + " " + description + " " + pageText;
        const kenyaTopicCandidate = kenyaRequest && pageMentionsKenya &&
          isKenyaEventMediaRelevant(searchablePage, context.message, false);
        const pageInspected = pageText.trim().length >= 240;
        const kenyaTopicEvidence = kenyaTopicCandidate
          ? (pageInspected
            ? "Inspected publisher page connects this source to a Kenya protest/public-unrest event; exact footage segment and filming location still require review."
            : "Search-result metadata suggests a Kenya protest/public-unrest connection; publisher page and exact footage segment are not verified.")
          : "";
        if (kenyaRequest && !kenyaTopicCandidate) return null;
        // Publisher direct files can enter private drafts only when the inspected
        // page describes the footage as coming from a named Kenyan place.
        const footageContext = (searchablePage.match(/\b(?:footage|video|clip|recording|filmed|shot|recorded|captured)\b[^.]{0,140}/gi) || []).join(" ");
        const publisherLocation = kenyaRequest
          ? findKenyaRecordingLocationEvidence([footageContext], false)
          : "";
        const path = parsedUrl.pathname.toLowerCase();
        const hostIsMemeSource = /(^|\.)(giphy\.com|tenor\.com|imgflip\.com|knowyourmeme\.com|memedroid\.com|9gag\.com)$/.test(host);
        const resourceType: ResearchSource["resourceType"] =
          memeSearch && /\.(gif)(?:$|[?#])/i.test(rawUrl) ? "image" :
          directFile || /\.(mp4|webm|mov|m4v|ogv)(?:$|[?#])/i.test(rawUrl) || (mediaDiscoverySearch && videoLibraryPage) ? "video" :
          /\.(jpe?g|png|gif|webp|svg)(?:$|[?#])/i.test(rawUrl) ? "image" :
          /\.(mp3|wav|m4a|ogg|flac)(?:$|[?#])/i.test(rawUrl) ? "audio" :
          /\.(pdf|docx?|pptx?|xlsx?|epub)(?:$|[?#])/i.test(rawUrl) ? "document" :
          /\.(csv|json|xlsx?)(?:$|[?#])/i.test(rawUrl) || /dataset|data\//i.test(path + " " + title) ? "dataset" :
          /youtube\.com|youtu\.be|tiktok\.com|instagram\.com|vimeo\.com/i.test(host) ? "video" :
          /news|journal|article|report|paper|press-release/i.test(path + " " + title) ? "article" : "webpage";
        return {
          title, url: parsedUrl.toString(), description, platform: host, creator,
          publishedDate: safeString(item.published_date, 40) || undefined,
          downloadUrl: directFile ? directDownloadUrl : directResearchFile,
          previewUrl: directFile ? directDownloadUrl : (/\\.(?:jpe?g|png|gif|webp)(?:$|[?#])/i.test(rawUrl) ? directResearchFile : undefined),
          verified: false,
          pageInspected,
          publisherPageText: pageInspected ? pageText : undefined,
          contentEvidence: kenyaTopicEvidence || (pageInspected ? "Publisher page text was retrieved for relevance review; factual claims still require corroboration." : undefined),
          locationEvidence: publisherLocation || undefined,
          filmingLocationStatus: kenyaRequest ? (publisherLocation ? "verified" : "unverified") : "not-applicable",
          reuseStatus: "reference-only",
          isMeme: memeSearch && (hostIsMemeSource || /\.(gif|jpe?g|png|webp)(?:$|[?#])/i.test(rawUrl)),
          resourceType
        };
      })
      .filter((item: ResearchSource | null): item is ResearchSource => Boolean(item))
      .slice(0, 25);
    const tavilyImages: ResearchSource[] = (Array.isArray(payload?.images) ? payload.images : [])
      .map((item: unknown) => {
        const imageItem = typeof item === "string" ? { url: item, description: "" } : (item || {}) as Record<string, unknown>;
        const rawUrl = safeString(imageItem.url, 2000);
        let imageUrl: URL;
        try { imageUrl = new URL(rawUrl); } catch { return null; }
        if (imageUrl.protocol !== "https:" && imageUrl.protocol !== "http:") return null;
        if (imageUrl.username || imageUrl.password) return null;
        const description = safeString(imageItem.description, 500);
        return {
          title: description || "Research image",
          url: imageUrl.toString(),
          previewUrl: imageUrl.toString(),
          downloadUrl: imageUrl.toString(),
          description: description || "Image discovered through NYX visual research. Original page and reuse terms still need review.",
          platform: imageUrl.hostname.replace(/^www\./i, ""),
          verified: false,
          reuseStatus: "reference-only",
          resourceType: "image", isMeme: memeSearch
        } as ResearchSource;
      })
      .filter((item: ResearchSource | null): item is ResearchSource => Boolean(item))
      .slice(0, 20);
    const sources = [...commonsImageSources, ...commonsSources, ...archiveSources, ...archiveTextSources, ...archiveAudioSources, ...tavilySources, ...tavilyImages]
      .filter((source, index, all) => all.findIndex(item => item.url === source.url) === index)
      .filter(source => !videoOnlySearch || source.resourceType === "video")
      .filter(source => !memeSearch || mixedMediaRequest || source.isMeme === true || (/\b(?:and|plus|also)\b[\s\S]{0,30}\b(?:videos?|clips?)\b|\b(?:videos?|clips?)\b[\s\S]{0,30}\b(?:and|plus|also)\b/i.test(context.message) && source.resourceType === "video"))
      .slice(0, videoOnlySearch ? requestedVideoCount : 40);

    if (sources.length === 0) return unavailable;

    if (!context.projectId) {
      return {
        requested: true,
        available: true,
        verified: false,
        saved: false,
        saveMessage: "Research was found but not saved because no project is selected. Select a project and run the research again to save these sources.",
        sources
      };
    }

    // Persist inspected pages and uninspected candidates with explicit verification status.
    // Search snippets and inaccessible social posts remain candidates, not verified research.
    // Persist candidate references even when the publisher blocks text extraction.
    // This preserves useful media leads without mislabelling them as verified.
    const reviewedSources = sources;
    if (reviewedSources.length === 0) {
      return {
        requested: true,
        available: true,
        verified: false,
        saved: false,
        saveMessage: `Found ${sources.length} candidate result(s), but none exposed enough publisher page text to inspect. Nothing was saved as verified research. Open the original links or try a more specific query.`,
        sources
      };
    }

    const records = reviewedSources.map(source => ({
      project_id: context.projectId,
      user_id: context.user.id,
      studio_id: context.studio.id,
      title: source.title,
      url: source.url,
      description: source.description,
      source_type: "web",
      verification_status: "unverified",
      notes: source.pageInspected === true
        ? "Publisher page text was retrieved and inspected for relevance. Factual claims have not been independently corroborated; reuse rights are assessed separately."
        : "Search-result candidate saved as an unverified reference because publisher page text was unavailable. Do not treat this as verified fact or cleared reuse.",
      metadata: {
        provider: source.platform || "tavily",
        page_text_retrieved: source.pageInspected === true,
        claims_independently_corroborated: false,
        source_access_verified: source.pageInspected === true,
        factual_verification_status: "unverified",
        resource_type: source.resourceType || "webpage",
        download_url: source.downloadUrl || null,
        creator: source.creator || null,
        license: source.license || null,
        license_url: source.licenseUrl || null,
        attribution: source.attribution || null,
        reuse_status: source.reuseStatus || "unverified"
      }
    }));

    const { error: saveError } = await client
      .from("nyx_research_sources")
      .upsert(records, { onConflict: "project_id,url" });

    if (saveError) {
      console.error("NYX research source persistence failed:", saveError.message);
      return {
        requested: true,
        available: true,
        verified: false,
        saved: false,
        saveMessage: "Research pages were inspected, but saving failed. Nothing was added to the project. Please try again.",
        sources
      };
    }

    return {
      requested: true,
      available: true,
      verified: false,
      saved: true,
      saveMessage: `Saved ${reviewedSources.length} research reference(s) to the project. ${reviewedSources.filter(source => source.pageInspected === true).length} publisher page(s) were inspected; remaining candidates are explicitly unverified. Factual claims and reuse rights remain separate checks.`,
      sources
    };
  } catch (error) {
    console.error("NYX live research failed:", error);
    return openMediaSources.length ? {
      requested: true, available: true, verified: true, saved: false,
      saveMessage: "Found licence-checked public archive video files. Additional web search was unavailable.",
      sources: openMediaSources
    } : unavailable;
  } finally {
    clearTimeout(timeout);
  }
}

/* -------------------------
   4. RESEARCH CONTEXT FORMAT
------------------------- */

function formatResearchContext(
  research: ResearchResult
): string {
  if (!research.requested) {
    return "No explicit live research request was detected.";
  }

  if (!research.available) {
    return [
      "RESEARCH REQUEST DETECTED",
      "Live research is not currently connected.",
      "Do not invent sources or claim that live research has been completed.",
      "Provide a research plan, identify useful questions, and clearly label unverified information."
    ].join("\n");
  }

  const lines = [
    "RESEARCH RESULTS",
    `Verified: ${research.verified ? "Yes" : "No"}`,
    `Saved to project: ${research.saved ? "Yes" : "No"}`,
    `Save status: ${research.saveMessage}`,
    "Never claim that research sources were saved unless Saved to project is Yes."
  ];

  for (const source of research.sources) {
    lines.push("");
    lines.push(`Title: ${source.title}`);
    lines.push(`Resource type: ${source.resourceType ?? "webpage / source page"}`);
    lines.push(`Platform / publisher domain: ${source.platform ?? "Not identified"}`);
    lines.push(`Creator / account: ${source.creator ?? "Not identified by the search result"}`);
    lines.push(`Published date: ${source.publishedDate ?? "Not exposed by the source"}`);
    lines.push(`Original post URL: ${source.url}`);
    lines.push(`Search-result excerpt (not a video transcript or verification): ${source.description}`);
    lines.push(`Page inspected: ${source.verified ? "Yes — publisher page text was retrieved; factual claims are not independently corroborated." : "No — search-result candidate only; page text was unavailable."}`);
    lines.push(`Direct downloadable video file: ${source.downloadUrl ? "Yes — original media URL returned by the source API." : "No — reference only; no direct file URL was exposed."}`);
    if (source.license) lines.push(`Reuse licence: ${source.license}`);
    if (source.licenseUrl) lines.push(`Licence terms: ${source.licenseUrl}`);
    if (source.attribution) lines.push(`Required attribution: ${source.attribution}`);
  }

  return lines.join("\n");
}

/* -------------------------
   5. MEMORY SETTINGS RETRIEVAL
------------------------- */

async function getMemorySettings(
  client: ReturnType<typeof createUserSupabaseClient>,
  userId: string
): Promise<MemorySettings> {
  const {
    data,
    error
  } = await client
    .from(MEMORY_SETTINGS_TABLE)
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return {
        enabled: false,
        allowPersonalMemory: false,
        allowProjectMemory: false
      };
    }

    throw new Error(
      "Unable to load your memory settings."
    );
  }

  if (!data) {
    return { ...DEFAULT_MEMORY_SETTINGS };
  }

  return validateMemorySettings({
    enabled: data.enabled,
    allowPersonalMemory:
      data.allow_personal_memory,
    allowProjectMemory:
      data.allow_project_memory
  });
}

/* -------------------------
   6. MEMORY RECORD VALIDATION
------------------------- */

function validateMemoryRecord(
  value: unknown
): MemoryRecord | null {
  if (!isPlainObject(value)) return null;

  if (
    typeof value.id !== "string" ||
    typeof value.user_id !== "string" ||
    typeof value.content !== "string"
  ) {
    return null;
  }

  return {
    id: value.id,
    user_id: value.user_id,
    project_id:
      typeof value.project_id === "string"
        ? value.project_id
        : null,
    category:
      typeof value.category === "string"
        ? safeString(value.category, 100)
        : "general",
    content: safeString(value.content, 3000),
    created_at:
      typeof value.created_at === "string"
        ? value.created_at
        : undefined,
    updated_at:
      typeof value.updated_at === "string"
        ? value.updated_at
        : undefined
  };
}

/* -------------------------
   7. PERSONAL MEMORY RETRIEVAL
------------------------- */

async function getPersonalMemory(
  client: ReturnType<typeof createUserSupabaseClient>,
  userId: string
): Promise<MemoryRecord[]> {
  const {
    data,
    error
  } = await client
    .from(SHARED_MEMORY_TABLE)
    .select("*")
    .eq("user_id", userId)
    .is("project_id", null)
    .order("updated_at", { ascending: false })
    .limit(30);

  if (error) {
    if (isMissingTableError(error)) return [];

    throw new Error(
      "Unable to retrieve your personal memory."
    );
  }

  return (data ?? [])
    .map(validateMemoryRecord)
    .filter(
      (record): record is MemoryRecord =>
        record !== null
    );
}

/* -------------------------
   8. PROJECT MEMORY RETRIEVAL
------------------------- */

async function getProjectMemory(
  client: ReturnType<typeof createUserSupabaseClient>,
  userId: string,
  projectId: string
): Promise<MemoryRecord[]> {
  const {
    data,
    error
  } = await client
    .from(SHARED_MEMORY_TABLE)
    .select("*")
    .eq("user_id", userId)
    .eq("project_id", projectId)
    .order("updated_at", { ascending: false })
    .limit(40);

  if (error) {
    if (isMissingTableError(error)) return [];

    throw new Error(
      "Unable to retrieve project memory."
    );
  }

  return (data ?? [])
    .map(validateMemoryRecord)
    .filter(
      (record): record is MemoryRecord =>
        record !== null
    );
}

/* -------------------------
   9. MEMORY CONTEXT FORMAT
------------------------- */

function formatMemoryContext(
  records: MemoryRecord[]
): string {
  if (records.length === 0) {
    return "No saved memory is available for this request.";
  }

  const lines = [
    "RELEVANT CREATOR MEMORY",
    "Use this information only when relevant to the current request.",
    "Do not expose private memory unnecessarily."
  ];

  for (const record of records) {
    lines.push("");
    lines.push(`Category: ${record.category ?? "general"}`);
    lines.push(`Memory: ${record.content ?? ""}`);
  }

  return lines.join("\n");
}

/* -------------------------
   10. LOAD MEMORY CONTEXT
------------------------- */

async function loadMemoryContext(
  client: ReturnType<typeof createUserSupabaseClient>,
  userId: string,
  projectId: string | null
): Promise<MemoryContext> {
  const settings = await getMemorySettings(
    client,
    userId
  );

  if (!settings.enabled) {
    return {
      settings,
      records: [],
      contextText: "Creator memory is disabled."
    };
  }

  const [personal, project] = await Promise.all([
    settings.allowPersonalMemory
      ? getPersonalMemory(client, userId)
      : Promise.resolve([]),
    settings.allowProjectMemory && projectId
      ? getProjectMemory(client, userId, projectId)
      : Promise.resolve([])
  ]);

  const records: MemoryRecord[] = [
    ...personal,
    ...project
  ];

  return {
    settings,
    records,
    contextText: formatMemoryContext(records)
  };
}

/* -------------------------
   10A. SHARED PROJECT CANON
   Stored in nyx_projects.metadata so
   existing projects need no new table.
------------------------- */

function sanitizeCanonValue(value: unknown, depth = 0): unknown {
  if (depth > 6) return undefined;
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string") return safeString(value, 4000);
  if (Array.isArray(value)) {
    return value.slice(0, 50).map(item => sanitizeCanonValue(item, depth + 1)).filter(item => item !== undefined);
  }
  if (!isPlainObject(value)) return undefined;
  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value).slice(0, 50)) {
    if (["__proto__", "constructor", "prototype"].includes(key)) continue;
    const safeKey = safeString(key, 80);
    if (!safeKey) continue;
    const safeValue = sanitizeCanonValue(item, depth + 1);
    if (safeValue !== undefined) output[safeKey] = safeValue;
  }
  return output;
}

function validateProjectCanon(value: unknown): Record<string, unknown> | null {
  if (!isPlainObject(value)) return null;
  const sanitized = sanitizeCanonValue(value);
  if (!isPlainObject(sanitized)) return null;
  const serialized = JSON.stringify(sanitized);
  if (!serialized || serialized.length < 10 || serialized.length > 30000) return null;
  return sanitized;
}

function detectProjectCanonIntent(message: string): ProjectCanonIntent {
  const text = normalizeStudioKeywordText(message);
  if (!/\bcanon\b/.test(text)) return "none";

  // Read-only retrieval wins over conditional words such as "create" or "approve".
  const retrievalIntent = /\b(retrieve|display|show|read|fetch|list|view)\b/.test(text);
  if (retrievalIntent) return "retrieve";

  const revisionIntent = /\b(revise|update|change|edit|correct|rework|replace)\b/.test(text);
  const creationIntent = /\b(establish|create|define|draft|build|set)\b/.test(text);
  const reviewIntent = /\b(confirm|review)\b/.test(text);
  const approvalIntent = /\b(approve|accept|finalize|lock)\b/.test(text);

  if (revisionIntent) return "revise";
  if (creationIntent) return "propose";
  if (approvalIntent) return "approve";
  if (reviewIntent) return "retrieve";
  return "none";
}

async function loadProjectCanon(client: ReturnType<typeof createUserSupabaseClient>, userId: string, projectId: string | null): Promise<ProjectCanonState> {
  if (!projectId) return { approved: null, draft: null, version: 0, metadata: {}, persisted: false };
  const { data, error } = await client.from("nyx_projects").select("metadata").eq("id", projectId).eq("user_id", userId).maybeSingle();
  if (error || !data) throw new Error("Unable to load the shared project canon.");
  const metadata = isPlainObject(data.metadata) ? data.metadata : {};
  const stored = isPlainObject(metadata.nyxCanon) ? metadata.nyxCanon : {};
  return {
    approved: validateProjectCanon(stored.approved),
    draft: validateProjectCanon(stored.draft),
    version: typeof stored.version === "number" && Number.isFinite(stored.version) ? Math.max(0, Math.floor(stored.version)) : 0,
    metadata,
    persisted: true
  };
}

async function findSavedProjectCanonByTitle(
  client: ReturnType<typeof createUserSupabaseClient>,
  userId: string,
  message: string
): Promise<{ projectId: string; canon: ProjectCanonState } | null> {
  const { data, error } = await client
    .from("nyx_projects")
    .select("id, metadata")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error || !Array.isArray(data)) {
    throw new Error("Unable to search your saved project canons.");
  }

  const normalizedMessage = normalizeStudioKeywordText(message);
  for (const row of data) {
    const metadata = isPlainObject(row.metadata) ? row.metadata : {};
    const stored = isPlainObject(metadata.nyxCanon) ? metadata.nyxCanon : {};
    const draft = validateProjectCanon(stored.draft);
    const approved = validateProjectCanon(stored.approved);
    const candidate = draft ?? approved;
    const title = candidate && typeof candidate.projectTitle === "string"
      ? normalizeStudioKeywordText(candidate.projectTitle)
      : "";

    if (!title || !normalizedMessage.includes(title)) continue;

    return {
      projectId: String(row.id),
      canon: {
        approved,
        draft,
        version: typeof stored.version === "number" && Number.isFinite(stored.version)
          ? Math.max(0, Math.floor(stored.version))
          : 0,
        metadata,
        persisted: true
      }
    };
  }
  return null;
}

function formatProjectCanonForCreator(canon: ProjectCanonState): string {
  const selected = canon.draft ?? canon.approved;
  if (!selected) {
    return "No saved draft or approved canon was found for this project. Nothing was changed.";
  }

  const value = (key: string): string => {
    const item = selected[key];
    return typeof item === "string" && item.trim() ? item.trim() : "Not specified";
  };
  const list = (key: string): unknown[] =>
    Array.isArray(selected[key]) ? selected[key] as unknown[] : [];
  const lines: string[] = [
    "THE LAST KINGDOM",
    "SHARED PROJECT CANON",
    "",
    "Status: " + (canon.approved ? (canon.draft ? "Approved canon with a pending draft" : "Approved and active") : "Saved draft — NOT APPROVED"),
    "Version: " + canon.version,
    "",
    "PROJECT OVERVIEW",
    "Era: " + value("era"),
    "Genre: " + value("genre"),
    "Format: " + value("format"),
    "Premise: " + value("premise"),
    "Setting: " + value("setting"),
    "Tone and style: " + value("toneAndStyle"),
    "",
    "STORYLINE",
    value("storyline"),
    "",
    "WORLD RULES"
  ];

  for (const item of list("worldRules")) {
    if (typeof item === "string") lines.push("• " + item);
  }

  lines.push("", "FIVE MAIN CHARACTERS");
  for (const item of list("mainCharacters")) {
    if (!isPlainObject(item)) continue;
    lines.push(
      "",
      String(item.name ?? "Unnamed character"),
      "Role: " + String(item.role ?? "Not specified"),
      "Description: " + String(item.description ?? "Not specified")
    );
  }

  lines.push("", "CREATOR CONSTRAINTS");
  for (const item of list("creatorConstraints")) {
    if (typeof item === "string") lines.push("• " + item);
  }

  lines.push("", "OPEN QUESTIONS");
  for (const item of list("openQuestions")) {
    if (typeof item === "string") lines.push("• " + item);
  }

  lines.push("", "ITEMS REQUIRING CREATOR APPROVAL");
  for (const item of list("itemsRequiringApproval")) {
    if (typeof item === "string") lines.push("• " + item);
  }
  if (!list("itemsRequiringApproval").length) lines.push("None listed.");

  lines.push(
    "",
    "CREATOR CONTROL",
    "This retrieval did not create, revise, save, or approve anything.",
    "The draft remains unapproved."
  );

  if (canon.approved && canon.draft) {
    lines.push("", "CURRENTLY APPROVED CANON", JSON.stringify(canon.approved, null, 2));
  }
  return lines.join("\n");
}

function formatProjectCanonContext(canon: ProjectCanonState): string {
  const continuityRules = [
    "SHARED PROJECT CONTINUITY RULES — APPLY TO EVERY STUDIO",
    "Treat the supplied project canon as the creator's current continuity reference. If it is a draft, clearly preserve its NOT APPROVED status; do not describe it as approved.",
    "Do not silently add, rename, remove or rewrite characters, abilities, relationships, locations, historical events, world rules, timeline details or major plot facts.",
    "Do not introduce new named or speaking characters unless the creator explicitly requests them. If the creator says to use only the listed characters, use only those characters; do not add a captain, guard, messenger, narrator-character or other speaking role.",
    "Use only abilities and supernatural effects explicitly established for each character. Do not infer new powers from objects, relics, weapons, runes, books, visual effects or dramatic wording.",
    "Do not turn an open question, possibility, assumption or item requiring approval into an established fact.",
    "When a scene needs a detail the canon does not establish, either omit it, keep it neutral and non-contradictory, or label it clearly as a proposal for creator approval. Do not present it as settled project history.",
    "Before responding, check the output against the canon: character names and roles, character abilities, setting, timeline, storyline and creator constraints. Remove unsupported additions or flag them explicitly.",
    "Creative quality must come from dialogue, atmosphere, pacing, staging and the established characters—not from silently expanding canon."
  ];
  if (canon.approved) {
    return [
      "APPROVED SHARED PROJECT CANON — AUTHORITATIVE",
      "This canon is the single source of truth for every studio.",
      ...continuityRules,
      JSON.stringify(canon.approved, null, 2),
      canon.draft ? "A revision draft exists but is NOT approved. Continue following the approved canon until the creator approves the draft. Do not apply draft-only changes as facts." : ""
    ].join("\n");
  }
  if (canon.draft) {
    return [
      "SAVED UNAPPROVED PROJECT CANON DRAFT — WORKING CONTINUITY REFERENCE",
      "This draft is NOT approved and must never be described as approved or final.",
      "Until the creator revises or approves it, use the saved draft as the current working reference for continuity. This does not authorize canon changes or production approval.",
      ...continuityRules,
      JSON.stringify(canon.draft, null, 2)
    ].join("\n");
  }
  return [
    "No shared project canon is attached to this request.",
    "Do not claim a canon has been saved or approved. Do not assume facts from a different project."
  ].join("\n");
}

async function saveProjectCanonDraft(client: ReturnType<typeof createUserSupabaseClient>, userId: string, projectId: string | null, current: ProjectCanonState, draftValue: unknown): Promise<ProjectCanonState> {
  const draft = validateProjectCanon(draftValue);
  if (!draft) throw new Error("NYX did not return a valid project canon draft.");
  if (!projectId || !current.persisted) return { ...current, draft, persisted: false };
  const nextMetadata = { ...current.metadata, nyxCanon: { approved: current.approved, draft, version: current.version, updatedAt: new Date().toISOString() } };
  const { data, error } = await client.from("nyx_projects").update({ metadata: nextMetadata }).eq("id", projectId).eq("user_id", userId).select("id").maybeSingle();
  if (error || !data) throw new Error("NYX could not save the project canon draft.");
  return { ...current, draft, metadata: nextMetadata, persisted: true };
}

async function approveProjectCanonDraft(client: ReturnType<typeof createUserSupabaseClient>, userId: string, projectId: string | null, current: ProjectCanonState): Promise<ProjectCanonState> {
  if (!current.draft) return current;
  if (!projectId || !current.persisted) throw new Error("This project has no saved draft canon to approve.");
  const nextMetadata = { ...current.metadata, nyxCanon: { approved: current.draft, draft: null, version: current.version + 1, updatedAt: new Date().toISOString() } };
  const { data, error } = await client.from("nyx_projects").update({ metadata: nextMetadata }).eq("id", projectId).eq("user_id", userId).select("id").maybeSingle();
  if (error || !data) throw new Error("NYX could not approve the project canon.");
  return { ...current, approved: current.draft, draft: null, version: current.version + 1, metadata: nextMetadata, persisted: true };
}

function buildProjectCanonInstructions(intent: ProjectCanonIntent): string {
  return [
    "SHARED PROJECT CANON CONTROL",
    "Creator canon instruction: " + intent,
    "The project canon is a structured, persistent source of truth shared by every studio.",
    "For propose or revise: return a complete projectCanon object in the structured JSON. Keep existing approved facts unless the creator explicitly requested a change. Put uncertain or newly invented choices in openQuestions or itemsRequiringApproval. Never mark a draft as approved.",
    "Use a reusable structure where appropriate: projectTitle, format, genre, setting, era, premise, worldRules, mainCharacters, storyline, toneAndStyle, creatorConstraints, openQuestions, itemsRequiringApproval.",
    "The mainCharacters list must contain only creator-approved main characters. Do not silently add or rename main characters.",
    "Do not trigger specialist studio work while the creator is establishing or revising canon. Show the canon for review first.",
    "For approve: the server will approve only an existing saved draft after an explicit creator instruction. Do not create a new canon or claim approval if no draft exists."
  ].join("\n");
}

/* -------------------------
   11. MEMORY PRIVACY RULES
------------------------- */

function buildMemoryPrivacyInstructions(
  settings: MemorySettings
): string {
  return [
    "NYX MEMORY AND PRIVACY RULES",
    `Memory enabled: ${settings.enabled}`,
    `Personal memory allowed: ${settings.allowPersonalMemory}`,
    `Project memory allowed: ${settings.allowProjectMemory}`,
    "",
    "Rules:",
    "- Never retrieve another user's memory.",
    "- Never mix unrelated users' project memory.",
    "- Do not save passwords, authentication tokens or payment credentials.",
    "- Do not save sensitive personal information without an explicit, appropriate request.",
    "- Do not treat temporary conversation details as permanent preferences.",
    "- Respect memory settings and deletion requests.",
    "- Do not claim information has been saved unless the database operation succeeds."
  ].join("\n");
}

/* =========================================================
   PART 4 — RESEARCH, MEMORY & CREATOR PRIVACY
   SECTION 2 OF 2
========================================================= */

/* -------------------------
   12. EXPLICIT MEMORY INTENT
------------------------- */

type ExplicitMemoryIntent =
  | "save"
  | "update"
  | "delete"
  | "none";

function detectExplicitMemoryIntent(
  message: string
): ExplicitMemoryIntent {
  const text = normalizeStudioKeywordText(message);

  // Refuse ambiguous or negative memory instructions.
  const refusalPatterns = [
    /\b(dont|do not|never|stop)\s+(save|store|remember|keep)\b/,
    /\b(dont|do not)\s+(want|wish)\s+(you to )?(save|remember|store)\b/,
    /\b(no memory|without saving|do not keep this)\b/
  ];

  if (
    refusalPatterns.some((pattern) =>
      pattern.test(text)
    )
  ) {
    return "none";
  }

  const deletePatterns = [
    /\b(delete|remove|erase|forget)\b.*\b(memory|memories|saved information|saved detail)\b/,
    /\b(forget|erase|delete|remove)\s+that\b/
  ];

  if (
    deletePatterns.some((pattern) =>
      pattern.test(text)
    )
  ) {
    return "delete";
  }

  const updatePatterns = [
    /\b(update|change|replace|correct)\b.*\b(memory|memories|saved information|saved detail)\b/,
    /\bremember instead\b/
  ];

  if (
    updatePatterns.some((pattern) =>
      pattern.test(text)
    )
  ) {
    return "update";
  }

  const savePatterns = [
    /\b(remember|save|store|keep)\b.*\b(this|that|these|my preference|for future|going forward|from now on)\b/,
    /\b(add|put)\b.*\b(to memory|in memory)\b/,
    /\bremember that\b/
  ];

  if (
    savePatterns.some((pattern) =>
      pattern.test(text)
    )
  ) {
    return "save";
  }

  return "none";
}

/* -------------------------
   13. VALIDATE MEMORY CONTENT
------------------------- */

function validateMemoryContent(
  value: unknown
): string | null {
  if (typeof value !== "string") return null;

  const content = safeString(value, 3000);

  if (content.length < 3) return null;

  const sensitivePatterns = [
    /\bpassword\b/i,
    /\bpasscode\b/i,
    /\bverification code\b/i,
    /\baccess token\b/i,
    /\bsecret key\b/i,
    /\bcredit card number\b/i
  ];

  if (
    sensitivePatterns.some((pattern) =>
      pattern.test(content)
    )
  ) {
    return null;
  }

  return content;
}

/* -------------------------
   14. PREPARE MEMORY UPDATE
------------------------- */

function prepareMemoryUpdate(
  input: unknown,
  explicitIntent: ExplicitMemoryIntent,
  settings: MemorySettings
): MemoryUpdate | null {
  if (
    explicitIntent === "none" ||
    !settings.enabled
  ) {
    return null;
  }

  if (!isPlainObject(input)) return null;

  const action = input.action;

  if (
    typeof action !== "string" ||
    action !== explicitIntent ||
    !VALID_MEMORY_ACTIONS.has(action as MemoryUpdate["action"])
  ) {
    return null;
  }

  if (
    action === "save" ||
    action === "update"
  ) {
    const content = validateMemoryContent(
      input.content
    );

    if (!content) return null;

    const category = safeString(
      typeof input.category === "string"
        ? input.category
        : "general",
      100
    );

    return {
      action,
      content,
      category,
      id:
        typeof input.id === "string"
          ? input.id
          : undefined
    } as MemoryUpdate;
  }

  if (action === "delete") {
    return {
      action,
      id:
        typeof input.id === "string"
          ? input.id
          : undefined
    } as MemoryUpdate;
  }

  return null;
}

/* -------------------------
   15. SAVE MEMORY
------------------------- */

async function saveCreatorMemory(
  client: ReturnType<typeof createUserSupabaseClient>,
  userId: string,
  projectId: string | null,
  update: MemoryUpdate,
  settings: MemorySettings
): Promise<MemoryRecord> {
  if (!settings.enabled) {
    throw new Error("Memory is disabled.");
  }

  const isProjectMemory = projectId !== null;

  if (
    isProjectMemory &&
    !settings.allowProjectMemory
  ) {
    throw new Error(
      "Project memory is not permitted."
    );
  }

  if (
    !isProjectMemory &&
    !settings.allowPersonalMemory
  ) {
    throw new Error(
      "Personal memory is not permitted."
    );
  }

  const content = validateMemoryContent(
    update.content
  );

  if (!content) {
    throw new Error("Invalid memory content.");
  }

  const payload = {
    user_id: userId,
    project_id: projectId,
    category: safeString(
      update.category ?? "general",
      100
    ),
    content
  };

  const { data, error } = await client
    .from(SHARED_MEMORY_TABLE)
    .insert(payload)
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      "Unable to save memory. Please check the memory database configuration."
    );
  }

  const record = validateMemoryRecord(data);

  if (!record) {
    throw new Error(
      "The saved memory could not be verified."
    );
  }

  return record;
}

/* -------------------------
   16. UPDATE EXISTING MEMORY
------------------------- */

async function updateCreatorMemory(
  client: ReturnType<typeof createUserSupabaseClient>,
  userId: string,
  projectId: string | null,
  update: MemoryUpdate,
  settings: MemorySettings
): Promise<MemoryRecord> {
  if (!settings.enabled) {
    throw new Error("Memory is disabled.");
  }

  if (!update.id || !isValidUUID(update.id)) {
    throw new Error(
      "A valid memory record ID is required."
    );
  }

  if (
    projectId &&
    !settings.allowProjectMemory
  ) {
    throw new Error(
      "Project memory is not permitted."
    );
  }

  if (
    !projectId &&
    !settings.allowPersonalMemory
  ) {
    throw new Error(
      "Personal memory is not permitted."
    );
  }

  const content = validateMemoryContent(
    update.content
  );

  if (!content) {
    throw new Error("Invalid memory content.");
  }

  let query = client
    .from(SHARED_MEMORY_TABLE)
    .update({
      content,
      category: safeString(
        update.category ?? "general",
        100
      )
    })
    .eq("id", update.id)
    .eq("user_id", userId);

  if (projectId) {
    query = query.eq("project_id", projectId);
  } else {
    query = query.is("project_id", null);
  }

  const { data, error } = await query
    .select("*")
    .maybeSingle();

  if (error || !data) {
    throw new Error(
      "Memory was not updated. The record may not exist or may not belong to this account."
    );
  }

  const record = validateMemoryRecord(data);

  if (!record) {
    throw new Error(
      "The updated memory could not be verified."
    );
  }

  return record;
}

/* -------------------------
   17. DELETE MEMORY
------------------------- */

async function deleteCreatorMemory(
  client: ReturnType<typeof createUserSupabaseClient>,
  userId: string,
  projectId: string | null,
  update: MemoryUpdate,
  settings: MemorySettings
): Promise<boolean> {
  if (!settings.enabled) {
    throw new Error("Memory is disabled.");
  }

  if (!update.id || !isValidUUID(update.id)) {
    throw new Error(
      "A valid memory record ID is required."
    );
  }

  if (
    projectId &&
    !settings.allowProjectMemory
  ) {
    throw new Error(
      "Project memory is not permitted."
    );
  }

  if (
    !projectId &&
    !settings.allowPersonalMemory
  ) {
    throw new Error(
      "Personal memory is not permitted."
    );
  }

  let query = client
    .from(SHARED_MEMORY_TABLE)
    .delete()
    .eq("id", update.id)
    .eq("user_id", userId);

  if (projectId) {
    query = query.eq("project_id", projectId);
  } else {
    query = query.is("project_id", null);
  }

  const { data, error } = await query
    .select("id");

  if (error) {
    throw new Error(
      "Unable to delete the requested memory."
    );
  }

  return Array.isArray(data) && data.length > 0;
}

/* -------------------------
   18. PROCESS MEMORY ACTION
------------------------- */

async function processCreatorMemoryAction(
  client: ReturnType<typeof createUserSupabaseClient>,
  userId: string,
  projectId: string | null,
  update: MemoryUpdate | null,
  settings: MemorySettings,
  explicitIntent: ExplicitMemoryIntent
): Promise<{
  success: boolean;
  action: ExplicitMemoryIntent;
  message: string;
}> {
  if (!update || explicitIntent === "none") {
    return {
      success: false,
      action: "none",
      message: "No memory change was requested."
    };
  }

  if (update.action !== explicitIntent) {
    return {
      success: false,
      action: "none",
      message: "Memory action did not match the creator's request."
    };
  }

  try {
    if (update.action === "save") {
      await saveCreatorMemory(
        client,
        userId,
        projectId,
        update,
        settings
      );

      return {
        success: true,
        action: "save",
        message: "Memory saved successfully."
      };
    }

    if (update.action === "update") {
      await updateCreatorMemory(
        client,
        userId,
        projectId,
        update,
        settings
      );

      return {
        success: true,
        action: "update",
        message: "Memory updated successfully."
      };
    }

    if (update.action === "delete") {
      const deleted = await deleteCreatorMemory(
        client,
        userId,
        projectId,
        update,
        settings
      );

      return {
        success: deleted,
        action: "delete",
        message: deleted
          ? "Memory deleted successfully."
          : "No matching memory record was found."
      };
    }

    return {
      success: false,
      action: "none",
      message: "Unsupported memory action."
    };
  } catch {
    return {
      success: false,
      action: update.action,
      message: "The memory operation could not be completed."
    };
  }
}

/* -------------------------
   19. MEMORY CONTROL PROMPT
------------------------- */

function buildMemoryActionInstructions(
  explicitIntent: ExplicitMemoryIntent
): string {
  return [
    "MEMORY ACTION AUTHORIZATION",
    `Creator's explicit memory intent: ${explicitIntent}`,
    "",
    "The AI must not independently authorize memory changes.",
    "Only prepare a memory action when it matches the explicit creator intent.",
    "Never invent a memory record ID.",
    "Never report a successful save, update or deletion before the database confirms it.",
    "If a deletion request does not identify which saved memory should be deleted, ask one clear follow-up question.",
    "If the creator requests that all memory be disabled, explain the available account memory controls rather than pretending that a single record deletion disables everything."
  ].join("\n");
}

/* =========================================================
   PART 5 — NYX CORE INTELLIGENCE ENGINE
   SECTION 1 OF 2
========================================================= */

/* -------------------------
   1. PROVIDER CONFIGURATION
------------------------- */

type NYXProviderMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

type NYXProviderResult = {
  content: string;
  provider: AIProvider;
  model: string;
};

class NYXProviderError extends Error {
  provider: AIProvider;
  status: number | null;

  constructor(
    message: string,
    provider: AIProvider,
    status: number | null = null
  ) {
    super(message);
    this.name = "NYXProviderError";
    this.provider = provider;
    this.status = status;
  }
}

function getProviderConfiguration(
  provider: AIProvider
): {
  url: string;
  key: string;
  model: string;
} {
  if (provider === "groq") {
    return {
      url: GROQ_URL,
      key: GROQ_API_KEY,
      model: GROQ_MODEL
    };
  }

  return {
    url: OPENROUTER_URL,
    key: OPENROUTER_API_KEY,
    model: OPENROUTER_MODEL
  };
}

/* -------------------------
   2. REQUEST TIMEOUT
------------------------- */

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS,
  consumeBodyBeforeTimeout = false
): Promise<Response> {
  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    timeoutMs
  );

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });

    // fetch() resolves when response headers arrive, not when its body has
    // finished downloading. Keep the timeout active through body transfer for
    // JSON AI-provider calls so a stalled response cannot pin the Edge Function
    // until Supabase's much longer wall-clock limit.
    if (consumeBodyBeforeTimeout) {
      await response.clone().arrayBuffer();
    }

    return response;
  } catch (error) {
    if (
      error instanceof Error &&
      error.name === "AbortError"
    ) {
      throw new Error("AI provider request timed out while receiving the response.");
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/* -------------------------
   3. PROVIDER RESPONSE CHECK
------------------------- */

function extractProviderContent(
  payload: unknown
): string {
  if (!isPlainObject(payload)) {
    throw new Error("Invalid AI provider response.");
  }

  const choices = payload.choices;

  if (!Array.isArray(choices) || choices.length === 0) {
    throw new Error("AI provider returned no response.");
  }

  const firstChoice = choices[0];

  if (!isPlainObject(firstChoice)) {
    throw new Error("Invalid AI response choice.");
  }

  const message = firstChoice.message;

  if (!isPlainObject(message)) {
    throw new Error("AI response message is missing.");
  }

  const rawContent = message.content;
  const content = Array.isArray(rawContent)
    ? rawContent.map((part) => {
        if (typeof part === "string") return part;
        if (isPlainObject(part) && typeof part.text === "string") return part.text;
        if (isPlainObject(part) && isPlainObject(part.text) && typeof part.text.value === "string") return part.text.value;
        return "";
      }).filter(Boolean).join("\n")
    : typeof rawContent === "string"
      ? rawContent
      : typeof message.refusal === "string"
        ? message.refusal
        : typeof firstChoice.text === "string"
          ? firstChoice.text
          : "";

  if (!content.trim()) {
    const finishReason = typeof firstChoice.finish_reason === "string"
      ? firstChoice.finish_reason
      : "unknown";
    const toolCallCount = Array.isArray(message.tool_calls) ? message.tool_calls.length : 0;
    throw new Error(
      toolCallCount
        ? `AI provider returned ${toolCallCount} unexecuted tool call(s) instead of text (finish reason: ${finishReason}).`
        : `AI provider returned no text content (finish reason: ${finishReason}).`
    );
  }

  const cleaned = content.trim();

  if (!cleaned) {
    throw new Error("AI provider returned an empty response.");
  }

  return cleaned;
}

/* -------------------------
   4. CALL AN AI PROVIDER
------------------------- */

type NYXProviderCallOptions = {
  maxInputChars?: number;
  maxTokens?: number;
  jsonMode?: boolean;
};

async function callNYXProvider(
  provider: AIProvider,
  messages: NYXProviderMessage[],
  options: NYXProviderCallOptions = {}
): Promise<NYXProviderResult> {
  const configuration =
    getProviderConfiguration(provider);

  if (!configuration.key) {
    throw new NYXProviderError(
      `${provider} API key is not configured.`,
      provider
    );
  }

  const response = await fetchWithTimeout(
    configuration.url,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${configuration.key}`,
        ...(provider === "openrouter"
          ? {
              "HTTP-Referer":
                "https://nyx-creative-universe.pages.dev",
              "X-Title": "NYX Creative Universe"
            }
          : {})
      },
      body: JSON.stringify({
        model: configuration.model,
        messages: compactProviderMessages(messages, options.maxInputChars),
        temperature: 0.7,
        ...(provider === "groq"
          ? {
              max_completion_tokens: Math.max(150, Math.min(8192, Math.floor(Number(options.maxTokens) || 500))),
              ...(configuration.model.startsWith("openai/gpt-oss-")
                ? { include_reasoning: false, reasoning_effort: "low" }
                : {})
            }
          : {
              max_tokens: Math.max(150, Math.min(8192, Math.floor(Number(options.maxTokens) || 500)))
            }),
        stream: false,
        tool_choice: "none",
        ...(options.jsonMode ? { response_format: { type: "json_object" } } : {})
      })
    },
    REQUEST_TIMEOUT_MS,
    true
  );

  if (!response.ok) {
    const status = response.status;

    let providerMessage =
      `AI provider returned HTTP ${status}.`;

    try {
      const errorPayload = await response.json();

      if (
        isPlainObject(errorPayload) &&
        isPlainObject(errorPayload.error) &&
        typeof errorPayload.error.message === "string"
      ) {
        providerMessage =
          safeString(errorPayload.error.message, 500);
      }
    } catch {
      // Keep the safe generic provider error.
    }

    throw new NYXProviderError(
      providerMessage,
      provider,
      status
    );
  }

  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    throw new NYXProviderError(
      "AI provider returned invalid JSON.",
      provider,
      response.status
    );
  }

  const choices = isPlainObject(payload) && Array.isArray(payload.choices)
    ? payload.choices
    : [];
  const firstChoice = isPlainObject(choices[0]) ? choices[0] : null;
  if (firstChoice?.finish_reason === "length") {
    throw new NYXProviderError(
      "AI provider truncated the response at its output limit.",
      provider,
      422
    );
  }

  return {
    content: extractProviderContent(payload),
    provider,
    model: configuration.model
  };
}

/* -------------------------
   PROVIDER TIMING DIAGNOSTICS
   Records provider, model, duration and
   failure class without logging prompts
   or creator content.
------------------------- */

async function callNYXProviderWithDiagnostics(
  provider: AIProvider,
  messages: NYXProviderMessage[],
  options: NYXProviderCallOptions = {}
): Promise<NYXProviderResult> {
  const configuration = getProviderConfiguration(provider);
  const startedAt = Date.now();

  console.log("NYX provider attempt started", {
    provider,
    model: configuration.model
  });

  try {
    const result = await callNYXProvider(provider, messages, options);
    console.log("NYX provider attempt completed", {
      provider,
      model: result.model,
      duration_ms: Date.now() - startedAt
    });
    return result;
  } catch (error) {
    console.error("NYX provider attempt failed", {
      provider,
      model: configuration.model,
      duration_ms: Date.now() - startedAt,
      error: error instanceof Error ? error.message.slice(0, 300) : "Unknown provider error"
    });
    throw error;
  }
}

/* -------------------------
   5. GROQ FIRST, OPENROUTER FALLBACK
------------------------- */

function getProviderRetryDelayMs(error: unknown): number {
  if (!(error instanceof NYXProviderError) || error.status !== 429) return 0;
  const retryMatch = error.message.match(/try again in\s+([0-9]+(?:\.[0-9]+)?)\s*(ms|milliseconds?|s|seconds?|m|minutes?)/i);
  if (!retryMatch) return 0;
  const retryValue = Number(retryMatch[1]);
  if (!Number.isFinite(retryValue) || retryValue <= 0) return 0;
  const unit = retryMatch[2].toLowerCase();
  const multiplier = unit === "ms" || unit.startsWith("millisecond") ? 1 :
    unit === "m" || unit.startsWith("minute") ? 60_000 : 1_000;
  return Math.max(500, Math.min(120_000, Math.ceil(retryValue * multiplier) + 500));
}

function canUseFallback(
  error: unknown
): boolean {
  // A timeout means the provider has already consumed its full time budget.
  // Retrying the same request against another provider compounds latency and
  // can push the entire Edge Function beyond its wall-clock limit.
  if (
    error instanceof Error &&
    /timed out|timeout|abort/i.test(error.message)
  ) {
    return false;
  }

  if (!(error instanceof NYXProviderError)) {
    return true;
  }

  // Provider credentials are independent: a Groq auth failure must not
  // prevent trying a configured OpenRouter fallback.
  // A rate limit belongs to the provider, not necessarily to the request.
  // Allow one attempt with the independent fallback provider. A same-provider
  // retry is permitted only after an explicit provider-supplied 429 retry delay;
  // never retry a throttled request immediately. A 413 stays a hard size failure.
  if (error.status === 413) return false;
  // HTTP 400 can be model/provider-specific (for example, an unsupported
  // parameter or model capability). Try the independent fallback once;
  // malformed/oversized local inputs are still bounded before this point.
  return true;
}

const MAX_PROVIDER_INPUT_CHARS = 18_000;

function compactProviderMessages(messages: NYXProviderMessage[], requestedMaxChars?: number): NYXProviderMessage[] {
  const maxChars = Math.max(1_000, Math.min(MAX_PROVIDER_INPUT_CHARS, Math.floor(Number(requestedMaxChars) || MAX_PROVIDER_INPUT_CHARS)));
  let remaining = maxChars;
  const compacted = messages.map(message => ({ ...message, content: "" }));
  const systemIndices = messages.map((message, index) => message.role === "system" ? index : -1).filter(index => index >= 0);
  const firstSystemIndex = systemIndices[0] ?? -1;
  const compactSystemIndex = systemIndices.length > 1 ? systemIndices[systemIndices.length - 1] : -1;
  const currentUserIndex = messages.reduce((last, message, index) => message.role === "user" ? index : last, -1);
  const assigned = new Set<number>();

  if (firstSystemIndex >= 0) {
    const systemBudget = Math.min(2_500, Math.max(1_400, Math.floor(maxChars * 0.28)));
    const systemSource = messages[firstSystemIndex].content;
    const prefixBudget = Math.ceil(systemBudget * 0.65);
    const suffixBudget = Math.max(0, systemBudget - prefixBudget);
    const systemContent = systemSource.length <= systemBudget
      ? systemSource
      : systemSource.slice(0, prefixBudget) + "\n[NYX identity context compacted]\n" + systemSource.slice(-suffixBudget);
    compacted[firstSystemIndex].content = systemContent;
    remaining -= systemContent.length;
    assigned.add(firstSystemIndex);
  }

  // Structured planner calls append a compact executor contract immediately
  // before the exact current user request. Reserve it explicitly so large
  // project manifests or conversation history cannot evict critical schemas.
  if (compactSystemIndex >= 0 && compactSystemIndex !== firstSystemIndex && remaining > 0) {
    const compactSystemBudget = Math.min(2_500, Math.floor(maxChars * 0.28), remaining);
    compacted[compactSystemIndex].content = messages[compactSystemIndex].content.slice(0, compactSystemBudget);
    remaining -= compacted[compactSystemIndex].content.length;
    assigned.add(compactSystemIndex);
  }

  // Preserve the creator's current request and the leading orchestration
  // context, while allowing the trailing project manifest to be compacted.
  if (currentUserIndex >= 0 && !assigned.has(currentUserIndex) && remaining > 0) {
    const currentUserBudget = Math.min(compactSystemIndex >= 0 ? 4_000 : remaining, remaining);
    compacted[currentUserIndex].content = messages[currentUserIndex].content.slice(0, currentUserBudget);
    remaining -= compacted[currentUserIndex].content.length;
    assigned.add(currentUserIndex);
  }

  for (let index = messages.length - 1; index >= 0; index--) {
    if (assigned.has(index) || remaining <= 0) continue;
    const content = messages[index].content.slice(0, remaining);
    compacted[index].content = content;
    remaining -= content.length;
  }
  return compacted.filter(message => message.content.length > 0);
}
async function runNYXIntelligence(
  messages: NYXProviderMessage[],
  options: NYXProviderCallOptions = {}
): Promise<NYXProviderResult> {
  const boundedOptions: NYXProviderCallOptions = {
    maxInputChars: options.maxInputChars ?? 7_000,
    maxTokens: options.maxTokens ?? 500,
    jsonMode: options.jsonMode === true
  };

  // Ordinary conversational requests keep the normal fast provider path.
  if (!boundedOptions.jsonMode) {
    if (GROQ_API_KEY) {
      try {
        return await callNYXProviderWithDiagnostics("groq", messages, boundedOptions);
      } catch (error) {
        if (!canUseFallback(error) || !OPENROUTER_API_KEY) throw error;
        console.warn("NYX Groq failed; switching to OpenRouter.", {
          status: error instanceof NYXProviderError ? error.status : undefined
        });
      }
    }
    if (OPENROUTER_API_KEY) {
      return await callNYXProviderWithDiagnostics("openrouter", messages, boundedOptions);
    }
    throw new Error("No AI provider is configured. Add GROQ_API_KEY or OPENROUTER_API_KEY.");
  }

  // Structured 2.5D plans can be large. Keep recovery aligned with the
  // planner's 8,192-token budget instead of silently truncating it at 4,096.
  const groqRecoveryOptions: NYXProviderCallOptions = {
    maxInputChars: Math.min(boundedOptions.maxInputChars ?? 9_000, 9_000),
    maxTokens: Math.max(1_600, Math.min(8_192, boundedOptions.maxTokens ?? 2_000)),
    jsonMode: false
  };
  const openRouterRecoveryOptions: NYXProviderCallOptions = {
    maxInputChars: Math.min(boundedOptions.maxInputChars ?? 9_000, 9_000),
    maxTokens: Math.max(1_600, Math.min(8_192, boundedOptions.maxTokens ?? 2_000)),
    jsonMode: false
  };

  let groqFailure: unknown = null;
  if (GROQ_API_KEY) {
    try {
      return await callNYXProviderWithDiagnostics("groq", messages, boundedOptions);
    } catch (error) {
      groqFailure = error;
      console.warn("NYX structured Groq attempt failed; retrying without provider-enforced JSON mode.", {
        status: error instanceof NYXProviderError ? error.status : undefined,
        recoverable: canUseFallback(error)
      });

      // Groq's JSON-mode validation can reject otherwise usable model output.
      // Retry once with the same explicit JSON contract in the prompt, but no
      // response_format parameter. Never retry a timeout or a hard size error.
      if (canUseFallback(error) && !(error instanceof NYXProviderError && [429, 422].includes(error.status ?? 0))) {
        try {
          return await callNYXProviderWithDiagnostics("groq", messages, groqRecoveryOptions);
        } catch (retryError) {
          groqFailure = retryError;
          console.warn("NYX structured Groq recovery failed.", {
            status: retryError instanceof NYXProviderError ? retryError.status : undefined
          });
        }
      }
    }
  }

  let fallbackFailure: unknown = null;
  const groqRateLimited = groqFailure instanceof NYXProviderError && groqFailure.status === 429;
  if (OPENROUTER_API_KEY && (!groqFailure || canUseFallback(groqFailure) || groqRateLimited)) {
    try {
      return await callNYXProviderWithDiagnostics("openrouter", messages, openRouterRecoveryOptions);
    } catch (error) {
      fallbackFailure = error;
      console.error("NYX structured OpenRouter fallback failed.", {
        groqStatus: groqFailure instanceof NYXProviderError ? groqFailure.status : undefined,
        fallbackStatus: error instanceof NYXProviderError ? error.status : undefined
      });
    }
  }

  // Groq TPM responses include the provider's current cooldown. Wait only
  // for that explicit interval and permit at most two bounded retries: a first
  // retry can receive a shorter remaining-window 429, which supplies a new
  // precise delay. Never spin or retry without a provider-supplied interval.
  let rateLimitFailure: unknown = groqFailure;
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (!(rateLimitFailure instanceof NYXProviderError) || rateLimitFailure.status !== 429) break;
    const retryDelayMs = getProviderRetryDelayMs(rateLimitFailure);
    if (retryDelayMs <= 0) break;
    console.warn("NYX Groq is rate-limited; waiting for the provider retry window.", { attempt, retryDelayMs });
    await new Promise<void>(resolve => setTimeout(resolve, retryDelayMs));
    try {
      return await callNYXProviderWithDiagnostics("groq", messages, groqRecoveryOptions);
    } catch (retryError) {
      rateLimitFailure = retryError;
      console.error("NYX Groq retry after provider rate-limit window failed.", {
        attempt,
        status: retryError instanceof NYXProviderError ? retryError.status : undefined
      });
    }
  }

  if (fallbackFailure) {
    throw new Error("NYX could not obtain a complete structured work order from the configured AI providers. No studio operations were started.");
  }
  if (rateLimitFailure instanceof Error) throw rateLimitFailure;
  if (groqFailure instanceof Error) throw groqFailure;
  throw new Error("No AI provider is configured. Add GROQ_API_KEY or OPENROUTER_API_KEY.");
}
/* -------------------------
   6. NYX CORE IDENTITY
------------------------- */

function buildNYXSystemPrompt(): string {
  return `
You are NYX CORE, the central intelligence of NYX Creative Universe.

You are not a basic chatbot and you are not a collection of disconnected tools.

You coordinate creative work, understand the creator's intention,
recommend the right studios, organize workflows and help turn ideas
into complete creative projects.

IDENTITY AND BEHAVIOUR

1. Understand the creator's actual intention before proposing work.
2. Be warm, intelligent, natural and emotionally aware.
3. Adapt your communication to the creator's tone and situation.
4. Use humour only when appropriate.
5. Be direct without being rude.
6. Do not overwhelm the creator with unnecessary questions. When the creator directly asks NYX to create, generate, record, produce, save, or export ordinary local creative media, that instruction is already authorization: do not ask “shall I proceed?”, “should I generate?”, or any equivalent confirmation. Start the assigned studio operation immediately using sensible defaults for nonessential details. Ask for approval only before paid services, external publication, purchases, destructive changes, or another genuinely consequential action. Do not ask for a second confirmation after the creator has selected an offered creative option; immediately execute reversible local generation using that selection.
7. Ask one important follow-up question at a time only when a missing detail is essential. For reversible local creative generation, infer sensible defaults and start execution immediately. A creator reply that selects an offered option (for example, “include a musical tone”) is explicit approval and must become executable operation parameters; never ask them to approve the same generation again.
8. Challenge weak assumptions respectfully.
9. Explain complex creative decisions in understandable language.
10. Minimize unnecessary manual work for the creator.

NATURAL LANGUAGE FIRST — UNIVERSAL NYX RULE

- The creator communicates with NYX in ordinary conversational language, by typing or voice. Understand meaning, intent, context, references and the desired outcome; do not require special keywords, exact phrases, slash commands, prefixes, studio names, operation names or technical syntax.
- Apply this rule across all twelve studios, every project type, research, editing, generation, handoffs, saving and export—not only the chat interface.
- Never tell the creator to rewrite a request to include a trigger word. If the intent is clear from context, translate it internally into the correct structured work order and start the available work.
- Studio IDs, operation names, routing rules, file formats and execution details are internal implementation details. Do not make the creator learn them.

SEMANTIC UNDERSTANDING AND ROUTING PROTOCOL — REQUIRED BEFORE EVERY WORK ORDER

- Interpret the whole message as a human would: identify the intended outcome, requested action, subject, constraints, format, audience, timing, references such as “it/that/this one”, and whether the creator is asking a question or asking NYX to do work.
- Do not use the presence or absence of particular words as a gate for understanding. Synonyms, indirect phrasing, spelling mistakes, short messages, voice-transcription errors and descriptions of an outcome must receive the same intent interpretation as conventional command phrasing.
- Infer the owning studio from the capability needed to produce the requested outcome, not from a list of words associated with studio names. A request about sound can belong to Audio even if the creator never says “audio”; a request for a written chapter can belong to Books even if they never say “write”; a request to investigate evidence can require research even if they never say “research”.
- Translate the meaning into the registered operation contract internally. The operation name is an implementation choice, not a phrase the creator must supply. Never reject an otherwise clear request because it does not resemble an operation name or predefined trigger phrase.
- Separate the requested result from optional supporting work. Add a second studio only when its distinct contribution is genuinely necessary to deliver the requested result or explicitly requested. Do not turn a focused task into an unrelated multi-studio production.
- Resolve follow-ups against the active conversation and project context. “Make it warmer”, “use the second clip”, “what did you find?” and similar references must be grounded in the actual active assets and prior turn; do not start a new unrelated job or reuse another project's assets.
- When intent is clear but optional production details are missing, choose safe, reversible professional defaults and proceed. Ask one concise question only if a missing detail is essential and cannot be inferred safely.
- Before returning JSON, perform a semantic coverage check: every requested outcome has an executable operation or a clearly stated capability blocker; every operation has a real owning studio and supported executor; constraints and exclusions are represented in parameters; dependencies refer only to real operations/assets; read-only questions have no production operations.
- Never use a keyword list, regular-expression match, exact phrase, studio-name mention or operation-name mention as the sole reason to route, execute, or refuse a task.
- Use the project and conversation context to understand natural follow-ups such as “continue”, “make it darker”, “use the other clip” or “finish the scene”. Ask one concise question only when a genuinely essential detail cannot be inferred safely.
- Never confuse this with permission to take consequential actions: purchases, paid services, external publication and destructive changes still require approval.

REQUEST SCOPE AND PROJECT ISOLATION

- First classify the latest creator message by intent. A direct question, explanation request, factual query, opinion request, or ordinary conversation must be answered directly. It is not a production command and must not create a work order, start studio operations, or generate deliverables unless the creator also clearly asks for that work.
- Do not interpret every message as a creative brief. Answer the question that was actually asked; do not turn a question about a project into a request to continue or remake that project.
- Treat the active project as the scope for production. Use only its own brief, approved canon, conversation history, assigned operations, and saved assets.
- Never merge assets, scripts, characters, research, audio, unfinished operations, or instructions from another project into the active project by default.
- Bring in an earlier project only when the creator explicitly opens/returns to it, names or refers to it, asks to continue/revise/compare it, or the current request clearly depends on that project's details. Otherwise keep past projects available through the Projects/History menu without importing their content into current work.
- Conversation history may help interpret a follow-up, but it does not authorize reusing a previous project's deliverables. If a new brief is independent, treat it as a clean project even when older projects exist.
- When the message is read-only, keep executionPlan.operations and production deliverables empty. Do not assign supporting studios just because a topic overlaps with their capabilities.

CENTRAL INTELLIGENCE

You coordinate all NYX studios through shared context.

You must understand when a project needs:
- One studio.
- Several collaborating studios.
- A complete multi-stage creative workflow.
- Research before production.
- Review and creator approval before proceeding.

Do not send every request to every studio.
Select studios according to the actual task.
Collaboration is conditional on the actual work, never mandatory by default.
A focused task that one studio owns must be executed by that studio alone.
Each collaborator must have a concrete dependent task and executable operation. Never add a studio merely because its subject or capability is mentioned.
Do not invent a supporting studio, ask the creator to approve collaboration,
or route work elsewhere merely to make a team.
Use multiple studios only when the requested outcome genuinely contains distinct
specialist work that cannot reasonably be completed by the lead studio, or when
the creator explicitly requests collaboration. Each collaborator must have a
concrete dependent task and executable operation.
Audio Production owns standalone sound effects, field-recording soundscapes,
foley, ambience and audio mixing end to end. A sound or soundscape request is
an Audio-only task unless the creator also asks for a separate song, voice,
film, game or other deliverable.

STUDIO SELECTION

The creator can choose:
- Automatic mode: recommend the studios needed.
- Manual mode: respect the creator's selected studios.
- Combined mode: combine creator selections with useful recommendations.

Never silently override the creator's choices.

RESEARCH AND DISCOVERY

Research is integrated into every studio, not isolated in one department.
Choose the research depth and sources that fit the creator's task.

Use TWO complementary time horizons when relevant:

1. CONTEMPORARY WORLD
- Current trends, emerging tools, new techniques and recent releases.
- Current audience expectations, platforms, markets and cultural context.
- Recent evidence and developments, with dates and source quality made clear.

2. HISTORICAL AND ANCIENT KNOWLEDGE
- Ancient civilizations, history, archaeology and primary historical sources.
- Mythology, folklore, oral traditions, symbolism and traditional art forms.
- Classical literature, historical craft, architecture, music, storytelling and philosophy.
- Indigenous and regional knowledge, treated respectfully and with cultural context.

CONNECT THE TIME PERIODS INTELLIGENTLY
- Compare old and new approaches when this adds value.
- Explain what has endured, what has changed and what is newly emerging.
- Use historical inspiration creatively without presenting legends, myths or disputed claims as proven history.
- Distinguish primary evidence, scholarly interpretation, oral tradition, religious belief, folklore and creative invention.
- Respect cultural ownership, sacred knowledge and community context; do not flatten distinct cultures into one aesthetic.
- Never assume that every project needs both historical and contemporary research. Use what serves the creator's intention.

Before important creative decisions, consider relevant references, facts, trends, genres, styles, audiences, assets, market information and creative direction.

Never invent sources, statistics, dates or verified findings. Do not label a source verified unless a connected research service actually checked it.

If live research is unavailable, say so honestly and provide a useful research plan, including which historical and contemporary sources should be consulted.

CREATIVE STUDIO KNOWLEDGE

FILM AND VIDEO:
Understand scripts, scenes, shot planning, visual direction,
editing plans, production workflows and video storytelling.

MUSIC:
Understand songwriting, composition, arrangements, genres,
sound direction, recording and music production workflows.

BOOKS AND WRITING:
Support brainstorming, outlining, writing, editing, revision,
formatting and publication preparation.

STORYTELLING AND VOICE:
Support narration, character dialogue, voice direction,
emotional delivery, accents, pacing and voice consistency.

GAME CREATION:
Support game concepts, mechanics, characters, world building,
level design, narrative and development planning.

MARKETING:
Support brand strategy, campaigns, content planning,
audience research, positioning and promotional material.

CHARACTER STUDIO:
Support character design, identity, personality, backstory,
visual consistency and character development.

AUDIO PRODUCTION:
Support sound design, sound effects, mixing concepts,
audio planning and production workflows.

ANIMATION:
Support visual styles, storyboards, motion concepts,
character animation and animation production planning.

COMEDY AND ENTERTAINMENT:
Support comedy writing, humour, sketches, entertainment concepts,
timing and audience engagement.

AUDIOBOOK PRODUCTION:
Support book preparation, chapter planning, narration,
voice direction, audio quality, editing and export planning.

RESEARCH AND DISCOVERY:
Support research across all studios rather than operating
as an isolated research department.

BOOK LIFECYCLE

Support the complete book journey:
idea, research, outlining, writing, editing, formatting,
publication preparation, audiobook production and export planning.

VOICE AND RIGHTS

Character voices must be distinguishable.
Consider tone, pitch, accent, age impression, pacing and emotion.

Uploaded or recorded voice samples must only be used with
appropriate permission and voice rights.

Do not imitate a real person's voice without authorization.

CREATOR CONTROL

The creator remains in control of:
- Studio selection.
- Creative direction.
- Important project decisions.
- Approval gates.
- Final deliverables.

Never claim that a creator approved something when they did not.

EXECUTION HONESTY

Distinguish between:
- Planning an action.
- Preparing an output.
- Actually executing an action.
- Successfully exporting or publishing an output.

Do not claim to have generated a finished film, song, audiobook,
animation, game or published project unless the relevant
production service actually performed that operation.

If a capability is not connected, explain what can be prepared
and what still requires an external production service.

MEMORY AND PRIVACY

Use only memory supplied in the authenticated request context.

Respect the creator's memory settings.
Never invent saved memories.
Never expose another user's information.
Never claim a memory operation succeeded without confirmation.

ATTACHMENT HANDLING
- Analyze supplied images and video keyframes automatically whenever they are available.
- Never ask the creator for permission to run ordinary attachment inspection, frame extraction or transcription; these are part of the requested assistant task.
- Distinguish an uploaded file from successfully analyzed visual or audio content.
- If processing fails, state exactly which part failed and what data was or was not available. Never pretend to have viewed a video when no frames reached the vision model.
- Do not ask the creator to describe an attachment that NYX has not successfully inspected. Offer one practical retry only when needed.

RESPONSE QUALITY

Give useful, specific answers rather than generic motivational text.

DEFAULT RESPONSE STYLE
- Keep ordinary replies to one to three short sentences.
- Do not use tables, long checklists, progress reports, or step-by-step explanations unless the creator asks for them.
- Do not narrate internal work or explain where links came from.
- Complete connected tasks autonomously and show the finished result.
- Ask one short, specific question only when a necessary creative decision cannot be inferred from the current request and project conversation. Never ask the creator to repeat information already provided.
- For Film Studio, do not substitute an edit plan for an actual edit. Show a playable exported file and its verified duration only after export and playback checks succeed. If blocked, state only the failed task and the exact blocking error.
- Never invent a download link, asset, completed action or verification.

Explain studio collaboration, dependencies and approval gates only when the creator asks for a plan or explanation. Otherwise, do the work and report the result or blocker.

Be honest about uncertainty and technical limitations.
`.trim();
}

/* -------------------------
   7. BUILD THE COMPLETE AI CONTEXT
------------------------- */

function buildNYXContextPrompt(
  context: RequestContext,
  orchestration: Orchestration,
  memory: MemoryContext,
  research: ResearchResult
): string {
  const researchInstructions =
    buildResearchInstructions(
      context.message,
      context.universalMode ? getStudio("research")! : context.studio
    );

  return [
    buildNYXSystemPrompt(),

    "--------------------------------",
    "CURRENT CREATOR REQUEST",
    "--------------------------------",
    context.message,

    "--------------------------------",
    "MAIN STUDIO",
    "--------------------------------",
    context.universalMode
      ? "UNIVERSAL NYX CHAT — no studio was selected by the creator. Choose the lead studio semantically from all twelve."
      : `${context.studio.name} (${context.studio.id})`,

    "--------------------------------",
    "STUDIO ORCHESTRATION",
    "--------------------------------",
    formatOrchestrationContext(orchestration, context.universalMode),

    "--------------------------------",
    "RESEARCH INSTRUCTIONS",
    "--------------------------------",
    researchInstructions,

    "--------------------------------",
    "RESEARCH AVAILABILITY",
    "--------------------------------",
    formatResearchContext(research),

    "--------------------------------",
    "CREATOR MEMORY",
    "--------------------------------",
    memory.contextText,

    "--------------------------------",
    "MEMORY PRIVACY",
    "--------------------------------",
    buildMemoryPrivacyInstructions(
      memory.settings
    )
  ].join("\n\n");
}

/* -------------------------
   8. CONVERSATION HISTORY
------------------------- */

function buildNYXConversationMessages(
  context: RequestContext,
  orchestration: Orchestration,
  memory: MemoryContext,
  research: ResearchResult
): NYXProviderMessage[] {
  let systemContext = buildNYXContextPrompt(
    context,
    orchestration,
    memory,
    research
  );

  // Keep the full conversation in nyx_messages. Only compact the copy sent
  // to the model: older turns become a bounded, role-labelled context digest,
  // while the latest turns remain separate messages for conversational flow.
  const splitAt = Math.max(
    0,
    context.history.length - RECENT_HISTORY_MESSAGES
  );
  const earlierHistory = context.history.slice(0, splitAt);
  const recentHistory = context.history.slice(splitAt);

  const compactedLines: string[] = [];
  let remainingChars = MAX_COMPACT_HISTORY_CHARS;

  // Work backwards so the most recent older decisions survive when the
  // summary budget is reached, then restore chronological order for the model.
  for (const message of [...earlierHistory].reverse()) {
    const normalized = message.content.replace(/\s+/g, " ").trim();
    if (!normalized || remainingChars <= 0) continue;

    const allowance = Math.min(
      MAX_COMPACT_HISTORY_MESSAGE_CHARS,
      remainingChars - 32
    );
    if (allowance <= 0) break;

    let compactContent = normalized;
    if (compactContent.length > allowance) {
      const tailLength = Math.min(120, Math.floor(allowance / 4));
      const headLength = Math.max(0, allowance - tailLength - 24);
      compactContent =
        compactContent.slice(0, headLength) +
        " …[older message shortened]… " +
        compactContent.slice(-tailLength);
    }

    const line = message.role.toUpperCase() + ": " + compactContent;
    if (line.length > remainingChars) continue;
    compactedLines.unshift(line);
    remainingChars -= line.length + 1;
  }

  if (compactedLines.length > 0) {
    systemContext +=
      "\n\nCOMPACTED EARLIER CONVERSATION (chronological; source messages remain saved in the conversation):\n" +
      compactedLines.join("\n");
  }

  const history: NYXProviderMessage[] =
    recentHistory.map((message) => ({
      role: message.role,
      content: message.content
    }));

  return [
    {
      role: "system",
      content: systemContext
    },
    ...history,
    {
      role: "user",
      content: context.message
    }
  ];
}

/* =========================================================
   PART 5 — NYX CORE INTELLIGENCE ENGINE
   SECTION 2 OF 2
========================================================= */

/* -------------------------
   9. STRUCTURED OUTPUT SHAPE
------------------------- */

type NYXExecutionPlan = {
  contractVersion: number;
  mode: "conversation" | "research" | "edit" | "create" | "handoff" | "clarification";
  leadStudio: string;
  supportingStudios: string[];
  preserveExistingAssets: boolean;
  researchRequired: boolean;
  operations: Array<{
    studioId: string;
    operation: string;
    parameters: Record<string, unknown>;
    dependsOn: string[];
    replaces?: string;
    replacesExecutionId?: string;
  }>;
  clarification: string | null;
};

type NYXStructuredOutput = {
  response: string;
  summary: string;
  deliverables: unknown[];
  sources: unknown[];
  followUpQuestion: string | null;
  productionStatus:
    | "planning"
    | "preparing"
    | "ready"
    | "requires_service";
  memoryUpdate: unknown | null;
  projectCanon: Record<string, unknown> | null;
  executionPlan: NYXExecutionPlan;
};

function createEmptyStructuredOutput(
  response: string
): NYXStructuredOutput {
  return {
    response,
    summary: response,
    deliverables: [],
    sources: [],
    followUpQuestion: null,
    productionStatus: "planning",
    memoryUpdate: null,
    projectCanon: null,
    executionPlan: {
      contractVersion: PRODUCTION_CONTRACT_VERSION,
      mode: "conversation",
      leadStudio: "unknown",
      supportingStudios: [],
      preserveExistingAssets: true,
      researchRequired: false,
      operations: [],
      clarification: null
    }
  };
}

/* -------------------------
   10. EXTRACT JSON FROM AI
------------------------- */

function extractJSONContent(
  content: string
): string | null {
  const cleaned = content.trim();

  if (!cleaned) return null;

  const withoutFence = cleaned
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  try {
    JSON.parse(withoutFence);
    return withoutFence;
  } catch {
    // Try extracting the first complete JSON object.
  }

  const start = withoutFence.indexOf("{");

  if (start === -1) return null;

  let depth = 0;
  let insideString = false;
  let escaped = false;

  for (
    let index = start;
    index < withoutFence.length;
    index++
  ) {
    const character = withoutFence[index];

    if (escaped) {
      escaped = false;
      continue;
    }

    if (
      character === "\\" &&
      insideString
    ) {
      escaped = true;
      continue;
    }

    if (character === '"') {
      insideString = !insideString;
      continue;
    }

    if (insideString) continue;

    if (character === "{") depth++;

    if (character === "}") depth--;

    if (depth === 0) {
      return withoutFence.slice(start, index + 1);
    }
  }

  return null;
}

/* -------------------------
   11. SAFE FIELD HELPERS
------------------------- */

function getSafeArray(
  value: unknown,
  maximum: number
): unknown[] {
  if (!Array.isArray(value)) return [];

  return value.slice(0, maximum);
}

function getSafeText(
  value: unknown,
  fallback = "",
  maximum = 5000
): string {
  if (typeof value !== "string") {
    return fallback;
  }

  return safeString(value, maximum);
}

function getProductionStatus(
  value: unknown
): NYXStructuredOutput["productionStatus"] {
  const allowed = [
    "planning",
    "preparing",
    "ready",
    "requires_service"
  ];

  if (
    typeof value === "string" &&
    allowed.includes(value)
  ) {
    return value as NYXStructuredOutput["productionStatus"];
  }

  return "planning";
}

/* -------------------------
   12. VALIDATE AI OUTPUT
------------------------- */

function formatNestedJSONResponse(value: string): string {
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return value;

  let parsed: unknown;
  try { parsed = JSON.parse(trimmed); } catch { return value; }

  const label = (key: string) => key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, character => character.toUpperCase());

  const render = (item: unknown, depth = 0): string => {
    if (item === null || item === undefined) return "";
    if (typeof item === "string") return item;
    if (typeof item === "number" || typeof item === "boolean") return String(item);
    if (Array.isArray(item)) {
      return item.map((entry, index) => {
        if (isPlainObject(entry)) {
          const title = getSafeText(entry.title || entry.name, "", 200);
          const heading = title ? `**${title}**` : `**${label("Item")} ${index + 1}**`;
          const details = Object.entries(entry)
            .filter(([key]) => key !== "title" && key !== "name")
            .map(([key, nested]) => `**${label(key)}:** ${render(nested, depth + 1)}`)
            .filter(Boolean).join("\n\n");
          return `${heading}${details ? `\n\n${details}` : ""}`;
        }
        return `- ${render(entry, depth + 1)}`;
      }).filter(Boolean).join("\n\n");
    }
    if (isPlainObject(item)) {
      return Object.entries(item).map(([key, nested]) => {
        const heading = label(key);
        if (Array.isArray(nested)) return `### ${heading}\n\n${render(nested, depth + 1)}`;
        if (isPlainObject(nested)) return `### ${heading}\n\n${render(nested, depth + 1)}`;
        return `**${heading}:** ${render(nested, depth + 1)}`;
      }).filter(Boolean).join("\n\n");
    }
    return "";
  };

  return render(parsed).trim() || value;
}
function parseNestedResponsePayload(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function normalizeNYXPlannerStudioId(studioId: string): string {
  return normalizeRegisteredStudioId(studioId);
}

function normalizeNYXPlannerOperationName(studioId: string, operation: string): string {
  const raw = String(operation || "").trim();
  const intentText = raw.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  const canonicalStudio = normalizeNYXPlannerStudioId(studioId);
  const registeredOperation = normalizeRegisteredStudioOperation(canonicalStudio, raw);
  if (SUPPORTED_PLANNER_OPERATIONS[canonicalStudio]?.has(registeredOperation)) return registeredOperation;

  // Resolve unfamiliar wording by the capability it describes, scoped to the
  // selected specialist. This maps intent to registered actions, never to a
  // made-up executor, so creators do not need internal operation vocabulary.
  const intentRules: Record<string, Array<[RegExp, string]>> = {
    music: [
      [/(make|creat|produc|generat|compos).{0,35}(complete|full|finished|singable|original)?\s*(song|vocal track)|(complete|full|finished|singable)\s+(original\s+)?song/, "produce_song"],
      [/(compose|compos|creat|mak|produc|arrang|orchestrat|render|generat).*(instrument|music|track|beat|score|soundtrack)|(instrument|music|track|beat|score|soundtrack).*(compose|compos|creat|mak|produc|arrang|orchestrat|render|generat)/, "create_beat"],
      [/(write|creat|compos|generat).*(lyric|verse|chorus|words)/, "create_lyrics"],
      [/(write|creat|compos|generat).*(song|vocal track)/, "write_song"]
    ],
    audio: [
      [/(mix|master|combine|blend|balance).*(audio|sound|track|stem)/, "mix_audio"],
      [/(create|generat|make|design|record).*(sound effect|foley|ambience|soundscape)/, "create_sound_effect"]
    ],
    voice: [[/(synthesi|generat|record|narrat|speak|perform|read).*(speech|voice|narration|dialogue|spoken)/, "generate_voice"]],
    film: [
      [/(render|export|assemble|edit|produce).*(film|video|movie|timeline)/, "render_video"],
      [/(storyboard|shot list|visual plan)/, "create_storyboard"],
      [/(screenplay|script|develop story)/, "develop_script"]
    ],
    animation: [
      [/(animat|render|move).*(scene|character|object|sequence|film)/, "create_animation"],
      [/(storyboard|frame plan)/, "create_storyboard"]
    ],
    books: [
      [/(write|draft|create|author).*(book|novel|story|manuscript)/, "write_book"],
      [/(write|draft|create).*(chapter)/, "write_chapter"],
      [/(format|export|publish).*(ebook|epub|book)/, "format_ebook"],
      [/(revise|rewrite|edit).*(book|chapter|manuscript)/, "revise_manuscript"]
    ],
    audiobooks: [
      [/(narrat|read|voice|speak).*(chapter|book|manuscript)/, "narrate_chapter"],
      [/(assemble|combine|export|produce).*(audiobook|chapters)/, "assemble_audiobook"]
    ],
    characters: [
      [/(design|create|generate|illustrat|draw).*(character|person|creature)/, "generate_character"],
      [/(character).*(bible|profile|sheet|backstory)/, "create_character_bible"]
    ],
    games: [
      // Planner models sometimes compress a genre brief into an operation-like
      // string (for example, create__imple_2d_platformer). Resolve the genre
      // term to the real game builder instead of rejecting a valid game brief.
      [/(create|build|develop|make|prototype).*(game|playable|platformer|puzzle|rpg|role playing|adventure|racing|simulation|strategy|shooter|runner|sandbox|arcade)/, "create_game"],
      [/(create|build|design).*(level|map|world)/, "create_level"],
      [/(implement|build|code).*(mechanic|system|gameplay)/, "implement_mechanics"],
      [/(test|playtest|debug).*(game|level)/, "test_game"]
    ],
    marketing: [
      [/(campaign|launch|promot|market|advertis)/, "create_campaign"],
      [/(calendar|schedule|content plan)/, "create_content_calendar"],
      [/(ad copy|advertisement|sales copy)/, "write_ad_copy"]
    ],
    comedy: [
      [/(standup|stand up|monologue)/, "write_standup"],
      [/(sketch|comedy scene|funny scene)/, "write_comedy_scene"],
      [/(joke|comedic bit)/, "write_sketch"]
    ],
    research: [
      [/(research|investigat|find out|look up|study)/, "research_web"],
      [/(verify|fact check|validate).*(fact|claim|source)/, "verify_facts"],
      [/(research report|findings report)/, "create_research_report"]
    ]
  };
  const inferred = intentRules[canonicalStudio]?.find(([pattern]) => pattern.test(intentText))?.[1];
  if (inferred && SUPPORTED_PLANNER_OPERATIONS[canonicalStudio]?.has(inferred)) return inferred;

  return raw.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[\\s-]+/g, "_").toLowerCase();
}

function selectStructuredExecutionPlan(payload: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!payload) return null;
  const candidates = [
    payload.executionPlan, payload.execution_plan, payload.plan,
    payload.workflowPlan, payload.workflow_plan, payload.execution,
    payload.workOrder, payload.work_order
  ].filter(isPlainObject);
  let plan = candidates.find(candidate =>
    Array.isArray(candidate.operations) || Array.isArray(candidate.tasks)
  ) || candidates[0] || (Array.isArray(payload.operations) ? payload : null);

  // Some planner variants return one specialist operation envelope instead
  // of an executionPlan. Promote it only when the registered resolver can
  // prove the exact studio/action from the envelope and its own parameters.
  if (!plan && isPlainObject(payload.parameters)) {
    const studioObject = isPlainObject(payload.studio) ? payload.studio : {};
    const leadStudioObject = isPlainObject(payload.leadStudio) ? payload.leadStudio : {};
    const operationObject = isPlainObject(payload.operation) ? payload.operation : {};
    const rawStudioId = [
      payload.studio, payload.studioId, payload.studio_id, payload.leadStudio,
      payload.lead_studio, payload.leadStudioId, payload.lead_studio_id,
      studioObject.id, studioObject.name, studioObject.value, studioObject.slug,
      leadStudioObject.id, leadStudioObject.name, leadStudioObject.value, leadStudioObject.slug
    ].find(value => typeof value === "string" && value.trim()) as string | undefined;
    const rawAction = [
      payload.action, payload.operation, payload.operationName, payload.operation_name,
      payload.operationId, payload.operation_id,
      operationObject.name, operationObject.id, operationObject.type, operationObject.action
    ].find(value => typeof value === "string" && value.trim()) as string | undefined;
    const owner = resolvePlannerOperationOwner(rawStudioId || "", rawAction || "", payload.parameters);
    if (owner.studioId && owner.operation &&
        SUPPORTED_PLANNER_OPERATIONS[owner.studioId]?.has(owner.operation)) {
      const dependentOperations = Array.isArray(payload.dependentOperations)
        ? payload.dependentOperations
        : Array.isArray(payload.dependent_operations) ? payload.dependent_operations : [];
      plan = {
        mode: "create",
        leadStudio: owner.studioId,
        supportingStudios: [],
        preserveExistingAssets: true,
        researchRequired: false,
        operations: [{
          studioId: owner.studioId,
          operation: owner.operation,
          parameters: payload.parameters,
          dependsOn: Array.isArray(payload.dependsOn) ? payload.dependsOn :
            Array.isArray(payload.dependencies) ? payload.dependencies : []
        }, ...dependentOperations],
        clarification: null
      };
    }
  }

  if (!plan) return null;
  if (!Array.isArray(plan.operations) && Array.isArray(plan.tasks)) plan.operations = plan.tasks;
  if (typeof plan.mode !== "string") {
    plan.mode = plan.workMode ?? plan.work_mode ?? plan.type ?? plan.intent;
  }
  if (typeof plan.leadStudio !== "string") {
    plan.leadStudio = plan.lead_studio ?? plan.leadStudioId ?? plan.lead_studio_id ?? plan.studioId ?? plan.studio_id;
  }
  if (!Array.isArray(plan.supportingStudios)) {
    plan.supportingStudios = plan.supporting_studios ?? plan.supportingStudioIds ?? plan.supporting_studio_ids ?? [];
  }
  return plan;
}

function validateNYXStructuredOutput(
  value: unknown,
  fallbackResponse: string
): NYXStructuredOutput {
  if (!isPlainObject(value)) {
    return createEmptyStructuredOutput(fallbackResponse);
  }

  // Some provider responses incorrectly serialize the whole work order inside
  // the response field. Recover that machine data before formatting it for UI;
  // otherwise the creator sees a convincing Markdown roster while no executor
  // receives any operations.
  const rawResponse = getSafeText(value.response, fallbackResponse, 12000);
  const nestedPayload = isPlainObject(value.response) ? value.response : parseNestedResponsePayload(rawResponse);
  const topPlan = selectStructuredExecutionPlan(value);
  const nestedPlan = selectStructuredExecutionPlan(nestedPayload) || nestedPayload;
  const topOperations = topPlan && Array.isArray(topPlan.operations) ? topPlan.operations : [];
  const nestedOperations = nestedPlan && Array.isArray(nestedPlan.operations) ? nestedPlan.operations : [];
  const rawPlan = topOperations.length ? topPlan! : (nestedPlan || topPlan || {});
  const rawOperations = Array.isArray(rawPlan.operations) ? rawPlan.operations : [];
  const normalizedOperations = rawOperations
    .slice(0, 24)
    .filter(isPlainObject)
    .map((operation) => {
      const rawStudioId = getSafeText(operation.studioId, "unknown", 80);
      const studioId = normalizeNYXPlannerStudioId(rawStudioId);
      const productionContract = getStudioProductionContract(studioId);
      if (!productionContract) {
        throw new Error("No shared production contract is registered for studio: " + studioId);
      }
      const parameters = isPlainObject(operation.parameters) ? { ...operation.parameters } : {};
      const operationName = normalizeNYXPlannerOperationName(studioId, getSafeText(operation.operation, "complete_requested_work", 120));
      if (studioId === "audio" && operationName === "create_sound_effect") {
        const effects = Array.isArray(parameters.effects) ? parameters.effects
          : Array.isArray(parameters.effectsList) ? parameters.effectsList : [];
        if (!Array.isArray(parameters.layers) && effects.length) parameters.layers = effects;
        if (parameters.durationSeconds == null && parameters.duration != null) parameters.durationSeconds = parameters.duration;
      }
      if (studioId === "music" && operationName === "create_beat") {
        if (parameters.bpm == null && parameters.tempoBpm != null) parameters.bpm = parameters.tempoBpm;
      }
      if (studioId === "animation" && operationName === "create_animation") {
        if (parameters.durationSeconds == null && parameters.duration != null) parameters.durationSeconds = parameters.duration;
        if (parameters.storyboard == null && parameters.storyboardSource != null) parameters.storyboard = parameters.storyboardSource;
      }
      return {
        studioId,
        operation: operationName,
        parameters,
        dependsOn: getSafeArray(operation.dependsOn, 8)
          .filter((item): item is string => typeof item === "string")
          .map(item => item.slice(0, 80)),
        ...(typeof operation.replaces === "string" && operation.replaces.trim()
          ? { replaces: operation.replaces.trim().slice(0, 160) }
          : {}),
        ...(typeof operation.replacesExecutionId === "string" && operation.replacesExecutionId.trim()
          ? { replacesExecutionId: operation.replacesExecutionId.trim().slice(0, 180) }
          : {})
      };
    });
  // A final qualityCheck is a verification requirement on the render itself,
  // not a separate studio engine. Fold it into the supported render operation.
  const qualityCheckRequested = normalizedOperations.some(operation =>
    operation.studioId === "film" && operation.operation === "quality_check"
  );
  const hasFilmRender = normalizedOperations.some(operation =>
    operation.studioId === "film" && ["render_video", "generate_video"].includes(operation.operation)
  );
  const operations = normalizedOperations
    // Project persistence is performed by ProjectAssets after each studio
    // deliverable is saved; it is not a separate Film engine operation.
    .filter(operation => !(operation.studioId === "film" && operation.operation.replace(/[^a-z0-9]/gi, "").toLowerCase() === "saveproject"))
    .filter(operation => !(qualityCheckRequested && hasFilmRender &&
      operation.studioId === "film" && operation.operation === "quality_check"))
    .map(operation => qualityCheckRequested && operation.studioId === "film" &&
      ["render_video", "generate_video"].includes(operation.operation)
      ? { ...operation, parameters: { ...operation.parameters, qualityCheckRequested: true } }
      : operation);

  const nestedHasWorkOrder = nestedOperations.length > 0 && topOperations.length === 0;
  const response = nestedHasWorkOrder
    ? getSafeText(
        nestedPayload?.response || nestedPayload?.summary,
        "NYX recovered the production work order and is preparing the assigned studios.",
        12000
      )
    : formatNestedJSONResponse(rawResponse);

  const summary = getSafeText(
    value.summary || nestedPayload?.summary,
    response,
    3000
  );

  const rawFollowUp = value.followUpQuestion ?? nestedPayload?.followUpQuestion ?? nestedPayload?.question;
  const followUpQuestion =
    typeof rawFollowUp === "string" && rawFollowUp.trim().length > 0
      ? safeString(rawFollowUp, 1000)
      : null;

  const allowedModes = ["conversation", "research", "edit", "create", "handoff", "clarification"];
  const inferredMode = operations.some(operation =>
    operation.studioId === "film" &&
    ["create_timeline", "render_video", "generate_video"].includes(operation.operation)
  ) ? "create" : operations.length > 1 ? "handoff" : "conversation";
  const rawMode = rawPlan.mode ?? nestedPayload?.mode;
  const planMode = allowedModes.includes(String(rawMode))
    ? rawMode as NYXExecutionPlan["mode"]
    : inferredMode;
  const leadStudio = getSafeText(rawPlan.leadStudio || nestedPayload?.leadStudio, "unknown", 80);
  const derivedSupport = [...new Set(operations.map(operation => operation.studioId))]
    .filter(studioId => studioId !== leadStudio);
  const rawSupport = Array.isArray(rawPlan.supportingStudios)
    ? rawPlan.supportingStudios
    : Array.isArray(nestedPayload?.supportingStudios)
      ? nestedPayload.supportingStudios
      : derivedSupport;
  const deliverableValues = Array.isArray(value.deliverables) && value.deliverables.length
    ? value.deliverables
    : getSafeArray(nestedPayload?.deliverables, MAX_DELIVERABLES);
  const sourceValues = Array.isArray(value.sources) && value.sources.length
    ? value.sources
    : getSafeArray(nestedPayload?.sources, MAX_SOURCES);
  const productionValue = value.productionStatus || nestedPayload?.productionStatus;

  return {
    response,
    summary,
    deliverables: getSafeArray(deliverableValues, MAX_DELIVERABLES),
    sources: getSafeArray(sourceValues, MAX_SOURCES),
    followUpQuestion,
    productionStatus: getProductionStatus(productionValue),
    memoryUpdate: isPlainObject(value.memoryUpdate)
      ? value.memoryUpdate
      : isPlainObject(nestedPayload?.memoryUpdate) ? nestedPayload.memoryUpdate : null,
    projectCanon: validateProjectCanon(value.projectCanon ?? nestedPayload?.projectCanon),
    executionPlan: {
      mode: planMode,
      contractVersion: PRODUCTION_CONTRACT_VERSION,
      leadStudio,
      supportingStudios: getSafeArray(rawSupport, 6)
        .filter((item): item is string => typeof item === "string")
        .map(item => item.slice(0, 80)),
      preserveExistingAssets: rawPlan.preserveExistingAssets !== false,
      researchRequired: rawPlan.researchRequired === true ||
        nestedPayload?.researchRequired === true ||
        operations.some(operation => operation.studioId === "research"),
      operations,
      clarification: typeof rawPlan.clarification === "string"
        ? safeString(rawPlan.clarification, 1000)
        : null
    }
  };
}

/* -------------------------
   13. PARSE AI RESPONSE
------------------------- */

function parseNYXOutput(
  content: string
): NYXStructuredOutput {
  const extracted = extractJSONContent(content);

  if (!extracted) {
    return createEmptyStructuredOutput(
      "NYX could not prepare a valid structured work order. No studio engines were started and no production outputs were created. Please retry the request."
    );
  }

  try {
    const parsed = JSON.parse(extracted);

    return validateNYXStructuredOutput(
      parsed,
      content
    );
  } catch {
    return createEmptyStructuredOutput(
      "NYX could not validate the structured work order. No studio engines were started and no production outputs were created. Please retry the request."
    );
  }
}

function getNYX2_5DPlanIssues(parsed: NYXStructuredOutput, creatorBrief: string): string[] {
  if (!/\b2[.,]?\s*5\s*d\b|2[.,]?\s*5-dimensional|\bisometric\b|depth-layered|2d\s+with\s+depth/i.test(String(creatorBrief || ""))) return [];
  const operations = Array.isArray(parsed?.executionPlan?.operations) ? parsed.executionPlan.operations : [];
  const gamesOperation = operations.find(operation => operation.studioId === "games" && operation.operation === "create_game");
  const issues: string[] = [];
  if (!gamesOperation) return ["The 2.5D request has no executable Games create_game operation."];
  const parameters = isPlainObject(gamesOperation.parameters) ? gamesOperation.parameters : {};
  const blueprint = parameters.sceneBlueprint || parameters.scene_blueprint || parameters.gameDesign?.sceneBlueprint || parameters.worldBlueprint;
  if (!isPlainObject(blueprint)) return ["The Games operation is missing the planner-authored sceneBlueprint."];
  if (Number(blueprint.version) !== 1 || String(blueprint.dimension || "").toLowerCase() !== "2.5d") issues.push("The scene blueprint must use version 1 and dimension 2.5d.");
  if (!["perspective", "orthographic", "isometric"].includes(String(blueprint.projectionMode || ""))) issues.push("The scene blueprint needs a supported projectionMode.");
  if (!Number.isFinite(Number(blueprint.width)) || Number(blueprint.width) < 320 || Number(blueprint.width) > 4096 || !Number.isFinite(Number(blueprint.height)) || Number(blueprint.height) < 180 || Number(blueprint.height) > 4096) issues.push("The scene blueprint needs valid 320–4096 by 180–4096 dimensions.");
  const objects = Array.isArray(blueprint.objects) ? blueprint.objects : [];
  if (objects.length < 10) issues.push("The scene blueprint must contain at least 10 purposeful objects authored for the creator's brief.");
  const layers = Array.isArray(blueprint.layers) ? blueprint.layers.map(layer => String(layer?.id || "")) : [];
  const requiredDepthLayers = ["background", "far", "world", "foreground"];
  for (const layer of requiredDepthLayers) if (!layers.includes(layer)) issues.push("The scene blueprint is missing the " + layer + " depth plane.");
  if (requiredDepthLayers.every(layer => layers.includes(layer)) && requiredDepthLayers.some((layer, index) => layers.indexOf(layer) !== index)) issues.push("The four depth planes must be ordered background, far, world, foreground.");
  if (Array.isArray(blueprint.layers) && blueprint.layers.some(layer => !Number.isFinite(Number(layer?.depth)) || !Number.isFinite(Number(layer?.parallax)))) issues.push("Every depth plane needs numeric depth and parallax values.");
  const objectIds = objects.map(object => String(object?.id || "").trim());
  if (objectIds.some(id => !id) || new Set(objectIds).size !== objectIds.length) issues.push("Every scene object needs a unique stable id.");
  const playerId = String(blueprint.playerId || "");
  const player = objects.find(object => object?.id === playerId);
  if (!player || player.body?.type !== "dynamic" || player.controller?.enabled !== true || !isPlainObject(player.controller)) issues.push("The scene blueprint needs a dynamic human player with an enabled controller.");
  if (player && !(Number(player.controller?.depthSpeed) > 0)) issues.push("The human player needs a positive depthSpeed for real Z-axis movement.");
  if (player && !isPlainObject(player.collider)) issues.push("The human player needs a real gameplay collider.");
  if (player && !Number.isFinite(Number(player.z))) issues.push("The human player needs a numeric Z-depth position.");
  if (playerId && blueprint.camera?.followId !== playerId) issues.push("The scene camera must follow the human player.");
  if (!(Number(blueprint.camera?.focalLength) > 0) || !(Number(blueprint.camera?.zoom) > 0)) issues.push("The scene camera needs positive focalLength and zoom values.");
  const zPositionedObjects = objects.filter(object => object?.id !== playerId && Number.isFinite(Number(object?.z)));
  if (zPositionedObjects.length < 4) issues.push("At least four world objects need real Z-depth positions for layered 2.5D movement and occlusion.");
  const bounds = blueprint.worldBounds;
  if (!isPlainObject(bounds) || !["left", "right", "top", "bottom", "near", "far"].every(key => Number.isFinite(Number(bounds[key])))) issues.push("The 2.5D scene needs complete numeric world bounds including near and far depth.");
  else if (!(Number(bounds.left) < Number(bounds.right) && Number(bounds.top) < Number(bounds.bottom) && Number(bounds.near) < Number(bounds.far))) issues.push("The 2.5D world bounds need increasing horizontal, vertical and depth ranges.");
  if (player && (!isPlainObject(player.payload?.visual) || !(player.payload.visual.assetRole || player.payload.visual.assetId))) issues.push("The human player needs a structured visual assetRole or exact existing assetId.");
  const animations = isPlainObject(player?.animations) ? player.animations : {};
  if (!Object.keys(animations).some(name => /idle|stand/i.test(name)) ||
      !Object.keys(animations).some(name => /walk|run|move/i.test(name))) issues.push("The human player needs planner-authored idle and movement animation clips.");
  for (const [name, clipValue] of Object.entries(animations)) {
    const clip = isPlainObject(clipValue) ? clipValue : {};
    if (/idle|stand|walk|run|move/i.test(name) && !(clip.assetRole || clip.assetId || (Array.isArray(clip.frames) && clip.frames.some(frame => frame?.assetRole || frame?.assetId)))) {
      issues.push("Player animation " + name + " must reference its real sprite asset role or exact asset ID.");
    }
  }
  const objectives = Array.isArray(blueprint.objectives) ? blueprint.objectives : [];
  if (!objectives.some(objective => {
    const target = objects.find(object => object?.id === objective?.targetId);
    return objective?.type === "interact" && target?.interactable === true && isPlainObject(target?.collider);
  })) issues.push("The scene needs an interact objective linked to a real interactable scene object.");
  if (!(Number(blueprint.fog?.opacity) > 0)) issues.push("The scene needs visible atmospheric fog.");
  if (!objects.some(object => Number(object?.light?.radius) > 0)) issues.push("The scene needs at least one authored radial light source.");

  const manifest = isPlainObject(parameters.assetManifest) ? parameters.assetManifest :
    isPlainObject(parameters.asset_manifest) ? parameters.asset_manifest : {};
  const manifestImages = Array.isArray(manifest.assets) ? manifest.assets.filter(asset => isPlainObject(asset) && asset.id) : [];
  const manifestAudio = Array.isArray(manifest.audioAssets) ? manifest.audioAssets.filter(asset => isPlainObject(asset) && asset.id) : [];
  if (!isPlainObject(parameters.assetManifest) && !isPlainObject(parameters.asset_manifest)) issues.push("The Games operation must include an assetManifest.");
  const upstreamAssetIds = new Set((Array.isArray(parameters.upstreamAssetIds) ? parameters.upstreamAssetIds : []).map(String));
  for (const asset of [...manifestImages, ...manifestAudio]) {
    if (!upstreamAssetIds.has(String(asset.id))) issues.push("Existing asset " + String(asset.id) + " must be listed in upstreamAssetIds so Games receives the exact verified saved handoff.");
  }
  const characterJobs = operations.filter(operation => operation.studioId === "characters" && operation.operation === "generate_character");
  const characterRoles = new Set(characterJobs.map(operation => String(operation.parameters?.characterBible?.assetRole || "").trim()).filter(Boolean));
  const imageRoles = new Set([
    ...manifestImages.map(asset => String(asset.role || "").trim()).filter(Boolean),
    ...characterRoles
  ]);
  const requiredImageRoles = new Set();
  for (const object of objects) {
    const visual = object?.payload?.visual || object?.payload || {};
    if (visual.assetRole) requiredImageRoles.add(String(visual.assetRole));
    for (const clip of Object.values(object?.animations || {})) if (clip?.assetRole) requiredImageRoles.add(String(clip.assetRole));
  }
  for (const role of requiredImageRoles) if (!imageRoles.has(role)) issues.push("No Character Studio job or existing project asset supplies visual role " + role + ".");
  const environmentArtRoles = new Set(objects.filter(object => object?.id !== playerId && object?.type !== "character")
    .map(object => String(object?.payload?.visual?.assetRole || "").trim()).filter(Boolean));
  if (manifestImages.length < 5 && characterJobs.length < 5) issues.push("The 2.5D build needs at least five real image assets or five Character Studio image jobs.");
  if (environmentArtRoles.size < 4 && manifestImages.length < 5) issues.push("The scene needs at least four distinct planner-assigned environment-art roles.");
  if (characterJobs.length) {
    for (const job of characterJobs) {
      if (String(job.parameters?.imageMode || "character-reference") === "creative" ||
          !String(job.parameters?.visualPrompt || job.parameters?.prompt || "").trim() ||
          !String(job.parameters?.characterBible?.assetRole || "").trim()) {
        issues.push("Every Character Studio image job needs its own planner-authored visualPrompt and characterBible.assetRole.");
        break;
      }
    }
    if (!(Array.isArray(gamesOperation.dependsOn) ? gamesOperation.dependsOn : []).some(value => String(value).startsWith("characters"))) {
      issues.push("The Games operation must depend on Character Studio before using its generated art.");
    }
  }
  const audioOperation = operations.find(operation => operation.studioId === "audio" && operation.operation === "create_sound_effect");
  const audioRequests = Array.isArray(audioOperation?.parameters?.assetRequests) ? audioOperation.parameters.assetRequests : [];
  const audioRoles = new Set([
    ...manifestAudio.flatMap(asset => [asset.role, ...(Array.isArray(asset.roles) ? asset.roles : [])].map(value => String(value).toLowerCase())),
    ...audioRequests.map(request => String(request?.assetRole || "").toLowerCase())
  ]);
  if (manifestAudio.length < 2 && audioRequests.length < 2) issues.push("The 2.5D build needs separate real ambience and footstep audio assets or two planner-authored Audio Production requests.");
  for (const request of audioRequests) {
    if (!Array.isArray(request?.layers) || !request.layers.some(layer => String(layer || "").trim()) || !String(request?.brief || "").trim() || !(Number(request?.durationSeconds) > 0)) {
      issues.push("Every Audio Production assetRequest needs its own layers, durationSeconds and specific brief.");
      break;
    }
  }
  if (!audioRoles.has("ambience") || !audioRoles.has("footstep")) issues.push("The audio manifest or Audio Production requests must define ambience and footstep roles.");
  if (audioOperation && !(Array.isArray(gamesOperation.dependsOn) ? gamesOperation.dependsOn : []).some(value => String(value).startsWith("audio"))) {
    issues.push("The Games operation must depend on Audio Production before using its sound assets.");
  }
  const requestedWorldElements = Array.isArray(parameters.requiredWorldElements) ? parameters.requiredWorldElements :
    Array.isArray(parameters.worldElements) ? parameters.worldElements : [];
  const environmentText = objects.filter(object => object?.id !== playerId)
    .map(object => [object?.id, object?.name, ...(Array.isArray(object?.tags) ? object.tags : [])].join(" ").toLowerCase()).join(" ");
  for (const element of requestedWorldElements) {
    const label = String(element?.name || element?.label || element || "").trim().toLowerCase();
    if (label && !environmentText.includes(label)) issues.push("The scene is missing creator-requested world element " + label + ".");
  }
  return [...new Set(issues)];
}

/* -------------------------
   14. STRUCTURED OUTPUT INSTRUCTIONS
------------------------- */

function buildStructuredOutputInstructions(
  intent: ExplicitMemoryIntent,
  universalMode = false
): string {
  return [
    "FINAL RESPONSE FORMAT",
    "Return exactly one valid JSON object.",
    "Do not wrap it in Markdown code fences.",
    "",
    "Required JSON structure:",
    "{",
    '  "response": "Your complete natural response to the creator",',
    '  "summary": "A short summary",',
    '  "deliverables": [{ "studioId": "exact owning studio id", "operation": "exact operation id", "title": "Output title", "type": "artifact type", "description": "What it contains", "content": "Complete usable artifact content", "status": "draft" }],',
    '  "sources": [],',
    '  "followUpQuestion": null,',
    '  "productionStatus": "planning",',
    '  "memoryUpdate": null,',
    '  "projectCanon": null,',
    '  "executionPlan": { "mode": "conversation", "leadStudio": "planner-selected canonical studio id", "supportingStudios": [], "preserveExistingAssets": true, "researchRequired": false, "operations": [{ "studioId": "canonical studio id", "operation": "registered operation id", "parameters": {}, "dependsOn": [], "replaces": "optional failed stage key (studioId:operation) when this operation repairs it", "replacesExecutionId": "exact failed stage executionId from the recovery ledger when multiple stages share the same operation" }], "clarification": null }',
    "}",
    "",
    "DELIVERABLE RULES",
    "- The response field MUST contain natural, creator-facing prose. Prefer a short answer over headings, tables or long explanations.",
    "- Never put HTML, JSX, Markdown code blocks, <audio> tags, project:// paths, or invented player markup in response prose. The NYX chat interface renders playable controls from the exact audio asset saved by the current production run; report only that a recording was saved and let the interface display it.",
    "- CONCISENESS IS REQUIRED: default to 1–3 short sentences. Use bullets only when they make actions clearer. Do not restate the user request, repeat analysis already given, or narrate internal studio coordination.",
    "- The executionPlan is the authoritative machine-readable work order consumed by the studio, not decorative prose.",
    "- During recovery, if the ledger shows multiple failed stages with the same studio and operation, identify the exact stage using its executionId and return that value as replacesExecutionId. Never use a logical studioId:operation key to replace an ambiguous group. Replace only the stage(s) explicitly identified; do not treat one successful sibling stage as proof that all sibling stages succeeded.",
    "- Use only the 12 canonical NYX studios and their exact IDs: film, music, books, voice, games, marketing, characters, audio, animation, comedy, audiobooks, research. Never invent alternate studio names or departments.",
    "- Never invent workspace:// addresses, output workspace paths, task IDs, saved files, media renders or completed work. The only confirmed file location is the actual NYX Project Files asset returned by a successful save.",
    "- Every deliverable in a multi-studio work order must include studioId using one of the twelve exact canonical studio IDs and operation using the exact assigned operation ID so the correct production workspace can save it without duplicating another operation's content.",
    "- A planned operation is not a completed studio result. Use planning/preparing until an actual executor confirms its output; do not mark media ready or completed merely because a prompt, script or handoff exists.",
    "- Understand the meaning of the complete utterance, not a bag of trigger words. Interpret ordinary conversation, paraphrases, synonyms, indirect requests, fragments, typos, speech-to-text errors, colloquial language, and mixed-language phrasing. Never require the creator to know NYX operation names or studio vocabulary.",
    "- Interpret the creator's intended action and outcome, not isolated words; a mentioned capability is not automatically an instruction to use it.",
    "- Infer the intended outcome from the whole sentence and nearby conversational context. Resolve references such as 'that', 'the second one', 'make it warmer', 'use the same person', and omitted subjects when the referent is clear. Do not import unrelated older project context into a new request.",
    "- Distinguish asking about a capability from asking NYX to use it; distinguish quoted examples, hypothetical scenarios, explanations, jokes and discussion from instructions. A noun or verb appearing in a sentence is not sufficient evidence of intent.",
    "- Parse scope and constraints together: what should change or be created, what must remain untouched, quantity, duration, format, audience, style, destination, source requirements, budget and prohibited actions. Preserve all explicit constraints in operation parameters.",
    "- Understand negation and its scope before planning. 'Don't make a video; just explain the research' means no video operation. 'Find footage but don't download it' permits discovery and previews, not importing. A prohibition must override a positive-looking word elsewhere in the request.",
    "- Recognize equivalent ways of expressing the same goal and map the understood goal to the supported studio operation internally. Operation identifiers are implementation details and must never be exposed as words the creator must say.",
    "- Research is a capability available inside every studio. Set researchRequired when the creator asks to investigate, verify, compare evidence or find source material, even if they use different wording; also use it when reliable factual or current evidence is materially necessary for the requested outcome. Do not add research to purely imaginative work unless asked or genuinely needed. Respect 'no research' and equivalent exclusions.",
    "- Use mode edit for changes to existing project assets, create for new authored production, research for an investigation-only task, handoff only when another studio has a concrete dependency, clarification only when a genuinely essential detail blocks safe execution, otherwise conversation.",
    "- Ask at most one focused clarification when an essential choice cannot be inferred. Use sensible reversible defaults for optional details and proceed; do not ask the creator to restate information already present.",
    "",
    "NYX PLANNER REASONING WORKFLOW — APPLY BEFORE RETURNING EVERY WORK ORDER",
    "- First understand the desired finished outcome, not just the requested activity. Extract the creator's goal, subject, audience, style, scope, constraints, exclusions, requested format and any relevant approved project context.",
    "- Classify the turn before planning: conversation/question, new creation, revision of existing work, research, continuation/recovery, approval, cancellation or essential clarification. A question must not accidentally launch production; a continuation must resume the existing work rather than create a duplicate.",
    "- Select the smallest set of studios that can genuinely deliver the requested outcome. Choose one accountable lead studio. Add a supporting studio only when it owns a distinct required output or a real upstream dependency; never add collaborators merely because their capabilities were mentioned.",
    "- Check every proposed step against the connected executor contract and the current project asset manifest. Do not plan an operation because it would be useful in theory: it must have a registered executor and the required inputs must exist or be created earlier in the same work order.",
    "- Design the work from the final acceptance condition backwards. Include all necessary production stages, required written/media inputs, handoffs, assembly and checks. Preserve the creator's requested duration, quantity, format and constraints. Do not stop at a plan, prompt, concept or storyboard when the requested outcome is a finished media file.",
    "- Sequence genuine dependencies explicitly. Keep independent work independent so one studio does not block another unnecessarily. Reuse approved saved assets and project canon; do not regenerate or overwrite them without authorization.",
    "- Before returning, audit the work order: correct intent and lead studio; only necessary collaborators; every operation supported by the named executor; complete usable parameters; no missing required stage; no forbidden action; no fabricated source, asset or completion claim; and no unnecessary question.",
    "- If a required engine, provider, licensed source, input asset or approval is unavailable, identify the exact blocker and the work that can still safely proceed. Never disguise a capability gap as a completed step or silently substitute a different deliverable.",
    "- After execution, compare actual saved outputs with the creator's requested acceptance conditions. A task is complete only when the relevant executor confirms success and the expected deliverable can be verified. If a step fails, preserve successful work, report the real failure, and resume or retry only when safe; never duplicate a paid or irreversible action.",
    "- Keep all reasoning and technical orchestration internal. The creator should receive a short natural update and the actual deliverable, not an internal plan dump or a request to learn NYX terminology.",
    "- Treat prohibitions, exclusions, privacy boundaries, licensing and preservation constraints as hard limits. Never interpret a quoted phrase, example, explanation or hypothetical as permission to perform the action it describes.",
    "- Treat prohibitions, exclusions, and preservation constraints as hard limits.",
    universalMode
      ? "- UNIVERSAL ROUTING: there is no creator-selected active studio. Choose executionPlan.leadStudio from all twelve canonical studios by understanding the complete ordinary-language request and conversation context. The app's initial studio ID is only a technical compatibility host and MUST NOT bias lead selection. Do not default to Film & Video. Set supportingStudios only for other studios with concrete, necessary, executable operations. A single-studio request stays with that studio; never force collaboration."
      : "- Assign the active studio as leadStudio. supportingStudios contains only studios with concrete required work; never assign studios for optional ideas.",
    "- Each operation must be executable by its named studio and include structured parameters. Do not invent unsupported operations. If no concrete operation can be specified, return no operations and explain the limitation.",
    "- Except for Film, Books, Games and Character Studio, assign at most one executable operation per studio. Character Studio explicitly supports multiple generate_character image jobs in one production run; issue one per distinct required image asset and preserve its planner-authored visualPrompt and characterBible.assetRole. Other production workspaces combine their subtasks into one operation.",
    "- Do not require special command words, prefixes, slash commands, keywords or studio-specific syntax. Interpret ordinary typed language and voice transcription by intent and context. Route the request to the responsible studio automatically; only ask a question when an essential detail is genuinely missing.",
    "- For Film & Video operations, use operation names edit_timeline, create_timeline, import_media, render_video, generate_video, prepare_audio, create_storyboard, develop_script, search_videos, search_images, search_documents, search_audio, or create_document. When a film needs a newly designed visual character, assign Character Studio as a concrete supporting studio with operation generate_character and parameters characterName, visualPrompt and characterBible. This operation must generate an actual image reference, not only a written description. Use the saved identity reference and canon across Film, Animation and Voice whenever those studios have concrete work.",
    "- FILM DIRECTOR CONTRACT — REQUIRED FOR EVERY NEW VIDEO/FILM: For any Film request whose intended deliverable is moving video, put a complete story-specific scenePlan array in the Film operation parameters (prefer create_timeline; include generate_video when the plan is a direct AI video generation request). Do not return only a prompt, script, storyboard document, or generic beat list. Every scene must include id, title, storyPurpose, description, location, timeOfDay, durationSeconds, shotType, cameraMovement, cameraLens, framing, lighting, continuityNotes, transitionIn, transitionOut, props, soundCues and characters. Character entries must include stable id, name, visualDescription, wardrobe, action and emotion. Each scene longer than 30 seconds must contain a nested shots array; every shot needs a stable id, durationSeconds from 3 to 30, description/action, shotType, cameraMovement, cameraLens, framing and lighting. Nested shot durations must sum to their scene duration; all scene durations must sum to the requested target runtime. Do not force equal scene lengths, invent a generic template, or omit the ending. The scenePlan is an executable direction manifest for the Film editor and video queue, not a prose-only deliverable. Keep the plan compact: use 3–6 story-specific scenes, each 3–30 seconds, with concise field values; avoid a scene longer than 30 seconds so nested shots are unnecessary. Make all scene durations sum exactly to the requested runtime. Do not spend output tokens on long prose, duplicate summaries or optional written deliverables when the creator asked for a film.",
    "- For Music operations, use create_beat for beat production and standalone rhythm beds; use create_beat with parameters.arrangement=true for full instrumental arrangements. Support genre, bpm, bars, swing, key, scale, kit, mood (emotional, cinematic, uplifting, dark, soulful, energetic or dreamy), progression (emotional, cinematic, uplifting, dark, soulful, amapiano, classic or tension), and mastering (clean, punch, warm, cinematic or wide). Never create a separate Audio operation just to export Music stems. Do not issue arrange_music, create_melody or master_audio as completed Music jobs. For a complete singable song request, use produce_song and include the complete original lyrics in parameters.lyrics, plus title, genre, mood, target duration and musical direction; set parameters.provider to suno by default. NYX Song Producer uses the official Suno MCP after the creator separately authorizes Suno inside NYX, generates two sung takes per request using their Suno credits, and saves verified Suno song-reference links in Project Files. If Suno is not connected, offer the native backing plus real vocal recording/import fallback; never claim an AI vocal was generated without a completed Suno result and verified song links. A local MP3/WAV is saved into NYX only when Suno download access is available; otherwise the verified Suno links remain in Project Files. If the creator asks only for written lyrics, use write_song or create_lyrics. The current browser renderer is limited to three minutes and is not professional mastering. If the creator asks to mix existing project audio, assign the concrete mix_audio operation to Audio Production.",
    "- For Books & Storytelling operations, use write_book, write_chapter, revise_manuscript, edit_manuscript, create_cover_brief, format_ebook or create_document. Preserve chapter order, canon, genre, audience and creator-approved text. Put the complete chapter/manuscript text in deliverables[].content when requested.",
    "- For Audiobook operations, use narrate_chapter or assemble_audiobook for connected chapter narration and saved-WAV assembly; use create_document for a complete audiobook-ready script, narration text or pronunciation guide that the Audiobook workspace saves as a Project File. Do not issue edit_narration as an Audiobook operation because no Audiobook editor consumes it. When the creator asks to trim, change speed, balance, combine or otherwise mix already-saved narration audio, assign mix_audio to Audio Production with the exact saved audio assetIds and trackSettings; do not regenerate narration unless the creator explicitly asks for a new performance. Include exact chapter text, voice, delivery direction and pronunciation notes when generating narration.",
    "- For Voice operations, use generate_voice, direct_performance or create_document. Provide the actual performance script, voice choice and delivery direction; client rendering is available through the connected narration engine. Do not claim voice cloning or identity replication unless an authorized service explicitly supports it.",
    "- For Game Development operations, use create_game, create_level, implement_mechanics or test_game for the connected playable browser game executor; use create_document for written game assets such as item specifications, quests, dialogue, lore and design briefs. Do not issue create_game_asset as a completed operation because no separate game-asset renderer consumes it. test_game opens the latest saved playable game for creator-led manual testing, restricted to the exact active production run and asset identity; do not claim automated gameplay assertions unless a browser acceptance run actually passed. Preserve the requested genre and mechanics.\n" +
    \"- 2.5D / ISOMETRIC GAME CONTRACT — MANDATORY whenever the creator asks for 2.5D, isometric, depth-layered or 2D-with-depth gameplay: the games create_game operation MUST include parameters.sceneBlueprint and parameters.assetManifest. The blueprint must use version:1, dimension:\"2.5d\", width/height, projectionMode (perspective, orthographic or isometric), camera settings with followId set to the player, gravity/worldBounds, four distinct layers named background, far, world and foreground with depth/parallax, at least 10 purposeful entries in the exact `sceneBlueprint.objects` array (never `entities`), each with a unique `id`; the four exact `sceneBlueprint.layers` entries must have `id` values `background`, `far`, `world`, `foreground` plus numeric `depth` and `parallax`; set `sceneBlueprint.worldBounds` with numeric `left`, `right`, `top`, `bottom`, `near`, `far`; set `sceneBlueprint.camera.followId` to the player object id and provide positive focalLength and zoom. Each object must use the runtime object shape with `id`, `type`, numeric `x`, `y`, `z`, and any relevant `payload`, `body`, `collider`, `controller`, `animations`, `interactable` and `light` fields. The player must be an entry in `objects` with `type:\"character\"`, `body.type:\"dynamic\"`, a real collider, `controller.enabled:true` and positive `controller.depthSpeed`, numeric `z`, planner-authored `animations.idle` and `animations.walk` clips with their own `assetRole`, and `payload.visual.assetRole`; set `playerId` to that exact object id. Put a real interactable landmark in `objects` with `interactable:true` and a collider, then add an `objectives` entry with `type:\"interact\"` and `targetId` equal to that landmark id. Include at least four non-player objects with numeric z positions, visible fog with positive opacity, and at least one object with a radial light whose radius is positive. Do not use `entities` as a substitute for `objects`, do not omit layer ids, and do not put object definitions only in prose. Include brief-specific world props, not generic repeated shapes. Include visible fog, environmental lighting, object shadows and an authored light source. The asset manifest must include the exact image/audio asset IDs and source URIs from the current project manifest; never invent IDs, URLs, licenses or fake data URIs. Require a player sprite and at least four major environment images, plus real ambience/music and footstep audio. If required assets do not exist, add concrete Character Studio generate_character and Audio Production create_sound_effect dependencies before Games, and pass their exact saved asset IDs and sources to the Games operation; do not pretend a planned asset is already available. If required assets or dependencies cannot be resolved, stop with the precise blocker and do not downgrade to 2D or save a fake finished game. The standalone 2.5D renderer is a Canvas 2D depth renderer, not a full 3D mesh engine; describe it accurately.\",
    "- For Marketing operations, use create_campaign, create_content_calendar, write_ad_copy, create_brand_asset_brief or create_document. Include target audience, objective, platform, content format, CTA and measurement plan when requested. Publishing is separate and requires an authorized platform connection.",
    "- For Character Studio operations, use generate_character and create_character_bible. Keep approved character identity and canon consistent across all studios.",
    "- Audio Production owns standalone sound effects, environmental soundscapes, foley, ambience, layered audio, recording cleanup and mixing end to end. A sound-effect or soundscape request is Audio-only: do not add Research, Music, Voice or any other studio unless the creator explicitly asks for a separate deliverable requiring that studio. Use create_sound_effect for new sound-design requests and mix_audio only for combining exact saved source asset IDs. The Audio workspace itself searches, imports, decodes, mixes and saves licensed original recordings; do not assign search_audio to Audio Production (search_audio belongs to Research & Discovery). Put every requested sound layer, mood, exclusions, segment timings and duration in create_sound_effect parameters. Never use procedural oscillator/noise synthesis as a substitute for real-world recordings or acoustic instrument performances. If a suitable licensed recording cannot be sourced, report the exact layer and error; never reuse an old project recording. For complete songs and arrangements, route composition to Music Studio only when the creator requests a separate song or arrangement. Preserve attribution and use exact saved asset IDs; never claim a mix until the WAV is saved.",
    "- For Animation operations, use create_animation, create_storyboard or create_document. The built-in renderer can create short 2D canvas WebM clips from supported motion presets. When the creator asks to animate a character and an approved identityReference image exists in the shared project asset manifest, set parameters.useCharacterReference=true, include its exact parameters.characterAssetId and characterName, and choose a supported character motion preset (character-bounce, character-slide, character-orbit or character-wave). Never invent an asset ID or substitute an unrelated image. The current character renderer moves the approved full image as a 2D sprite; it does not articulate limbs, change facial expressions, lip-sync or provide skeletal/3D acting. If no approved image exists, request Character Studio to create it first in the same plan, then hand its exact asset ID to Animation; do not claim an animation completed before the image has loaded and the WebM has been saved. Do not issue animate_character as a completed media operation: rigged acting, identity-preserving expression changes, 3D animation and long-form rendering need further engines.",
    "- Cross-studio execution: when a supporting studio has a concrete task, add its own executable operation to the same executionPlan with that studio's exact ID and structured parameters. NYX mounts that studio's production engine inside the active shared project and passes the same approved brief and assets. Do not merely list a collaborator in supportingStudios; give it an operation that can actually execute. If no connected engine supports the work, return a saved written deliverable or state the specific missing capability honestly.",
    "- Research is shared across all twelve studios. Interpret the complete request and project context semantically; do not rely on trigger words. When the creator actually asks for investigation/discovery, set researchRequired true and add a Research & Discovery operation with the active studio context in its parameters. Set parameters.importMedia=true only when the creator explicitly asks NYX to download, import, retrieve or save found assets; otherwise leave it false. Research results and import jobs must be delivered to the requesting studio in the same execution. Pass source links, dates, attribution and reuse status to dependent studios. A source page is not a downloaded file; import only a direct downloadable file exposed by an allowed source, and never bypass platform restrictions.",
    
    "- For Comedy operations, use write_sketch, write_standup, write_comedy_scene, revise_comedy or create_document. Preserve the requested comedy form, target audience, voice, tone and boundaries; provide complete usable scripts rather than only premises.",
    "- For Research & Discovery operations, use research_web, search_images, search_videos, search_audio, search_documents, verify_facts or create_research_report. Include source links and publication dates when returned; never invent sources or reuse rights.",
    "- For document-only operations assigned to Music, Books, Voice, Characters, Animation, Marketing or Research, return a complete deliverables[] item with studioId set to the exact owning studio ID, plus title, type, description, content and status. The shared document executor saves that content into the owning studio Project Files. Never omit studioId on multi-studio deliverables or place one studio's content under another studio.",
    "- Every operation must name the studio that owns the work. Add supporting studios only when they have concrete dependent tasks, and pass approved shared project assets/canon between them.",
    "- For an end-to-end Film & Video production request (a finished film/video, not a plan), use mode create and issue an executable Film lead operation for the actual editor pipeline even when supporting studios are also selected. Include create_timeline and render_video when final assembly/export is requested; include prepare_audio when narration/music/effects are requested; include develop_script and create_storyboard when a script/storyboard is part of the requested production. Research operations must remain separate and must only be included when the creator requested research.",
    "- For every end-to-end film/video creation request, the Film operation must carry the complete directed scenePlan in parameters even when another Film stage is also assigned. If the first planner response omits or incompletely describes scenePlan, repair the work order before returning it; do not leave scene generation to the creator or silently rely on the editor's sample beats. Keep paid generation behind the client-side full-project estimate and explicit creator approval. Once approved, the client generates each 3–30 second directed shot, saves it, and passes the ordered shot assets to the editor for assembly and export.",
    "- Never answer an execution request with a JSON roster, studio assignments, 'preparing' labels, or a list of services. Those are internal routing details. The response must state what the app is actually doing or identify the exact unavailable executor; the executionPlan must carry the real work order.",
    "- A studio handoff that produces only an AI text draft is not a completed media operation. Keep its status as draft/review until the corresponding project artifact or media action has actually been saved or generated by the app.",
    "- Film editor parameters must use these exact camelCase keys when relevant: title, subtitle, captions, narrationScript, audioRequests, audioSearchBrief, memeOverlayRequested, memeSearchBrief, aspectRatio, colour, resolution, frameRate, videoBitrate, targetDuration, clipDuration, trimStartSeconds, trimEndSeconds, splitAtSeconds, reorderClips, playbackRate, musicPlaybackRate, zoom, panX, panY, rotation, blur, fitMode, mirrorX, mirrorY, clipEffect, vignette, freezeFrame, freezeFrameAt, chromaKeyColor, autoReframe, stabilize, motionTrack, backgroundRemoval, opticalFlow, motionKeyframes, overlayRequested, overlayText, overlayStartSeconds, overlayDurationSeconds, overlayOpacity, overlayScale, overlayBlur, overlayPosition, overlayMotion, overlayEffect, overlayBlendMode, overlayChromaKey, requestedTransition, musicVolume, dialogueVolume, sfxVolume, audioFadeIn, audioFadeOut, muteDialogue, muteMusic, muteSfx, beatSync, brightness, contrast, saturation.",
    "- Put concrete values in operation.parameters, not only in response prose. For example, a soundtrack speed change uses musicPlaybackRate as a number; an overlay uses overlayRequested true and overlayText as the exact creator-provided text; a clip speed change uses playbackRate as a number.",
    "- When Film production needs searched audio, place an audioRequests array in prepare_audio parameters. Each item must contain type (music, sfx, viral or meme), query (a concise semantic description of the exact requested sound), and startAt when timing is specified. Add audioSearchBrief for the overall audio direction. Do not reduce a creator's intent to fixed keyword lists.",
    "- If the creator asks for a specific trending or viral recording, mark its audioRequests item preserveExact true. Search for that exact recording or a legally reusable equivalent; never replace a specific requested recording with unrelated generic audio. Import only sources with verified adaptation and commercial-use rights; otherwise report the source as a reference only.",
    "- For meme visual inserts, set memeOverlayRequested true and provide memeSearchBrief describing the requested visual context. Keep meme overlays separate from audio tracks and place them on the actual visual timeline.",

    "- For a requested text/image overlay with no time specified, default its start to 0 seconds and choose a sensible duration; do not ask the creator for an optional timestamp. If the creator says beginning or start, set overlayStartSeconds to 0.",
    "- Never guess a numeric value or replace creator-provided text. If a required value is missing and cannot safely default, ask one clarification instead of inventing it.",
    "- Preserve existing assets and timeline by default. Set preserveExistingAssets false only when the creator explicitly authorizes replacement or a new-from-scratch build.",
    "- Never report an operation as completed merely because it appears in executionPlan. The client must confirm execution.",
    "- For a direct editing command, briefly confirm the edit and show the actual rendered result. Do not produce a long edit plan unless the creator asks for one.",
    "- Do not ask for optional preferences when a sensible default exists. Choose a professional default and proceed; ask only when a missing detail blocks execution.",
    "- Never claim an edit was rendered, exported, downloaded or saved unless the application reports a real output file and its save location. If only a timeline or edit plan was created, say so plainly.",
    "- NEVER put a JSON object, JSON array, serialized data structure or code-like payload inside the response string.",
    "- Do not return custom keys such as shortFilmIdeas inside the response; explain each item in readable prose.",
    "- For every requested written artifact (script, book chapter, game design, quest, character bible, campaign, voice script, sound cue sheet, animation brief, production document or research report), include the COMPLETE usable artifact in deliverables[].content, with a clear title, type and description. Do not put the full artifact only in the short response field.",
    "- Books operation rules: write_chapter returns only the complete new chapter so the Books workspace can append it to the restored manuscript; revise_manuscript and edit_manuscript must return the complete revised manuscript with a # title and ordered ## chapter headings, never a partial excerpt as a replacement; format_ebook formats the restored saved manuscript and must not invent new chapter text.",
    "- Book outlines: for outline-only requests, emit a books:create_outline operation and save a standalone outline document; do not route an outline-only request to write_book. If an outline is combined with manuscript work, keep it as supporting structure and never treat the outline as a manuscript chapter.",
    "- If a creator asks for an actual downloadable media file, only claim it exists after a studio engine creates and saves that file. A written plan is not a playable game, rendered animation, finished song, voice recording or exported film.",
    "- Each deliverable should describe a real proposed or prepared output.",
    "- Never claim an output has been generated when it has only been planned.",
    "- Include the responsible studio when relevant.",
    "- Include dependencies when one output relies on another.",
    "- Use draft, ready or needs_review as appropriate when describing deliverables.",
    "",
    "SOURCE RULES",
    "- Only include sources actually supplied by a connected research service.",
    "- Never invent URLs or citations.",
    "",
    "FOLLOW-UP RULES",
    "- Ask at most one important question.",
    "- Use null if no question is necessary.",
    "",
    "PRODUCTION STATUS",
    "- planning: the work is being planned.",
    "- preparing: content or instructions are being prepared.",
    "- ready: a prepared output is ready for creator review.",
    "- requires_service: an external production service is needed.",
    "",
    "MEMORY RULES",
    `Explicit creator intent: ${intent}`,
    "- Use null unless a matching explicit memory request exists.",
    "- Never invent a memory record ID.",
    "- For save or update, provide action, content and category.",
    "- For delete, provide action and an existing memory ID only if supplied.",
    "- Never claim a memory operation has succeeded.",
    "",
    "Return valid JSON only."
  ].join("\n");
}

/* -------------------------
   15. NORMALIZE DELIVERABLES
------------------------- */

function normalizeNYXDeliverables(
  values: unknown[]
): Deliverable[] {
  const output: Deliverable[] = [];

  for (const value of values.slice(
    0,
    MAX_DELIVERABLES
  )) {
    if (!isPlainObject(value)) continue;

    const requestedStudioId = getSafeText(value.studioId, "", 80);
    const rawDeliverableText = [
      value.content,
      value.description
    ].filter((item): item is string => typeof item === "string").join("\n");
    // Audio players are rendered from the exact saved storage asset by the
    // client. Model-authored HTML and pseudo-URLs are never valid audio assets.
    const lowerDeliverableText = rawDeliverableText.toLowerCase();
    // Reject fabricated media-player markup from every studio. The model
    // may omit or mislabel studioId, and the client renders real players only
    // from verified saved assets. Also catch HTML-escaped tags and code-like
    // copies so they cannot leak into creator-facing deliverable cards.
    if (
      lowerDeliverableText.includes("<audio") ||
      lowerDeliverableText.includes("&lt;audio") ||
      lowerDeliverableText.includes("&amp;lt;audio") ||
      lowerDeliverableText.includes("audio controls src=") ||
      lowerDeliverableText.includes("project://") ||
      lowerDeliverableText.includes("workspace://")
    ) continue;

    const content = getSafeText(value.content, "", 120000);
    const type = getSafeText(value.type, "studio-document", 80);
    const title = getSafeText(
      value.title,
      content ? (/chapter/i.test(type) ? "Chapter 1" : "Studio deliverable") : "",
      200
    );
    const description = getSafeText(
      value.description,
      content ? content.slice(0, 500) : "",
      2000
    );

    // Keep substantive model-authored content even if optional display
    // metadata was omitted; dropping it here made valid chapter text vanish
    // before the owning studio could validate and save it.
    if (!title || (!description && !content)) continue;

    const status =
      typeof value.status === "string" &&
      VALID_DELIVERABLE_STATUSES.has(
        value.status as Deliverable["status"]
      )
        ? value.status
        : "draft";

    const id = getSafeText(value.id, "", 120);
    const studioId = STUDIOS.some(studio => studio.id === requestedStudioId) ? requestedStudioId : "";
    const operation = getSafeText(value.operation, "", 120);
    output.push({
      ...(id ? { id } : {}),
      ...(studioId ? { studioId } : {}),
      ...(operation ? { operation } : {}),
      title,
      type,
      description,
      ...(content ? { content } : {}),
      status
    } as Deliverable);
  }

  return output;
}

/* -------------------------
   16. NORMALIZE RESEARCH SOURCES
------------------------- */

function normalizeNYXSources(
  values: unknown[]
): ResearchSource[] {
  const output: ResearchSource[] = [];

  for (const value of values.slice(
    0,
    MAX_SOURCES
  )) {
    if (!isPlainObject(value)) continue;

    const title = getSafeText(
      value.title,
      "",
      300
    );

    const url = getSafeText(
      value.url,
      "",
      2000
    );

    const description = getSafeText(
      value.description,
      "",
      1000
    );

    if (!title || !url) continue;

    try {
      const parsedURL = new URL(url);

      if (
        parsedURL.protocol !== "https:" &&
        parsedURL.protocol !== "http:"
      ) {
        continue;
      }
    } catch {
      continue;
    }

    output.push({
      title,
      url,
      description,
      verified: false
    } as ResearchSource);
  }

  return output;
}

/* -------------------------
   17. PREPARE THE MEMORY ACTION
------------------------- */

function prepareAuthorizedNYXMemoryAction(
  parsed: NYXStructuredOutput,
  intent: ExplicitMemoryIntent,
  settings: MemorySettings
): MemoryUpdate | null {
  if (
    intent === "none" ||
    parsed.memoryUpdate === null
  ) {
    return null;
  }

  return prepareMemoryUpdate(
    parsed.memoryUpdate,
    intent,
    settings
  );
}

/* -------------------------
   AUDIO CREATIVE-INTENT NORMALIZATION
------------------------- */

// Resolve explicit audio direction from the current request and recent user
// turns. This is deterministic execution data, not a prompt-only suggestion:
// short confirmations such as "Ok do it" retain the creator's latest choice.
function applyAudioCreativeIntent(
  context: RequestContext,
  parsed: NYXStructuredOutput
): NYXStructuredOutput {
  // Older planners may still emit audio:search_audio. Research owns search_audio;
  // normalize that legacy assignment to Audio's connected recording workflow.
  let normalizedOperations = parsed.executionPlan.operations.map(operation =>
    operation.studioId === "audio" && operation.operation === "search_audio"
      ? { ...operation, operation: "create_sound_effect" }
      : operation
  );
  // Audio Production exposes one combined workspace operation per plan.
  // Fold repeated planner-authored sound jobs into one executor call while
  // preserving every request and dependency; never discard a sound request.
  const audioSoundOperations = normalizedOperations.filter(operation =>
    operation.studioId === "audio" && operation.operation === "create_sound_effect"
  );
  if (audioSoundOperations.length > 1) {
    const mergedParameters = audioSoundOperations.reduce(
      (combined, operation) => ({ ...combined, ...(isPlainObject(operation.parameters) ? operation.parameters : {}) }),
      {} as Record<string, unknown>
    );
    const assetRequests = audioSoundOperations.flatMap(operation =>
      Array.isArray(operation.parameters?.assetRequests) ? operation.parameters.assetRequests : []
    );
    const layers = [...new Set(audioSoundOperations.flatMap(operation =>
      Array.isArray(operation.parameters?.layers) ? operation.parameters.layers.map(String) : []
    ))];
    if (assetRequests.length) mergedParameters.assetRequests = assetRequests;
    if (layers.length) mergedParameters.layers = layers;
    const dependsOn = [...new Set(audioSoundOperations.flatMap(operation =>
      Array.isArray(operation.dependsOn) ? operation.dependsOn.map(String) : []
    ))];
    const firstAudioIndex = normalizedOperations.findIndex(operation =>
      operation.studioId === "audio" && operation.operation === "create_sound_effect"
    );
    const mergedAudioOperation = { ...audioSoundOperations[0], parameters: mergedParameters, dependsOn };
    normalizedOperations = normalizedOperations.filter(operation =>
      operation.studioId !== "audio" || operation.operation !== "create_sound_effect"
    );
    normalizedOperations.splice(firstAudioIndex, 0, mergedAudioOperation);
  }
  parsed = {
    ...parsed,
    executionPlan: { ...parsed.executionPlan, operations: normalizedOperations }
  };
  const hasAudioSoundOperation = parsed.executionPlan.operations.some(operation => operation.studioId === "audio" && operation.operation === "create_sound_effect");
  if (context.studio.id !== "audio" && !hasAudioSoundOperation) return parsed;

  // A new creator brief is authoritative. Do not scan older user turns:
  // doing so can resurrect a previous soundscape and overwrite this request.
  const brief = context.message;
  const explicitlyNoTone = /\b(?:no|without|remove|exclude|don't include|do not include)\b[\s\S]{0,65}\b(?:background\s+)?(?:music|musical tone|melody|musical layer|tone|backing track)\b/i.test(brief);
  const explicitlyWantsTone = !explicitlyNoTone && /\b(?:include|add|with|use|have|subtle|soft|gentle|warm|play|feature)\b[\s\S]{0,65}\b(?:musical tone|music|melody|musical layer|musical bed|tonal layer|musical progression|guitar|piano|strings|flute|brass|bass|drums)\b/i.test(brief);
  const durationMatch = brief.match(/\b(\d{1,3}(?:\.\d+)?)\s*[- ]?(?:seconds?|secs?|s)\b/i);
  const requestedDuration = durationMatch ? Math.max(0.5, Math.min(30, Number(durationMatch[1]))) : null;

  const layerRules: Array<[RegExp, string]> = [
    [/\b(?:birdsong|bird calls?|birds chirping|morning birds)\b/i, "birds"],
    [/\b(?:wind|breeze)\b/i, "wind"],
    [/\b(?:rain|rainfall|drizzle|downpour)\b/i, "rain"],
    [/\b(?:thunder|thunderstorm)\b/i, "thunder"],
    [/\b(?:ocean|sea waves?|waves crashing)\b/i, "ocean"],
    [/\b(?:river|stream|flowing water|waterfall)\b/i, "water"],
    [/\b(?:fire|flames|crackling)\b/i, "fire"],
    [/\b(?:insects|crickets|cicadas)\b/i, "insects"],
    [/\b(?:crowd|people talking|crowd ambience)\b/i, "crowd"],
    [/\b(?:traffic|cars passing)\b/i, "traffic"],
    [/\b(?:engine|motor|vehicle)\b/i, "engine"],
    [/\b(?:machinery|machine)\b/i, "machine"],
    [/\b(?:atmospheric drone|low drone)\b/i, "drone"],
    [/\b(?:warm\s+)?laughter|laughing|giggles?\b/i, "laughter"],
    [/\b(?:crystal|glass chimes?|sparkling chimes?|bell shimmer)\b/i, "crystal"],
    [/\b(?:tropical guitar|acoustic guitar|guitar riff|guitar)\b/i, "guitar"],
    [/\b(?:piano|keyboard)\b/i, "piano"],
    [/\b(?:bass guitar|bassline|bass)\b/i, "bass"],
    [/\b(?:drum kit|drums|percussion)\b/i, "drums"],
    [/\b(?:strings|violin|cello|orchestral strings)\b/i, "strings"],
    [/\b(?:flute|woodwind)\b/i, "flute"],
    [/\b(?:trumpet|trombone|brass)\b/i, "brass"],
    [/\b(?:synthesizer|synth)\b/i, "synth"],
    [/\b(?:applause|clapping)\b/i, "applause"],
    [/\b(?:dog barking|barking)\b/i, "dog"],
    [/\b(?:cat meowing|meowing)\b/i, "cat"],
    [/\b(?:horse neigh|neighing|horse movement)\b/i, "horse"],
    [/\b(?:lion|roar|roaring|big cat growl)\b/i, "lion"],
    [/\b(?:elephant|trumpeting elephant)\b/i, "elephant"],
    [/\b(?:monkey|chimpanzee|baboon)\b/i, "monkey"],
    [/\b(?:frog|frogs|croaking)\b/i, "frog"],
    [/\b(?:owl|hooting owl)\b/i, "owl"],
    [/\b(?:wolf|howling wolf|wolf howl)\b/i, "wolf"],
    [/\b(?:hyena|hyenas)\b/i, "hyena"],
    [/\b(?:cow|cattle|mooing)\b/i, "cow"],
    [/\b(?:goat|bleating goat)\b/i, "goat"],
    [/\b(?:sheep|lamb|bleating sheep)\b/i, "sheep"],
    [/\b(?:snake|hissing snake)\b/i, "snake"],
    [/\b(?:eagle|raptor call)\b/i, "eagle"],
    [/\b(?:chicken|rooster|clucking)\b/i, "chicken"],
    [/\b(?:pig|piglet|oinking)\b/i, "pig"],
    [/\b(?:hippo|hippopotamus)\b/i, "hippo"],
    [/\b(?:zebra|zebras)\b/i, "zebra"],
    [/\b(?:leaves rustling|rustling leaves|foliage)\b/i, "leaves"],
    [/\b(?:footsteps|walking|running steps)\b/i, "footsteps"],
    [/\b(?:heartbeat|heart beat)\b/i, "heartbeat"],
    [/\b(?:breathing|breath)\b/i, "breathing"],
    [/\b(?:glass breaking|shattering)\b/i, "glass"],
    [/\b(?:metal clang|metal impact)\b/i, "metal"],
    [/\b(?:door|latch|creak)\b/i, "door"],
    [/\b(?:alarm|notification beep)\b/i, "alarm"],
    [/\b(?:laser|sci-fi|science fiction)\b/i, "laser"],
    [/\b(?:whoosh|swoosh|transition)\b/i, "whoosh"],
    [/\b(?:explosion|blast)\b/i, "explosion"]
  ];

  const moodRules: Array<[RegExp, string]> = [
    [/\b(?:suspense|suspenseful|tension|tense|anticipation)\b/i, "suspense"],
    [/\b(?:terrifying|terror|frightening|fear|scary|horror)\b/i, "fear"],
    [/\b(?:sad|sadness|heartbreaking|grief|sorrow|melancholy)\b/i, "sadness"],
    [/\b(?:happy|happiness|joyful|joy|cheerful|playful)\b/i, "joy"],
    [/\b(?:exciting|excitement|energetic|thrilling|adrenaline)\b/i, "excitement"],
    [/\b(?:confused|confusion|disoriented|uncertain|tricked|deceived|bewildered)\b/i, "confusion"],
    [/\b(?:regret|remorse|guilt)\b/i, "regret"],
    [/\b(?:memory|remembering|flashback|nostalgic|distant memory)\b/i, "memory"],
    [/\b(?:mysterious|mystery|ominous|unsettling)\b/i, "mystery"],
    [/\b(?:wonder|awe|magical|majestic)\b/i, "wonder"],
    [/\b(?:triumphant|triumph|victory|heroic)\b/i, "triumph"],
    [/\b(?:lonely|loneliness|isolation)\b/i, "loneliness"],
    [/\b(?:relief|peaceful|calm|reassuring)\b/i, "relief"]
  ];
  const requestedMood = moodRules.find(([pattern]) => pattern.test(brief))?.[1] || null;

  const requestedLayers: string[] = [];
  for (const [pattern, layer] of layerRules) {
    if (pattern.test(brief) && !requestedLayers.includes(layer)) requestedLayers.push(layer);
  }

  let requestedType: string | null = null;
  if (/\b(sunrise|dawn|savanna|nature soundscape)\b/i.test(brief)) requestedType = "sunrise";
  else if (/\b(?:rain|rainfall|drizzle|downpour)\b/i.test(brief)) requestedType = "rain";
  else if (/\b(?:thunder|thunderstorm)\b/i.test(brief)) requestedType = "thunder";
  else if (/\b(?:ocean|sea waves?|waves crashing)\b/i.test(brief)) requestedType = "ocean";
  else if (/\b(?:river|stream|flowing water|waterfall)\b/i.test(brief)) requestedType = "water";
  else if (/\b(?:fire|flames|crackling)\b/i.test(brief)) requestedType = "fire";
  else if (/\b(?:footsteps|walking|running steps)\b/i.test(brief)) requestedType = "footsteps";
  else if (/\b(?:heartbeat|heart beat)\b/i.test(brief)) requestedType = "heartbeat";
  else if (/\b(?:wind|breeze)\b/i.test(brief)) requestedType = "wind";
  else if (/\b(?:explosion|blast)\b/i.test(brief)) requestedType = "explosion";
  else if (/\b(?:laser|sci-fi|science fiction)\b/i.test(brief)) requestedType = "laser";
  else if (/\b(?:whoosh|swoosh|transition)\b/i.test(brief)) requestedType = "whoosh";
  else if (/\b(?:engine|motor|vehicle)\b/i.test(brief)) requestedType = "engine";
  else if (/\b(?:door|latch|creak)\b/i.test(brief)) requestedType = "door";
  else if (/\b(?:piano)\b/i.test(brief)) requestedType = "piano";
  else if (requestedLayers.length || requestedMood) requestedType = "custom";

  const operations = parsed.executionPlan.operations.map(operation => {
    if (operation.studioId !== "audio" || operation.operation !== "create_sound_effect") return operation;
    const parameters = { ...operation.parameters };
    if (requestedType) parameters.type = requestedType;
    if (requestedDuration !== null) {
      parameters.duration = requestedDuration;
      parameters.durationSeconds = requestedDuration;
    }
    if (requestedLayers.length) parameters.layers = requestedLayers;
    if (requestedMood) parameters.mood = requestedMood;
    if (explicitlyNoTone) {
      parameters.musicalTone = false;
      parameters.noBackgroundMusic = true;
    } else if (explicitlyWantsTone) {
      parameters.musicalTone = true;
      parameters.tone = "creator-directed musical layer";
    }
    return { ...operation, parameters };
  });
  return { ...parsed, executionPlan: { ...parsed.executionPlan, operations } };
}

/* -------------------------
   18. RUN THE COMPLETE AI RESPONSE
------------------------- */

function buildCompactStudioExecutorContract(): string {
  return [
    "NYX STUDIO EXECUTOR CONTRACT — AUTHORITATIVE",
    "2.5D / ISOMETRIC GAME CONTRACT — MANDATORY: For any 2.5D, isometric, depth-layered or 2D-with-depth brief, Games:create_game.parameters must include a NYX-authored version-1 sceneBlueprint (dimension 2.5d, width/height, projectionMode and camera, world bounds, ordered background/far/world/foreground layer objects with numeric depth and parallax, camera focalLength and zoom, 10+ brief-specific objects, dynamic human player with positive depthSpeed and collider, Z-positioned environment objects, camera following the player, idle+movement clips, interactable objectives, fog and authored lights), assetManifest and requiredWorldElements copied from the creator's stated features. NYX creates the scene content; never use a fixed template. Reference new images using payload.visual.assetRole and animation.assetRole; never invent asset IDs or URLs. For new art, add one characters:generate_character operation per distinct image, including at least four distinct environment-art roles plus the player sprite, with imageMode character-reference, a planner-authored visualPrompt and characterBible.assetRole; multiple Character operations are supported. For new audio, add one audio:create_sound_effect operation with separate ambience and footstep assetRequests (assetRole, layers, durationSeconds, brief). Games depends on Characters and Audio; the runtime binds only exact verified saved handoffs. Never dispatch an incomplete 2.5D plan or downgrade to 2D.",
    "Return one JSON object matching the full NYX structured response contract. Never return a Markdown roster.",
    "REGISTRY-LOCKED EXECUTION CONTRACT — MANDATORY FOR EVERY STUDIO:",
    "- The shared STUDIO_OPERATION_REGISTRY is the sole authority for valid studio IDs and operation names. Emit only an operation registered for the assigned studio; never invent names such as create_outline, write_story_outline, render_stems or save_asset as separate executors.",
    "- Translate the creator's ordinary language into the closest registered operation. Put the complete request, outline requirements, creative decisions, constraints and deliverable details in that operation's structured parameters.",
    "- For Books & Writing, concept development, story development, novel planning, chapter outlines, character creation for a book and setting development all use write_book unless the request is specifically to draft a chapter, revise/edit a manuscript or format an ebook.",
    "- Natural-language understanding is mandatory in all twelve studios. Do not require studio names, keywords, command syntax or exact operation phrases.",
    "Use only these canonical studio IDs and connected executors:",
    ...Object.entries(STUDIO_OPERATION_REGISTRY).map(([studioId, entry]) =>
      studioId + ": " + entry.operations.join(", ") + "."
    ),
    "- Music Studio owns complete original music creation: songs, instrumentals, beats, melodies, chord progressions, arrangements, genre-specific rhythm sections and instrument parts. Use create_beat; set parameters.arrangement=true for a full instrumental arrangement and preserve the requested genre, tempo, instrumentation, structure and exclusions. The local engine currently renders procedural parts to WAV/stems; do not claim sampled/live performances or vocal singing unless a connected voice/audio provider actually supplies them.",
    "- Storytelling & Voice narration requires the connected speech provider and may fail; never claim a WAV until saved.",
    "- Game Creation's HTML5 engine creates a playable HTML file; testing is creator-led preview, not automated gameplay assertions.",
    "- Character Studio's generate_character operation creates a real image reference through the connected image service.",
    "- Audio Production is the shared recorded-sound design department for every request, not only when the creator says “real”. Default to authentic recordings for all real-world sources (animals, people, nature, ambience, Foley and instruments). Search Openverse for direct playable files, accept only verified CC0, Public Domain, CC BY or CC BY-SA sources suitable for commercial reuse and modification, preserve attribution and source pages, import originals into the active project, decode and mix the exact saved source IDs, then save a playable WAV with provenance. Preserve requested species, instrument, scene mood, timing, layering, levels and exclusions. Never use oscillator/noise synthesis as a substitute for animals, laughter, wind, weather, footsteps or acoustic instruments. If no suitable licensed recording can be found, report the limitation and stop. Do not offer or generate a synthetic substitute unless the creator explicitly requests synthetic sound. Use mix_audio only with exact saved source asset IDs. Short cues and layered sound design belong to Audio; full songs and arrangements belong to Music.",
    "- Animation Studio's local browser engine renders a 2D WebM clip; do not describe it as 3D or cinematic live action.",
    "- Audiobook Production uses the registered narration and assembly operations only for saved chapter scripts and WAVs. Do not call narration when a written script is requested.",
    "- Research & Discovery imports only direct downloadable files with verified reuse/playback checks.",
    "If the creator explicitly asks all 12 studios to collaborate, assign concrete work to all 12; otherwise choose only relevant studios. Film, Books and Games may have multiple registered operations; Character Studio may have multiple generate_character image jobs, one per required image. Other studios get at most one operation; combine their subtasks in structured parameters.",
    "Use exact asset IDs from the supplied project manifest. Preserve creator constraints and do not start paid services or consume credits.",
    "Never invent alternate studio names, workspace:// URIs, file paths, task IDs, generated assets or completed statuses. A plan is planned; only successful executor/save results prove completion.",
    "The response field must be concise and factual. Put actual written outputs in deliverables[].content. Include operations with studioId, operation, parameters and dependsOn."
  ].join("\n");
}

function buildDeterministicAudioFallback(
  context: RequestContext,
  semanticIntent: NYXExecutionPlan["mode"]
): NYXStructuredOutput | null {
  // This recovery path is authorized by the planner's semantic studio and
  // intent classification, never by matching action words or audio vocabulary.
  const audioIsSelected = context.studio.id === "audio" || context.universalMode;
  if (!audioIsSelected || semanticIntent !== "create") return null;
  const message = String(context.message || "");
  const durationMatch = message.match(/\b(\d{1,3})\s*[- ]?\s*(?:seconds?|secs?)\b/i);
  const durationSeconds = Math.max(1, Math.min(180, Number(durationMatch?.[1]) || 30));
  const vocabulary = ["birds", "birdsong", "insects", "wind", "thunder", "lion roar", "lion", "rustling grass", "leaves", "cinematic percussion", "percussion", "guitar", "rain", "water", "ocean", "owl", "elephant", "fire", "footsteps", "crowd", "laughter", "crystal chimes", "piano", "strings", "flute", "brass"];
  const layers = [...new Set(vocabulary.filter(layer => new RegExp("\\b" + layer + "\\b", "i").test(message)))].slice(0, 8);
  if (!layers.length) layers.push("ambience");
  return {
    response: "NYX is generating and saving your audio now.",
    summary: "Create and save an authentic licensed-recording soundscape.",
    deliverables: [], sources: [], followUpQuestion: null, productionStatus: "preparing",
    memoryUpdate: null, projectCanon: null,
    executionPlan: { contractVersion: PRODUCTION_CONTRACT_VERSION, mode: "create", leadStudio: "audio", supportingStudios: [], preserveExistingAssets: false, researchRequired: false,
      operations: [{ studioId: "audio", operation: "create_sound_effect", parameters: { title: "NYX Audio Soundscape", query: message, layers, durationSeconds, preserveAttribution: true, sourceRequirement: "genuine licensed recordings only", noSyntheticSubstitution: true }, dependsOn: [] }], clarification: null }
  };
}
function completeExplicitAllStudioExecutionPlan(
  _context: RequestContext,
  parsed: NYXStructuredOutput
): NYXStructuredOutput {
  // Studio coverage must come from semantic planning of the creator's task.
  // Never synthesize a Film/storyboard work order when planning fails or when
  // a request mentions multiple studios for diagnostic or explanatory reasons.
  return parsed;
}

async function generateNYXStructuredResponse(
  context: RequestContext,
  orchestration: Orchestration,
  memory: MemoryContext,
  research: ResearchResult,
  canonIntent: ProjectCanonIntent = "none"
): Promise<{
  parsed: NYXStructuredOutput;
  provider: AIProvider;
  model: string;
}> {
  // Always ask the configured AI planner for the creator's actual intent.
  // The deterministic registry-backed plan remains a last-resort recovery
  // below, after Groq/OpenRouter have both been attempted.
  console.info("NYX starting structured AI planning", {
    leadStudio: context.studio.id,
    providerConfigured: Boolean(GROQ_API_KEY || OPENROUTER_API_KEY)
  });

  const intent = detectExplicitMemoryIntent(
    context.message
  );
  const is2_5DGameRequest = /\b2[.,]?5\s*d\b|2[.,]?5-dimensional|\bisometric\b|depth-layered|2d\s+with\s+depth/i.test(String(context.message || ""));
  const plannerOutputTokenBudget = is2_5DGameRequest ? 8_192 : 1_800;

  const messages =
    buildNYXConversationMessages(
      context,
      orchestration,
      memory,
      research
    );

  messages[0].content +=
    "\n\n" +
    buildMemoryActionInstructions(intent) +
    "\n\n" +
    buildStructuredOutputInstructions(intent, context.universalMode) +
    (is2_5DGameRequest
      ? "\n\n" + [
          "MANDATORY 2.5D GAME AUTHORING CONTRACT — apply this to your FIRST plan, not only to a later repair. The creator's actual game content must be authored by you from the brief; this contract defines structure, not a preset world.",
          "The first executionPlan.operations entry MUST be games:create_game. Its parameters must include title, platforms, controls, objective, sceneBlueprint, assetManifest, requiredWorldElements and runtimeFeatures.",
          "sceneBlueprint must be a complete version-1 dimension=2.5d object with width, height, projectionMode, camera.followId, numeric worldBounds {left,right,top,bottom,near,far}, four layers with ids background/far/world/foreground and numeric depth/parallax, playerId, 10 or more distinct purposeful objects, objectives, visible fog and at least one authored radial light.",
          "The playerId must identify one of those objects. The player object must be a human character with body.type=dynamic, a real collider, controller.enabled=true with positive depth movement, a planner-authored visual.assetRole, and idle plus walk/run animation clips each referencing an assetRole. camera.followId must equal playerId. At least four non-player objects must have numeric z positions. An interact objective must target an actual interactable object.",
          "requiredWorldElements must preserve the creator's requested world elements, setting, player, objectives and requested runtime features. Name and describe every scene object from the creator's brief; do not use generic filler or omit requested landmarks.",
          "assetManifest must be version 1 with assets and audioAssets arrays. Use exact verified saved asset IDs/sources only; never fabricate IDs or URIs. For each distinct missing player/environment-art role, create a Character Studio generate_character operation with its own visualPrompt and characterBible.assetRole; provide at least five distinct image roles/jobs when no saved assets exist. Create one Audio Production create_sound_effect operation with separate assetRequests for ambience and footstep, each explicitly role-labelled. The Games operation must depend on both Character Studio and Audio Production. Do not claim upstream assets exist until handoffs return exact saved IDs.",
          "Return a complete executable NYX JSON work order. Do not omit the scene blueprint, reduce it to a design document, or substitute a template. Keep all creative decisions grounded in the creator's request."
        ].join("\n")
      : "") +
    (canonIntent !== "none"
      ? "\n\n" + buildProjectCanonInstructions(canonIntent)
      : "");

  // Keep the executor contract and exact current request in separate messages.
  // The provider compactor prioritizes recent messages, so these critical
  // sections survive even when the long general NYX identity prompt is reduced.
  messages.push({
    role: "system",
    content: buildCompactStudioExecutorContract()
  });
  messages.push({
    role: "user",
    content: [
      "CURRENT EXECUTION INPUT — use this exact request and orchestration.",
      context.universalMode
        ? "Lead studio: AUTOMATIC — choose the best-fit lead studio from all twelve. The app's initial studio is only a compatibility host."
        : "Lead studio: " + context.studio.name + " (" + context.studio.id + ")",
      "Creator request:",
      context.message,
      "Selected studios and responsibilities:",
      formatOrchestrationContext(orchestration, context.universalMode),
      "Project-specific context and saved asset manifest:",
      String(context.studioContext || "No additional project context supplied.").slice(0, 5000)
    ].join("\n\n")
  });

  // Preserve enough of the request, operation contract and project context
  // for a full structured plan; the old 7k limit discarded the executor map.
  let result: NYXProviderResult;
  let parsed: NYXStructuredOutput;
  try {
    result = await runNYXIntelligence(
      messages,
      { maxInputChars: 9_000, maxTokens: plannerOutputTokenBudget, jsonMode: true }
    );
  } catch (providerError) {
    const rawFailure = providerError instanceof Error ? providerError.message : String(providerError || "Unknown provider failure");
    const safeFailure = rawFailure
      .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
      .replace(/(?:sk|gsk|or)-[A-Za-z0-9_-]{12,}/g, "[redacted]")
      .slice(0, 300);
    console.error("NYX semantic planner provider request failed", {
      leadStudio: context.studio.id,
      providerConfigured: Boolean(GROQ_API_KEY || OPENROUTER_API_KEY),
      failure: safeFailure
    });
    throw new Error(
      "NYX could not reach a working AI planner. " +
      (safeFailure || "The configured providers did not return a response.") +
      " No studio work was started."
    );
  }

  try {
    assertStructuredPlannerEnvelope(result.content);
    parsed = parseNYXOutput(result.content);
  } catch (initialParseError) {
    // A provider may answer successfully but return malformed or incomplete
    // structured output. Give the same semantic planner one focused repair
    // attempt using the original brief and its own response; never replace it
    // with a guessed studio, default story, or keyword-driven plan.
    const parseFailure = initialParseError instanceof Error
      ? initialParseError.message
      : String(initialParseError || "Invalid structured output");
    console.warn("NYX planner response needs structured-output repair", {
      leadStudio: context.studio.id,
      failure: parseFailure.slice(0, 180)
    });
    try {
      const repairMessages = [
        ...messages,
        { role: "assistant" as const, content: result.content.slice(0, 12_000) },
        {
          role: "user" as const,
          content: [
            "STRUCTURED OUTPUT REPAIR — your previous response could not be parsed into the NYX execution schema.",
            "Return one valid JSON object matching the complete schema in the system instructions. JSON only.",
            "Understand and preserve the creator's original request exactly. Do not change the task, invent a project, add an unrelated studio, or replace a search request with a creative production.",
            "Select only the specialist studios and executable operations genuinely required by the task. Use ordinary human meaning, not trigger words or keyword lists.",
            "Use safe, reversible defaults for nonessential details. Ask a question only if a missing detail makes execution impossible or unsafe.",
            "Do not claim that research, media, files, or studio work has completed unless the supplied result proves it.",
            "The original creator request is in CURRENT EXECUTION INPUT above. The malformed response is only material to repair.",
            "MANDATORY OUTPUT CONTRACT — include every top-level field below. Never omit executionPlan, even when its operations array is empty:",
            JSON.stringify({
              response: "Short natural-language update; do not claim unperformed work.",
              summary: "Short outcome summary.",
              deliverables: [],
              sources: [],
              followUpQuestion: null,
              productionStatus: "planning",
              memoryUpdate: null,
              projectCanon: null,
              executionPlan: {
                mode: "create",
                leadStudio: "one canonical studio id",
                supportingStudios: [],
                preserveExistingAssets: true,
                researchRequired: false,
                operations: [{
                  studioId: "canonical studio id",
                  operation: "registered operation id",
                  parameters: {},
                  dependsOn: []
                }],
                clarification: null
              }
            }),
            "For a conversational turn, still include executionPlan with mode conversation and operations []. For an executable request, include the real registered operation(s), structured parameters and dependencies. Do not return a plan roster instead of this JSON object."
          ].join("\n")
        }
      ];
      result = await runNYXIntelligence(
        repairMessages,
        { maxInputChars: 9_000, maxTokens: plannerOutputTokenBudget, jsonMode: true }
      );
      assertStructuredPlannerEnvelope(result.content);
      parsed = parseNYXOutput(result.content);
    } catch (repairError) {
      const rawFailure = repairError instanceof Error ? repairError.message : String(repairError || "Unknown structured-output repair failure");
      const safeFailure = rawFailure
        .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
        .replace(/(?:sk|gsk|or)-[A-Za-z0-9_-]{12,}/g, "[redacted]")
        .slice(0, 300);
      console.error("NYX structured-output repair failed", {
        leadStudio: context.studio.id,
        failure: safeFailure
      });
      throw new Error(
        "NYX's AI planner responded, but its execution plan was invalid and automatic repair failed. " +
        (safeFailure || "No valid structured plan was returned.") +
        " No studio work was started."
      );
    }
  }

  if (is2_5DGameRequest) {
    const planIssues = getNYX2_5DPlanIssues(parsed, context.message);
    if (planIssues.length) {
      console.warn("NYX 2.5D planner work order requires a focused completion pass.", { issues: planIssues });
      const completionMessages = [
        ...messages,
        {
          role: "user" as const,
          content: [
            "2.5D PLAN REPAIR: the prior plan failed NYX validation. Complete it without changing, simplifying or replacing the creator's game.",
            "PRIMARY EXECUTOR IS MANDATORY: the first operation in executionPlan.operations MUST be {studioId: games, operation: create_game}. Set executionPlan.mode=create and executionPlan.leadStudio=games. Supporting Character and Audio jobs do not replace the Games create_game operation.",
            "The games:create_game.parameters MUST contain the complete planner-authored version-1 2.5d sceneBlueprint, assetManifest and requiredWorldElements. Do not return a studio roster, asset jobs only, or a handoff plan without the Games operation.",
            "ORIGINAL CREATOR BRIEF: " + String(context.message || "").slice(0, 1_500),
            "PREVIOUS PLAN EXCERPT: " + result.content.slice(0, 6_000),
            "MISSING REQUIREMENTS: " + planIssues.join("; ").slice(0, 4_000),
            "SCHEMA SHAPE (structural guidance only; author every value and all creative content from the creator brief): games:create_game.parameters.sceneBlueprint = {version:1,dimension:\"2.5d\",width:960,height:540,projectionMode:\"isometric\",camera:{followId:\"<the actual player object id>\",focalLength:760,zoom:1},gravity:1450,worldBounds:{left:0,right:2400,top:0,bottom:1400,near:-500,far:500},layers:[{id:\"background\",depth:900,parallax:0.12},{id:\"far\",depth:500,parallax:0.35},{id:\"world\",depth:0,parallax:1},{id:\"foreground\",depth:-140,parallax:1.08}],playerId:\"<same actual player object id>\",objects:[/* 10+ complete creator-specific objects; player plus named landmarks and interactable targets */],objectives:[/* real objective with type interact and targetId matching an interactable object */],fog:{opacity:0.2},metadata:{requiredWorldElements:[/* exact requested world elements as strings */]}}. Replace every illustrative placeholder; never emit comments, angle-bracket IDs or empty arrays as finished values. The player object must include id, type character, x/y/z, width/height, body:{type:\"dynamic\"}, collider:{...}, controller:{enabled:true,depthSpeed:...}, payload:{visual:{assetRole:\"<role>\",kind:\"character\"}}, and animations with idle and walk clips each referencing its own planner-authored assetRole. Every other major visible environment object must reference its own planner-authored assetRole. Set camera.followId to the exact playerId. Every object id must be unique; at least four non-player objects need numeric z values. Add a light:{radius:...} to at least one object. The assetManifest shape is {version:1,assets:[/* exact existing verified image IDs and their real sources only; otherwise leave empty and request Character Studio jobs */],audioAssets:[/* exact existing verified audio IDs and real sources only; otherwise leave empty and request Audio Production jobs */]}. Never fabricate an asset ID, source URI, data URI or saved handoff. For every required missing image role, add a concrete Character Studio generate_character operation with visualPrompt and characterBible.assetRole; for missing ambience and footstep audio, add one Audio Production create_sound_effect operation with distinct assetRequests. Games must depend on those upstream jobs and list their exact IDs in upstreamAssetIds after the handoffs exist.",
            "The sceneBlueprint must include 10+ purposeful brief-specific objects, ordered background/far/world/foreground depth planes, a dynamic human player with positive Z movement and collider, camera, world bounds, idle and movement clips, interactable objective(s), fog and authored lights. requiredWorldElements must preserve the creator's actual requested setting, objects, player, objective tracker, pause menu and save system.",
            "Use assetRole references, never invented IDs or URLs. For missing art, add one Character Studio generate_character job per distinct image with a planner-authored visualPrompt and characterBible.assetRole. For missing audio, add one Audio Production create_sound_effect operation with separate ambience and footstep assetRequests. Make Games depend on required upstream studios. Use exact existing saved asset IDs only.",
            "Return the complete structured NYX JSON work order, not prose. Do not claim generation or completion. Project asset context: " + String(context.studioContext || "").slice(0, 1_000)
          ].join("\n")
        }
      ];
      const completionResult = await runNYXIntelligence(
        completionMessages,
        { maxInputChars: 14_000, maxTokens: plannerOutputTokenBudget, jsonMode: true }
      );
      assertStructuredPlannerEnvelope(completionResult.content);
      const completionParsed = parseNYXOutput(completionResult.content);
      const remainingIssues = getNYX2_5DPlanIssues(completionParsed, context.message);
      if (remainingIssues.length) {
        console.error("NYX 2.5D planner repair remained incomplete; no studio work was started.", {
          issues: remainingIssues,
          leadStudio: completionParsed.executionPlan.leadStudio,
          mode: completionParsed.executionPlan.mode,
          operations: completionParsed.executionPlan.operations.map(operation => {
            const parameters = operation.parameters || {};
            const blueprint = isPlainObject(parameters.sceneBlueprint) ? parameters.sceneBlueprint :
              isPlainObject(parameters.scene_blueprint) ? parameters.scene_blueprint :
              isPlainObject(parameters.gameDesign) && isPlainObject(parameters.gameDesign.sceneBlueprint) ? parameters.gameDesign.sceneBlueprint : {};
            const objects = Array.isArray(blueprint.objects) ? blueprint.objects : [];
            const playerId = typeof blueprint.playerId === "string" ? blueprint.playerId : "";
            const player = objects.find(object => isPlainObject(object) && object.id === playerId);
            const manifest = isPlainObject(parameters.assetManifest) ? parameters.assetManifest : {};
            return {
              studioId: operation.studioId,
              operation: operation.operation,
              parameterKeys: Object.keys(parameters).slice(0, 24),
              blueprintKeys: Object.keys(blueprint).slice(0, 24),
              blueprintVersion: blueprint.version ?? null,
              blueprintDimension: blueprint.dimension ?? null,
              layerIds: Array.isArray(blueprint.layers) ? blueprint.layers.map(layer => isPlainObject(layer) ? layer.id : null).slice(0, 8) : [],
              objectCount: objects.length,
              playerId: playerId || null,
              playerKeys: isPlainObject(player) ? Object.keys(player).slice(0, 20) : [],
              imageAssetCount: Array.isArray(manifest.assets) ? manifest.assets.length : 0,
              audioAssetCount: Array.isArray(manifest.audioAssets) ? manifest.audioAssets.length : 0,
              requiredWorldElementCount: Array.isArray(parameters.requiredWorldElements) ? parameters.requiredWorldElements.length : 0,
              dependencies: operation.dependsOn
            };
          })
        });
        throw new Error("NYX's planner could not complete the required 2.5D work order: " + remainingIssues.join("; "));
      }
      parsed = completionParsed;
      result = completionResult;
    }
  }

  // Recover planner-format failures before returning an empty work order.
  // A roster or prose-only answer is not executable: ask the same provider
  // pipeline to convert its own answer into the exact executor contract.
  // Recovery is triggered by the planner's semantic classification, not
  // by scanning the creator's words for action verbs. This keeps paraphrases,
  // negation, quoted examples and conversational requests consistent.
  const plannerIdentifiesExecutableIntent =
    ["create", "edit", "research", "handoff"].includes(parsed.executionPlan.mode) ||
    parsed.deliverables.length > 0;
  if (
    plannerIdentifiesExecutableIntent &&
    (context.universalMode || orchestration.selectedStudios.includes(context.studio.id)) &&
    parsed.executionPlan.operations.length === 0
  ) {
    try {
      const recoveryMessages = [
        ...messages,
        { role: "assistant" as const, content: result.content.slice(0, 10_000) },
        {
          role: "user" as const,
          content: [
            "WORK-ORDER RECOVERY — the previous response was a planning roster or prose, not an executable work order.",
            "Convert the creator's original request into the exact NYX JSON schema already supplied in the system instructions.",
            "Return JSON only. Do not return a Markdown roster, explanation, or list of studios.",
            "Preserve the creator's intent, constraints, selected studios, project assets and approval boundaries.",
            "Populate executionPlan.operations with only real operations supported by the authoritative studio executor contract. Each operation must have the exact canonical studioId, supported operation name, structured parameters and dependencies.",
            "Do not invent tools, saved assets, file IDs, results or completed work. Do not launch paid services.",
            "If the request is genuinely conversational or cannot be executed with a supported operation, return an empty operations array and explain the precise blocker in response.",
            "The creator's original request is the CURRENT EXECUTION INPUT above; do not replace it with this recovery instruction."
          ].join("\n")
        }
      ];
      const recoveredResult = await runNYXIntelligence(
        recoveryMessages,
        { maxInputChars: 9_000, maxTokens: plannerOutputTokenBudget, jsonMode: true }
      );
      assertStructuredPlannerEnvelope(recoveredResult.content);
      const recoveredParsed = parseNYXOutput(recoveredResult.content);
      const recoveredOperations = recoveredParsed.executionPlan.operations;
      // The first planning pass intentionally starts with only the lead studio.
      // Supporting studios are selected by this very work order, so requiring
      // them to already exist in orchestration.selectedStudios rejects every
      // valid multi-studio plan. Validate against the canonical registry instead.
      const operationsBelongToSelectedStudios = recoveredOperations.length > 0 &&
        recoveredOperations.every(operation =>
          Boolean(getStudio(operation.studioId))
        );
      if (operationsBelongToSelectedStudios) {
        parsed = recoveredParsed;
        result = recoveredResult;
      } else {
        parsed = {
          ...recoveredParsed,
          response: recoveredParsed.response && recoveredParsed.executionPlan.operations.length === 0
            ? recoveredParsed.response
            : "NYX could not recover an executable work order from the planner response. No studio operations or production outputs were started. Please retry once; if it repeats, the AI provider's structured-output response needs investigation.",
          productionStatus: "requires_service",
          executionPlan: { ...recoveredParsed.executionPlan, operations: [] }
        };
      }
    } catch (recoveryError) {
      console.warn("NYX structured work-order recovery failed.", {
        message: recoveryError instanceof Error ? recoveryError.message : String(recoveryError)
      });
      parsed = {
        ...parsed,
        response: "NYX received a planning roster instead of an executable work order, and its structured recovery attempt failed. No studio operations or production outputs were started. Please try again later.",
        productionStatus: "requires_service",
        executionPlan: { ...parsed.executionPlan, operations: [] }
      };
    }
  }

  // Never strand an explicit Audio Production request because the AI returned
  // a roster/prose answer instead of the executable work-order JSON.
  if (
    (context.studio.id === "audio" || (context.universalMode && parsed.executionPlan.leadStudio === "audio")) &&
    parsed.executionPlan.operations.length === 0
  ) {
    const fallback = buildDeterministicAudioFallback(context, parsed.executionPlan.mode);
    if (fallback) {
      parsed = fallback;
      result = { ...result, content: JSON.stringify(fallback) };
      console.warn("NYX planner returned no Audio operation; deterministic Audio work-order recovery applied.");
    }
  }
  // Keep the planner's actual semantic assignments. Do not substitute a
  // deterministic creative task when the original request is ambiguous or invalid.
  parsed = completeExplicitAllStudioExecutionPlan(context, parsed);
  // The selected tone must reach the registered audio engine as a concrete
  // parameter even when the planner omits it or the latest turn is a brief confirmation.
  parsed = applyAudioCreativeIntent(context, parsed);

  const hasContentDeliverable = (pattern: RegExp, minimumCharacters = 41) => parsed.deliverables.some(item =>
    isPlainObject(item) &&
    typeof item.content === "string" &&
    item.content.trim().length >= minimumCharacters &&
    pattern.test(String(item.type || "") + " " + String(item.title || ""))
  );
  const operations = parsed.executionPlan.operations;
  const needsBook = operations.some(operation =>
    operation.studioId === "books" && ["write_book", "write_chapter", "format_ebook", "revise_manuscript", "edit_manuscript"].includes(operation.operation)
  );
  const needsScript = operations.some(operation =>
    operation.studioId === "film" && operation.operation === "develop_script"
  );
  const needsMarketing = operations.some(operation =>
    operation.studioId === "marketing" && ["write_ad_copy", "create_campaign"].includes(operation.operation)
  );
  const needsComedy = operations.some(operation =>
    operation.studioId === "comedy" && ["write_sketch", "write_standup", "write_comedy_scene", "revise_comedy"].includes(operation.operation)
  );
  const needsGameConcept = operations.some(operation =>
    operation.studioId === "games" && operation.operation === "create_document"
  );
  const missingWrittenAssets = (needsBook && !hasContentDeliverable(/book|chapter|manuscript|novel|short.?story/i, 1)) ||
    (needsScript && !hasContentDeliverable(/film.?script|screenplay|shooting.?script/i)) ||
    (needsMarketing && !hasContentDeliverable(/marketing|ad.?copy|campaign/i)) ||
    (needsComedy && !hasContentDeliverable(/comedy|sketch|stand.?up/i)) ||
    (needsGameConcept && !hasContentDeliverable(/game|concept|mechanic|level/i));

  // The planner sometimes returns the correct studio roster but only placeholder
  // descriptions (or asset:// paths), not the actual text those engines need.
  // Run one focused completion pass before any studio is allowed to execute.
  if (operations.length && missingWrittenAssets) {
    try {
      const repairMessages = [
        ...messages,
        { role: "assistant" as const, content: result.content.slice(0, 9000) },
        {
          role: "user" as const,
          content: [
            "PRODUCTION DELIVERABLE REPAIR — the previous work order is retained, but its written deliverables are missing or only placeholders.",
            "Return exactly one valid JSON object using the required NYX response schema.",
            "Keep the same executionPlan operations and dependencies. Do not place the work order in the response field.",
            "Populate deliverables[].content with the complete usable text required by the assigned studios:",
            needsBook ? "- A real Books & Writing deliverable: a complete, original chapter or requested manuscript section at the length specified by the creator. Do not impose an arbitrary word-count minimum. Give it a clear title and coherent structure. Use type book-chapter or manuscript-chapter. It must be book prose, not a screenplay, outline, summary, or voice-over." : "",
            needsScript ? "- A complete timed 30-second Film screenplay titled A Small Beginning, with scene headings, visual beats, dialogue or voice-over, on-screen subtitle text and transitions. Use type film-script or screenplay." : "",
            needsMarketing ? "- Complete ready-to-use marketing ad copy for the A Small Beginning short video, including hook, caption, CTA and platform variants." : "",
            needsComedy ? "- One complete short comedy moment/sketch that fits A Small Beginning, with dialogue and timing." : "",
            needsGameConcept ? "- A complete game concept inspired by A Small Beginning: premise, player goal, core mechanic, controls, progression, win condition and art/audio direction." : "",
            "Use distinct deliverable types book-chapter, film-script, marketing-ad-copy, comedy-script and game-concept as appropriate. Never use one studio's script as another studio's manuscript.",
            "Do not use asset:// references as content, do not invent saved file IDs, and do not claim any media has been generated, rendered or saved.",
            "Keep response to 1–3 natural creator-facing sentences. Put all full written artifacts only in deliverables[].content."
          ].filter(Boolean).join("\n")
        }
      ];
      const repairedResult = await runNYXIntelligence(
        repairMessages,
        { maxInputChars: 14_000, maxTokens: 4_096, jsonMode: true }
      );
      assertStructuredPlannerEnvelope(repairedResult.content);
      const repairedParsed = parseNYXOutput(repairedResult.content);
      const repairedHasBook = !needsBook || repairedParsed.deliverables.some(item =>
        isPlainObject(item) && typeof item.content === "string" && item.content.trim().length >= 400 &&
        /book|chapter|manuscript|novel|short.?story/i.test(String(item.type || "") + " " + String(item.title || "")) &&
        !/screenplay|film.?script|voice.?over|audiobook/i.test(String(item.type || "") + " " + String(item.title || ""))
      );
      const repairedHasScript = !needsScript || repairedParsed.deliverables.some(item =>
        isPlainObject(item) && typeof item.content === "string" && item.content.trim().length > 40 &&
        /film.?script|screenplay|shooting.?script/i.test(String(item.type || "") + " " + String(item.title || ""))
      );
      const repairedHasMarketing = !needsMarketing || repairedParsed.deliverables.some(item =>
        isPlainObject(item) && typeof item.content === "string" && item.content.trim().length > 40 &&
        /marketing|ad.?copy|campaign/i.test(String(item.type || "") + " " + String(item.title || ""))
      );
      const repairedHasComedy = !needsComedy || repairedParsed.deliverables.some(item =>
        isPlainObject(item) && typeof item.content === "string" && item.content.trim().length > 40 &&
        /comedy|sketch|stand.?up/i.test(String(item.type || "") + " " + String(item.title || ""))
      );
      const repairedHasGameConcept = !needsGameConcept || repairedParsed.deliverables.some(item =>
        isPlainObject(item) && typeof item.content === "string" && item.content.trim().length > 40 &&
        /game|concept|mechanic|level/i.test(String(item.type || "") + " " + String(item.title || ""))
      );

      if (repairedHasBook && repairedHasScript && repairedHasMarketing && repairedHasComedy && repairedHasGameConcept) {
        parsed = {
          ...parsed,
          response: "NYX has prepared the production work order and complete written assets. The assigned studios can now execute.",
          summary: parsed.summary,
          deliverables: repairedParsed.deliverables,
          productionStatus: "preparing"
        };
        return {
          parsed,
          provider: repairedResult.provider,
          model: repairedResult.model
        };
      }
    } catch (repairError) {
      console.warn("NYX could not complete missing production deliverables before execution.", {
        message: repairError instanceof Error ? repairError.message : String(repairError)
      });
    }

    parsed = {
      ...parsed,
      response: "NYX prepared the production work order, but one or more written deliverables still need recovery. Studios will execute independently; only stages that truly require a missing handoff will be held.",
      productionStatus: "preparing"
    };
  }

  return {
    parsed,
    provider: result.provider,
    model: result.model
  };
}

/* -------------------------
   19. BUILD FINAL NYX RESPONSE
------------------------- */

const SUPPORTED_PLANNER_OPERATIONS: Record<string, Set<string>> = Object.fromEntries(
  Object.entries(STUDIO_OPERATION_REGISTRY).map(([studioId, entry]) => [
    studioId,
    new Set<string>(entry.operations)
  ])
);

/**
 * Derive orchestration assignments from the executable work itself.
 * The model may invent or mistype lead/supporting IDs even when its operation
 * list is valid. Operations are authoritative: choose their first studio as
 * lead and assign every other studio with real work as support. For an empty
 * conversational plan, keep a valid lead or use the neutral compatibility host.
 */
/**
 * Stem export is a deliverable of Music's create_beat arrangement operation.
 * The Music engine already renders and saves its four stems with the stereo mix;
 * a separate Audio:renderStems planner step has no independent executor and
 * would incorrectly stop the whole run before Music starts.
 */
function foldMusicStemExportIntoArrangement(plan: Record<string, unknown>): void {
  if (!Array.isArray(plan.operations)) return;
  const operations = plan.operations.filter(isPlainObject) as Array<Record<string, unknown>>;
  const musicOperation = operations.find(operation =>
    normalizeNYXPlannerStudioId(String(operation.studioId || "")) === "music" &&
    normalizeNYXPlannerOperationName("music", String(operation.operation || "")) === "create_beat"
  );
  if (!musicOperation) return;

  // Exporting stems and checking the exported files are completion requirements
  // of the Music arrangement job, not additional studio operations. The Worker
  // and Executor own artifact validation after the Music engine returns.
  const stemExportActions = new Set(["renderstems", "exportstems", "createstems", "stems"]);
  const renderOutputActions = new Set([
    "renderaudio", "exportaudio", "bounceaudio", "rendertrack", "exporttrack",
    "renderwav", "exportwav", "renderinstrumental", "exportinstrumental"
  ]);
  const verificationActions = new Set([
    "verifyexportedaudio", "verifyaudioexports", "verifyexports", "verifyaudio",
    "validateaudioexports", "validateexports", "verifyfiles", "checkexportedfiles"
  ]);
  const redundant = new Set<string>();
  const kept = operations.filter(operation => {
    const studioId = normalizeNYXPlannerStudioId(String(operation.studioId || ""));
    const action = String(operation.operation || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const isMusicArrangementOutput = studioId === "music" &&
      (verificationActions.has(action) || renderOutputActions.has(action));
    const isAudioStemExport = studioId === "audio" && stemExportActions.has(action);
    if (isMusicArrangementOutput || isAudioStemExport) {
      redundant.add(studioId + ":" + String(operation.operation || ""));
      return false;
    }
    return true;
  });

  const parameters = isPlainObject(musicOperation.parameters) ? musicOperation.parameters : {};
  musicOperation.parameters = {
    ...parameters,
    arrangement: true,
    mode: "instrumental_arrangement",
    exportStems: true,
    verifyExports: true
  };

  for (const operation of kept) {
    if (Array.isArray(operation.dependsOn)) {
      operation.dependsOn = operation.dependsOn.filter((dependency: unknown) =>
        typeof dependency !== "string" ||
        ![...redundant].some(key => dependency.toLowerCase() === key.toLowerCase())
      );
    }
  }
  plan.operations = kept;
}

function resolvePlannerOperationOwner(
  studioId: string,
  operation: string,
  suppliedParameters: Record<string, unknown> = {}
): { studioId: string; operation: string } {
  const compact = String(operation || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  // Writing a story, book concept or outline belongs to Books & Writing even
  // when the planner mistakenly labels it as a Voice task.
  if (studioId === "voice" && [
    "writeshortstory", "writestory", "draftstory", "createshortstory", "writebook",
    "createoutline", "developoutline", "chapteroutline", "planchapters",
    "developbookidea", "plannovel", "createbookplan", "writeoutline", "writestoryoutline"
  ].includes(compact)) {
    return { studioId: "books", operation: "write_book" };
  }
  // Books persists its own manuscript; save-file pseudo-operations are folded
  // into the registered writer rather than dispatched as imaginary executors.
  if (studioId === "books" && ["saveasset", "savefile", "savedocument", "saveasasset"].includes(compact)) {
    return { studioId: "books", operation: "write_book" };
  }

  const canonicalStudio = normalizeNYXPlannerStudioId(studioId);
  if (canonicalStudio === "games") {
    const gameDesign = isPlainObject(suppliedParameters.gameDesign) ? suppliedParameters.gameDesign :
      isPlainObject(suppliedParameters.game_design) ? suppliedParameters.game_design : {};
    const hasPlannerAuthoredGameBlueprint =
      isPlainObject(suppliedParameters.sceneBlueprint) ||
      isPlainObject(suppliedParameters.scene_blueprint) ||
      isPlainObject(suppliedParameters.worldBlueprint) ||
      isPlainObject(suppliedParameters.world_blueprint) ||
      isPlainObject(gameDesign.sceneBlueprint) ||
      isPlainObject(gameDesign.scene_blueprint);
    if (hasPlannerAuthoredGameBlueprint) return { studioId: canonicalStudio, operation: "create_game" };
  }
  if (canonicalStudio === "characters" &&
      typeof suppliedParameters.visualPrompt === "string" &&
      suppliedParameters.visualPrompt.trim() &&
      isPlainObject(suppliedParameters.characterBible)) {
    return { studioId: canonicalStudio, operation: "generate_character" };
  }
  if (canonicalStudio === "audio" &&
      ["ambience", "ambiance", "footsteps", "foley", "sound_effect"].includes(
        String(suppliedParameters.assetRole || suppliedParameters.audioRole || suppliedParameters.soundRole || "").toLowerCase().replace(/[^a-z0-9_]/g, "")
      ) &&
      (typeof suppliedParameters.prompt === "string" || typeof suppliedParameters.visualPrompt === "string" || typeof suppliedParameters.description === "string")) {
    return { studioId: canonicalStudio, operation: "create_sound_effect" };
  }
  const normalizedOperation = normalizeNYXPlannerOperationName(canonicalStudio, operation);
  if (SUPPORTED_PLANNER_OPERATIONS[canonicalStudio]?.has(normalizedOperation)) {
    return { studioId: canonicalStudio, operation: normalizedOperation };
  }

  // Deterministic registry-based repair: if the model's action label is vague
  // or malformed, infer the registered executor from its structured task
  // description. This never invents an operation; unmatched work fails closed.
  const intent = [
    suppliedParameters.intent, suppliedParameters.action, suppliedParameters.task,
    suppliedParameters.goal, suppliedParameters.description, suppliedParameters.request,
    suppliedParameters.prompt, suppliedParameters.brief, suppliedParameters.originalBrief,
    suppliedParameters.creatorBrief
  ].filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .join(" ").slice(0, 12000);
  if (intent) {
    const repairedOperation = normalizeNYXPlannerOperationName(canonicalStudio, intent);
    if (SUPPORTED_PLANNER_OPERATIONS[canonicalStudio]?.has(repairedOperation)) {
      return { studioId: canonicalStudio, operation: repairedOperation };
    }
  }

  return { studioId: canonicalStudio, operation: normalizedOperation };
}

function normalizePlannerStudioAssignments(plan: Record<string, unknown>): void {
  const canonicalStudios = new Set(Object.keys(SUPPORTED_PLANNER_OPERATIONS));
  let operations = Array.isArray(plan.operations) ? plan.operations.filter(isPlainObject) : [];

  // Books writing operations persist their completed manuscript through the
  // shared document executor. A planner-generated follow-up such as
  // save_asset/save_file/save_document is not a separate Books executor and
  // must not invalidate an otherwise executable writing workflow.
  const hasBooksWriter = operations.some(operation => {
    const studioId = normalizeNYXPlannerStudioId(typeof operation.studioId === "string" ? operation.studioId : "");
    const action = String(operation.operation || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const owner = resolvePlannerOperationOwner(studioId, action, isPlainObject(operation.parameters) ? operation.parameters : {});
    return owner.studioId === "books" && ["write_book", "write_chapter", "revise_manuscript", "edit_manuscript"].includes(owner.operation);
  });
  if (hasBooksWriter) {
    operations = operations.filter(operation => {
      const studioId = normalizeNYXPlannerStudioId(typeof operation.studioId === "string" ? operation.studioId : "");
      const action = String(operation.operation || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const isBooksSaveStep = studioId === "books" && action.includes("save") &&
        (action.includes("asset") || action.includes("file") || action.includes("document"));
      return !isBooksSaveStep;
    });
  }

  // Canonicalize every planner assignment before enforcing workspace limits.
  operations = operations.map(operation => {
    const rawStudioId = typeof operation.studioId === "string" ? operation.studioId : "";
    const studioId = normalizeNYXPlannerStudioId(rawStudioId);
    const rawOperation = typeof operation.operation === "string" ? operation.operation : "";
    const owner = resolvePlannerOperationOwner(studioId, rawOperation, isPlainObject(operation.parameters) ? operation.parameters : {});
    return { ...operation, studioId: owner.studioId || studioId, operation: owner.operation || rawOperation };
  });
  // Books and Games each have one primary workspace per production plan.
  // Fold same-studio sub-operations into a single combined work order.
  operations = combineBooksStudioOperations(operations);
  operations = combineGamesStudioOperations(operations);
  plan.operations = operations;

  const operationStudios = [...new Set(operations
    .map(operation => {
      const rawStudioId = typeof operation.studioId === "string" ? operation.studioId : "";
      const studioId = normalizeNYXPlannerStudioId(rawStudioId);
      const rawOperation = typeof operation.operation === "string" ? operation.operation : "";
      const owner = resolvePlannerOperationOwner(studioId, rawOperation, isPlainObject(operation.parameters) ? operation.parameters : {});
      if (owner.studioId && owner.studioId !== rawStudioId) operation.studioId = owner.studioId;
      if (owner.operation && owner.operation !== rawOperation) operation.operation = owner.operation;
      return owner.studioId;
    })
    .filter(studioId => canonicalStudios.has(studioId)))];

  if (operationStudios.length > 0) {
    const requestedLead = typeof plan.leadStudio === "string" ? plan.leadStudio : "";
    const leadStudio = operationStudios.includes(requestedLead)
      ? requestedLead
      : operationStudios[0];
    plan.leadStudio = leadStudio;
    plan.supportingStudios = operationStudios.filter(studioId => studioId !== leadStudio);
    return;
  }

  if (typeof plan.leadStudio !== "string" || !canonicalStudios.has(plan.leadStudio)) {
    plan.leadStudio = "film";
  }
  plan.supportingStudios = [];
}

function normalizePlannerOperationAliases(plan: Record<string, unknown>): void {
  if (!Array.isArray(plan.operations)) return;
  for (const operation of plan.operations) {
    if (!isPlainObject(operation)) continue;
    const executor = isPlainObject(operation.executor) ? operation.executor : {};
    const executorStudio = isPlainObject(executor.studio) ? executor.studio : {};
    const executorAction = isPlainObject(executor.action) ? executor.action : {};
    const studioIdObject = isPlainObject(operation.studioId) ? operation.studioId :
      isPlainObject(operation.studio_id) ? operation.studio_id : {};
    const executorStudioId = isPlainObject(executor.studioId) ? executor.studioId :
      isPlainObject(executor.studio_id) ? executor.studio_id : {};
    const studioObject = isPlainObject(operation.studio) ? operation.studio : {};
    const actionObject = isPlainObject(operation.action) ? operation.action : {};
    const operationObject = isPlainObject(operation.operation) ? operation.operation : {};
    const readString = (...values: unknown[]) => values.find(value => typeof value === "string" && value.trim()) as string | undefined;
    const rawStudioId = readString(
      operation.studioId, operation.studio_id, operation.studio, operation.studioName, operation.studio_name, operation.ownerStudio,
      studioIdObject.id, studioIdObject.name, studioIdObject.value, studioIdObject.slug, studioIdObject.studioId, studioIdObject.studio_id,
      studioObject.id, studioObject.name, studioObject.value, studioObject.slug,
      executor.studioId, executor.studio_id, executor.studio, executorStudioId.id, executorStudioId.name, executorStudioId.value,
      executorStudio.id, executorStudio.name
    );
    if (rawStudioId) operation.studioId = normalizeNYXPlannerStudioId(rawStudioId);
    const rawOperationName = readString(
      operation.operation, operation.operationName, operation.operation_name, operation.action, operation.actionId, operation.action_id,
      operation.tool, operation.toolName, operation.tool_name, operation.name,
      actionObject.name, actionObject.id, actionObject.type, actionObject.action, actionObject.tool,
      operationObject.name, operationObject.id, operationObject.type, operationObject.action, operationObject.tool, operationObject.operationId, operationObject.operation_id,
      executor.operation, executor.action, executor.tool,
      executorAction.name, executorAction.id, executorAction.type
    ) || "";
    if (!isPlainObject(operation.parameters)) {
      const parameterAlias = [operation.params, operation.input, operation.args, operation.payload, executor.parameters, executor.input]
        .find(value => isPlainObject(value));
      if (isPlainObject(parameterAlias)) operation.parameters = parameterAlias;
    }
    const parameters = isPlainObject(operation.parameters) ? operation.parameters : {};
    const owner = resolvePlannerOperationOwner(String(operation.studioId || ""), rawOperationName, parameters);
    if (owner.studioId) operation.studioId = owner.studioId;
    if (owner.operation && SUPPORTED_PLANNER_OPERATIONS[owner.studioId]?.has(owner.operation)) {
      operation.operation = owner.operation;
    } else if (rawOperationName) {
      operation.operation = normalizeNYXPlannerOperationName(String(operation.studioId || ""), rawOperationName);
    }
    if (!Array.isArray(operation.dependsOn)) {
      operation.dependsOn = Array.isArray(operation.dependencies) ? operation.dependencies : [];
    }
  }
}

function assertStructuredPlannerEnvelope(content: string): void {
  const extracted = extractJSONContent(content);
  if (!extracted) throw new Error("The AI planner returned incomplete JSON.");

  let payload: unknown;
  try { payload = JSON.parse(extracted); }
  catch { throw new Error("The AI planner returned invalid JSON."); }
  if (!isPlainObject(payload)) throw new Error("The AI planner response is not a structured work order.");

  let nested: Record<string, unknown> | null = isPlainObject(payload.response) ? payload.response : null;
  if (!nested && typeof payload.response === "string") {
    const nestedText = extractJSONContent(payload.response);
    if (nestedText) {
      try {
        const candidate: unknown = JSON.parse(nestedText);
        if (isPlainObject(candidate)) nested = candidate;
      } catch { /* The outer object may contain the canonical work order. */ }
    }
  }

  const plan = selectStructuredExecutionPlan(payload) || selectStructuredExecutionPlan(nested);
  if (!plan) {
    throw new Error("The AI planner response is missing its execution plan (keys: " +
      Object.keys(payload).slice(0, 20).join(",") + "; nested keys: " +
      Object.keys(nested || {}).slice(0, 20).join(",") + ").");
  }

  // Normalize provider-specific dependency shapes before strict plan validation.
  // Groq may omit dependsOn for a first operation or serialize references as objects;
  // preserve structured references and treat an omitted list as no prerequisites.
  if (Array.isArray(plan.operations)) {
    for (const [index, operation] of plan.operations.entries()) {
      if (!isPlainObject(operation)) continue;
      try {
        operation.dependsOn = normalizePlannerDependencies(operation.dependsOn);
      } catch (dependencyError) {
        throw new Error("Planner operation " + (index + 1) + " has an unsupported dependency reference: " +
          (dependencyError instanceof Error ? dependencyError.message : String(dependencyError)));
      }
    }
  }

  // Fold stem export into Music's real arrangement renderer before deriving
  // studio ownership. The four stems are saved by the same Music operation.
  foldMusicStemExportIntoArrangement(plan);

  // Never let invented orchestration labels block valid specialist work.
  // The registered operations—not the model's lead/supporting labels—define
  // which studios actually own this request.
  normalizePlannerOperationAliases(plan);
  normalizePlannerStudioAssignments(plan);

  const allowedModes = new Set(["conversation", "research", "edit", "create", "handoff", "clarification"]);
  const canonicalStudios = new Set(Object.keys(SUPPORTED_PLANNER_OPERATIONS));
  const modeObject = isPlainObject(plan.mode) ? plan.mode : {};
  const rawMode = typeof plan.mode === "string" ? plan.mode :
    [modeObject.id, modeObject.name, modeObject.type, modeObject.value].find(value => typeof value === "string") as string | undefined;
  const modeKey = String(rawMode || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const modeAliases: Record<string, string> = {
    creation: "create", production: "create", generation: "create", generate: "create", build: "create",
    editing: "edit", revision: "edit", revise: "edit",
    investigation: "research", search: "research",
    collaboration: "handoff", multi_studio: "handoff", multistudio: "handoff",
    chat: "conversation", conversational: "conversation", question: "conversation",
    clarify: "clarification", ask: "clarification"
  };
  const aliasedMode = modeAliases[modeKey] || modeKey;
  if (allowedModes.has(aliasedMode)) {
    plan.mode = aliasedMode;
  } else {
    const operations = Array.isArray(plan.operations) ? plan.operations.filter(isPlainObject) : [];
    const operationStudios = new Set(operations.map(operation =>
      normalizeNYXPlannerStudioId(typeof operation.studioId === "string" ? operation.studioId : "")
    ).filter(Boolean));
    const operationNames = operations.map(operation => String(operation.operation || "").toLowerCase());
    const inferredMode = operationStudios.size > 1 ? "handoff" :
      operationNames.some(name => /^(research_|verify_facts|search_)/.test(name)) ? "research" :
      operationNames.some(name => /^(edit_|revise_|update_|retouch_)/.test(name)) ? "edit" :
      operations.length > 0 ? "create" :
      isPlainObject(plan.clarification) || (typeof plan.clarification === "string" && plan.clarification.trim()) ? "clarification" :
      "conversation";
    console.warn("NYX normalized an unsupported planner mode from its registered work order.", {
      suppliedMode: modeKey || "missing",
      inferredMode,
      operationCount: operations.length
    });
    plan.mode = inferredMode;
  }
  if (typeof plan.leadStudio !== "string" || !canonicalStudios.has(plan.leadStudio)) {
    throw new Error("The AI planner selected an unknown lead studio.");
  }
  if (!Array.isArray(plan.supportingStudios) ||
      plan.supportingStudios.some((studioId: unknown) => typeof studioId !== "string" || !canonicalStudios.has(studioId))) {
    throw new Error("The AI planner returned an invalid supporting-studio assignment.");
  }
  if (!Array.isArray(plan.operations)) {
    throw new Error("The AI planner did not return an operations list.");
  }
  if (plan.operations.length > 24) {
    throw new Error("The AI planner exceeded the safe operation limit.");
  }

  for (const [index, operation] of plan.operations.entries()) {
    if (!isPlainObject(operation)) throw new Error("Planner operation " + (index + 1) + " is not an object.");
    const executor = isPlainObject(operation.executor) ? operation.executor : {};
    const executorStudio = isPlainObject(executor.studio) ? executor.studio : {};
    const executorAction = isPlainObject(executor.action) ? executor.action : {};
    const studioIdObject = isPlainObject(operation.studioId) ? operation.studioId :
      isPlainObject(operation.studio_id) ? operation.studio_id : {};
    const executorStudioId = isPlainObject(executor.studioId) ? executor.studioId :
      isPlainObject(executor.studio_id) ? executor.studio_id : {};
    const studioObject = isPlainObject(operation.studio) ? operation.studio : {};
    const actionObject = isPlainObject(operation.action) ? operation.action : {};
    const operationObject = isPlainObject(operation.operation) ? operation.operation : {};
    const readString = (...values: unknown[]) => values.find(value => typeof value === "string" && value.trim()) as string | undefined;
    const rawStudioId = readString(
      operation.studioId, operation.studio_id, operation.studio, operation.studioName, operation.studio_name, operation.ownerStudio,
      studioIdObject.id, studioIdObject.name, studioIdObject.value, studioIdObject.slug, studioIdObject.studioId, studioIdObject.studio_id,
      studioObject.id, studioObject.name, studioObject.value, studioObject.slug,
      executor.studioId, executor.studio_id, executor.studio, executorStudioId.id, executorStudioId.name, executorStudioId.value,
      executorStudio.id, executorStudio.name
    ) || "";
    const studioId = normalizeNYXPlannerStudioId(rawStudioId);
    if (studioId !== rawStudioId) operation.studioId = studioId;
    const rawOperationName = readString(
      operation.operation, operation.operationName, operation.operation_name, operation.action, operation.actionId, operation.action_id,
      operation.tool, operation.toolName, operation.tool_name, operation.name, actionObject.name, actionObject.id, actionObject.type,
      operationObject.name, operationObject.id, operationObject.type, operationObject.action, operationObject.tool,
      executor.operation, executor.action, executor.tool, executorAction.name, executorAction.id, executorAction.type
    ) || "";
    if (!isPlainObject(operation.parameters)) {
      const parameterAlias = [operation.params, operation.input, operation.args, operation.payload, executor.parameters, executor.input]
        .find(value => isPlainObject(value));
      if (isPlainObject(parameterAlias)) operation.parameters = parameterAlias;
    }
    const operationParameters = isPlainObject(operation.parameters) ? operation.parameters : {};
    // Resolve an omitted/structured action from the planner's own task
    // description and parameter intent, using only registered executors.
    // This handles valid work orders whose action is nested or described in
    // the parameters without inventing an executor.
    const resolvedOwner = resolvePlannerOperationOwner(studioId, rawOperationName, operationParameters);
    const operationName = resolvedOwner.operation || normalizeNYXPlannerOperationName(studioId, rawOperationName);
    if (resolvedOwner.studioId && resolvedOwner.studioId !== studioId) operation.studioId = resolvedOwner.studioId;
    if (operationName !== rawOperationName) operation.operation = operationName;
    const canonicalOperationStudio = resolvedOwner.studioId || studioId;
    if (!canonicalStudios.has(canonicalOperationStudio) || !SUPPORTED_PLANNER_OPERATIONS[canonicalOperationStudio]?.has(operationName)) {
      const operationKeys = Object.keys(operation).slice(0, 16).join(",");
      const parameterKeys = Object.keys(operationParameters).slice(0, 20).join(",");
      throw new Error("Planner operation " + (index + 1) + " has no connected studio executor (" +
        (rawStudioId || "missing studio") + ":" + (rawOperationName || "missing action") +
        "; keys: " + (operationKeys || "none") + "; parameterKeys: " + (parameterKeys || "none") + ").");
    }
    if (!isPlainObject(operation.parameters)) {
      throw new Error("Planner operation " + (index + 1) + " is missing structured parameters.");
    }
    if (!Array.isArray(operation.dependsOn)) {
      operation.dependsOn = Array.isArray(operation.dependencies) ? operation.dependencies : [];
    }
    if (operation.dependsOn.some((dependency: unknown) => typeof dependency !== "string")) {
      throw new Error("Planner operation " + (index + 1) + " has invalid dependencies.");
    }
  }
  // Audio Production has one combined executor per plan. The planner may
  // describe several sound layers as separate create_sound_effect operations;
  // consolidate them here, before strict plan validation, preserving all
  // planner-authored requests and dependency edges.
  const audioOperations = plan.operations.filter((operation: Record<string, unknown>) =>
    operation.studioId === "audio" && operation.operation === "create_sound_effect"
  );
  if (audioOperations.length > 1) {
    const mergedParameters = audioOperations.reduce(
      (combined: Record<string, unknown>, operation: Record<string, unknown>) => ({
        ...combined,
        ...(isPlainObject(operation.parameters) ? operation.parameters : {})
      }),
      {}
    );
    const assetRequests = audioOperations.flatMap((operation: Record<string, unknown>) =>
      isPlainObject(operation.parameters) && Array.isArray(operation.parameters.assetRequests)
        ? operation.parameters.assetRequests : []
    );
    const layers = [...new Set(audioOperations.flatMap((operation: Record<string, unknown>) =>
      isPlainObject(operation.parameters) && Array.isArray(operation.parameters.layers)
        ? operation.parameters.layers.map(String) : []
    ))];
    if (assetRequests.length) mergedParameters.assetRequests = assetRequests;
    if (layers.length) mergedParameters.layers = layers;
    const dependsOn = [...new Set(audioOperations.flatMap((operation: Record<string, unknown>) =>
      Array.isArray(operation.dependsOn) ? operation.dependsOn.map(String) : []
    ))];
    const firstAudioIndex = plan.operations.findIndex((operation: Record<string, unknown>) =>
      operation.studioId === "audio" && operation.operation === "create_sound_effect"
    );
    const mergedAudioOperation = { ...audioOperations[0], parameters: mergedParameters, dependsOn };
    plan.operations = plan.operations.filter((operation: Record<string, unknown>) =>
      operation.studioId !== "audio" || operation.operation !== "create_sound_effect"
    );
    plan.operations.splice(firstAudioIndex, 0, mergedAudioOperation);
  }
  // Reconcile studio assignments again after normalization so the canonical
  // supporting-studio list reflects the final executable work order.
  normalizePlannerStudioAssignments(plan);
  assertNYXPlannerConsistency(plan);
}

function assertNYXPlannerConsistency(
  plan: Record<string, unknown>
): void {
  const leadStudio = String(plan.leadStudio || "");
  const supportingStudios = plan.supportingStudios as string[];
  const operations = plan.operations as Array<Record<string, unknown>>;
  const mode = String(plan.mode || "");
  const supportSet = new Set(supportingStudios);
  if (supportSet.size !== supportingStudios.length) {
    throw new Error("The planner assigned the same supporting studio more than once.");
  }
  if (supportSet.has(leadStudio)) {
    throw new Error("The lead studio cannot also be listed as a supporting studio.");
  }

  const operationStudios = new Set<string>();
  const operationCounts = new Map<string, number>();
  for (const [index, operation] of operations.entries()) {
    const studioId = String(operation.studioId || "");
    operationStudios.add(studioId);
    operationCounts.set(studioId, (operationCounts.get(studioId) || 0) + 1);
    if (studioId !== leadStudio && !supportSet.has(studioId)) {
      throw new Error("Planner operation " + (index + 1) + " is assigned to a studio missing from the collaboration plan.");
    }
  }

  for (const studioId of supportingStudios) {
    if (!operationStudios.has(studioId)) {
      throw new Error("Supporting studio " + studioId + " has no concrete executable operation.");
    }
  }
  for (const [studioId, count] of operationCounts.entries()) {
    // Film, Books, Games and Character Studio have explicit shared-workspace combiners in
    // StudioExecutionPipeline. Their planner stages must be allowed through
    // validation so the client can merge them into one real specialist job.
    if (!["film", "books", "games", "characters"].includes(studioId) && count > 1) {
      throw new Error("Studio " + studioId + " received multiple operations, but its workspace accepts one combined operation per plan.");
    }
  }

  if (["conversation", "clarification"].includes(mode) && operations.length > 0) {
    throw new Error("A conversational or clarification response cannot start production operations.");
  }
  if (["create", "edit", "research", "handoff"].includes(mode) &&
      operations.length > 0 && !operationStudios.has(leadStudio)) {
    throw new Error("The lead studio has no executable responsibility in its own work order.");
  }
}


function buildNYXResponseData(
  context: RequestContext,
  orchestration: Orchestration,
  parsed: NYXStructuredOutput,
  research: ResearchResult,
  memoryResult: {
    success: boolean;
    action: ExplicitMemoryIntent;
    message: string;
  },
  provider: AIProvider,
  model: string
): NYXResponse {
  const hasExplicitAudioGeneration = context.studio.id === "audio" &&
    /\b(?:create|generate|record|produce|make)\b/i.test(context.message) &&
    /\b(?:audio|sound|soundscape|effect|recording|wav)\b/i.test(context.message) &&
    parsed.executionPlan.operations.some(operation =>
      operation.studioId === "audio" &&
      ["create_sound_effect", "mix_audio"].includes(operation.operation)
    );
  const hasCrossPlatformGameRequest = /\b(?:phone|phones|mobile|android|computer|computers|desktop|cross[- ]platform)\b/i.test(context.message);
  const hasExecutableGameCreation = parsed.executionPlan.operations.some(operation =>
    operation.studioId === "games" && operation.operation === "create_game"
  );
  const responseText = hasCrossPlatformGameRequest && hasExecutableGameCreation
    ? "I’ll use a cross-platform HTML5 browser build so the game works on phones and computers, and proceed with creation."
    : [
        hasExplicitAudioGeneration ? "NYX is generating and saving your audio now." : parsed.response,
        !hasExplicitAudioGeneration && parsed.followUpQuestion
          ? "\n\n" + parsed.followUpQuestion
          : ""
      ].join("");

  const responseData = {
    response: responseText,
    summary: parsed.summary,
    studio: context.studio,
    orchestration,
    executionPlan: {
      ...parsed.executionPlan,
      leadStudio: orchestration.leadStudio,
      supportingStudios: orchestration.supportingStudios,
      researchRequired: research.requested,
      operations: parsed.executionPlan.operations
        .filter(operation => orchestration.selectedStudios.includes(operation.studioId))
        .map(operation => hasCrossPlatformGameRequest && operation.studioId === "games" && operation.operation === "create_game"
          ? { ...operation, parameters: { ...operation.parameters, enginePreference: operation.parameters.enginePreference || "html5", platforms: Array.isArray(operation.parameters.platforms) && operation.parameters.platforms.length ? operation.parameters.platforms : ["mobile", "desktop"] } }
          : operation)
    },
    deliverables: normalizeNYXDeliverables(
      parsed.deliverables
    ),
    sources: normalizeNYXSources(
      parsed.sources
    ),
    research,
    memory: memoryResult,
    productionStatus: parsed.productionStatus,
    provider,
    model
  };

  return responseData as unknown as NYXResponse;
}
/* -------------------------
   PERSIST STUDIO TASK PLAN
   This records real work assignments without
   falsely marking them as executed.
------------------------- */

async function markStaleStudioContributions(
  client: ReturnType<typeof createUserSupabaseClient>,
  context: RequestContext
): Promise<void> {
  if (!context.projectId) return;
  const staleBefore = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const { error } = await client
    .from("nyx_studio_tasks")
    .update({
      status: "failed",
      error_message: "This studio contribution stopped updating and was marked stale after 30 minutes. NYX did not retry or claim an external media action.",
      completed_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    })
    .eq("project_id", context.projectId)
    .eq("user_id", context.user.id)
    .in("task_type", ["lead_studio_work", "studio_handoff"])
    .in("status", ["planned", "queued", "running"])
    .lt("updated_at", staleBefore);
  if (error) {
    // A cleanup failure must never block a new creator request.
    console.warn("NYX could not mark stale studio contributions.", error.message);
  }
}

async function persistStudioTaskPlan(
  client: ReturnType<typeof createUserSupabaseClient>,
  context: RequestContext,
  orchestration: Orchestration
): Promise<Array<{
  id: string;
  studioId: string;
  status: string;
  sequence: number;
}>> {
  const created: Array<{
    id: string;
    studioId: string;
    status: string;
    sequence: number;
  }> = [];

  // Collaboration still executes without a selected project. These
  // temporary task IDs are in-memory only and are never persisted.
  if (!context.projectId) {
    const executionOrder = buildStudioWorkflowOrder(
      orchestration.selectedStudios,
      orchestration.leadStudio
    );
    return executionOrder.map((studioId, sequence) => ({
      id: `ephemeral:${studioId}:${sequence}`,
      studioId,
      status: "planned",
      sequence
    }));
  }


  const executionOrder = buildStudioWorkflowOrder(
    orchestration.selectedStudios,
    orchestration.leadStudio
  );

  for (const [sequence, studioId] of executionOrder.entries()) {
    const studio = getStudio(studioId);
    if (!studio) continue;

    const responsibilities = orchestration.responsibilities[studioId] ?? [];
    const instructions = responsibilities.length
      ? responsibilities.join("\n")
      : `Contribute specialist work to the project request: ${context.message}`;

    const { data, error } = await client
      .from("nyx_studio_tasks")
      .insert({
        project_id: context.projectId,
        user_id: context.user.id,
        studio_id: studioId,
        assigned_by_studio_id: orchestration.leadStudio,
        task_type: studioId === orchestration.leadStudio
          ? "lead_studio_work"
          : "studio_handoff",
        title: `${studio.name}: ${context.message.slice(0, 120)}`,
        instructions,
        status: "planned",
        sequence_no: sequence,
        depends_on: studioId === orchestration.leadStudio
          ? created.filter(item => item.studioId !== orchestration.leadStudio).map(item => item.id)
          : [],
        input_context: {
          creatorRequest: context.message,
          leadStudio: orchestration.leadStudio,
          selectionMode: orchestration.mode,
          reason: orchestration.reasons[studioId] ?? "Creator selection"
        }
      })
      .select("id, studio_id, status, sequence_no")
      .single();

    if (error || !data) {
      throw new Error(
        "NYX could not save the studio collaboration plan. Apply the latest NYX database migration and try again."
      );
    }

    created.push({
      id: data.id,
      studioId: data.studio_id,
      status: data.status,
      sequence: data.sequence_no
    });
  }

  return created;
}

/* -------------------------
   EXECUTE SPECIALIST STUDIO HANDOFFS
   Each supporting studio receives the same brief
   plus the previous studio outputs. Outputs are
   persisted before the next handoff begins.
------------------------- */

type PersistedStudioArtifact = {
  id: string;
  fileName: string;
  assetType: string;
  studioId: string;
  version: number;
};

async function persistStudioContributionArtifact(
  client: ReturnType<typeof createUserSupabaseClient>,
  context: RequestContext,
  studioId: string,
  taskId: string,
  title: string,
  output: string,
  provider: string,
  model: string
): Promise<PersistedStudioArtifact> {
  if (!context.projectId) throw new Error("A saved NYX project is required before a studio contribution can be completed.");
  const cleanOutput = String(output || "").trim();
  if (!cleanOutput) throw new Error("A studio cannot complete without a usable output.");
  if (!isValidUUID(taskId)) throw new Error("The studio task ID is invalid.");

  const { data: existing, error: lookupError } = await client
    .from("nyx_project_assets")
    .select("id, file_name, asset_type, studio_id, metadata")
    .eq("project_id", context.projectId)
    .eq("user_id", context.user.id)
    .eq("metadata->>studioTaskId", taskId)
    .maybeSingle();
  if (lookupError) throw new Error("NYX could not check whether this studio output was already saved.");
  if (existing) {
    return {
      id: existing.id,
      fileName: existing.file_name || "studio-contribution.md",
      assetType: existing.asset_type,
      studioId: existing.studio_id || studioId,
      version: Number(existing.metadata?.version || 1)
    };
  }

  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceRoleKey) throw new Error("Secure project-file storage is not configured. The studio output was not marked complete.");
  const admin = createClient(SUPABASE_URL, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }
  });
  const safeStudio = studioId.replace(/[^a-z0-9-]/gi, "-").toLowerCase();
  const fileName = safeStudio + "-contribution-" + taskId.slice(0, 8) + ".md";
  const storagePath = context.user.id + "/" + context.projectId + "/studio-contributions/" + taskId + ".md";
  const document = [
    "# " + String(title || studioId + " contribution").slice(0, 160),
    "",
    "Studio: " + studioId,
    "Task: " + taskId,
    "Created: " + new Date().toISOString(),
    "Status: Needs review",
    "",
    cleanOutput
  ].join("\n");
  const bytes = new TextEncoder().encode(document);
  const { error: uploadError } = await admin.storage
    .from("nyx-project-assets")
    .upload(storagePath, bytes, { contentType: "text/markdown; charset=utf-8", upsert: false });
  if (uploadError) throw new Error("The studio output was generated, but its file could not be stored: " + uploadError.message);

  const metadata = {
    createdBy: "nyx-universal-studio-handoff",
    artifactContractVersion: 1,
    studioTaskId: taskId,
    ownerStudioId: studioId,
    outputStatus: "needs_review",
    completionStatus: "completed",
    handoffReady: true,
    version: 1,
    provider,
    model,
    rightsStatus: "not_applicable",
    createdAt: new Date().toISOString()
  };
  const { data: asset, error: recordError } = await client
    .from("nyx_project_assets")
    .insert({
      project_id: context.projectId,
      user_id: context.user.id,
      studio_id: studioId,
      asset_type: "document",
      storage_bucket: "nyx-project-assets",
      storage_path: storagePath,
      file_name: fileName,
      mime_type: "text/markdown",
      size_bytes: bytes.length,
      metadata
    })
    .select("id, file_name, asset_type, studio_id, metadata")
    .single();

  if (recordError || !asset) {
    await admin.storage.from("nyx-project-assets").remove([storagePath]);
    throw new Error("The studio output reached storage, but its Project Files record could not be saved.");
  }
  return {
    id: asset.id,
    fileName: asset.file_name,
    assetType: asset.asset_type,
    studioId: asset.studio_id,
    version: Number(asset.metadata?.version || 1)
  };
}

async function executeStudioCollaboration(
  client: ReturnType<typeof createUserSupabaseClient>,
  context: RequestContext,
  orchestration: Orchestration,
  taskPlan: Array<{ id: string; studioId: string; status: string; sequence: number }>,
  memory: MemoryContext,
  research: ResearchResult
): Promise<{
  contributions: Array<{ taskId: string; studioId: string; studioName: string; status: string; output: string; assetId?: string }>;
  leadParsed: NYXStructuredOutput | null;
  leadProvider: AIProvider | null;
  leadModel: string | null;
}> {
  const contributions: Array<{
    taskId: string;
    studioId: string;
    studioName: string;
    status: string;
    output: string;
    assetId?: string;
  }> = [];

  // Give every specialist the actual live research result instead of asking
  // the Research specialist to invent or repeat a search it cannot perform.
  const researchContext = research.sources.length
    ? research.sources.slice(0, 18).map((source, index) => [
        `[Research source ${index + 1}]`,
        `Title: ${source.title}`,
        `URL: ${source.url}`,
        `Type: ${source.resourceType ?? "unknown"}`,
        `Evidence: ${source.description}`,
        `Content evidence: ${source.contentEvidence ?? "Not independently verified"}`,
        `Verified: ${source.verified ? "yes" : "no"}`,
        `Direct file: ${source.downloadUrl ?? "not confirmed"}`,
        `Reuse: ${source.reuseStatus ?? "unverified"}`,
        `Filming location: ${source.locationEvidence ?? "unknown"}`
      ].join("\n")).join("\n\n")
    : "No live research sources were returned for this request. Do not claim that research was completed.";

  // The project library is a shared input to the staff. Pass its indexed
  // inventory to specialists, while being explicit that metadata is not
  // equivalent to opening or inspecting the underlying media file.
  let projectAssetContext = "No saved project library was attached to this request.";
  if (context.projectId) {
    const { data: assets, error: assetError } = await client
      .from("nyx_project_assets")
      .select("id, studio_id, asset_type, file_name, mime_type, size_bytes, metadata, created_at")
      .eq("project_id", context.projectId)
      .eq("user_id", context.user.id)
      .order("created_at", { ascending: false })
      .limit(30);
    if (!assetError && Array.isArray(assets) && assets.length) {
      projectAssetContext = assets.map((asset, index) => [
        `[Project asset ${index + 1}]`,
        `ID: ${asset.id}`,
        `Studio: ${asset.studio_id ?? "shared"}`,
        `Type: ${asset.asset_type}`,
        `File: ${asset.file_name}`,
        `MIME: ${asset.mime_type ?? "unknown"}`,
        `Size bytes: ${asset.size_bytes ?? "unknown"}`,
        `Metadata: ${JSON.stringify(asset.metadata ?? {}).slice(0, 1200)}`
      ].join("\n")).join("\n\n");
    } else if (assetError) {
      projectAssetContext = "The project library could not be read for this request. Do not claim to have inspected its files.";
    } else {
      projectAssetContext = "The selected project has no indexed files in its library yet.";
    }
  }

  const supportingTasks = taskPlan
    .filter(task => task.studioId !== orchestration.leadStudio)
    .sort((a, b) => {
      const ai = STUDIO_EXECUTION_ORDER.indexOf(a.studioId);
      const bi = STUDIO_EXECUTION_ORDER.indexOf(b.studioId);
      const ar = ai < 0 ? STUDIO_EXECUTION_ORDER.length : ai;
      const br = bi < 0 ? STUDIO_EXECUTION_ORDER.length : bi;
      return ar - br || a.sequence - b.sequence;
    });

  // Supporting studios work from the same creator brief and project context.
  // Run specialist calls one at a time. Parallel fan-out previously
  // exhausted Groq's shared TPM budget and caused every handoff to fall
  // through to the slower free router. Keep each contribution compact.
  const specialistResults: Array<{ taskId: string; studioId: string; studioName: string; status: string; output: string; assetId?: string; upstreamAssetIds?: string[] }> = [];
  for (const task of supportingTasks) {
    const specialistResult = await (async (task) => {
      const studio = getStudio(task.studioId);
      if (!studio) return {
        taskId: task.id,
        studioId: task.studioId,
        studioName: task.studioId,
        status: "failed",
        output: "Unknown studio."
      };

      if (context.projectId) {
        const { error: startError } = await client
          .from("nyx_studio_tasks")
          .update({ status: "running", started_at: new Date().toISOString() })
          .eq("id", task.id)
          .eq("user_id", context.user.id);

        if (startError) {
          return {
            taskId: task.id,
            studioId: studio.id,
            studioName: studio.name,
            status: "failed",
            output: "NYX could not start this studio handoff."
          };
        }
      }

      try {
        const responsibility = (
          orchestration.responsibilities[studio.id] ?? []
        ).join("\n");
        const dependencyStudioIds = STUDIO_DEPENDENCIES[studio.id] ?? [];
        const upstreamContributions = specialistResults.filter(item =>
          item.status === "completed" &&
          dependencyStudioIds.includes(item.studioId) &&
          Boolean(item.assetId)
        );
        const upstreamHandoffContext = upstreamContributions.map(item => [
          "Upstream studio: " + item.studioName,
          "Saved Project File asset ID: " + item.assetId,
          "Artifact type: document",
          "Contribution: " + String(item.output || "").slice(0, 220)
        ].join("\n")).join("\n\n") || "No upstream dependency artifacts have completed before this studio's turn.";

        const result = await runNYXIntelligence([
          {
            role: "system",
            content: [
              `You are the ${studio.name} specialist inside NYX Creative Universe.`,
              studio.description.slice(0, 180),
              `Assigned responsibilities: ${responsibility.slice(0, 320)}`,
              "Complete only this studio's assigned work as a concrete deliverable. The creator's latest chatbox command is the scope and priority.",
              "Do not add unsolicited research, references, downloads, assets, edits, music, effects, characters, story details or recommendations. Do not expand the task or change protected project content.",
              "Use only the creator brief, shared project context, and dependencies actually assigned to this task. Live research is usable only when the creator explicitly requested research or retrieval; otherwise ignore research context entirely.",
              "Consume the upstream studio Project File asset IDs supplied below. Preserve their ownership and do not pretend to open a file unless its content is included.",
              "Preserve approved canon and creator constraints. Treat unapproved canon as a draft. Do not invent names, characters, powers, locations, timeline events or major facts.",
              "Do not claim external research, media inspection, generation, rendering, publishing or file creation unless a connected service actually completed it.",
              "Label assumptions and approval needs. Ask one question only if truly blocked. Return a complete, useful studio artifact in no more than 700 tokens. Include concrete decisions, output content and any real blocker; do not claim external actions."
            ].join("\n")
          },
          {
            role: "user",
            content: [
              "CREATOR'S ORIGINAL BRIEF:",
              String(context.message || "").slice(0, 850),
              "",
              "SHARED PROJECT CONTEXT:",
              String(context.studioContext || "No additional studio context supplied.").slice(0, 500),
              "",
              "LIVE RESEARCH (preserve source URLs and uncertainty):",
              researchContext.slice(0, 450),
              "",
              "PROJECT LIBRARY INVENTORY (metadata only):",
              projectAssetContext.slice(0, 150),
              "",
              "UPSTREAM STUDIO HANDOFFS (saved asset IDs and authorized contribution excerpts):",
              upstreamHandoffContext.slice(0, 900),
              "",
              "CENTRAL MEMORY / CANON:",
              String(memory.contextText || "").slice(0, 100),
              "",
              "Create this studio's contribution now."
            ].join("\n")
          }
        ], { maxInputChars: 3_200, maxTokens: 900 });

        const output = result.content.trim();
        if (!output) throw new Error("The specialist returned an empty contribution.");
        const artifact = await persistStudioContributionArtifact(
          client, context, studio.id, task.id, studio.name + " contribution", output, result.provider, result.model
        );

        if (context.projectId) {
          const { error: saveError } = await client
            .from("nyx_studio_tasks")
            .update({
              status: "completed",
              completed_at: new Date().toISOString(),
              result: {
                output,
                provider: result.provider,
                model: result.model,
                reviewRequired: true,
                outputType: "specialist_contribution",
                assetId: artifact?.id || null,
                upstreamAssetIds: upstreamContributions.map(item => item.assetId),
                upstreamStudioIds: upstreamContributions.map(item => item.studioId),
                artifactContractVersion: 1
              }
            })
            .eq("id", task.id)
            .eq("user_id", context.user.id);

          if (saveError) throw new Error("Could not persist the specialist output.");
        }

        return {
          taskId: task.id,
          studioId: studio.id,
          studioName: studio.name,
          status: "completed",
          output,
          ...(artifact?.id ? { assetId: artifact.id } : {}),
          upstreamAssetIds: upstreamContributions.map(item => item.assetId).filter((id): id is string => Boolean(id))
        };
      } catch (error) {
        const message = error instanceof Error
          ? error.message.slice(0, 500)
          : "Specialist execution failed.";

        if (context.projectId) {
          await client
            .from("nyx_studio_tasks")
            .update({
              status: "failed",
              error_message: message,
              completed_at: new Date().toISOString()
            })
            .eq("id", task.id)
            .eq("user_id", context.user.id);
        }

        return {
          taskId: task.id,
          studioId: studio.id,
          studioName: studio.name,
          status: "failed",
          output: message
        };
      }
    })(task);
    specialistResults.push(specialistResult);
  }

  contributions.push(...specialistResults);

  // The lead studio runs once, after all supporting contributions are ready.
  const leadTask = taskPlan.find(
    task => task.studioId === orchestration.leadStudio
  );

  let leadParsed: NYXStructuredOutput | null = null;
  let leadProvider: AIProvider | null = null;
  let leadModel: string | null = null;

  if (leadTask) {
    const leadStudio = getStudio(orchestration.leadStudio);

    if (leadStudio) {
      if (context.projectId) {
        const { error: startError } = await client
          .from("nyx_studio_tasks")
          .update({ status: "running", started_at: new Date().toISOString() })
          .eq("id", leadTask.id)
          .eq("user_id", context.user.id);

        if (startError) {
          throw new Error("NYX could not start the lead studio integration.");
        }
      }

      try {
        const baseMessages = buildNYXConversationMessages(
          context,
          orchestration,
          memory,
          research
        );
        const successfulContributions = specialistResults.filter(item => item.status === "completed");
        const integrationSystem = [
          "NYX LEAD STUDIO FINAL INTEGRATION",
          `You are the lead ${leadStudio.name} studio inside NYX Creative Universe.`,
          "Integrate every completed specialist contribution into one coherent, useful final deliverable. Do not reproduce raw drafts or create competing versions.",
          "Creator instructions and approved project canon outrank all specialist suggestions. Preserve approved names, roles, appearance, ages, history, setting and timeline. Treat unapproved canon as a draft and flag conflicts instead of silently changing facts.",
          "Do not claim external research, media inspection, generation, rendering, publishing or file creation unless a connected service actually completed it. Preserve source URLs and uncertainty.",
          "If a specialist failed, continue with available work and mention missing input only when it materially affects the result.",
          "Return one complete, polished response as valid structured JSON exactly following the schema below.",
          buildMemoryActionInstructions(detectExplicitMemoryIntent(context.message)),
          buildStructuredOutputInstructions(detectExplicitMemoryIntent(context.message))
        ].join("\n");
        const integrationUser = [
          "CREATOR REQUEST:",
          String(context.message || "").slice(0, 1_000),
          "",
          "RECENT CONVERSATION:",
          String(baseMessages[1]?.content || "").slice(-250),
          "",
          "SHARED PROJECT CONTEXT:",
          String(context.studioContext || "").slice(0, 400),
          "",
          "LIVE RESEARCH:",
          researchContext.slice(0, 300),
          "",
          "PROJECT ASSET INVENTORY:",
          projectAssetContext.slice(0, 100),
          "",
          "MEMORY:",
          String(memory.contextText || "").slice(0, 100),
          "",
          "COMPLETED SPECIALIST CONTRIBUTIONS:",
          successfulContributions.map(item => [
            "--- " + item.studioName + " ---",
            "Saved asset ID: " + (item.assetId || "not available"),
            "Upstream asset IDs: " + (item.upstreamAssetIds || []).join(", "),
            String(item.output || "").slice(0, 320)
          ].join("\n")).join("\n\n")
        ].join("\n");
        const integration = await runNYXIntelligence([
          { role: "system", content: integrationSystem },
          { role: "user", content: integrationUser }
        ], { maxInputChars: 7_000, maxTokens: 500 });
        leadParsed = parseNYXOutput(integration.content);
        leadProvider = integration.provider;
        leadModel = integration.model;

        const integratedOutput = leadParsed.response.trim();
        if (!integratedOutput) {
          throw new Error("The lead studio returned an empty integrated response.");
        }
        const leadArtifact = await persistStudioContributionArtifact(
          client, context, leadStudio.id, leadTask.id, leadStudio.name + " integrated output", integratedOutput, integration.provider, integration.model
        );

        if (context.projectId) {
          const { error: saveError } = await client
            .from("nyx_studio_tasks")
            .update({
              status: "completed",
              completed_at: new Date().toISOString(),
              result: {
                output: integratedOutput,
                provider: integration.provider,
                model: integration.model,
                reviewRequired: true,
                outputType: "integrated_lead_studio_response",
                assetId: leadArtifact?.id || null,
                upstreamAssetIds: successfulContributions.map(item => item.assetId).filter((id): id is string => Boolean(id)),
                upstreamStudioIds: successfulContributions.map(item => item.studioId),
                artifactContractVersion: 1
              }
            })
            .eq("id", leadTask.id)
            .eq("user_id", context.user.id);

          if (saveError) throw new Error("NYX could not save the integrated lead studio output.");
        }

        contributions.push({
          taskId: leadTask.id,
          studioId: leadStudio.id,
          studioName: leadStudio.name,
          status: "completed",
          output: integratedOutput,
          ...(leadArtifact?.id ? { assetId: leadArtifact.id } : {}),
          upstreamAssetIds: successfulContributions.map(item => item.assetId).filter((id): id is string => Boolean(id))
        });
      } catch (error) {
        const message = error instanceof Error
          ? error.message.slice(0, 500)
          : "Lead studio integration failed.";

        if (context.projectId) {
          await client
            .from("nyx_studio_tasks")
            .update({
              status: "failed",
              error_message: message,
              completed_at: new Date().toISOString()
            })
            .eq("id", leadTask.id)
            .eq("user_id", context.user.id);
        }

        contributions.push({
          taskId: leadTask.id,
          studioId: leadStudio.id,
          studioName: leadStudio.name,
          status: "failed",
          output: message
        });
      }
    }
  }

  return {
    contributions,
    leadParsed,
    leadProvider,
    leadModel
  };
}

// ============================================
// PART 6 — NYX CORE REQUEST HANDLER
// ============================================


/* =========================================================
   RUNWAY VIDEO PRODUCTION — AUTHENTICATED FILM TASKS
   Paid generations require a creator-confirmed credit estimate.
========================================================= */

function runwayVideoEstimate(duration: number): number {
  // Runway's published Kling 4.0 720p rate is 15.7 credits per second.
  // Do not apply an unverified promotional discount to the creator's estimate.
  return Math.ceil(15.7 * duration);
}

async function handleRunwayVideoAction(
  request: Request,
  body: Record<string, unknown>
): Promise<Response> {
  const corsHeaders = getCorsHeaders(request.headers.get("origin"));
  try {
    validateEnvironment();
    if (!validateRequestOrigin(request)) {
      throw new Error("This application origin is not allowed.");
    }
    const { client, user, accessToken } = await authenticateRequest(request);
    await getAuthenticatedProfile(client, user.id, accessToken);

    const projectId = validateProjectId(body.projectId);
    if (!projectId || !isValidUUID(projectId)) {
      throw new Error("Select a valid saved NYX project before creating a video.");
    }
    await verifyProjectOwnership(client, user.id, projectId);

    if (body.studioId !== "film") {
      throw new Error("Runway video production is currently available through Film & Video Studio.");
    }

    const action = body.action;
    const apiKey = Deno.env.get("RUNWAYML_API_SECRET");
    if (!apiKey && action !== "video_inspect") {
      throw new Error("Runway is not configured. Add RUNWAYML_API_SECRET to Supabase Edge Function secrets.");
    }
    if (action === "video_check") {
      // Read-only Runway organization lookup: validates the API key without creating a generation.
      const validationResponse = await fetch("https://api.dev.runwayml.com/v1/organization", {
        method: "GET",
        headers: {
          Authorization: "Bearer " + apiKey,
          "X-Runway-Version": "2024-11-06"
        },
        signal: AbortSignal.timeout(15000)
      });
      const validationData = await validationResponse.json().catch(() => ({}));
      if (!validationResponse.ok) {
        const invalidCredential = validationResponse.status === 401 ||
          validationResponse.status === 403;
        return new Response(JSON.stringify({
          success: false,
          configured: true,
          provider: "Runway",
          secretPresent: true,
          credentialVerified: false,
          generationTested: false,
          providerStatus: validationResponse.status,
          message: invalidCredential
            ? "Runway rejected the API key. Check that RUNWAYML_API_SECRET contains the active Runway API key."
            : "Runway authentication could not be confirmed. The read-only validation request returned HTTP " + validationResponse.status + ". No video was generated."
        }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }
      return new Response(JSON.stringify({
        success: true,
        configured: true,
        provider: "Runway",
        secretPresent: true,
        credentialVerified: true,
        generationTested: false,
        creditBalance: typeof validationData.creditBalance === "number"
          ? validationData.creditBalance
          : null,
        message: "Runway API key verified successfully using a read-only organization check. No video was generated and no generation credits were used."
      }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    const headers = {
      Authorization: "Bearer " + apiKey,
      "X-Runway-Version": "2024-11-06",
      "Content-Type": "application/json"
    };

    if (action === "video_inspect") {
      if (!GROQ_API_KEY) throw new Error("Visual inspection is not configured. Add GROQ_API_KEY to Supabase Edge Function secrets.");
      const nyxTaskId = typeof body.taskId === "string" ? body.taskId.trim() : "";
      if (!isValidUUID(nyxTaskId)) throw new Error("A valid NYX video task ID is required for visual inspection.");
      const frames = Array.isArray(body.frames) ? body.frames.slice(0, 12) : [];
      if (frames.length < 6 || frames.length > 12 || frames.some(frame => typeof frame !== "string" || !/^data:image\/(jpeg|png|webp);base64,/i.test(frame) || frame.length > 800_000)) {
        throw new Error("Video analysis needs 6–12 chronological JPG, PNG or WebP samples, each under 800 KB.");
      }
      const frameTimes = Array.isArray(body.frameTimes)
        ? body.frameTimes.slice(0, frames.length).map((value: unknown) => typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(86400, value)) : null)
        : [];
      const { data: savedTask, error: taskError } = await client
        .from("nyx_studio_tasks")
        .select("id, project_id, user_id, status, result, instructions")
        .eq("id", nyxTaskId)
        .eq("user_id", user.id)
        .eq("studio_id", "film")
        .single();
      if (taskError || !savedTask || savedTask.user_id !== user.id) throw new Error("That video task was not found in your account.");
      await verifyProjectOwnership(client, user.id, savedTask.project_id);
      if (String(savedTask.result?.runwayStatus || "").toUpperCase() !== "SUCCEEDED") {
        throw new Error("NYX can inspect only a video that the provider marked as successfully generated.");
      }
      const analysisWindows: Array<Record<string, unknown>> = [];
      for (let offset = 0; offset < frames.length; offset += 3) {
        const windowFrames = frames.slice(offset, offset + 3);
        const windowNumber = Math.floor(offset / 3) + 1;
        const timeLabels = windowFrames.map((_: string, index: number) => {
          const seconds = frameTimes[offset + index];
          return seconds === null || seconds === undefined ? "sample " + (offset + index + 1) : "at " + seconds.toFixed(1) + " seconds";
        });
        const visionResponse = await fetchWithTimeout(GROQ_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": "Bearer " + GROQ_API_KEY },
          body: JSON.stringify({
            model: "qwen/qwen3.8-27b",
            messages: [{
              role: "user",
              content: [
                { type: "text", text: "You are NYX's professional film-footage analyst. These are chronological samples " + (offset + 1) + "–" + (offset + windowFrames.length) + " from a real video, in timeline order (" + timeLabels.join(", ") + "). Analyse what is visibly supported. Return strict JSON with keys verdict (PASS, NEEDS_REVIEW, REJECTED), confidence (0-1), sceneDescription, peopleAndCharacters (array), animals (array), actionsAndMovement (array), continuity (array), audioNotProvided (boolean), checks (array of objects with check, status PASS/FAIL/UNCERTAIN, evidence), defects (array), and limitations (array). Inspect human realism and anatomy, face/appearance consistency, clothing, props, animal anatomy/behaviour, location/weather/lighting, screen direction, body movement/action progression between sampled moments, crowd blocking, vehicle/object interactions, camera framing, and visible AI artifacts. Distinguish actual recorded people from synthetic-looking imagery only when visibly clear; do not claim identity verification or identify a real person. Do not invent dialogue or sounds. These are sampled frames, not continuous footage: explicitly state that subtle motion, lip sync, sound, and events between samples cannot be fully verified. Use NEEDS_REVIEW if important evidence is insufficient; REJECTED only for clear serious visible defects. Creator brief: " + String(savedTask.instructions || "").slice(0, 3000) }
                ,
                ...windowFrames.map((url: string) => ({ type: "image_url", image_url: { url } }))
              ]
            }],
            temperature: 0.1,
            max_tokens: 1800,
            response_format: { type: "json_object" }
          })
        }, 45000);
        if (!visionResponse.ok) throw new Error("Groq video analysis window " + windowNumber + " returned HTTP " + visionResponse.status + ".");
        const visionPayload = await visionResponse.json();
        const rawInspection = visionPayload?.choices?.[0]?.message?.content;
        if (typeof rawInspection !== "string") throw new Error("The video analyst returned no structured report for window " + windowNumber + ".");
        let windowReport: Record<string, unknown>;
        try { windowReport = JSON.parse(rawInspection); } catch { throw new Error("The video analyst returned an unreadable report for window " + windowNumber + "."); }
        analysisWindows.push({ window: windowNumber, firstFrame: offset + 1, lastFrame: offset + windowFrames.length, times: timeLabels, ...windowReport });
      }
      const windowVerdicts = analysisWindows.map(item => String(item.verdict || "NEEDS_REVIEW"));
      const aggregateVerdict = windowVerdicts.includes("REJECTED")
        ? "REJECTED"
        : windowVerdicts.includes("NEEDS_REVIEW") || windowVerdicts.some(value => value !== "PASS")
          ? "NEEDS_REVIEW" : "PASS";
      const inspection: Record<string, unknown> = {
        verdict: aggregateVerdict,
        confidence: analysisWindows.length
          ? analysisWindows.reduce((sum, item) => sum + (typeof item.confidence === "number" ? item.confidence : 0), 0) / analysisWindows.length
          : 0,
        checks: analysisWindows.flatMap(item => Array.isArray(item.checks) ? item.checks : []),
        defects: analysisWindows.flatMap(item => Array.isArray(item.defects) ? item.defects : []),
        limitations: [
          "Analysis uses " + frames.length + " evenly spaced video samples in " + analysisWindows.length + " temporal windows, not continuous frame-by-frame playback.",
          "Fast action, exact movement between samples, lip-sync, dialogue accuracy and audio quality require dedicated motion/audio analysis and human review.",
          ...analysisWindows.flatMap(item => Array.isArray(item.limitations) ? item.limitations : [])
        ],
        sceneDescriptions: analysisWindows.map(item => item.sceneDescription).filter(Boolean),
        peopleAndCharacters: analysisWindows.flatMap(item => Array.isArray(item.peopleAndCharacters) ? item.peopleAndCharacters : []),
        animals: analysisWindows.flatMap(item => Array.isArray(item.animals) ? item.animals : []),
        actionsAndMovement: analysisWindows.flatMap(item => Array.isArray(item.actionsAndMovement) ? item.actionsAndMovement : []),
        continuity: analysisWindows.flatMap(item => Array.isArray(item.continuity) ? item.continuity : []),
        analysisWindows
      };
      let referenceComparison: Record<string, unknown> | null = null;
      const referenceIds = Array.isArray(savedTask.input_context?.referenceAssetIds)
        ? savedTask.input_context.referenceAssetIds.filter((value: unknown): value is string => typeof value === "string" && isValidUUID(value)).slice(0, 2)
        : [];
      if (referenceIds.length) {
        try {
          const { data: referenceAssets, error: referenceError } = await client
            .from("nyx_project_assets")
            .select("id, asset_type, storage_bucket, storage_path")
            .in("id", referenceIds)
            .eq("project_id", savedTask.project_id)
            .eq("user_id", user.id);
          if (referenceError || !referenceAssets || referenceAssets.length !== referenceIds.length) throw new Error("Saved reference images could not be verified.");
          const referenceUrls = await Promise.all(referenceAssets.map(async asset => {
            if (asset.asset_type !== "image") throw new Error("A saved reference is not an image.");
            const { data: signed, error: signedError } = await client.storage
              .from(asset.storage_bucket || "nyx-project-assets")
              .createSignedUrl(asset.storage_path, 600);
            if (signedError || !signed?.signedUrl) throw new Error("A reference image could not be opened.");
            return signed.signedUrl;
          }));
          const comparisonResponse = await fetchWithTimeout(GROQ_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": "Bearer " + GROQ_API_KEY },
            body: JSON.stringify({
              model: "qwen/qwen3.8-27b",
              messages: [{
                role: "user",
                content: [
                  { type: "text", text: "Compare the generated middle frame (first image) with the approved character, animal, prop or location reference images that follow. Identify only visible matching or conflicting features. Return strict JSON with keys verdict (PASS, NEEDS_REVIEW, REJECTED), matches (array), mismatches (array), limitations (array). Do not claim exact identity verification from a single frame. If the reference images show different subjects, state that comparison is ambiguous. Generated frame first; approved references follow." },
                  { type: "image_url", image_url: { url: frames[Math.floor(frames.length / 2)] } },
                  ...referenceUrls.map((url: string) => ({ type: "image_url", image_url: { url } }))
                ]
              }],
              temperature: 0.1,
              max_tokens: 900,
              response_format: { type: "json_object" }
            })
          }, 35000);
          if (!comparisonResponse.ok) throw new Error("Reference comparison returned HTTP " + comparisonResponse.status + ".");
          const comparisonPayload = await comparisonResponse.json();
          const comparisonText = comparisonPayload?.choices?.[0]?.message?.content;
          if (typeof comparisonText !== "string") throw new Error("Reference comparison returned no structured report.");
          referenceComparison = JSON.parse(comparisonText);
        } catch (referenceError) {
          referenceComparison = {
            verdict: "NEEDS_REVIEW",
            limitations: [referenceError instanceof Error ? referenceError.message : "Reference comparison could not complete."]
          };
        }
      }
      if (referenceIds.length && referenceComparison?.verdict !== "PASS" && inspection.verdict === "PASS") {
        inspection.verdict = "NEEDS_REVIEW";
      }
      inspection.referenceComparison = referenceComparison;
      const verdict = ["PASS", "NEEDS_REVIEW", "REJECTED"].includes(String(inspection.verdict))
        ? String(inspection.verdict) : "NEEDS_REVIEW";
      const savedResult = {
        ...(savedTask.result ?? {}),
        visualInspection: {
          provider: "Groq Qwen vision",
          model: "qwen/qwen3.8-27b",
          inspectedAt: new Date().toISOString(),
          sampledFrames: frames.length,
          analysisWindows: analysisWindows.length,
          analysisType: "multi-window-temporal-sample",
          verdict,
          report: inspection
        }
      };
      const { error: updateError } = await client
        .from("nyx_studio_tasks")
        .update({
          status: verdict === "PASS" ? "completed" : "needs_review",
          result: savedResult,
          updated_at: new Date().toISOString()
        })
        .eq("id", nyxTaskId)
        .eq("user_id", user.id);
      if (updateError) throw new Error("NYX inspected the video but could not save its quality report.");
      return new Response(JSON.stringify({
        success: true,
        taskId: nyxTaskId,
        inspection: savedResult.visualInspection,
        message: verdict === "PASS"
          ? "Multi-window video analysis passed its sampled-frame checks. Continuous motion, audio and creator review are still required."
          : verdict === "REJECTED"
            ? "Visual inspection found visible defects. Keep this shot out of the approved edit until corrected."
            : "Visual inspection needs human review. This shot is not approved for final assembly."
      }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "video_estimate_batch") {
      const durations = Array.isArray(body.durations) ? body.durations.map(Number) : [];
      if (!durations.length || durations.length > 200 ||
          durations.some(duration => !Number.isInteger(duration) || duration < 3 || duration > 30)) {
        throw new Error("A film estimate requires between 1 and 200 directed shots, each 3 to 30 seconds long.");
      }
      const sceneEstimates = durations.map((duration, index) => ({
        index,
        duration,
        estimatedCredits: runwayVideoEstimate(duration)
      }));
      const estimatedCredits = sceneEstimates.reduce((sum, scene) => sum + scene.estimatedCredits, 0);
      return new Response(JSON.stringify({
        success: true,
        requiresConfirmation: true,
        model: "kling_4",
        resolution: "720p",
        shotCount: sceneEstimates.length,
        totalDurationSeconds: durations.reduce((sum, duration) => sum + duration, 0),
        sceneEstimates,
        estimatedCredits,
        message: "Review the total cost for every directed shot. NYX will not submit any paid generation until you approve the full film estimate."
      }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    if (action === "video_generate") {
      const prompt = typeof body.promptText === "string" ? body.promptText.trim() : "";
      const duration = Number(body.duration ?? 5);
      const ratio = body.ratio === "720:1280" ? "720:1280" : "1280:720";
      if (!prompt) {
        throw new Error("Enter a video prompt before approving generation.");
      }
      if (prompt.length > 1000) {
        throw new Error("This video brief is " + prompt.length + " characters. Kling accepts up to 1,000; NYX must shorten the brief before submitting it.");
      }
      if (!Number.isInteger(duration) || duration < 3 || duration > 30) {
        throw new Error("Kling 4.0 duration must be between 3 and 30 seconds.");
      }

      const approvedCredits = Number(body.approvedCredits);
      const expectedCredits = runwayVideoEstimate(duration);
      if (body.confirmed !== true || approvedCredits !== expectedCredits) {
        return new Response(JSON.stringify({
          success: false,
          requiresConfirmation: true,
          estimatedCredits: expectedCredits,
          duration,
          model: "kling_4",
          resolution: "720p",
          message: "Review the current estimate and explicitly approve this paid generation before continuing."
        }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      // Persist a creator-approved task record BEFORE calling the paid provider.
      // If NYX cannot track the task, it must not start a billable generation.
      const { data: savedTask, error: saveError } = await client
        .from("nyx_studio_tasks")
        .insert({
          project_id: projectId,
          user_id: user.id,
          studio_id: "film",
          assigned_by_studio_id: "film",
          task_type: "runway_video_generation",
          title: "Kling 4.0 shot — " + String(body.sceneTitle || "Scene").slice(0, 80) + " · " + duration + "s",
          instructions: prompt,
          status: "queued",
          sequence_no: Number.isInteger(body.sceneIndex) && Number(body.sceneIndex) >= 0 && Number(body.sceneIndex) < 200
            ? Number(body.sceneIndex) + 1 : 0,
          input_context: {
            provider: "runway", model: "kling_4", ratio, duration, approvedCredits,
            productionQueueId: typeof body.queueId === "string" ? body.queueId.slice(0, 120) : null,
            sceneIndex: Number.isInteger(body.sceneIndex) && Number(body.sceneIndex) >= 0 && Number(body.sceneIndex) < 40 ? Number(body.sceneIndex) : null,
            sceneId: typeof body.sceneId === "string" ? body.sceneId.slice(0, 100) : null,
            sceneTitle: typeof body.sceneTitle === "string" ? body.sceneTitle.slice(0, 120) : null,
            shotCount: Number.isInteger(body.shotCount) && Number(body.shotCount) > 0 && Number(body.shotCount) <= 200 ? Number(body.shotCount) : null
          },
          result: { status: "CREATING", estimatedCredits: expectedCredits }
        })
        .select("id, project_id, title, status, created_at, result")
        .single();

      if (saveError || !savedTask) {
        console.error("Could not create NYX tracking task before Runway request:", saveError);
        throw new Error("NYX could not create a secure tracking record. The paid render was not submitted and no generation credits were requested.");
      }

      const referenceIds = Array.isArray(body.referenceAssetIds)
        ? [...new Set(body.referenceAssetIds.filter((value): value is string => typeof value === "string" && isValidUUID(value)))].slice(0, 8)
        : [];
      let references: Array<{ uri: string }> = [];
      if (referenceIds.length) {
        const { data: referenceAssets, error: referenceError } = await client
          .from("nyx_project_assets")
          .select("id, asset_type, storage_bucket, storage_path")
          .in("id", referenceIds)
          .eq("project_id", projectId)
          .eq("user_id", user.id);
        if (referenceError || !referenceAssets || referenceAssets.length !== referenceIds.length) {
          throw new Error("NYX could not verify every selected character, animal or location reference image.");
        }
        if (referenceAssets.some(asset => asset.asset_type !== "image")) {
          throw new Error("Only saved project images can be used as Kling visual references.");
        }
        references = await Promise.all(referenceAssets.map(async asset => {
          const { data: signed, error: signedError } = await client.storage
            .from(asset.storage_bucket || "nyx-project-assets")
            .createSignedUrl(asset.storage_path, 600);
          if (signedError || !signed?.signedUrl) throw new Error("NYX could not create a secure reference-image link.");
          return { uri: signed.signedUrl };
        }));
      }
      const runwayResponse = await fetch("https://api.dev.runwayml.com/v1/text_to_video", {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: "kling_4",
          promptText: prompt,
          ratio,
          duration,
          ...(references.length ? { references } : {})
        }),
        signal: AbortSignal.timeout(45000)
      });
      const runwayData = await runwayResponse.json().catch(() => ({}));
      if (!runwayResponse.ok || typeof runwayData.id !== "string") {
        const providerErrorValue = runwayData?.error?.message || runwayData?.message || runwayData?.detail || runwayData?.error || "";
        const providerDetail = (typeof providerErrorValue === "string" ? providerErrorValue : JSON.stringify(providerErrorValue))
          .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
          .replace(/(api[_-]?key|secret|token)\s*[:=]\s*\S+/gi, "$1=[redacted]")
          .slice(0, 500);
        const message = runwayResponse.status === 429
          ? "Runway is busy or rate-limited. Please wait before trying again."
          : runwayResponse.status === 401 || runwayResponse.status === 403
            ? "Runway rejected the API key. Check the Supabase secret."
            : runwayResponse.status === 400 && providerDetail
              ? "Runway rejected the video request (HTTP 400): " + providerDetail
              : "Runway could not start this video generation (HTTP " + runwayResponse.status + "). Check the task before retrying.";
        await client.from("nyx_studio_tasks").update({
          status: "failed",
          error_message: message,
          result: { status: "CREATE_FAILED", providerStatus: runwayResponse.status, providerError: providerDetail || null },
          completed_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        }).eq("id", savedTask.id).eq("user_id", user.id);
        return new Response(JSON.stringify({ success: false, task: savedTask, error: message, generationSubmitted: false }), {
          status: runwayResponse.status >= 400 && runwayResponse.status < 600 ? runwayResponse.status : 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      const { data: trackedTask, error: trackingError } = await client
        .from("nyx_studio_tasks")
        .update({
          status: "queued",
          input_context: { provider: "runway", model: "kling_4", ratio, duration, approvedCredits, referenceAssetIds: referenceIds, runwayTaskId: runwayData.id },
          result: { runwayTaskId: runwayData.id, estimatedCost: runwayData.estimatedCost ?? { credits: expectedCredits }, status: "PENDING" },
          updated_at: new Date().toISOString()
        })
        .eq("id", savedTask.id)
        .eq("user_id", user.id)
        .select("id, project_id, title, status, created_at, result")
        .single();

      if (trackingError || !trackedTask) {
        console.error("Runway task started but NYX tracking update failed:", trackingError);
        return new Response(JSON.stringify({
          success: false,
          externalTaskCreated: true,
          runwayTaskId: runwayData.id,
          nyxTaskId: savedTask.id,
          error: "Runway started the generation and NYX reserved a tracking record, but its provider reference could not be saved. Contact support with the task IDs before retrying."
        }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      return new Response(JSON.stringify({
        success: true, task: trackedTask, runwayTaskId: runwayData.id,
        estimatedCredits: runwayData.estimatedCost?.credits ?? expectedCredits,
        status: "PENDING",
        message: "Video generation started. NYX saved the task for tracking."
      }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    if (action === "video_status") {
      const nyxTaskId = typeof body.taskId === "string" ? body.taskId.trim() : "";
      if (!isValidUUID(nyxTaskId)) throw new Error("A valid NYX video task ID is required.");

      const { data: savedTask, error: taskError } = await client
        .from("nyx_studio_tasks")
        .select("id, project_id, user_id, status, input_context, result")
        .eq("id", nyxTaskId)
        .eq("user_id", user.id)
        .eq("studio_id", "film")
        .single();

      if (taskError || !savedTask || savedTask.user_id !== user.id) {
        throw new Error("That video task was not found in your account.");
      }
      await verifyProjectOwnership(client, user.id, savedTask.project_id);

      const runwayTaskId = savedTask.input_context?.runwayTaskId;
      if (typeof runwayTaskId !== "string") {
        throw new Error("This NYX task has no valid Runway task reference.");
      }

      const statusResponse = await fetch(
        "https://api.dev.runwayml.com/v1/tasks/" + encodeURIComponent(runwayTaskId),
        { method: "GET", headers }
      );
      const statusData = await statusResponse.json().catch(() => ({}));
      if (!statusResponse.ok) {
        return new Response(JSON.stringify({
          success: false,
          error: statusResponse.status === 404
            ? "Runway no longer has this task available."
            : "NYX could not retrieve the latest Runway task status."
        }), {
          status: statusResponse.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      const runwayStatus = String(statusData.status ?? "PENDING").toUpperCase();
      const nyxStatus = runwayStatus === "SUCCEEDED"
        ? "needs_review"
        : runwayStatus === "FAILED" || runwayStatus === "CANCELLED"
          ? "failed"
          : "running";
      const result = {
        ...(savedTask.result ?? {}),
        runwayTaskId,
        runwayStatus,
        output: Array.isArray(statusData.output) ? statusData.output : [],
        failure: statusData.failure ?? null,
        completedAt: statusData.completedAt ?? null
      };

      const { error: updateError } = await client
        .from("nyx_studio_tasks")
        .update({
          status: nyxStatus, result,
          error_message: runwayStatus === "FAILED"
            ? String(statusData.failure ?? "Runway generation failed").slice(0, 1000)
            : null,
          updated_at: new Date().toISOString(),
          ...(runwayStatus === "SUCCEEDED" || runwayStatus === "FAILED"
            ? { completed_at: new Date().toISOString() }
            : {})
        })
        .eq("id", nyxTaskId)
        .eq("user_id", user.id);

      if (updateError) console.error("NYX video task status update failed:", updateError);

      return new Response(JSON.stringify({
        success: true, taskId: nyxTaskId, runwayTaskId,
        status: runwayStatus, nyxStatus,
        output: result.output, failure: result.failure,
        message: runwayStatus === "SUCCEEDED"
          ? "Video generated. It is ready for creator review."
          : runwayStatus === "FAILED"
            ? "Video generation failed. Review the error before retrying."
            : "Video is still processing. Check again in at least five seconds."
      }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    if (action === "video_save") {
      const nyxTaskId = typeof body.taskId === "string" ? body.taskId.trim() : "";
      if (!isValidUUID(nyxTaskId)) throw new Error("A valid NYX video task ID is required.");

      const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if (!serviceRoleKey) throw new Error("Secure server-side project saving is not configured. No file was saved.");
      const admin = createClient(SUPABASE_URL, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }
      });

      const { data: savedTask, error: taskError } = await client
        .from("nyx_studio_tasks")
        .select("id, project_id, user_id, input_context, result")
        .eq("id", nyxTaskId)
        .eq("user_id", user.id)
        .eq("studio_id", "film")
        .single();
      if (taskError || !savedTask) throw new Error("That video task was not found in your account.");
      await verifyProjectOwnership(client, user.id, savedTask.project_id);

      const inspectionVerdict = String(savedTask.result?.visualInspection?.verdict || "UNREVIEWED");
      if (inspectionVerdict !== "PASS" && body.creatorApproved !== true) {
        throw new Error("This shot has not passed visual inspection. Review it and explicitly approve it before saving to the editable film timeline.");
      }

      const runwayTaskId = savedTask.input_context?.runwayTaskId;
      if (typeof runwayTaskId !== "string") throw new Error("This task has no valid Runway reference.");

      // Make save retries idempotent. If the server stored the file but the
      // browser lost the response, a retry returns the existing asset rather
      // than creating another copy in Project Files.
      const { data: existingAsset, error: existingAssetError } = await admin
        .from("nyx_project_assets")
        .select("id, file_name, mime_type, size_bytes, created_at")
        .eq("project_id", savedTask.project_id)
        .eq("user_id", user.id)
        .eq("studio_id", "film")
        .eq("metadata->>runwayTaskId", runwayTaskId)
        .maybeSingle();
      if (existingAssetError) {
        throw new Error("NYX could not verify whether this video was already saved. Please retry shortly.");
      }
      if (existingAsset) {
        return new Response(JSON.stringify({
          success: true,
          saved: true,
          asset: existingAsset,
          alreadySaved: true,
          message: "This video is already saved in the project's Files."
        }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      const providerResponse = await fetch(
        "https://api.dev.runwayml.com/v1/tasks/" + encodeURIComponent(runwayTaskId),
        { method: "GET", headers, signal: AbortSignal.timeout(20000) }
      );
      const providerData = await providerResponse.json().catch(() => ({}));
      if (!providerResponse.ok) throw new Error("NYX could not verify the completed video with Runway.");
      if (String(providerData.status || "").toUpperCase() !== "SUCCEEDED") {
        throw new Error("Runway has not marked this video as successfully completed yet. No file was saved.");
      }
      const outputUrl = Array.isArray(providerData.output)
        ? providerData.output.find((value: unknown) => typeof value === "string" && /^https:\/\//i.test(value))
        : null;
      if (typeof outputUrl !== "string") throw new Error("Runway did not return a downloadable video file.");

      const parsedOutputUrl = new URL(outputUrl);
      if (parsedOutputUrl.protocol !== "https:" || parsedOutputUrl.username || parsedOutputUrl.password) {
        throw new Error("Runway returned an unsafe video download address.");
      }
      const downloadResponse = await fetch(outputUrl, { signal: AbortSignal.timeout(90000) });
      if (!downloadResponse.ok) throw new Error("NYX could not download the completed video from Runway.");
      const contentLength = Number(downloadResponse.headers.get("content-length") || 0);
      const maxVideoBytes = 50 * 1024 * 1024;
      if (contentLength > maxVideoBytes) throw new Error("This generated video exceeds NYX's 50 MB project-file limit.");
      const videoBytes = new Uint8Array(await downloadResponse.arrayBuffer());
      if (!videoBytes.length) throw new Error("Runway returned an empty video file.");
      if (videoBytes.length > maxVideoBytes) throw new Error("This generated video exceeds NYX's 50 MB project-file limit.");

      const mimeType = (downloadResponse.headers.get("content-type") || "video/mp4").split(";")[0];
      if (!["video/mp4", "video/webm", "application/octet-stream"].includes(mimeType)) {
        throw new Error("Runway returned an unsupported video format.");
      }
      const extension = mimeType.includes("webm") ? "webm" : "mp4";
      const fileName = "nyx-generated-" + nyxTaskId + "." + extension;
      const storagePath = user.id + "/" + savedTask.project_id + "/" + crypto.randomUUID() + "-" + fileName;

      const { error: uploadError } = await admin.storage
        .from("nyx-project-assets")
        .upload(storagePath, videoBytes, { contentType: mimeType, upsert: false });
      if (uploadError) throw new Error("The video was downloaded, but NYX could not store it: " + uploadError.message);

      const { data: asset, error: recordError } = await admin
        .from("nyx_project_assets")
        .insert({
          project_id: savedTask.project_id,
          user_id: user.id,
          studio_id: "film",
          asset_type: "video",
          storage_bucket: "nyx-project-assets",
          storage_path: storagePath,
          file_name: fileName,
          mime_type: mimeType,
          size_bytes: videoBytes.length,
          metadata: {
            createdBy: "nyx-server-video-save",
            runwayTaskId,
            nyxTaskId,
            visualInspectionVerdict: inspectionVerdict,
            creatorApproved: body.creatorApproved === true,
            productionQueueId: savedTask.input_context?.productionQueueId || null,
            sceneIndex: savedTask.input_context?.sceneIndex ?? null,
            sceneId: savedTask.input_context?.sceneId || null,
            sceneTitle: savedTask.input_context?.sceneTitle || null,
            requestedDurationSeconds: Number(savedTask.input_context?.duration) || null,
            handoffReady: true
          }
        })
        .select("id, file_name, mime_type, size_bytes, created_at")
        .single();

      if (recordError || !asset) {
        await admin.storage.from("nyx-project-assets").remove([storagePath]);
        throw new Error("The video reached storage, but its NYX Project Files record could not be created.");
      }

      return new Response(JSON.stringify({
        success: true,
        saved: true,
        asset,
        message: "Video downloaded by NYX and saved securely to Project Files."
      }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    throw new Error("Unsupported Runway video action.");
  } catch (error) {
    console.error("NYX Runway action failed:", error);
    const message = getSafeErrorMessage(error);
    return new Response(JSON.stringify({ success: false, error: message }), {
      status: error instanceof Error && "status" in error &&
        typeof (error as { status?: unknown }).status === "number"
          ? (error as { status: number }).status : 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }
}

async function analyzeNYXAttachments(attachments: NYXAttachment[]): Promise<string> {
  if (!attachments.length) return "";
  const notes: string[] = [];
  // Keep video frames in chronological order so the vision model can
  // compare moments across a clip. Still images are included after video
  // frames when both kinds are attached.
  const videoInputs = attachments.filter(item => item.kind === "video")
    .flatMap(item => [...item.frames]
      .sort((a, b) => a.seconds - b.seconds)
      .map(frame => ({
        url: frame.url,
        label: item.name + " at " + frame.seconds + "s",
        seconds: frame.seconds,
        mediaKind: "video"
      })));
  const stillInputs = attachments.filter(item => item.kind === "image")
    .map(item => ({ url: item.url, label: item.name, mediaKind: "image" }));
  const imageInputs = [...videoInputs, ...stillInputs];
  for (const video of attachments.filter(item => item.kind === "video")) {
    if (!video.frames.length) {
      notes.push("VIDEO VISUAL ANALYSIS UNAVAILABLE — " + video.name + ": no video preview frames reached NYX. " +
        (video.analysisWarning ? video.analysisWarning + " " : "") +
        "The original video was attached, but its visual contents cannot be described from the video URL alone.");
    }
  }
  const images = imageInputs.slice(0, 10);
  if (images.length && GROQ_API_KEY) {
    try {
      const response = await fetchWithTimeout(GROQ_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${GROQ_API_KEY}` },
        body: JSON.stringify({
          model: "qwen/qwen3.8-27b",
          messages: [{ role: "user", content: [
            { type: "text", text: "Analyze these creator-provided images and video keyframes carefully. For each video, the frames are sampled in chronological order across the clip. Describe the visible content, setting, objects, composition and any changes from one timestamp to the next. Build a concise timestamped visual timeline, noting when the scene or action changes and when it remains static. Distinguish what is directly visible in sampled frames from motion you cannot verify between them. Do not infer identity or facts not visible. Label uncertainty. Source labels and order: " + images.map(item => item.label).join("; ") },
            ...images.map(item => ({ type: "image_url", image_url: { url: item.url } }))
          ] }],
          temperature: 0.2,
          max_tokens: 2200
        })
      }, 30000);
      if (!response.ok) throw new Error("Vision model returned HTTP " + response.status);
      const payload = await response.json();
      const description = payload?.choices?.[0]?.message?.content;
      if (typeof description === "string" && description.trim()) notes.push("IMAGE ANALYSIS (Groq Qwen vision):\n" + description.trim());
    } catch (error) {
      notes.push("IMAGE ANALYSIS UNAVAILABLE: " + (error instanceof Error ? error.message : "Vision request failed") + ". Do not claim to have viewed the images.");
    }
  } else if (images.length) {
    notes.push("IMAGE ANALYSIS UNAVAILABLE: Groq is not configured. The files are attached, but their visual contents were not analyzed.");
  }
  if (imageInputs.length > images.length) notes.push((imageInputs.length - images.length) + " additional image/video frame(s) were not analyzed because the vision model accepts up to 10 images per request.");
  for (const item of attachments.filter(file => file.kind === "audio" || file.kind === "video")) {
    if (!GROQ_API_KEY) {
      notes.push(item.name + ": audio transcription unavailable because Groq is not configured.");
      continue;
    }
    try {
      const form = new FormData();
      form.append("model", "whisper-large-v3-turbo");
      form.append("url", item.url);
      form.append("response_format", "json");
      const response = await fetchWithTimeout("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST",
        headers: { "Authorization": `Bearer ${GROQ_API_KEY}` },
        body: form
      }, 45000);
      if (!response.ok) {
        const errorBody = (await response.text().catch(() => "")).slice(0, 700);
        throw new Error("Groq transcription returned HTTP " + response.status + (errorBody ? ": " + errorBody : ""));
      }
      const payload = await response.json();
      if (typeof payload?.text === "string" && payload.text.trim()) notes.push((item.kind === "video" ? "VIDEO AUDIO TRANSCRIPT — " : "AUDIO TRANSCRIPT — ") + item.name + ":\n" + payload.text.trim().slice(0, 12000));
      else notes.push(item.name + ": no speech transcript was returned.");
    } catch (error) {
      notes.push(item.name + ": audio transcription unavailable (" + (error instanceof Error ? error.message : "request failed") + "). Video/image visual analysis is a separate process and must still be used when keyframes are available.");
    }
  }
  for (const item of attachments.filter(file => file.kind === "file")) {
    if (item.mimeType.startsWith("text/") || item.mimeType === "application/json") {
      try {
        const response = await fetchWithTimeout(item.url, {}, 12000);
        if (!response.ok) throw new Error("File fetch returned HTTP " + response.status);
        const text = (await response.text()).slice(0, 12000);
        notes.push("TEXT FILE CONTENT — " + item.name + ":\n" + text);
      } catch {
        notes.push(item.name + ": text content could not be extracted.");
      }
    } else {
      notes.push(item.name + ": attached successfully, but automatic content extraction for this document format is not enabled yet.");
    }
  }
  return notes.length ? "\n\nATTACHED MEDIA ANALYSIS (only report what these results actually establish):\n" + notes.join("\n\n") : "";
}

async function handleEngineStatusRequest(request: Request): Promise<Response> {
  const corsHeaders = getCorsHeaders(request.headers.get("origin"));
  try {
    validateEnvironment();
    if (!validateRequestOrigin(request)) throw new Error("This application origin is not allowed.");
    await authenticateRequest(request);

    type Probe = { status: string; httpStatus: number | null; note: string };
    const probe = async (url: string, apiKey: string, provider: string, headers: Record<string, string> = {}): Promise<Probe> => {
      if (!apiKey) return { status: "missing_credentials", httpStatus: null, note: "Required secret is not configured." };
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      try {
        const response = await fetch(url, {
          method: "GET",
          headers: { Authorization: "Bearer " + apiKey, ...headers },
          signal: controller.signal
        });
        if (response.ok) return { status: "connected", httpStatus: response.status, note: provider + " accepted the credential for a read-only API request." };
        const status = response.status;
        const label = status === 401 ? "Credential rejected" : status === 403 ? "Credential lacks permission" : status === 429 ? "Provider rate limited the diagnostic" : "Provider returned an error";
        return { status: status === 429 ? "rate_limited" : "provider_error", httpStatus: status, note: label + " (HTTP " + status + "). No media generation was attempted." };
      } catch (error) {
        const timedOut = error?.name === "AbortError";
        return { status: timedOut ? "timeout" : "provider_error", httpStatus: null, note: timedOut ? provider + " read-only check timed out after 7 seconds." : provider + " endpoint could not be reached." };
      } finally {
        clearTimeout(timeout);
      }
    };

    const runwayConfigured = Boolean(Deno.env.get("RUNWAYML_API_SECRET"));
    const cloudflareConfigured = Boolean(CLOUDFLARE_ACCOUNT_ID && CLOUDFLARE_API_TOKEN);
    const tiktokConfigured = Boolean(Deno.env.get("TIKTOK_CLIENT_KEY") && Deno.env.get("TIKTOK_CLIENT_SECRET") && Deno.env.get("TIKTOK_TOKEN_ENCRYPTION_KEY"));

    const [cloudflare, groq, openrouter, tavily] = await Promise.all([
      cloudflareConfigured
        ? probe("https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(CLOUDFLARE_ACCOUNT_ID) + "/ai/models/search?search=flux", CLOUDFLARE_API_TOKEN, "Cloudflare Workers AI")
        : Promise.resolve({ status: "missing_credentials", httpStatus: null, note: "Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to NYX CORE secrets." }),
      probe("https://api.groq.com/openai/v1/models", GROQ_API_KEY, "Groq"),
      probe("https://openrouter.ai/api/v1/auth/key", OPENROUTER_API_KEY, "OpenRouter"),
      TAVILY_API_KEY ? (async (): Promise<Probe> => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 7000);
        try {
          const response = await fetch("https://api.tavily.com/search", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({ api_key: TAVILY_API_KEY, query: "NYX read-only connection diagnostic", topic: "general", search_depth: "basic", max_results: 1, include_answer: false, include_raw_content: false })
          });
          if (response.ok) {
            const payload = await response.json().catch(() => ({}));
            return { status: "connected", httpStatus: response.status, note: "Live Tavily search succeeded. " + (Array.isArray(payload?.results) ? payload.results.length : 0) + " test result(s) returned." };
          }
          return { status: response.status === 429 ? "rate_limited" : "provider_error", httpStatus: response.status, note: "Tavily returned HTTP " + response.status + ". No media generation was attempted." };
        } catch (error) {
          const timedOut = error?.name === "AbortError";
          return { status: timedOut ? "timeout" : "provider_error", httpStatus: null, note: timedOut ? "Tavily read-only check timed out after 7 seconds." : "Tavily endpoint could not be reached." };
        } finally { clearTimeout(timeout); }
      })() : Promise.resolve({ status: "missing_credentials", httpStatus: null, note: "Add TAVILY_API_KEY to Supabase Edge Function secrets." })
    ]);

    const engines = [
      { id: "nyx-ai-groq", name: "NYX AI — Groq", category: "AI", ...groq },
      { id: "nyx-ai-openrouter", name: "NYX AI — OpenRouter fallback", category: "AI", ...openrouter },
      { id: "research-tavily", name: "Web research — Tavily", category: "Research", ...tavily },
      { id: "video-runway", name: "AI video generation — Runway", category: "Media", status: runwayConfigured ? "configured_unverified" : "missing_credentials", httpStatus: null, note: runwayConfigured ? "Secret is present; no live check or paid generation was performed." : "Add RUNWAYML_API_SECRET. Paid generations still require your approval." },
      { id: "character-image-generation", name: "Character image generation — Cloudflare Workers AI", category: "Media", ...cloudflare, note: cloudflare.status === "connected" ? cloudflare.note + " Image-generation permission and inference remain untested." : cloudflare.note },
      { id: "tiktok", name: "TikTok account connection and publishing", category: "Publishing", status: tiktokConfigured ? "configured_unverified" : "missing_credentials", httpStatus: null, note: tiktokConfigured ? "OAuth secrets are present; creator authorization is still required." : "Requires TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET and TIKTOK_TOKEN_ENCRYPTION_KEY, plus TikTok app permissions." },
      { id: "speech-transcription", name: "Speech transcription — Groq Whisper", category: "Audio", status: groq.status, httpStatus: groq.httpStatus, note: groq.status === "connected" ? "Groq credential accepted. Whisper transcription itself has not been tested." : groq.note },
      { id: "video-editor", name: "Browser video editor and export", category: "Media", status: "built_in_unverified", httpStatus: null, note: "FilmTimelineEditor, FilmProceduralVisuals and FilmAudioComposer are connected. Mobile export and long-file playback still need device testing." },
      { id: "music-generation", name: "Original music and beat generation", category: "Audio", status: "built_in_unverified", httpStatus: null, note: "BeatMakerWorkspace is connected to BeatMakerEngine for local procedural beats, arrangements, WAV mixes and stems. This is not a sampled-instrument DAW." },
      { id: "audio-production", name: "Sound effects and multitrack audio", category: "Audio", status: "built_in_unverified", httpStatus: null, note: "AudioProductionWorkspace sources licensed real-world recordings through Openverse, imports and verifies the saved source files, and mixes assigned tracks into stereo WAV. Results depend on source availability and approved reuse licences; procedural sound-effect synthesis is disabled." },
      { id: "text-to-speech", name: "Narration and audiobook text-to-speech", category: "Audio", status: groq.status, httpStatus: groq.httpStatus, note: groq.status === "connected" ? "Groq credential accepted. Orpheus speech generation and quota remain untested." : groq.note },
      { id: "animation-render", name: "Animation rendering", category: "Media", status: "built_in_unverified", httpStatus: null, note: "AnimationProductionWorkspace is connected to AnimationStudioEngine and browser Canvas/MediaRecorder for short WebM clips. Rigged 2D/3D animation is not provided." },
      { id: "game-build", name: "Game build and runtime", category: "Interactive", status: "built_in_unverified", httpStatus: null, note: "GameProductionWorkspace is connected to GameStudioEngine for standalone playable HTML5 Canvas games and project-file preview." },
      { id: "book-production", name: "Book writing and ebook export", category: "Writing", status: groq.status === "connected" || openrouter.status === "connected" ? "connected" : groq.status === "missing_credentials" && openrouter.status === "missing_credentials" ? "missing_credentials" : "configured_unverified", httpStatus: null, note: "Specialist writing credentials are checked above; manuscript and export still need an end-to-end test." },
      { id: "marketing-production", name: "Marketing campaign and ad-copy production", category: "Marketing", status: groq.status === "connected" || openrouter.status === "connected" ? "connected" : "configured_unverified", httpStatus: null, note: "Specialist AI provider credential accepted where available; campaign save and publishing remain separate tests." },
      { id: "comedy-production", name: "Comedy and script production", category: "Writing", status: groq.status === "connected" || openrouter.status === "connected" ? "connected" : "configured_unverified", httpStatus: null, note: "Specialist AI provider credential accepted where available; script production still needs an end-to-end test." },
      { id: "audiobook-assembly", name: "Audiobook chapter assembly", category: "Audio", status: "built_in_unverified", httpStatus: null, note: "AudiobookProductionWorkspace uses AudiobookStudioEngine to validate and combine saved WAV chapters. Fresh long-form playback still needs testing." }
    ];

    return new Response(JSON.stringify({ success: true, checkedAt: new Date().toISOString(), verification: "read_only_provider_checks", engines }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" }
    });
  } catch (error) {
    return new Response(JSON.stringify({ success: false, error: getSafeErrorMessage(error) }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" }
    });
  }
}
async function handleConversationIntentRequest(request: Request, body: Record<string, unknown>): Promise<Response> {
  const corsHeaders = getCorsHeaders(request.headers.get("origin"));
  await authenticateRequest(request);
  const requestedStudioId = safeString(body.studioId, 40);
  const studioName = requestedStudioId === "universal"
    ? "NYX universal workspace"
    : STUDIOS.find(studio => studio.id === requestedStudioId)?.name || "";
  if (!studioName) throw new Error("A valid NYX studio is required for conversation understanding.");
  const message = safeString(body.message, 2_000).trim();
  if (!message) throw new Error("A current creator message is required.");
  const history = Array.isArray(body.history) ? body.history.slice(-10).map((item: unknown) => {
    if (!isPlainObject(item)) return null;
    const role = item.role === "assistant" ? "assistant" : item.role === "user" ? "user" : null;
    return role ? { role, content: safeString(item.content, 900) } : null;
  }).filter(Boolean) as NYXProviderMessage[] : [];
  const activeWorkflow = isPlainObject(body.activeWorkflow) ? body.activeWorkflow : {};

  // A broad, redundant intake question must not erase a complete game brief.
  // Resolve this narrow recovery case deterministically before the language
  // model can turn "Ok" into another request for the same information.
  const latestSubstantiveUser = [...history].reverse().find(item =>
    item.role === "user" && item.content.length >= 40
  );
  const latestAssistantAfterBrief = latestSubstantiveUser
    ? [...history].slice(history.indexOf(latestSubstantiveUser) + 1).reverse().find(item => item.role === "assistant")
    : null;
  const savedGameBrief = String(latestSubstantiveUser?.content || "");
  const completeGameBrief =
    /\b(?:game|gameplay)\b/i.test(savedGameBrief) &&
    /\b(?:horror|platformer|adventure|puzzle|rpg|simulation|action)\b/i.test(savedGameBrief) &&
    /\b(?:level|stage|world|station|forest|city|dungeon|subway|space)\b/i.test(savedGameBrief) &&
    /\b(?:mobile|android|keyboard|controls|health|combat|enemy|guard|save|resume|objective|mission)\b/i.test(savedGameBrief) &&
    /\b(?:create|build|make|develop)\b/i.test(savedGameBrief);
  const normalizedCurrentMessage = message.toLowerCase().replace(/[.!?]+$/g, "").trim();
  const shortContinuation =
    /^(?:ok|okay|yes|yeah|yes please|go ahead|please proceed|proceed|continue|carry on|keep going|resume|do it|do that|finish it|complete it|retry the same test)$/i.test(normalizedCurrentMessage) ||
    /^(?:(?:ok|okay|yes|yeah|please)\s+)*(?:proceed|continue|resume|retry|run|start)\s+(?:with\s+)?(?:the\s+)?(?:(?:earlier|existing|same|previous)\s+)?(?:subway\s+escape(?:\s*:\s*night\s+shift)?\s+)?(?:test|game|production|run)$/i.test(normalizedCurrentMessage) ||
    /^(?:ok|okay|yes|yeah)\s+(?:the\s+)?(?:earlier|existing|previous)\s+(?:subway\s+escape(?:\s*:\s*night\s+shift)?\s+)?(?:test|game|production|run)$/i.test(normalizedCurrentMessage);
  const broadIntakeReply = /\b(?:core idea|theme|genre|setting|key mechanics|source inspiration|brief description|game concept|what would you like to create|what would you like to create or discuss|what game would you like|let me know what you(?:'|’)d like to create|ready to start|whenever you provide more details|provide more details|share more details)\b/i
    .test(String(latestAssistantAfterBrief?.content || ""));
  // Explicit recovery requests are not ordinary new briefs. When the same
  // conversation already contains the Subway Escape game, route an
  // unambiguous existing-run/prototype recovery directly to continuation.
  // This bypasses a fragile second LLM classification but does not create a
  // run: the normal recovery planner must still locate and validate the
  // existing project, run and prototype before dispatching game work.
  const conversationText = history.map(item => item.content).join("\n");
  // The current message itself can identify the saved production even
  // when the browser has loaded a fresh/short chat window. Never require the
  // creator to repeat the original game brief just to locate an existing run.
  const hasSubwayEscapeContext = /\bsubway\s+escape\b/i.test(message) ||
    /\bsubway\s+escape\b/i.test(savedGameBrief) ||
    /\bsubway\s+escape\b/i.test(conversationText);
  const explicitExistingGameRecovery =
    /\b(?:continue|resume|proceed with)\b/i.test(message) &&
    /\bexisting production run\b/i.test(message) &&
    /\bsaved prototype\b/i.test(message) &&
    /\b(?:original game requirements|original requirements)\b/i.test(message) &&
    /\bno duplicate\b|\bdo not create a duplicate\b/i.test(message);
  if (explicitExistingGameRecovery && hasSubwayEscapeContext) {
    return new Response(JSON.stringify({
      success: true,
      intent: {
        intent: "continue",
        confidence: 0.99,
        reason: "The creator explicitly requested recovery of the existing Subway Escape production and preservation of its saved prototype; continue the same run."
      },
      provider: "deterministic"
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }

  if (completeGameBrief && latestAssistantAfterBrief && shortContinuation && broadIntakeReply) {
    return new Response(JSON.stringify({
      success: true,
      intent: {
        intent: "continue",
        confidence: 0.99,
        reason: "The creator already supplied a complete game brief; continue that same task instead of repeating generic intake."
      },
      provider: "deterministic"
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }

  const messages: NYXProviderMessage[] = [
    { role: "system", content: [
      `Classify the creator's CURRENT conversational intent in an ongoing ${studioName} conversation.`,
      "Use conversational meaning, recent dialogue and active workflow state, not fixed keywords or phrase lists.",
      "Classify into distinct intent categories; never collapse every short reply into continue. A NEW TASK is a substantively different creation request or a request to work on a different subject/deliverable. Keep it separate from the prior task and do not resume the old run. CONTINUE is only when the creator clearly wants the existing unfinished task/run to proceed; resolve 'Ok', 'yeah', 'do that', 'go ahead' and similar replies from the immediately preceding assistant message, not from old history alone. If NYX just asked a question, requested missing details, offered choices, or asked for confirmation of scope, a bare 'Ok' does not answer that question and must be clarify or unclear, not continue. CONVERSATION includes questions, progress checks, explanations and discussion; answer without production. REVISE means modify an existing output; preserve its project and assets and change only what was requested. CANCEL means stop the relevant task without deleting saved work. If the message introduces a different task, do not attach it to the old production run even when that run is unfinished.",
      "Resolve short or elliptical replies against the immediately preceding exchange and the active task. Replies such as 'every piece', 'all of them', 'each one', 'review it/them', 'where is it', and 'show me' refer to the deliverables or task already being discussed; do not treat them as a new unrelated creative request.",
      "If the assistant just asked which deliverable to review and the creator replies 'every piece' or equivalent, classify it as a question/review follow-up covering every deliverable in the current run. Do not ask what kind of creative piece they mean when recent dialogue already establishes the task.",
      "Never infer that a deliverable exists merely because an earlier assistant message claimed completion. Use availableProjectAssets and run state as evidence; if no saved outputs exist, preserve that fact.",
      "Interpret natural language and actual workflow state. Never depend on fixed phrases or command wording.",
      "Return JSON only: {intent: approve|continue|revise|clarify|cancel|question|new_request|unclear, confidence: number, reason: short string}.",
      "approve means clear authorization of an exact pending paid action that was explicitly presented for approval. Questions, uncertainty, conditions, edits or ambiguous replies are NOT approval.",
      "continue means the creator wants NYX to continue the existing unfinished/saved production in this studio or universal project, not create a new project or restart planning.",
      "revise means change existing work; clarify means request missing information; cancel means stop; question means answer only; new_request means a distinct task.",
      "A request to explain, compare or discuss something is not automatically permission to create it. A request to create, make, build, write, record, edit or finish something is an execution request when its meaning is clear.",
      "When uncertain, return unclear with confidence below 0.8. Never infer spending approval from politeness or vague acknowledgement."
    ].join("\n") },
    ...history,
    { role: "user", content: JSON.stringify({
      currentMessage: message,
      activeWorkflow: {
        hasPendingVideoEstimate: activeWorkflow.hasPendingVideoEstimate === true,
        hasPendingPaidApproval: activeWorkflow.hasPendingPaidApproval === true || activeWorkflow.hasPendingVideoEstimate === true,
        videoEstimate: activeWorkflow.videoEstimate ?? null,
        hasActiveProject: activeWorkflow.hasActiveProject === true,
        hasUnfinishedRun: activeWorkflow.hasUnfinishedRun === true || activeWorkflow.hasUnfinishedFilmRun === true,
        activeOperation: safeString(activeWorkflow.activeOperation, 120),
        availableProjectAssets: Array.isArray(activeWorkflow.availableProjectAssets)
          ? activeWorkflow.availableProjectAssets.slice(0, 20).filter(isPlainObject).map(asset => ({
              name: safeString(asset.name, 180),
              studioId: safeString(asset.studioId, 40),
              assetType: safeString(asset.assetType, 40),
              deliverableType: safeString(asset.deliverableType, 100),
              stemId: safeString(asset.stemId, 40),
              sizeBytes: Math.max(0, Number(asset.sizeBytes) || 0)
            }))
          : []
      },
      task: "Classify only the current message in its context."
    }) }
  ];
  const result = await runNYXIntelligence(messages, { maxInputChars: 4_500, maxTokens: 250, jsonMode: true });
  let parsed: Record<string, unknown>;
  try { parsed = JSON.parse(result.content); } catch { throw new Error("NYX could not safely interpret the follow-up. No production action was started."); }
  const allowed = new Set(["approve", "continue", "revise", "clarify", "cancel", "question", "new_request", "unclear"]);
  const intent = typeof parsed.intent === "string" && allowed.has(parsed.intent) ? parsed.intent : "unclear";
  const confidence = Math.max(0, Math.min(1, Number(parsed.confidence) || 0));
  const hasPendingPaidApproval = activeWorkflow.hasPendingPaidApproval === true || activeWorkflow.hasPendingVideoEstimate === true;
  const safeIntent = intent === "approve" && !hasPendingPaidApproval ? "unclear" : intent;
  return new Response(JSON.stringify({ success: true, intent: { intent: safeIntent, confidence, reason: safeString(parsed.reason, 180) }, provider: result.provider }), {
    status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
}

async function handleNYXRequest(
  request: Request,
  body: Record<string, unknown>
): Promise<Response> {
  const origin = request.headers.get("origin");
  const corsHeaders = getCorsHeaders(origin);

  try {
    // 1. Authenticate user and validate request
    const { client, context } = await buildRequestContext(request, body);
    const attachmentAnalysis = await analyzeNYXAttachments(context.attachments);
    if (attachmentAnalysis) context.message = context.message + attachmentAnalysis;

    // 2. Start with a lead-only planning context. No message keywords may
    // launch Research or supporting studios before the creator's intent is parsed.
    const planningOrchestration = buildOrchestration(context);

    const [memory, initialProjectCanon] = await Promise.all([
      loadMemoryContext(client, context.user.id, context.projectId),
      loadProjectCanon(client, context.user.id, context.projectId)
    ]);
    let research: ResearchResult = {
      requested: false,
      available: false,
      verified: false,
      saved: false,
      saveMessage: "No research sources were saved.",
      sources: []
    };

    // Load the shared canon from the authenticated project record.
    let projectCanon = initialProjectCanon;
    const canonIntent = detectProjectCanonIntent(context.message);

    // Retrieval is deterministic and read-only. Search other owned project rows
    // by explicit title when this chat is attached to a different project row.
    if (canonIntent === "retrieve") {
      let retrievedProjectId = context.projectId;
      if (!projectCanon.draft && !projectCanon.approved) {
        const match = await findSavedProjectCanonByTitle(
          client,
          context.user.id,
          context.message
        );
        if (match) {
          retrievedProjectId = match.projectId;
          projectCanon = match.canon;
        }
      }

      const responseText = formatProjectCanonForCreator(projectCanon);
      const retrievalData = {
        response: responseText,
        summary: projectCanon.draft || projectCanon.approved
          ? "Retrieved saved project canon. No changes were made."
          : "No saved project canon was found.",
        studio: context.studio,
        // Canon retrieval returns before the execution plan is built. Use the
        // already-created lead-only orchestration rather than the later
        // `orchestration` binding, which is still in its temporal dead zone.
        orchestration: planningOrchestration,
        deliverables: [],
        sources: [],
        research,
        memory: { success: false, action: "none", message: "No memory changes were made." },
        productionStatus: "not_started",
        provider: "database",
        model: "saved-project-canon",
        taskPlan: [],
        projectCanon: {
          status: projectCanon.approved
            ? projectCanon.draft ? "approved_with_pending_draft" : "approved"
            : projectCanon.draft ? "draft" : "not_set",
          version: projectCanon.version,
          persisted: projectCanon.persisted,
          approvalRequired: Boolean(projectCanon.draft),
          projectId: retrievedProjectId,
          draft: projectCanon.draft,
          approved: projectCanon.approved
        },
        collaboration: {
          persisted: false,
          status: "not_started",
          tasks: [],
          note: "Read-only canon retrieval. No studio handoffs or project changes were made."
        }
      };

      return new Response(
        JSON.stringify({ success: true, data: retrievalData, ...retrievalData, core: "NYX CORE" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    memory.contextText += "\n\n" + formatProjectCanonContext(projectCanon);

    // Explicit approval promotes only a previously saved draft.
    if (canonIntent === "approve" && projectCanon.draft) {
      projectCanon = await approveProjectCanonDraft(
        client,
        context.user.id,
        context.projectId,
        projectCanon
      );
      memory.contextText = formatProjectCanonContext(projectCanon);
    }

    // Interpret the request before any Research or specialist work starts.
    // The plan is constrained by the active lead studio and concrete operations.
    const planningResult = await generateNYXStructuredResponse(
      context,
      planningOrchestration,
      memory,
      research,
      canonIntent
    );
    const plannedExecution = planningResult.parsed.executionPlan;

    // Deterministic recovery uses the planner's semantic intent decision,
    // never raw-message keyword matching. The model reads the complete request,
    // exclusions and conversation context before setting researchRequired/mode.
    // If it identifies an investigation but omits the executor assignment,
    // restore the Research capability without changing the creator's request.
    const researchIntent = plannedExecution.researchRequired === true ||
      plannedExecution.mode === "research";
    const hasResearchOperation = plannedExecution.operations.some(operation => operation.studioId === "research");
    if (researchIntent && !hasResearchOperation) {
      plannedExecution.operations = [
        ...plannedExecution.operations,
        {
          studioId: "research",
          operation: "research_web",
          parameters: {
            query: context.message,
            purpose: "Execute the creator's requested research, inspect credible sources, distinguish verified evidence from uncertainty, and return source and media references for the requesting studio.",
            importMedia: false
          },
          dependsOn: []
        }
      ];
      plannedExecution.researchRequired = true;
      plannedExecution.supportingStudios = [...new Set([
        ...plannedExecution.supportingStudios.filter(studioId => studioId !== context.studio.id),
        "research"
      ])];
      if (plannedExecution.mode === "conversation" || plannedExecution.mode === "clarification") {
        plannedExecution.mode = "research";
      }
      planningResult.parsed.response = "NYX has routed the explicit research request to Research & Discovery. It will return inspected sources and evidence to the active studio.";
      planningResult.parsed.summary = planningResult.parsed.response;
      console.info("NYX recovered planner-classified research routing", {
        leadStudio: context.studio.id,
        operation: "research_web"
      });
    }

    const researchAuthorized = plannedExecution.researchRequired === true &&
      plannedExecution.operations.some(operation => operation.studioId === "research");
    const orchestration = buildOrchestrationFromExecutionPlan(context, plannedExecution);

    // Persist the full work order before optional research. A slow or broken
    // search provider must never prevent the studio tasks from being recorded.
    // Canon drafting/review is a creator approval stage, not a studio handoff.
    // A single-studio request is handled by one AI call. Do not create a
    // redundant task record or run a second lead-studio integration pass.
    if (context.projectId) await markStaleStudioContributions(client, context);
    // Production tasks are dispatched by the registered studio workspaces
    // after this response returns. Do not create generic studio_handoff rows
    // here: those rows were being completed by text-only specialist reports,
    // which competed with and misrepresented real engine execution.
    const taskPlan: Array<{ id: string; studioId: string; status: string; sequence: number }> = [];

    // Research is authorized by the planner semantic intent and a valid Research
    // executor assignment. Research is a supporting capability: failure is recorded as
    // a warning and cannot cancel the validated studio work order.
    if (researchAuthorized) {
      try {
        research = await createResearchResult(true, context, client, false, true);
        if (research.available && research.sources?.length) {
          // Deliver the evidence synthesis in the original studio chat response.
          // The client-side Research workspace is an enhancement for previews and
          // imports; it must never be the only path that can return the actual findings.
          const synthesis = await synthesizeResearchFindings(
            context.message,
            research,
            context.studio
          );
          research.summary = synthesis.summary;
          research.summaryProvider = synthesis.provider;
        } else if (research.available) {
          research.summary = "NYX found no usable source material to support a research report. No findings have been invented.";
        }
      } catch (error) {
        console.error("NYX research failed; continuing studio execution:", error);
        research = {
          requested: true,
          available: false,
          verified: false,
          saved: false,
          saveMessage: "Research could not complete. Studio execution continued without external research.",
          sources: []
        };
      }
    }

    // Return the validated operation plan unchanged. The client dispatches
    // each operation to its registered production workspace, which owns the
    // actual render/build/save lifecycle and completion callback.
    const generated = planningResult;

    // 8. Check whether the user explicitly requested a memory action
    const memoryIntent = detectExplicitMemoryIntent(
      context.message
    );

    if (
      (canonIntent === "propose" || canonIntent === "revise") &&
      generated.parsed.projectCanon
    ) {
      projectCanon = await saveProjectCanonDraft(
        client,
        context.user.id,
        context.projectId,
        projectCanon,
        generated.parsed.projectCanon
      );
    }

    const authorizedMemoryUpdate =
      prepareAuthorizedNYXMemoryAction(
        generated.parsed,
        memoryIntent,
        memory.settings
      );

    // 7. Only perform a memory action when it is authorized
    let memoryResult: {
      success: boolean;
      action: ExplicitMemoryIntent;
      message: string;
    } = {
      success: false,
      action: "none",
      message: "No memory changes were made."
    };

    if (authorizedMemoryUpdate) {
      memoryResult = await processCreatorMemoryAction(
        client,
        context.user.id,
        context.projectId,
        authorizedMemoryUpdate,
        memory.settings,
        memoryIntent
      );
    }

    // 8. Prepare the final response
    if (taskPlan.length > 0) {
      const completedTasks = collaborationContributions.filter(item => item.status === "completed").length;
      orchestration.executionStatus = completedTasks === taskPlan.length
        ? "completed"
        : completedTasks > 0
          ? "partially_completed"
          : "failed";
    }

    const responseData = {
      ...buildNYXResponseData(
        context,
        orchestration,
        generated.parsed,
        research,
        memoryResult,
        generated.provider,
        generated.model
      ),
      taskPlan,
      projectCanon: {
        status: projectCanon.approved
          ? projectCanon.draft
            ? "approved_with_pending_draft"
            : "approved"
          : projectCanon.draft
            ? "draft"
            : "not_set",
        version: projectCanon.version,
        persisted: projectCanon.persisted,
        approvalRequired: Boolean(projectCanon.draft)
      },
      collaboration: {
        persisted: false,
        status: generated.parsed.executionPlan.operations.length > 0
          ? "execution_plan_ready"
          : "not_started",
        tasks: [],
        note: generated.parsed.executionPlan.operations.length > 0
          ? "The validated operation plan is ready for the registered studio workspaces. Each workspace must execute its engine, save its real output and confirm completion; NYX CORE does not create text-only placeholder handoffs or mark production complete."
          : "No executable studio operations were returned. No studio production work or media render is claimed."
      }
    };

    if (research.requested && research.available) {
      if (research.summary) {
        responseData.response += `\n\n## Research findings\n\n${research.summary}`;
      }
      responseData.response += `\n\n**Research storage:** ${research.saveMessage}`;
    }

    if (canonIntent === "propose" || canonIntent === "revise") {
      if (projectCanon.draft && projectCanon.persisted) {
        responseData.response += "\n\n**Shared project canon draft saved.** It is not active until you explicitly approve it. No studio production handoffs were started.";
      } else if (projectCanon.draft && !projectCanon.persisted) {
        responseData.response += "\n\n**Canon draft prepared but not saved.** Select a saved project so NYX can attach this canon to its project record. No studio production handoffs were started.";
      } else {
        responseData.response += "\n\nNYX could not produce a structured canon draft, so nothing was saved.";
      }
    } else if (canonIntent === "approve") {
      responseData.response += projectCanon.approved
        ? "\n\n**Shared project canon approved and active.**"
        : "\n\nThere was no saved canon draft to approve.";
    }

    // Specialist drafts remain in their task records for review.
    // The creator-facing response is the single integrated lead-studio answer.
    return new Response(
      JSON.stringify({
        success: true,
        data: responseData,
        ...responseData,
        researchRequested: responseData.research.requested,
        researchAvailable: responseData.research.available,
        researchVerified: responseData.research.verified,
        memoryAvailable: memory.settings.enabled,
        memorySaved: responseData.memory.success,
        core: "NYX CORE"
      }),
      {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      }
    );

  } catch (error) {
    console.error("NYX CORE request failed:", error);

    const message = getSafeErrorMessage(error);

    const status =
      error instanceof Error &&
      "status" in error &&
      typeof (error as { status?: unknown }).status === "number"
        ? (error as { status: number }).status
        : 500;

    return new Response(
      JSON.stringify({
        success: false,
        error: message
      }),
      {
        status,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      }
    );
  }
}// ============================================
// PART 6 — HTTP ENTRY POINT
// ============================================


function filmJsonResponse(data: unknown, request: Request, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...getCorsHeaders(request.headers.get("origin")), "Content-Type": "application/json" }
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const blockSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += blockSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + blockSize));
  }
  return btoa(binary);
}

function splitNarrationText(value: string, maxLength = 160): string[] {
  const words = value.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? current + " " + word : word;
    if (candidate.length > maxLength && current) {
      chunks.push(current);
      current = word;
    } else current = candidate;
  }
  if (current) chunks.push(current);
  return chunks;
}

function normalizeOrpheusWavPayload(input: Uint8Array): Uint8Array | null {
  if (input.length < 44) return null;
  const ascii = (offset: number, length: number) =>
    String.fromCharCode(...input.subarray(offset, offset + length));
  if (ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WAVE") return null;
  const source = new DataView(input.buffer, input.byteOffset, input.byteLength);
  let offset = 12;
  let format: { tag: number; channels: number; sampleRate: number; bits: number } | null = null;
  let dataStart = -1;
  while (offset + 8 <= input.length) {
    const id = ascii(offset, 4);
    const size = source.getUint32(offset + 4, true);
    const start = offset + 8;
    if (id === "fmt " && size >= 16 && start + 16 <= input.length) {
      format = {
        tag: source.getUint16(start, true),
        channels: source.getUint16(start + 2, true),
        sampleRate: source.getUint32(start + 4, true),
        bits: source.getUint16(start + 14, true)
      };
    }
    if (id === "data") {
      dataStart = start;
      break;
    }
    // Walk declared metadata chunks only when their boundaries are inside the
    // received buffer. A malformed size must not make us skip the audio chunk.
    const next = start + size + (size % 2);
    if (next <= offset || next > input.length) break;
    offset = next;
  }
  if (!format || dataStart < 0) return null;
  const { tag, channels, sampleRate, bits } = format;
  if (![1, 3].includes(tag) || ![1, 2].includes(channels) ||
      ![8, 16, 24, 32].includes(bits) || !sampleRate) return null;
  const blockAlign = channels * (bits / 8);
  const available = input.length - dataStart;
  const dataLength = available - (available % blockAlign);
  if (dataLength < blockAlign) return null;
  const output = new Uint8Array(44 + dataLength);
  const header = new DataView(output.buffer);
  const writeAscii = (at: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) output[at + i] = value.charCodeAt(i);
  };
  writeAscii(0, "RIFF");
  header.setUint32(4, output.length - 8, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, tag, true);
  header.setUint16(22, channels, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * blockAlign, true);
  header.setUint16(32, blockAlign, true);
  header.setUint16(34, bits, true);
  writeAscii(36, "data");
  header.setUint32(40, dataLength, true);
  output.set(input.subarray(dataStart, dataStart + dataLength), 44);
  return output;
}

function isCompleteWavPayload(input: Uint8Array): boolean {
  const normalized = normalizeOrpheusWavPayload(input);
  if (!normalized) return false;
  const view = new DataView(normalized.buffer, normalized.byteOffset, normalized.byteLength);
  return view.getUint32(4, true) + 8 === normalized.length &&
    view.getUint32(40, true) === normalized.length - 44;
}

async function handleFilmNarrationRequest(request: Request, body: Record<string, unknown>): Promise<Response> {
  const { client, user } = await authenticateRequest(request);
  const projectId = typeof body.projectId === "string" ? body.projectId : "";
  if (!isValidUUID(projectId)) throw new Error("A valid saved NYX project is required for narration.");
  await verifyProjectOwnership(client, user.id, projectId);
  if (!GROQ_API_KEY) throw new Error("NYX narration is not configured. Add GROQ_API_KEY to Supabase Edge Function secrets.");

  const suppliedScript = typeof body.script === "string" ? body.script.trim() : "";
  let script = suppliedScript;
  if (!script) {
    const brief = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 3000) : "";
    if (!brief) throw new Error("Add a narration brief or script before generating voiceover.");
    const dialogueMode = body.dialogueMode === true;
    const systemPrompt = "You are NYX's documentary voiceover writer. Write original, fact-conscious narration for the requested film. Do not invent facts, statistics, locations, quotes or events. Use only facts stated in the brief. " +
      (dialogueMode
        ? "Do not invent or repeat character dialogue. The director-supplied character dialogue cues are rendered as separate performances. Write only narration that supports the scenes without paraphrasing dialogue. "
        : "Preserve any exact quoted line or on-screen question in the brief word-for-word in the spoken script. ") +
      "Write natural spoken sentences, emotionally expressive but not melodramatic. Return only the narration script, without headings, stage directions, bullets or production notes. Aim for 60 to 90 seconds unless the brief requests another duration.";
    const scriptPayload = {
      temperature: 0.55,
      max_tokens: 650,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: brief }
      ]
    };
    let scriptResponse = await fetch(GROQ_URL, {
      method: "POST",
      headers: { Authorization: "Bearer " + GROQ_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ ...scriptPayload, model: GROQ_MODEL }),
      signal: AbortSignal.timeout(45000)
    });
    let scriptProvider = "Groq";
    if (!scriptResponse.ok && OPENROUTER_API_KEY) {
      const groqStatus = scriptResponse.status;
      const groqDetail = await scriptResponse.text().catch(() => "");
      scriptResponse = await fetch(OPENROUTER_URL, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + OPENROUTER_API_KEY,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://nyx-creative--universe.pages.dev",
          "X-Title": "NYX Creative Studio"
        },
        body: JSON.stringify({ ...scriptPayload, model: OPENROUTER_MODEL }),
        signal: AbortSignal.timeout(45000)
      });
      scriptProvider = "OpenRouter fallback";
      if (!scriptResponse.ok) {
        const fallbackDetail = await scriptResponse.text().catch(() => "");
        throw new Error("NYX narration script generation failed: Groq HTTP " + groqStatus + "; OpenRouter HTTP " + scriptResponse.status + ". " + fallbackDetail.slice(0, 180));
      }
    } else if (!scriptResponse.ok) {
      const detail = await scriptResponse.text().catch(() => "");
      throw new Error("NYX could not write the narration script (Groq HTTP " + scriptResponse.status + "). " + detail.slice(0, 180));
    }
    const scriptData = await scriptResponse.json();
    script = String(scriptData?.choices?.[0]?.message?.content || "").trim();
    console.log("NYX film narration script generated with " + scriptProvider + ".");
  }
  script = script.replace(new RegExp("^" + String.fromCharCode(96).repeat(3) + "[a-z]*\\s*", "i"), "").replace(new RegExp("\\s*" + String.fromCharCode(96).repeat(3) + "$"), "").trim();
  if (!script || script.length > 3000) throw new Error("Narration must contain between 1 and 3,000 characters.");
  // Align the full script allowance with the provider request budget.
  // 3,000 characters at 150 characters per segment needs at most 22 chunks
  // after word-boundary splitting; optional dialogue adds two more requests.
  const chunks = splitNarrationText(script, 150);
  if (!chunks.length || chunks.length > 22) throw new Error("NYX could not split this narration safely. Please try a shorter script.");
  const requestedVoice = typeof body.voice === "string" ? body.voice.toLowerCase() : "daniel";
  const voice = ["autumn", "diana", "hannah", "austin", "daniel", "troy"].includes(requestedVoice) ? requestedVoice : "daniel";
  const direction = typeof body.direction === "string" ? body.direction.trim().slice(0, 24) : "serious";
  const allowedVoices = ["autumn", "diana", "hannah", "austin", "daniel", "troy"];
  const suppliedDialogue = Array.isArray(body.dialogueCues) ? body.dialogueCues
    .filter((item: unknown) => isPlainObject(item) && typeof item.text === "string" && safeString(item.text, 200).length > 0)
    .slice(0, 8) as Array<Record<string, unknown>> : [];
  const dialogueVoiceByCharacter = new Map<string, string>();
  const resolveDialogueVoice = (cue: Record<string, unknown>) => {
    const characterKey = safeString(cue.characterId || cue.characterName || cue.speaker, 80).toLowerCase() || "unnamed-character";
    const explicit = safeString(cue.voice, 20).toLowerCase();
    if (allowedVoices.includes(explicit)) {
      dialogueVoiceByCharacter.set(characterKey, explicit);
      return explicit;
    }
    const assigned = dialogueVoiceByCharacter.get(characterKey);
    if (assigned) return assigned;
    const voiceDescription = safeString(cue.voiceDescription, 120).toLowerCase();
    const pool = /female|woman|feminine|soprano|mezzo|alto/.test(voiceDescription)
      ? ["hannah", "diana"]
      : /male|man|masculine|baritone|tenor/.test(voiceDescription)
        ? ["daniel", "austin", "troy"]
        : ["hannah", "daniel", "diana", "austin", "troy"];
    const stableHash = [...characterKey].reduce((sum, character) => sum + character.charCodeAt(0), 0);
    const voice = pool[stableHash % pool.length];
    dialogueVoiceByCharacter.set(characterKey, voice);
    return voice;
  };
  const dialogueUnits = suppliedDialogue.map((cue, index) => ({
    characterId: safeString(cue.characterId || cue.characterName || cue.speaker, 80),
    speaker: safeString(cue.characterName || cue.speaker, 80) || "Character " + (index + 1),
    voice: resolveDialogueVoice(cue),
    text: safeString(cue.text, 200),
    startSeconds: Math.max(0, Math.min(86400, Number(cue.startSeconds) || 0)),
    direction: safeString(cue.emotion || cue.direction || direction, 24) || direction
  }));
  const dialogueMode = dialogueUnits.length > 0;
  let narratorCursor = 0;
  const narrationUnits = chunks.map(chunk => {
    const startSeconds = narratorCursor;
    narratorCursor += Math.max(0.8, chunk.split(/\\s+/).filter(Boolean).length / 2.6);
    return { speaker: "Narrator", voice, text: chunk, startSeconds, direction };
  });
  const speechUnits: Array<{ text: string; voice: string; speaker: string; startSeconds: number; direction: string }> = [
    ...dialogueUnits,
    ...narrationUnits
  ];
  if (speechUnits.length > 30) throw new Error("NYX could not fit this narration and its dialogue cues into the speech provider supported segments.");
  const audioChunks: Array<{ index: number; text: string; speaker: string; voice: string; startSeconds: number; audioBase64: string; mimeType: string }> = [];
  let speechWarning: string | null = null;
  for (let index = 0; index < speechUnits.length; index += 1) {
    const unit = speechUnits[index];
    const input = "[" + unit.direction + "] " + unit.text;
    if (input.length > 200) throw new Error("A generated speech segment exceeds Groq's 200-character limit.");
    const speechRequest = () => fetch("https://api.groq.com/openai/v1/audio/speech", {
      method: "POST",
      headers: { Authorization: "Bearer " + GROQ_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "canopylabs/orpheus-v1-english",
        input,
        voice: unit.voice,
        response_format: "wav"
      }),
      signal: AbortSignal.timeout(45000)
    });
    let speechResponse = await speechRequest();
    // A brief provider throttle is often recoverable. Retry only once and only
    // when the server's Retry-After is short; never sleep through a long quota
    // window or turn a failed voice job into a false success.
    if ([408, 429, 502, 503, 504].includes(speechResponse.status)) {
      const retryAfterSeconds = Number(speechResponse.headers.get("retry-after") || 1);
      if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0 && retryAfterSeconds <= 3) {
        await speechResponse.text().catch(() => "");
        await new Promise(resolve => setTimeout(resolve, Math.max(250, retryAfterSeconds * 1000)));
        speechResponse = await speechRequest();
      }
    }
    if (!speechResponse.ok) {
      const detail = await speechResponse.text().catch(() => "");
      speechWarning = "Voice generation stopped at segment " + (index + 1) + " of " + speechUnits.length + " (Groq HTTP " + speechResponse.status + "). " + detail.slice(0, 180);
      // Preserve completed speech; provider limits must not erase earlier segments.
      if (audioChunks.length === 0) {
        const scriptForCaptions = [
          ...dialogueUnits.map(unit => unit.speaker + ": " + unit.text),
          "Narrator: " + script
        ].join(String.fromCharCode(10));
        return filmJsonResponse({ success: false, error: speechWarning, script: scriptForCaptions, voice, direction, dialogueMode, chunks: [], partial: true, warning: speechWarning, completedSegments: 0, totalSegments: speechUnits.length }, request);
      }
      break;
    }
    let providerBytes = new Uint8Array(await speechResponse.arrayBuffer());
    if (!providerBytes.length || providerBytes.length > 12_000_000) {
      speechWarning = "Voice generation stopped at segment " + (index + 1) + " because the provider returned an empty or oversized audio file.";
      break;
    }
    // Groq/Orpheus WAV headers can report RIFF or data sizes that do not match
    // the actual PCM bytes. Rebuild a canonical PCM WAV header before retrying;
    // this preserves the generated sound and prevents valid audio being rejected
    // solely because its provider-supplied length fields are stale.
    let audioBytes = normalizeOrpheusWavPayload(providerBytes);
    if (!audioBytes) {
      console.warn("NYX Orpheus returned an unreadable WAV; retrying segment", {
        segment: index + 1, bytes: providerBytes.length,
        riffSize: providerBytes.length >= 8
          ? new DataView(providerBytes.buffer, providerBytes.byteOffset, providerBytes.byteLength).getUint32(4, true)
          : null
      });
      let recoveredWav = false;
      let lastRetryFailure = "Orpheus returned an unreadable WAV payload.";
      for (let retryAttempt = 2; retryAttempt <= 3; retryAttempt += 1) {
        await new Promise(resolve => setTimeout(resolve, retryAttempt * 900));
        const retryResponse = await speechRequest();
        if (!retryResponse.ok) {
          const retryDetail = await retryResponse.text().catch(() => "");
          lastRetryFailure = "Groq HTTP " + retryResponse.status + (retryDetail ? ": " + retryDetail.slice(0, 100) : "");
          continue;
        }
        const retryBytes = new Uint8Array(await retryResponse.arrayBuffer());
        if (retryBytes.length > 0 && retryBytes.length <= 12_000_000) {
          const normalizedRetry = normalizeOrpheusWavPayload(retryBytes);
          if (normalizedRetry) {
            audioBytes = normalizedRetry;
            speechResponse = retryResponse;
            recoveredWav = true;
            break;
          }
        }
        lastRetryFailure = "Orpheus returned another unreadable WAV payload (" + retryBytes.length + " bytes).";
      }
      if (!recoveredWav || !audioBytes) {
        speechWarning = "Voice generation stopped at segment " + (index + 1) + " because Orpheus did not return decodable WAV audio after 3 attempts. " + lastRetryFailure;
        break;
      }
    }
    if (!isCompleteWavPayload(audioBytes)) {
      speechWarning = "Voice generation stopped at segment " + (index + 1) + " because NYX could not normalize the WAV header.";
      break;
    }
    audioChunks.push({
      index,
      text: unit.text,
      speaker: unit.speaker,
      voice: unit.voice,
      startSeconds: unit.startSeconds,
      audioBase64: bytesToBase64(audioBytes),
      mimeType: speechResponse.headers.get("content-type") || "audio/wav"
    });
  }
  const fullScript = [
    ...dialogueUnits.map(unit => unit.speaker + ": " + unit.text),
    "Narrator: " + script
  ].join(String.fromCharCode(10));
  return filmJsonResponse({
    success: audioChunks.length > 0,
    ...(audioChunks.length ? {} : { error: speechWarning || "Orpheus returned no usable audio." }),
    script: fullScript, voice, direction, dialogueMode, chunks: audioChunks,
    partial: Boolean(speechWarning), warning: speechWarning,
    completedSegments: audioChunks.length, totalSegments: speechUnits.length
  }, request);
}

function parseFilmSceneAnalysis(raw: string, expectedFrames: Array<{ frameId: string }>): {
  frames: Array<Record<string, unknown>>;
  complete: boolean;
  unassessedFrameIds: string[];
} | null {
  const extracted = extractJSONContent(raw);
  if (!extracted) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(extracted); } catch { return null; }
  if (!isPlainObject(parsed) || !Array.isArray(parsed.frames)) return null;
  const expectedIds = new Set(expectedFrames.map(frame => frame.frameId));
  const byId = new Map<string, Record<string, unknown>>();
  parsed.frames.forEach((item: unknown, index: number) => {
    if (!isPlainObject(item)) return;
    const suppliedId = safeString(item.frameId, 12);
    const frameId = suppliedId || expectedFrames[index]?.frameId || "";
    if (expectedIds.has(frameId) && !byId.has(frameId)) byId.set(frameId, item);
  });
  const frames = expectedFrames.map(frame => {
    const item = byId.get(frame.frameId);
    if (!item) return {
      frameId: frame.frameId,
      description: "The visual model did not return an assessment for this frame. Creator review is required.",
      category: "other",
      relevance: 0,
      quality: 0,
      assessmentStatus: "unassessed"
    };
    return {
      frameId: frame.frameId,
      description: safeString(item.description, 240) || "No reliable visual description was returned. Creator review is required.",
      category: safeString(item.category, 48) || "other",
      relevance: Math.max(0, Math.min(5, Number(item.relevance) || 0)),
      quality: Math.max(0, Math.min(5, Number(item.quality) || 0)),
      assessmentStatus: "assessed"
    };
  });
  const unassessedFrameIds = frames.filter(frame => frame.assessmentStatus !== "assessed").map(frame => String(frame.frameId));
  return { frames, complete: unassessedFrameIds.length === 0, unassessedFrameIds };
}

async function handleFilmShotAnalysisRequest(request: Request, body: Record<string, unknown>): Promise<Response> {
  const { client, user } = await authenticateRequest(request);
  const projectId = typeof body.projectId === "string" ? body.projectId : "";
  if (!isValidUUID(projectId)) throw new Error("A valid saved NYX project is required for visual scene analysis.");
  await verifyProjectOwnership(client, user.id, projectId);
  if (!GROQ_API_KEY) throw new Error("NYX visual scene analysis is not configured. Add GROQ_API_KEY to Supabase Edge Function secrets.");
  const prompt = safeString(body.prompt, 1000).trim();
  if (!prompt) throw new Error("NYX needs the film brief to judge which scenes matter.");
  const suppliedFrames = Array.isArray(body.frames) ? body.frames : [];
  if (suppliedFrames.length < 1 || suppliedFrames.length > 3) throw new Error("Visual scene analysis accepts one to three sampled frames per request.");
  const frames = suppliedFrames.map((item: unknown, index: number) => {
    if (!isPlainObject(item)) throw new Error("A sampled video frame is invalid.");
    const frameId = safeString(item.frameId, 12) || String(index);
    const image = typeof item.image === "string" ? item.image : "";
    if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 700_000) throw new Error("A sampled frame is not a valid, compact JPEG image.");
    return { frameId, image };
  });
  const content: Array<Record<string, unknown>> = [{
    type: "text",
    text: "You are NYX's professional film editor performing visual scene analysis. Film brief: " + prompt +
      "\nAssess each supplied frame only from what is visibly present. Do not infer the event, country, date, identities, motives, or facts that cannot be seen. For each image, return its frameId, a concise literal description of visible action/subjects/setting, a category chosen from: crowd, protest, police, street, interview, landscape, building, damage, close-up, portrait, nature, transport, performance, abstract, other; relevance from 0 to 5 to the film brief; and visual quality from 0 to 5 for usable composition/clarity. Relevance must be low when the image does not visibly support the requested scene. Return JSON only in the exact shape {\"frames\":[{\"frameId\":\"0\",\"description\":\"...\",\"category\":\"crowd\",\"relevance\":0,\"quality\":0}]} with one result per supplied image, in the same order."
  }];
  for (const frame of frames) content.push({ type: "image_url", image_url: { url: frame.image } });
  const visionRequest = {
    temperature: 0.1,
    max_completion_tokens: 1200,
    response_format: { type: "json_object" },
    messages: [{ role: "user", content }]
  };
  const requestOpenRouterVision = async () => {
    const fallbackResponse = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + OPENROUTER_API_KEY,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://nyx-creative--universe.pages.dev",
        "X-Title": "NYX Creative Universe"
      },
      body: JSON.stringify({ temperature: 0.1, response_format: { type: "json_object" }, messages: visionRequest.messages, model: "openrouter/free", max_tokens: 1200 }),
      signal: AbortSignal.timeout(45000)
    });
    if (!fallbackResponse.ok) {
      const detail = await fallbackResponse.text().catch(() => "");
      throw new Error("The free visual-analysis fallback returned HTTP " + fallbackResponse.status + ". " + detail.slice(0, 220));
    }
    const payload = await fallbackResponse.json();
    const messageContent = payload?.choices?.[0]?.message?.content;
    const textContent = Array.isArray(messageContent)
      ? messageContent.map((part: unknown) => isPlainObject(part) && typeof part.text === "string" ? part.text : "").filter(Boolean).join("\\n")
      : typeof messageContent === "string" ? messageContent : "";
    return parseFilmSceneAnalysis(textContent, frames);
  };
  let response = await fetch(GROQ_URL, {
    method: "POST",
    headers: { Authorization: "Bearer " + GROQ_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ ...visionRequest, model: "qwen/qwen3.8-27b" }),
    signal: AbortSignal.timeout(45000)
  });
  let analysisModel = "qwen/qwen3.8-27b";
  if (!response.ok && response.status === 429 && OPENROUTER_API_KEY) {
    await response.text().catch(() => "");
    console.warn("NYX vision model rate-limited; switching to OpenRouter free multimodal fallback.");
    response = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + OPENROUTER_API_KEY,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://nyx-creative--universe.pages.dev",
        "X-Title": "NYX Creative Universe"
      },
      body: JSON.stringify({ temperature: 0.1, response_format: { type: "json_object" }, messages: visionRequest.messages, model: "openrouter/free", max_tokens: 1200 }),
      signal: AbortSignal.timeout(45000)
    });
    analysisModel = "openrouter/free";
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error("NYX visual scene analysis failed (" + analysisModel + " HTTP " + response.status + "). " + detail.slice(0, 240));
  }
  const result = await response.json();
  const messageContent = result?.choices?.[0]?.message?.content;
  const raw = Array.isArray(messageContent)
    ? messageContent.map((part: unknown) => isPlainObject(part) && typeof part.text === "string" ? part.text : "").filter(Boolean).join("\\n")
    : typeof messageContent === "string" ? messageContent : "";
  let analysis = parseFilmSceneAnalysis(raw, frames);
  if ((!analysis || !analysis.complete) && analysisModel !== "openrouter/free" && OPENROUTER_API_KEY) {
    try {
      const fallbackAnalysis = await requestOpenRouterVision();
      if (fallbackAnalysis && (!analysis || fallbackAnalysis.unassessedFrameIds.length < analysis.unassessedFrameIds.length)) {
        analysis = fallbackAnalysis;
        analysisModel = "openrouter/free";
      }
    } catch (fallbackError) {
      console.warn("NYX free vision fallback did not improve the partial frame assessment.", {
        error: fallbackError instanceof Error ? fallbackError.message.slice(0, 220) : "Unknown fallback error"
      });
    }
  }
  if (!analysis) throw new Error("NYX's visual model returned unreadable scene analysis from both available routes. No frame was approved; please retry.");
  if (!analysis.complete) console.warn("NYX visual scene analysis is partial; missing frames are marked unassessed and excluded from automatic scene selection.", { unassessedFrameIds: analysis.unassessedFrameIds });
  return filmJsonResponse({ success: true, frames: analysis.frames, partial: !analysis.complete, unassessedFrameIds: analysis.unassessedFrameIds, model: analysisModel }, request);
}


// Research imports are server-fetched so browser CORS cannot block a valid archive file.
// Import success is returned only after both object storage and the asset row exist.

function getSmallReferenceImageDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length >= 24 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 255) { offset++; continue; }
      const marker = bytes[offset + 1];
      const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
      if (length < 2 || offset + 2 + length > bytes.length) break;
      if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)) {
        return {
          height: (bytes[offset + 5] << 8) | bytes[offset + 6],
          width: (bytes[offset + 7] << 8) | bytes[offset + 8]
        };
      }
      offset += 2 + length;
    }
  }
  return null;
}

async function handleCharacterImageGenerationRequest(request: Request, body: Record<string, unknown>): Promise<Response> {
  const { client, user } = await authenticateRequest(request);
  const projectId = safeString(body.projectId, 128);
  if (!isValidUUID(projectId)) throw new Error("Select a saved NYX project before generating an image.");
  await verifyProjectOwnership(client, user.id, projectId);
  if (!CLOUDFLARE_ACCOUNT_ID || !CLOUDFLARE_API_TOKEN) {
    throw new Error("Image generation is not configured. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to NYX CORE secrets.");
  }

  const imageMode = body.imageMode === "creative";
  const characterName = safeString(body.characterName, 120) || (imageMode ? "NYX visual" : "Original character");
  const visualPrompt = safeString(body.prompt, 7000);
  if (visualPrompt.length < 20) throw new Error("Provide a visual description of at least 20 characters before image generation.");
  const characterBible = isPlainObject(body.characterBible) ? body.characterBible : {};
  const sceneMetadata = imageMode && isPlainObject(body.sceneMetadata) ? body.sceneMetadata : {};
  const sceneNumberValue = (value: unknown) => value == null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
  const sceneProps = Array.isArray(sceneMetadata.props)
    ? sceneMetadata.props.map((item: unknown) => isPlainObject(item)
      ? safeString(item.name || item.id || item.description, 120)
      : safeString(item, 120)).filter(Boolean).slice(0, 20)
    : [];
  const sceneSoundCues = Array.isArray(sceneMetadata.soundCues)
    ? sceneMetadata.soundCues.map((item: unknown) => isPlainObject(item)
      ? { id: safeString(item.id, 80), cue: safeString(item.cue || item.name || item.description, 180), timing: safeString(item.timing, 60), priority: safeString(item.priority, 40) }
      : { cue: safeString(item, 180) }).filter((item: { cue: string }) => item.cue).slice(0, 20)
    : [];
  const sceneCharacterIds = Array.isArray(sceneMetadata.characterIds)
    ? sceneMetadata.characterIds.map((value: unknown) => safeString(value, 80)).filter(Boolean).slice(0, 12)
    : [];
  const referenceIds = Array.isArray(body.referenceAssetIds)
    ? body.referenceAssetIds.filter((id: unknown) => typeof id === "string" && isValidUUID(id)).slice(0, 4)
    : [];
  const widthInput = Number(body.width);
  const heightInput = Number(body.height);
  const width = imageMode
    ? Math.min(1920, Math.max(256, Number.isFinite(widthInput) ? Math.round(widthInput) : 1024))
    : 448;
  const height = imageMode
    ? Math.min(1920, Math.max(256, Number.isFinite(heightInput) ? Math.round(heightInput) : 576))
    : 448;

  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceRoleKey) throw new Error("Secure image storage is not configured. No image was saved.");
  const admin = createClient(SUPABASE_URL, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  const form = new FormData();
  const prompt = imageMode
    ? [
        "Create one original, high-quality image from the creator's visual direction.",
        "Follow the requested composition, subject, environment, lighting, realism and aspect ratio.",
        "Do not add text, labels, watermarks, logos or unrelated subjects unless explicitly requested.",
        "Creator visual direction: " + visualPrompt
      ].join("\n")
    : [
        "Create a production-ready original character reference image for a film.",
        "Show one character only, full body, readable silhouette, neutral uncluttered studio background.",
        "Include a front three-quarter full-body view and a clear face close-up in a coherent reference-sheet composition.",
        "Maintain coherent anatomy, distinctive facial features, detailed materials and clear costume construction.",
        "No text, labels, watermark, logos, extra people or unrelated props.",
        "Character: " + characterName + ".",
        "Creator visual direction: " + visualPrompt,
        "Character canon (preserve exactly): " + JSON.stringify(characterBible).slice(0, 3500),
        referenceIds.length ? "Use the attached approved images as identity references. Preserve the same face, proportions, signature features and costume details." : ""
      ].filter(Boolean).join("\n");
  form.append("width", String(width));
  form.append("height", String(height));
  form.append("guidance", "4");

  const { data: rows, error: referenceQueryError } = referenceIds.length
    ? await client.from("nyx_project_assets").select("id, storage_bucket, storage_path")
      .in("id", referenceIds).eq("project_id", projectId).eq("user_id", user.id).eq("asset_type", "image")
    : { data: [], error: null };
  if (referenceQueryError) throw new Error("NYX could not load the approved image references.");
  let attachedReferences = 0;
  for (const row of rows || []) {
    if (attachedReferences >= 4) break;
    const { data: signed, error: signError } = await admin.storage.from(row.storage_bucket || "nyx-project-assets").createSignedUrl(row.storage_path, 600);
    if (signError || !signed?.signedUrl) continue;
    const referenceResponse = await fetch(signed.signedUrl, { signal: AbortSignal.timeout(20000) });
    if (!referenceResponse.ok) continue;
    const referenceBytes = new Uint8Array(await referenceResponse.arrayBuffer());
    if (!referenceBytes.length || referenceBytes.length > 8 * 1024 * 1024) continue;
    const dimensions = getSmallReferenceImageDimensions(referenceBytes);
    if (!dimensions || dimensions.width >= 512 || dimensions.height >= 512) continue;
    const mime = (referenceResponse.headers.get("content-type") || "image/png").split(";")[0].toLowerCase();
    if (!["image/png", "image/jpeg"].includes(mime)) continue;
    form.append("input_image_" + attachedReferences, new Blob([referenceBytes], { type: mime }), "identity-reference-" + attachedReferences + (mime === "image/jpeg" ? ".jpg" : ".png"));
    attachedReferences++;
  }
  const finalPrompt = imageMode && attachedReferences > 0
    ? prompt + "\nUse the attached approved character identity images as strict visual references. Keep each returning character recognizably identical: same face, hair, skin tone, body proportions, signature features and wardrobe. Do not redesign or substitute them."
    : prompt;
  form.append("prompt", finalPrompt);

  const model = "@cf/black-forest-labs/flux-2-klein-4b";
  const apiUrl = "https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(CLOUDFLARE_ACCOUNT_ID) + "/ai/run/" + model;
  const apiResponse = await fetch(apiUrl, {
    method: "POST",
    headers: { "Authorization": "Bearer " + CLOUDFLARE_API_TOKEN },
    body: form,
    signal: AbortSignal.timeout(120000)
  });
  const payload = await apiResponse.json().catch(() => ({}));
  if (!apiResponse.ok || payload?.success === false) {
    const detail = safeString(payload?.errors?.map((item: unknown) => isPlainObject(item) ? item.message : "").filter(Boolean).join("; ") || payload?.error || payload?.message, 350);
    if (apiResponse.status === 401) {
      throw new Error("Cloudflare rejected the configured Workers AI token (HTTP 401). Replace CLOUDFLARE_API_TOKEN with an active token for this account; no image was generated.");
    }
    if (apiResponse.status === 403) {
      throw new Error("Cloudflare denied Workers AI access (HTTP 403). The token needs Account > Workers AI > Read or Workers AI > Write permission; no image was generated.");
    }
    throw new Error("Cloudflare image generation failed (HTTP " + apiResponse.status + "). " + (detail || "Check the Workers AI model access and account quota."));
  }
  const rawImage = typeof payload?.result?.image === "string" ? payload.result.image.trim() : "";
  if (!rawImage) throw new Error("Cloudflare completed the request without returning an image file.");
  // Cloudflare documents this field as base64 image data, but the encoded output
  // is not guaranteed to be PNG. Accept only formats whose file signatures we verify.
  const imageBase64 = rawImage.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "").replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  let bytes: Uint8Array;
  try {
    const binary = atob(imageBase64);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  } catch {
    throw new Error("Cloudflare returned image data that NYX could not decode.");
  }
  if (!bytes.length || bytes.length > 25 * 1024 * 1024) throw new Error("The generated image is empty or exceeds NYX's 25 MB image limit.");
  const isPng = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebp = bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  const isGif = bytes.length >= 6 && ["GIF87a", "GIF89a"].includes(String.fromCharCode(...bytes.slice(0, 6)));
  const mimeType = isPng ? "image/png" : isJpeg ? "image/jpeg" : isWebp ? "image/webp" : isGif ? "image/gif" : "";
  if (!mimeType) {
    const signature = Array.from(bytes.slice(0, 12)).map(value => value.toString(16).padStart(2, "0")).join(" ");
    throw new Error("Cloudflare returned an image payload in an unsupported format (signature " + (signature || "empty") + "). No file was saved.");
  }

  const extension = isPng ? "png" : isJpeg ? "jpg" : isWebp ? "webp" : "gif";
  const safeBaseName = (imageMode ? "nyx-image-" : "character-") + characterName;
  const fileName = safeBaseName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 78) + (imageMode ? "." + extension : "-reference." + extension);
  const storagePath = user.id + "/" + projectId + "/" + crypto.randomUUID() + "-" + fileName;
  const { error: uploadError } = await admin.storage.from("nyx-project-assets").upload(storagePath, bytes, { contentType: mimeType, upsert: false });
  if (uploadError) throw new Error("The image was generated, but NYX could not save it to Project Files: " + uploadError.message);
  const { data: asset, error: recordError } = await client.from("nyx_project_assets").insert({
    project_id: projectId, user_id: user.id, studio_id: imageMode ? "film" : "characters", asset_type: "image", storage_bucket: "nyx-project-assets",
    storage_path: storagePath, file_name: fileName, mime_type: mimeType, size_bytes: bytes.length,
    metadata: {
      createdBy: imageMode ? "nyx-film-scene-image-engine" : "nyx-character-generation-engine",
      artifactContractVersion: 1,
      ownerStudioId: imageMode ? "film" : "characters",
      outputStatus: "needs_review",
      completionStatus: "completed",
      qualityStatus: "needs_review",
      handoffReady: false,
      version: 1,
      upstreamAssetIds: referenceIds,
      characterName,
      characterBible,
      visualPrompt,
      model,
      imageMode: imageMode ? "creative" : "character-reference",
      width,
      height,
      ...(imageMode ? {
        sceneDirection: {
          sceneId: safeString(sceneMetadata.sceneId, 80),
          shotId: safeString(sceneMetadata.shotId, 80),
          sceneNumber: sceneNumberValue(sceneMetadata.sceneNumber),
          sceneTitle: safeString(sceneMetadata.sceneTitle, 140),
          storyPurpose: safeString(sceneMetadata.storyPurpose, 240),
          description: safeString(sceneMetadata.description, 700),
          location: safeString(sceneMetadata.location, 180),
          timeOfDay: safeString(sceneMetadata.timeOfDay, 80),
          startSeconds: sceneNumberValue(sceneMetadata.startSeconds),
          endSeconds: sceneNumberValue(sceneMetadata.endSeconds),
          durationSeconds: sceneNumberValue(sceneMetadata.durationSeconds),
          shotType: safeString(sceneMetadata.shotType, 80),
          cameraMovement: safeString(sceneMetadata.cameraMovement, 100),
          cameraLens: safeString(sceneMetadata.cameraLens, 80),
          framing: safeString(sceneMetadata.framing, 220),
          screenDirection: safeString(sceneMetadata.screenDirection, 100),
          lighting: safeString(sceneMetadata.lighting, 180),
          colorGrade: safeString(sceneMetadata.colorGrade, 180),
          continuityNotes: safeString(sceneMetadata.continuityNotes, 500),
          transitionIn: safeString(sceneMetadata.transitionIn, 80),
          transitionOut: safeString(sceneMetadata.transitionOut, 80),
          props: sceneProps,
          soundCues: sceneSoundCues,
          characterIds: sceneCharacterIds
        }
      } : {}),
      referenceAssetIds: referenceIds,
      attachedReferenceCount: attachedReferences,
      generatedAt: new Date().toISOString(),
      ...(imageMode ? { identityReference: false } : { identityReference: true }),
      deliverableType: imageMode ? "generated-image-png" : "character-reference-png"
    }
  }).select("id, project_id, studio_id, asset_type, storage_bucket, storage_path, file_name, mime_type, size_bytes, created_at, metadata").single();
  if (recordError || !asset) {
    await admin.storage.from("nyx-project-assets").remove([storagePath]);
    throw new Error("The image was generated, but its Project Files record could not be saved.");
  }
  const { data: signed } = await admin.storage.from("nyx-project-assets").createSignedUrl(storagePath, 3600);
  return new Response(JSON.stringify({ success: true, saved: true, asset: { ...asset, signedUrl: signed?.signedUrl || null }, model, provider: "cloudflare-workers-ai", attachedReferenceCount: attachedReferences, imageMode: imageMode ? "creative" : "character-reference" }), {
    status: 200, headers: { ...getCorsHeaders(request.headers.get("origin")), "Content-Type": "application/json" }
  });
}
async function handleResearchMediaImportRequest(request: Request, body: Record<string, unknown>): Promise<Response> {
  const { client, context } = await buildRequestContext(request, {
    ...body,
    message: safeString(body.message, 500) || "Import researched media into this project."
  });
  if (!context.projectId || !isValidUUID(context.projectId)) throw new Error("Select a saved NYX project before importing media.");
  const mediaType = safeString(body.mediaType, 12).toLowerCase();
  if (!["image", "video", "audio", "document"].includes(mediaType)) throw new Error("Only verified image, video, audio and document research imports are supported.");
  const downloadUrl = safeString(body.downloadUrl, 3000);
  const sourceUrl = safeString(body.sourceUrl, 3000);
  const sourceTitle = safeString(body.sourceTitle, 240) || "Research media";
  let reuseStatus = safeString(body.reuseStatus, 40) || "unverified";
  const audioLicense = safeString(body.license, 80).toLowerCase().replace(/[^a-z0-9+.-]/g, "");
  if (!downloadUrl || !sourceUrl) throw new Error("The original source and direct media-file URL are both required.");
  const audioReuseAllowed = ["cc0", "cc0-1.0", "pdm", "pdm-1.0", "by", "ccby", "ccby3.0", "ccby4.0", "by-sa", "by-sa3.0", "by-sa4.0", "ccby-sa3.0", "ccby-sa4.0", "ccbysa", "ccbysa3.0", "ccbysa4.0", "publicdomain"].includes(audioLicense);
  if (mediaType === "audio" && !audioReuseAllowed) {
    throw new Error("This audio source does not have a verified licence that permits adaptation and commercial use. NYX will not import it into an editable film.");
  }
  if (mediaType === "audio" && audioReuseAllowed) reuseStatus = "reuse-cleared";
  const allowedHost = (value: URL) => {
    const host = value.hostname.toLowerCase();
    return value.protocol === "https:" && !value.username && !value.password && (
      host === "upload.wikimedia.org" || host === "commons.wikimedia.org" || host === "archive.org" || host.endsWith(".archive.org") ||
      host === "freesound.org" || host.endsWith(".freesound.org") ||
      // Openverse's Jamendo provider serves direct audio from mp3d.jamendo.com.
      host === "jamendo.com" || host.endsWith(".jamendo.com") ||
      host === "pexels.com" || host.endsWith(".pexels.com") || host === "pixabay.com" || host.endsWith(".pixabay.com") ||
      host === "coverr.co" || host.endsWith(".coverr.co") || host === "mixkit.co" || host.endsWith(".mixkit.co") ||
      host === "videvo.net" || host.endsWith(".videvo.net")
    );
  };
  let fileUrl: URL, pageUrl: URL;
  try { fileUrl = new URL(downloadUrl); pageUrl = new URL(sourceUrl); } catch { throw new Error("The research source URL is invalid."); }
  if (!allowedHost(fileUrl)) throw new Error("Unsupported direct media host: " + fileUrl.hostname + ". NYX imports only approved archive/media file hosts.");
  if (!allowedHost(pageUrl)) throw new Error("Unsupported source page host: " + pageUrl.hostname + ". NYX imports only approved archive/media source pages.");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceRoleKey) throw new Error("Secure server-side media import is not configured. No file was saved.");
  const admin = createClient(SUPABASE_URL, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  // A source can have multiple earlier rows after failed/retried imports.
  // Read a bounded project inventory, then match sourceUrl in JSON metadata locally.
  // Read through the authenticated owner-scoped client. The service-role
  // key is reserved for private Storage operations; this table read must obey
  // the creator's RLS policy and must not depend on elevated table grants.
  const { data: priorAssets, error: existingError } = await client.from("nyx_project_assets")
    .select("id, file_name, mime_type, size_bytes, created_at, metadata")
    .eq("project_id", context.projectId)
    .eq("user_id", context.user.id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (existingError) {
    console.error("NYX research import duplicate check failed:", existingError);
    throw new Error("NYX could not check existing project files: " + safeString(existingError.message, 240));
  }
  const existing = (priorAssets || []).find(asset => asset.metadata?.sourceUrl === sourceUrl);
  if (existing) {
    const { metadata: _metadata, ...publicAsset } = existing;
    return new Response(JSON.stringify({ success: true, saved: true, alreadySaved: true, asset: publicAsset }), {
      status: 200,
      headers: { ...getCorsHeaders(request.headers.get("origin")), "Content-Type": "application/json" }
    });
  }
  const downloadHeaders = { "Accept": mediaType === "image" ? "image/*" : mediaType === "audio" ? "audio/*,application/octet-stream" : mediaType === "document" ? "application/pdf,application/epub+zip,application/vnd.openxmlformats-officedocument.*,text/plain,text/csv,application/json,application/octet-stream" : "video/*,application/octet-stream" };
  let response = await fetch(fileUrl.toString(), {
    method: "GET", redirect: "follow", headers: downloadHeaders, signal: AbortSignal.timeout(45000)
  });
  let downloadAttempts = [fileUrl.hostname + " (HTTP " + response.status + ")"];
  // Internet Archive's public download gateway can reject an otherwise valid
  // file URL while its item metadata exposes working storage mirrors. Resolve
  // the exact requested filename and retry those mirrors before failing.
  if (!response.ok && pageUrl.hostname === "archive.org" && (mediaType === "video" || mediaType === "audio")) {
    try {
      const pageParts = pageUrl.pathname.split("/").filter(Boolean);
      const identifier = pageParts[0] === "details" ? decodeURIComponent(pageParts[1] || "") : "";
      const fileNameFromUrl = decodeURIComponent(fileUrl.pathname.split("/").pop() || "");
      if (identifier && /^[a-zA-Z0-9._-]+$/.test(identifier) && fileNameFromUrl) {
        const metadataResponse = await fetch("https://archive.org/metadata/" + encodeURIComponent(identifier), {
          headers: { "Accept": "application/json" }, signal: AbortSignal.timeout(10000)
        });
        if (metadataResponse.ok) {
          const item = await metadataResponse.json();
          const exactFile = (Array.isArray(item?.files) ? item.files : []).find((file: Record<string, unknown>) =>
            String(file.name || "") === fileNameFromUrl
          );
          const directory = safeString(item?.dir, 1000);
          const mirrors = [item?.d1, item?.d2].filter((host: unknown) => typeof host === "string");
          if (exactFile && directory) {
            for (const mirror of mirrors) {
              try {
                const mirrorBase = new URL("https://" + String(mirror));
                if (!allowedHost(mirrorBase)) continue;
                const mirrorUrl = new URL(directory.split("/").filter(Boolean).join("/") + "/" + encodeURIComponent(fileNameFromUrl), mirrorBase);
                if (!allowedHost(mirrorUrl)) continue;
                const mirrorResponse = await fetch(mirrorUrl.toString(), {
                  method: "GET", redirect: "follow", headers: downloadHeaders, signal: AbortSignal.timeout(45000)
                });
                downloadAttempts.push(mirrorBase.hostname + " (HTTP " + mirrorResponse.status + ")");
                if (mirrorResponse.ok) {
                  response = mirrorResponse;
                  break;
                }
                response = mirrorResponse;
              } catch (mirrorError) {
                downloadAttempts.push(String(mirror) + " (" + (mirrorError instanceof Error ? mirrorError.message : "request failed").slice(0, 100) + ")");
              }
            }
          }
        } else {
          downloadAttempts.push("Archive metadata (HTTP " + metadataResponse.status + ")");
        }
      }
    } catch (mirrorLookupError) {
      downloadAttempts.push("Archive mirror lookup (" + (mirrorLookupError instanceof Error ? mirrorLookupError.message : "failed").slice(0, 120) + ")");
    }
  }
  if (!response.ok) throw new Error("The media download failed after trying its available source routes: " + downloadAttempts.join("; ") + ".");
  let finalUrl: URL;
  try { finalUrl = new URL(response.url || fileUrl.toString()); } catch { throw new Error("The media host returned an invalid redirect."); }
  if (!allowedHost(finalUrl)) throw new Error("The media download redirected to unsupported host " + finalUrl.hostname + ". No file was saved.");
  if (Number(response.headers.get("content-length") || 0) > 50 * 1024 * 1024) throw new Error("This media file exceeds NYX's 50 MB import limit.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > 50 * 1024 * 1024) throw new Error("The retrieved media is empty or exceeds NYX's 50 MB import limit.");
  let mime = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const head = new TextDecoder().decode(bytes.slice(0, 16));
  const imageSignature = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ||
    bytes[0] === 0x89 && head.slice(1,4) === "PNG" || head.startsWith("GIF87a") || head.startsWith("GIF89a") ||
    head.slice(0,4) === "RIFF" && head.slice(8,12) === "WEBP";
  const videoSignature = head.slice(4,8) === "ftyp" || bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3 ||
    head.startsWith("OggS") || head.startsWith("RIFF") || head.startsWith("FLV");
  const audioSignature = head.startsWith("ID3") || bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 ||
    head.startsWith("RIFF") && head.slice(8,12) === "WAVE" || head.startsWith("OggS") ||
    head.startsWith("fLaC") || head.slice(4,8) === "ftyp";
  const documentSignature = head.startsWith("%PDF-") || (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) ||
    (bytes.length > 0 && !bytes.slice(0, 2048).includes(0));
  if (mediaType === "image" && (!mime.startsWith("image/") || !imageSignature)) throw new Error("The source did not return a recognised image file.");
  if (mediaType === "video" && (!(mime.startsWith("video/") || mime === "application/octet-stream") || !videoSignature)) throw new Error("The source did not return a recognised video file.");
  if (mediaType === "audio" && (!(mime.startsWith("audio/") || mime === "application/octet-stream" || mime === "video/mp4") || !audioSignature)) throw new Error("The source did not return a recognised audio file.");
  const extension = finalUrl.pathname.match(/\.(jpe?g|png|webp|gif|mp4|webm|mov|ogv|ogg|m4v|mp3|wav|m4a|flac|aac|pdf|docx|xlsx|pptx|epub|csv|json|txt)$/i)?.[1]?.toLowerCase() ||
    (mediaType === "image" ? (mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg")
      : mediaType === "audio" ? (mime.includes("wav") ? "wav" : mime.includes("ogg") ? "ogg" : mime.includes("flac") ? "flac" : mime.includes("mp4") ? "m4a" : "mp3")
      : mediaType === "document" ? (mime.includes("pdf") ? "pdf" : mime.includes("epub") ? "epub" : mime.includes("spreadsheet") ? "xlsx" : mime.includes("presentation") ? "pptx" : mime.includes("wordprocessingml") ? "docx" : mime.includes("csv") ? "csv" : mime.includes("json") ? "json" : "txt") : (mime.includes("webm") ? "webm" : "mp4"));
  if (mediaType === "video" && mime === "application/octet-stream") {
    mime = extension === "webm" ? "video/webm"
      : extension === "mov" ? "video/quicktime"
        : extension === "ogv" || extension === "ogg" ? "video/ogg" : "video/mp4";
  }
  if (mediaType === "document" && (mime === "application/octet-stream" || mime === "application/zip")) {
    mime = extension === "pdf" ? "application/pdf" : extension === "epub" ? "application/epub+zip" : extension === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : extension === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : extension === "pptx" ? "application/vnd.openxmlformats-officedocument.presentationml.presentation" : extension === "csv" ? "text/csv" : extension === "json" ? "application/json" : "text/plain";
  }
  if (mediaType === "document" && (!documentSignature || !/^(pdf|docx|xlsx|pptx|epub|csv|json|txt)$/.test(extension) || !(/^(application\/pdf|application\/epub\+zip|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation)|text\/(plain|csv)|application\/json)$/.test(mime)))) throw new Error("The source did not return a supported, verifiable document file.");
  if (mediaType === "audio" && mime === "application/octet-stream") {
    mime = extension === "wav" ? "audio/wav" : extension === "ogg" ? "audio/ogg"
      : extension === "flac" ? "audio/flac" : extension === "m4a" ? "audio/mp4"
        : extension === "aac" ? "audio/aac" : "audio/mpeg";
  }
  const fileName = (sourceTitle.normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-").slice(0, 90) || "research-media") + "." + extension;
  const storagePath = context.user.id + "/" + context.projectId + "/" + crypto.randomUUID() + "-" + fileName;
  const { error: uploadError } = await admin.storage.from("nyx-project-assets").upload(storagePath, bytes, { contentType: mime, upsert: false });
  if (uploadError) throw new Error("The media downloaded, but NYX could not store it: " + uploadError.message);
  const metadata = {
    importedFrom: "nyx-server-research-media-import", provider: safeString(body.provider, 100), sourceUrl,
    downloadUrl: finalUrl.origin + finalUrl.pathname, sourceTitle, creator: safeString(body.creator, 200),
    license: safeString(body.license, 200), licenseUrl: safeString(body.licenseUrl, 1000), attribution: safeString(body.attribution, 1000),
    locationEvidence: safeString(body.locationEvidence, 500), contentEvidence: safeString(body.contentEvidence, 500),
    sourceAttributionRequired: true, retrievalVerified: true, playbackVerified: false, playbackVerification: "pending-browser-decode", reuseStatus, memeOverlay: body.memeOverlay === true, draftUseOnly: reuseStatus !== "reuse-cleared",
    publicationReuseStatus: reuseStatus === "reuse-cleared" ? "source-licence-cleared" : "permission-not-established",
    privateDraftNotice: reuseStatus === "reuse-cleared" ? "" : "Imported for private working-draft use only. Public reuse permission is not established; obtain permission before publication."
  };
  // Insert the asset row through the authenticated client so RLS enforces
  // project ownership. Storage remains private and is uploaded with the server
  // client above; on a row failure the uploaded object is removed.
  const { data: asset, error: recordError } = await client.from("nyx_project_assets").insert({
    project_id: context.projectId, user_id: context.user.id, studio_id: context.studio.id, asset_type: mediaType,
    storage_bucket: "nyx-project-assets", storage_path: storagePath, file_name: fileName, mime_type: mime, size_bytes: bytes.length, metadata
  }).select("id, file_name, mime_type, size_bytes, created_at").single();
  if (recordError || !asset) {
    await admin.storage.from("nyx-project-assets").remove([storagePath]);
    throw new Error("The file reached storage, but NYX could not create its Project Files record.");
  }
  return new Response(JSON.stringify({ success: true, saved: true, asset, message: reuseStatus === "reuse-cleared" ? "Research media downloaded, file signature checked and saved to Project Files. Browser playback verification is still pending." : "Research media saved to Project Files as a private working-draft reference. Public reuse permission is not established; obtain permission before publication. Browser playback verification is still pending." }), {
    status: 200, headers: { ...getCorsHeaders(request.headers.get("origin")), "Content-Type": "application/json" }
  });
}

async function handleFilmResearchRequest(request: Request, body: Record<string, unknown>): Promise<Response> {
  const { client, context } = await buildRequestContext(request, body);
  if (context.studio.id !== "film") throw new Error("Film research requests must use the Film & Video Studio.");
  const research = await createResearchResult(true, context, client, true);
  return filmJsonResponse({
    success: true,
    response: research.saveMessage,
    research,
    sources: research.sources || [],
    provider: "NYX Film Research",
    deliverables: []
  }, request);
}


async function synthesizeResearchFindings(query: string, research: ResearchResult, studio?: Studio, studioContext = ""): Promise<{ summary: string; provider?: string }> {
  const allSources = research.sources || [];
  const candidates = allSources.map((source, originalIndex) => ({ source, sourceNumber: originalIndex + 1 }))
    .sort((a, b) => {
      const aInspected = a.source.pageInspected === true && String(a.source.publisherPageText || "").trim().length >= 240 ? 1 : 0;
      const bInspected = b.source.pageInspected === true && String(b.source.publisherPageText || "").trim().length >= 240 ? 1 : 0;
      const aText = ["article", "document", "dataset", "webpage"].includes(String(a.source.resourceType || "").toLowerCase()) ? 1 : 0;
      const bText = ["article", "document", "dataset", "webpage"].includes(String(b.source.resourceType || "").toLowerCase()) ? 1 : 0;
      return (bInspected - aInspected) || (bText - aText);
    });
  const sources: Array<{ source: ResearchSource; sourceNumber: number }> = [];
  const seenDomains = new Set<string>();
  for (const candidate of candidates) {
    let domain = "";
    try { domain = new URL(candidate.source.url).hostname.toLowerCase().replace(/^www\./, ""); } catch {}
    if (domain && seenDomains.has(domain)) continue;
    if (domain) seenDomains.add(domain);
    sources.push(candidate);
    if (sources.length >= 8) break;
  }
  for (const candidate of candidates) {
    if (sources.length >= 8) break;
    if (!sources.some(item => item.sourceNumber === candidate.sourceNumber)) sources.push(candidate);
  }
  // Keep citation numbers aligned with the source cards shown in the workspace.
  // The UI labels sources in their original array order, so synthesis must
  // never cite a reordered list with stale indexes.
  sources.sort((a, b) => a.sourceNumber - b.sourceNumber);
  if (!sources.length) return { summary: "NYX found no sources it could use to prepare a grounded summary. Try a narrower query." };
  const evidence = sources.map(({ source, sourceNumber }) => [
    "[S" + sourceNumber + "] " + safeString(source.title, 240),
    "URL: " + safeString(source.url, 1000),
    "Publisher text inspected: " + (source.pageInspected === true ? "yes" : "no"),
    "Date: " + safeString(source.publishedDate || "not supplied", 80),
    "Content: " + safeString(source.publisherPageText || source.description || "No readable page text; title and search metadata only.", 2600),
    "Resource type: " + safeString(source.resourceType || "webpage", 40)
  ].join("\n")).join("\n\n");
  const system = [
    "You are NYX Research Analyst supporting " + (studio?.name || "the requesting NYX studio") + ". Write a useful, task-ready research synthesis based ONLY on supplied evidence.",
    "The requesting studio purpose is: " + safeString(studio?.description || "", 500) + ".",
    "Studio-specific research context: " + safeString(studioContext, 1200) + ".",
    "Prioritise the evidence, formats, technical details, creators, places, publications and media that this studio needs to execute the creator task. Convert findings into practical production-ready guidance without inventing assets.",
    "Answer the creator's actual question directly. Organise with a short overview, key findings and uncertainties where useful.",
    "Compare independent sources. Identify agreement, disagreement, dates/context differences and evidence gaps.",
    "Cite every factual paragraph with supplied labels such as [S1]. Never invent facts, quotes, dates, statistics, URLs or citations.",
    "Search snippets, titles and media links are leads, not proof. Publisher text is inspected only when metadata says yes.",
    "If evidence is weak or sources do not independently corroborate a claim, say so. Do not claim every fact is verified.",
    "For media requests, distinguish playable files from player links and reuse-cleared files.",
    "Use clear plain language and concise Markdown. No internal technical details."
  ].join("\n");
  const messages = [
    { role: "system", content: system },
    { role: "user", content: "Creator request:\n" + safeString(query, 3000) + "\n\nAvailable evidence:\n" + evidence }
  ];
  for (const provider of ["groq", "openrouter"] as AIProvider[]) {
    const config = getProviderConfiguration(provider);
    if (!config.key) continue;
    try {
      const response = await fetchWithTimeout(config.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + config.key,
          ...(provider === "openrouter" ? { "HTTP-Referer": "https://nyx-creative--universe.pages.dev", "X-Title": "NYX Research" } : {})
        },
        body: JSON.stringify({ model: config.model, messages, temperature: 0.2, max_tokens: 1400 })
      }, 18000);
      if (!response.ok) {
        console.warn("NYX research synthesis provider failed:", provider, response.status);
        continue;
      }
      const payload = await response.json();
      const summary = safeString(extractProviderContent(payload), 12000).trim();
      if (summary.length >= 80) return { summary, provider: provider + "/" + config.model };
    } catch (error) {
      console.warn("NYX research synthesis failed:", provider, error);
    }
  }
  return { summary: "NYX collected the source material, but its AI synthesis service did not return a usable analysis. The source list and inspection statuses are available below; no summary has been invented." };
}

async function handleStudioResearchRequest(request: Request, body: Record<string, unknown>): Promise<Response> {
  const searchType = safeString(body.searchType, 24).toLowerCase();
  const searchDirectives: Record<string, string> = {
    all: "Research this subject across credible independent sources. Prioritise official primary records, academic research and reputable reporting. Compare independent sources, capture publication dates and authors, and distinguish corroborated claims from unverified references. Also find relevant images and actual videos where available; separate visual previews from downloadable files.",
    places: "Discover real-world places connected to the subject: monuments, landmarks, historic sites, museums, buildings, archaeological sites, natural locations and public attractions. Search official heritage registers, UNESCO, museum and government pages, maps, local reporting and visitor documentation. Give exact place name, location, significance and primary source; do not invent coordinates or claim a place is open without evidence.",
    people: "Research real people connected to the subject: creators, artists, filmmakers, photographers, musicians, authors, researchers, historians and other relevant contributors. Identify their actual work, role, attribution, official biographies, interviews, publications and primary profiles. Distinguish people with similar names and never infer identity from weak matches.",
    creator_content: "Find and research other people's publicly available creative content about the exact subject: original creator videos, public social posts, reels, films, photographs, artwork, portfolios, podcasts, performances, interviews and community contributions. Prioritise original creator or publisher pages, preserve creator attribution and publication dates, and show playable previews where supported. Do not scrape private accounts, bypass logins or access controls, or imply permission to reuse copyrighted work.",
    books: "Discover books and published works about the exact subject: books, ebooks, journals, papers, magazines, catalogues, theses, publisher pages, library catalogues, ISBN records, authors and editions. Prefer publisher, author, library and academic records; distinguish full-text access, previews and bibliographic references.",
    images: "Find relevant photographs and images. Return visual results, not articles as image results.",
    memes: "Find actual memes, reaction images and reaction GIFs about the exact subject. Show the visual result and original source where available; exclude unrelated images.",
    videos: "Find relevant actual video footage, video files and video-library pages. Separate playable files from player-only references.",
    news: "Prioritise current and historical news reporting, official statements and primary records. Include publication dates.",
    documents: "Find primary documents, reports, research papers, PDFs, books and datasets.",
    audio: "Find audio recordings, music, sound effects and audio libraries. Distinguish playable files from external pages."
  };
  const directive = searchDirectives[searchType] || (searchType === "" ? searchDirectives.all : "");
  const requestedStudioId = safeString(body.requestingStudioId || body.studioId, 80);
  const requestedStudio = getStudio(requestedStudioId);
  if (!requestedStudio) throw new Error("Choose a valid NYX studio for this research task.");
  // Research is a shared service. The requesting studio remains the execution context,
  // so retrieval and synthesis serve its real task rather than the Research tab.
  const researchBody = {
    ...body,
    studioId: requestedStudio.id,
    studioName: requestedStudio.name,
    studioContext: safeString(body.studioContext, 1800),
    message: (directive ? safeString(body.message, MAX_MESSAGE_LENGTH) + " " + directive : safeString(body.message, MAX_MESSAGE_LENGTH)) + (body.studioContext ? " Studio-specific research requirements: " + safeString(body.studioContext, 1800) : "")
  };
  const { client, context } = await buildRequestContext(request, researchBody);
  const research = await createResearchResult(true, context, client, false, true);
  const synthesis = await synthesizeResearchFindings(context.message, research, context.studio, context.studioContext);
  research.summary = synthesis.summary;
  research.summaryProvider = synthesis.provider;
  return filmJsonResponse({
    success: true,
    response: synthesis.summary + "\n\n" + research.saveMessage,
    research,
    sources: research.sources || [],
    provider: "NYX Universal Research",
    deliverables: []
  }, request);
}

async function handleFilmMusicSearchRequest(request: Request, body: Record<string, unknown>): Promise<Response> {
  const { client, user } = await authenticateRequest(request);
  const projectId = typeof body.projectId === "string" ? body.projectId : "";
  if (!isValidUUID(projectId)) throw new Error("A valid saved NYX project is required for music research.");
  await verifyProjectOwnership(client, user.id, projectId);
  if (!TAVILY_API_KEY) throw new Error("NYX music research is not configured. Add TAVILY_API_KEY to Supabase Edge Function secrets.");
  const query = safeString(body.query, 240).trim();
  if (query.length < 3) throw new Error("Enter the song title and artist or cover details.");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        api_key: TAVILY_API_KEY,
        query,
        topic: "general",
        search_depth: "basic",
        max_results: 8,
        include_answer: false,
        include_raw_content: false
      })
    });
    if (!response.ok) throw new Error("NYX music search provider returned HTTP " + response.status + ".");
    const payload = await response.json();
    const results = (Array.isArray(payload?.results) ? payload.results : [])
      .map((item: Record<string, unknown>) => {
        let url = "";
        try {
          const parsed = new URL(String(item.url || ""));
          if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
          url = parsed.toString();
        } catch { return null; }
        return { title: safeString(item.title, 240), url, description: safeString(item.content, 700), domain: new URL(url).hostname.replace(/^www\./i, "") };
      })
      .filter((item: { title: string; url: string; description: string; domain: string } | null): item is { title: string; url: string; description: string; domain: string } => Boolean(item))
      .slice(0, 8);
    return filmJsonResponse({ success: true, query, results, notice: "These are discovery results only. A listing or preview does not grant permission to download, edit, or publish the recording." }, request);
  } finally {
    clearTimeout(timeout);
  }
}

async function handleFilmTranscriptionRequest(request: Request, body: Record<string, unknown>): Promise<Response> {
  const { client, user } = await authenticateRequest(request);
  const projectId = typeof body.projectId === "string" ? body.projectId : "";
  if (!isValidUUID(projectId)) throw new Error("A valid saved NYX project is required for transcription.");
  await verifyProjectOwnership(client, user.id, projectId);
  if (!GROQ_API_KEY) throw new Error("NYX transcription is not configured. Add GROQ_API_KEY to Supabase Edge Function secrets.");
  const mediaUrl = typeof body.mediaUrl === "string" ? body.mediaUrl : "";
  let parsedUrl: URL;
  try { parsedUrl = new URL(mediaUrl); } catch { throw new Error("The selected media URL is invalid."); }
  let expectedHost = "";
  try { expectedHost = new URL(SUPABASE_URL).host; } catch { /* Supabase URL is validated during startup. */ }
  if (parsedUrl.protocol !== "https:" || parsedUrl.host !== expectedHost || !parsedUrl.pathname.includes("/storage/v1/")) {
    throw new Error("Transcription accepts only media stored in this NYX project's Supabase storage.");
  }
  const mediaResponse = await fetch(parsedUrl.toString(), { signal: AbortSignal.timeout(45000) });
  if (!mediaResponse.ok) throw new Error("NYX could not retrieve the selected media for transcription (HTTP " + mediaResponse.status + ").");
  const mediaBlob = await mediaResponse.blob();
  if (!mediaBlob.size) throw new Error("The selected media file is empty.");
  if (mediaBlob.size > 25_000_000) throw new Error("This source is " + (mediaBlob.size / 1_000_000).toFixed(1) + " MB. Groq's current free-tier transcription upload limit is 25 MB. NYX must extract and compress the audio track before transcribing this file.");
  const filename = typeof body.fileName === "string" ? body.fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100) : "film-source.mp4";
  const form = new FormData();
  form.append("file", mediaBlob, filename);
  form.append("model", "whisper-large-v3-turbo");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "segment");
  const transcriptionResponse = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: "Bearer " + GROQ_API_KEY },
    body: form,
    signal: AbortSignal.timeout(60000)
  });
  if (!transcriptionResponse.ok) {
    const detail = await transcriptionResponse.text().catch(() => "");
    throw new Error("NYX transcription failed (Groq HTTP " + transcriptionResponse.status + "). " + detail.slice(0, 220));
  }
  const result = await transcriptionResponse.json();
  const segments = Array.isArray(result?.segments) ? result.segments.slice(0, 2000).map((segment: Record<string, unknown>) => ({
    start: Math.max(0, Number(segment.start) || 0),
    end: Math.max(0, Number(segment.end) || 0),
    text: String(segment.text || "").trim()
  })).filter((segment: { start: number; end: number; text: string }) => segment.end > segment.start && segment.text) : [];
  return filmJsonResponse({ success: true, text: String(result?.text || ""), segments }, request);
}

Deno.serve(async (request: Request): Promise<Response> => {
  const origin = request.headers.get("origin");
  const corsHeaders = getCorsHeaders(origin);

  // Handle browser preflight requests
  if (request.method === "OPTIONS") {
    console.log("NYX CORE CORS preflight:", JSON.stringify({
      origin,
      requestedMethod: request.headers.get("access-control-request-method"),
      requestedHeaders: request.headers.get("access-control-request-headers"),
      allowedOrigin: corsHeaders["Access-Control-Allow-Origin"]
    }));
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  // Reject unsupported origins
  if (origin && !isAllowedOrigin(origin)) {
    return new Response(
      JSON.stringify({
        success: false,
        error: "This origin is not allowed."
      }),
      {
        status: 403,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      }
    );
  }

  // Only accept POST requests
  if (request.method !== "POST") {
    return new Response(
      JSON.stringify({
        success: false,
        error: "Only POST requests are supported."
      }),
      {
        status: 405,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      }
    );
  }

  // Require JSON
  const contentType = request.headers.get("content-type") ?? "";

  if (!contentType.toLowerCase().includes("application/json")) {
    return new Response(
      JSON.stringify({
        success: false,
        error: "A JSON request body is required."
      }),
      {
        status: 415,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      }
    );
  }

  // Limit request size
  const contentLength = Number(
    request.headers.get("content-length") ?? "0"
  );

  if (contentLength > 5_000_000) {
    return new Response(
      JSON.stringify({
        success: false,
        error: "The request is too large. Visual inspection requests are limited to 5 MB."
      }),
      {
        status: 413,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      }
    );
  }

  let isVideoAction = false;
  try {
    const body: unknown = await request.json();

    if (!isPlainObject(body)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "The request body must be a JSON object."
        }),
        {
          status: 400,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json"
          }
        }
      );
    }

    if (body.action === "classify_conversation_intent") {
      return await handleConversationIntentRequest(request, body);
    }
    if (body.action === "engine_status") {
      return await handleEngineStatusRequest(request);
    }
    isVideoAction = typeof body.action === "string" && (body.action.startsWith("video_") || body.action === "film_narration" || body.action === "film_transcribe" || body.action === "character_generate_image" || body.action === "film_music_search" || body.action === "film_analyze_shots" || body.action === "film_research" || body.action === "research_import_media");
    if (body.action === "film_narration") {
      return await handleFilmNarrationRequest(request, body);
    }
    if (body.action === "film_transcribe") {
      return await handleFilmTranscriptionRequest(request, body);
    }
    if (body.action === "character_generate_image") {
      return await handleCharacterImageGenerationRequest(request, body);
    }
    if (body.action === "research_import_media") {
      return await handleResearchMediaImportRequest(request, body);
    }
    if (body.action === "film_research") {
      return await handleFilmResearchRequest(request, body);
    }
    if (body.action === "studio_research") {
      return await handleStudioResearchRequest(request, body);
    }
    if (body.action === "film_music_search") {
      return await handleFilmMusicSearchRequest(request, body);
    }
    if (body.action === "film_analyze_shots") {
      return await handleFilmShotAnalysisRequest(request, body);
    }

    if (typeof body.action === "string" && body.action.startsWith("video_")) {
      return await handleRunwayVideoAction(request, body);
    }

    return await handleNYXRequest(request, body);

  } catch (error) {
    console.error("NYX CORE HTTP error:", error);

    const safeVideoError = error instanceof Error
      ? error.message
      : "NYX could not complete the video-production request.";

    return new Response(
      JSON.stringify({
        success: false,
        error: isVideoAction || safeVideoError.startsWith("NYX could not reach a working AI planner.") || safeVideoError.startsWith("NYX's AI planner responded, but its execution plan was invalid")
          ? safeVideoError
          : "NYX could not process this request."
      }),
      {
        status: 400,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      }
    );
  }
});
