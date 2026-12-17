/** New NYX intelligence domain contracts. No legacy implementation imports. */

export const NYX_BRAIN_VERSION = "2.3.0";

export type StudioId =
  | "film" | "music" | "books" | "voice" | "games" | "marketing"
  | "characters" | "audio" | "animation" | "comedy" | "audiobooks" | "research";

export type UserIntent =
  | "find_existing" | "create_new" | "edit_existing" | "research"
  | "explain" | "diagnose" | "manage_project" | "mixed";

export type DeliverableKind =
  | "video" | "image" | "audio" | "music" | "document" | "manuscript"
  | "game" | "animation" | "campaign" | "research_report" | "dataset"
  | "project" | "other";

export type RunStatus =
  | "draft" | "planned" | "running" | "waiting_approval" | "partially_completed"
  | "completed" | "blocked" | "failed" | "cancelled";

export type OperationStatus =
  | "pending" | "ready" | "running" | "waiting_approval" | "completed"
  | "blocked" | "failed" | "skipped" | "cancelled";

export interface CreatorConstraint {
  kind: "must" | "must_not" | "prefer";
  statement: string;
  source: "explicit" | "context" | "policy";
}

export interface AcceptanceCriterion {
  id: string;
  description: string;
  verification: "metadata" | "content" | "source" | "rights" | "decode" | "playback" | "reopen" | "human_review";
  required: boolean;
}

export interface IntentFrame {
  goal: string;
  intent: UserIntent;
  entryStudioId?: StudioId;
  requestedDeliverables: Array<{ kind: DeliverableKind; description: string; quantity?: number }>;
  constraints: CreatorConstraint[];
  acceptanceCriteria: AcceptanceCriterion[];
  projectContext?: { projectId: string; relevantFacts: string[] };
  ambiguity: Array<{ question: string; whyEssential: string }>;
  confidence: number;
  preserveVerbatim: string;
}

export interface CapabilityInput {
  name: string;
  description: string;
  required: boolean;
  schema: Record<string, unknown>;
}

export interface StudioCapability {
  id: string;
  availability: "implemented" | "partial" | "planned";
  availabilityEvidence: string;
  studioId: StudioId;
  name: string;
  description: string;
  inputs: CapabilityInput[];
  outputKinds: DeliverableKind[];
  operationKinds: string[];
  requiresExternalProvider: boolean;
  requiresCreatorApproval: boolean;
  independent: boolean;
  qualityChecks: string[];
  limitations: string[];
}

export interface StudioAssignment {
  studioId: StudioId;
  purpose: string;
  ownedOutputs: string[];
  operationIds: string[];
  requiredInputs: string[];
  optionalInputs: string[];
  reason: string;
}

export interface PlannedOperation {
  id: string;
  studioId: StudioId;
  capabilityId: string;
  action: string;
  objective: string;
  inputs: Record<string, unknown>;
  dependsOn: string[];
  optionalDependencyIds: string[];
  outputContract: {
    kind: DeliverableKind;
    description: string;
    requiredMetadata: string[];
    requiredVerification: string[];
  };
  approvalRequired: boolean;
  idempotencyKey: string;
  timeoutMs: number;
  retry: { maxAttempts: number; retryableErrors: string[] };
}

export interface WorkPlan {
  runId: string;
  intent: IntentFrame;
  assignments: StudioAssignment[];
  operations: PlannedOperation[];
  executionWaves: string[][];
  collaborationRequired: boolean;
  collaborationReason: string | null;
  unresolvedCapabilityGaps: Array<{ requirement: string; reason: string; alternative?: string }>;
  planVersion: number;
}

export interface AssetProvenance {
  sourceOperationId: string;
  studioId: StudioId;
  sourceType: "generated" | "imported" | "recorded" | "derived";
  sourceUrl?: string;
  license?: string;
  attribution?: string;
  verifiedAt?: string;
  checks: string[];
}

export interface VerifiedAsset {
  id: string;
  ownerUserId: string;
  projectId?: string;
  kind: DeliverableKind;
  title: string;
  mimeType: string;
  storagePath: string;
  byteSize: number;
  metadata: Record<string, unknown>;
  provenance: AssetProvenance;
  verification: {
    passed: boolean;
    checks: Array<{ name: string; passed: boolean; detail: string }>;
    verifiedAt: string;
  };
}

export interface AssetDeliveryReference {
  assetId: string;
  previewUrl: string | null;
  downloadUrl: string;
  expiresAt: string;
  import: { storageBucket: string; storagePath: string; mimeType: string; byteSize: number };
}

export interface StudioOperationResult {
  operationId: string;
  studioId: StudioId;
  status: OperationStatus;
  summary: string;
  assets: VerifiedAsset[];
  deliveries?: AssetDeliveryReference[];
  structuredData?: Record<string, unknown>;
  quality: { passed: boolean; checks: Array<{ name: string; passed: boolean; detail: string }> };
  error?: { code: string; message: string; retryable: boolean };
  startedAt: string;
  finishedAt: string;
}

export interface StudioExecutionContext {
  userId: string;
  projectId?: string;
  runId: string;
  operation: PlannedOperation;
  intent: IntentFrame;
  inputs: Record<string, unknown>;
  signal: AbortSignal;
  services?: Record<string, unknown>;
}

export interface StudioAdapter {
  studioId: StudioId;
  version: string;
  capabilities: StudioCapability[];
  validate(operation: PlannedOperation): { valid: boolean; errors: string[] };
  plan(intent: IntentFrame, requestedCapabilityIds: string[]): Promise<PlannedOperation[]>;
  execute(context: StudioExecutionContext): Promise<StudioOperationResult>;
  verify(result: StudioOperationResult, criteria: AcceptanceCriterion[]): Promise<StudioOperationResult>;
  classifyFailure(error: unknown): { code: string; retryable: boolean; recoveryHint?: string };
}

export interface IntentReview {
  approved:boolean;
  issues:string[];
  missingRequirements:string[];
}

export interface PlanReview {
  approved: boolean;
  issues: string[];
  missingRequirements: string[];
  unnecessaryStudios: StudioId[];
  collaborationValid: boolean;
}

export interface PlannerModel {
  interpret(input: {
    message: string;
    history: Array<{ role: "user" | "assistant"; content: string }>;
    availableStudios: StudioCapability[];
    relevantProjectContext?: string;
    activeStudioId?: StudioId;
    reviewFeedback?:string;
  }): Promise<IntentFrame>;
  reviewIntent?(input:{message:string;history:Array<{role:"user"|"assistant";content:string}>;intent:IntentFrame;relevantProjectContext?:string}):Promise<IntentReview>;
  plan(input: {
    intent: IntentFrame;
    capabilities: StudioCapability[];
    priorResults?: StudioOperationResult[];
    reviewFeedback?: string;
  }): Promise<Omit<WorkPlan, "executionWaves">>;
  reviewPlan(input: { intent: IntentFrame; proposedPlan: Omit<WorkPlan, "executionWaves">; capabilities: StudioCapability[] }): Promise<PlanReview>;
}

export interface RunEvent {
  runId: string;
  operationId?: string;
  type: "run_created" | "plan_approved" | "operation_started" | "operation_completed"
    | "operation_failed" | "operation_retrying" | "approval_requested" | "approval_granted" | "handoff_created" | "verification_passed"
    | "verification_failed" | "run_completed" | "run_blocked";
  timestamp: string;
  payload: Record<string, unknown>;
}
