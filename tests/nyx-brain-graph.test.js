import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const temp = mkdtempSync(join(tmpdir(), "nyx-brain-test-"));
const bundle = join(temp, "plan-graph.mjs");
execFileSync("npx", ["esbuild", "supabase/functions/nyx-brain/plan-graph.ts", "--bundle", "--format=esm", "--platform=node", "--outfile=" + bundle], { stdio: "pipe" });
const { compileWorkPlan, buildExecutionWaves, WorkPlanError } = await import(pathToFileURL(bundle).href);
const { STUDIO_IDS, listCapabilities, STUDIO_CATALOG } = await import(pathToFileURL(join(temp, "catalog.mjs")).href).catch(async () => {
  const catalogBundle = join(temp, "catalog.mjs");
  execFileSync("npx", ["esbuild", "supabase/functions/nyx-brain/studio-catalog.ts", "--bundle", "--format=esm", "--platform=node", "--outfile=" + catalogBundle], { stdio: "pipe" });
  return import(pathToFileURL(catalogBundle).href);
});

// These fixtures model adapters already verified by their own tests; production stays planned until registration.
for (const capabilities of Object.values(STUDIO_CATALOG)) for (const capability of capabilities) capability.availability = "implemented";

const { findCapability } = await import(pathToFileURL(join(temp, "catalog.mjs")).href).catch(async () => { const catalogBundle=join(temp,"catalog.mjs"); execFileSync("npx",["esbuild","supabase/functions/nyx-brain/studio-catalog.ts","--bundle","--format=esm","--platform=node","--outfile="+catalogBundle],{stdio:"pipe"}); return import(pathToFileURL(catalogBundle).href); });
const testCapabilityLookup = id => { const cap=findCapability(id); return cap ? {...cap,availability:"implemented"} : undefined; };
const plannedCapabilityLookup = id => { const cap=findCapability(id); return cap ? {...cap,availability:"planned"} : undefined; };

const intent = {
  goal: "Create the requested deliverable",
  intent: "create_new",
  requestedDeliverables: [{ kind: "document", description: "A finished document" }],
  constraints: [],
  acceptanceCriteria: [{ id: "saved", description: "Saved and reopened", verification: "reopen", required: true }],
  ambiguity: [],
  confidence: 0.95,
  preserveVerbatim: "Create the requested deliverable"
};

function operation(id, studioId, capabilityId, action, dependsOn = [], optionalDependencyIds = []) {
  const kind = capabilityId.startsWith("audiobooks.") || capabilityId.startsWith("audio.") ? "audio" : capabilityId.startsWith("music.") ? "music" : "document";
  return {
    id, studioId, capabilityId, action, objective: "Complete the owned specialist task",
    inputs: { brief: "creator brief" }, dependsOn, optionalDependencyIds,
    outputContract: { kind, description: "Saved specialist output", requiredMetadata: ["title"], requiredVerification: ["reopen"] },
    approvalRequired: false, idempotencyKey: "run:" + id, timeoutMs: 30000,
    retry: { maxAttempts: 1, retryableErrors: [] }
  };
}

function plan(operations, assignments, collaborationRequired = false, collaborationReason = null) {
  return { runId: "test-run", intent, assignments, operations, collaborationRequired, collaborationReason, unresolvedCapabilityGaps: [], planVersion: 1 };
}

test("the new capability catalogue covers all twelve specialist studios", () => {
  assert.equal(STUDIO_IDS.length, 12);
  assert.equal(listCapabilities().length >= 12, true);
  for (const id of STUDIO_IDS) assert.ok(listCapabilities().some(cap => cap.studioId === id), id + " has a capability charter");
});

test("a studio can own and complete a standalone plan without collaborators", () => {
  const op = operation("books-1", "books", "books.manuscript", "draft");
  const compiled = compileWorkPlan(plan([op], [{ studioId: "books", purpose: "Write the manuscript", ownedOutputs: ["manuscript"], operationIds: ["books-1"], requiredInputs: [], optionalInputs: [], reason: "The request is a writing task." }]), testCapabilityLookup);
  assert.deepEqual(compiled.executionWaves, [["books-1"]]);
  assert.equal(compiled.collaborationRequired, false);
});

test("genuine cross-studio work orders dependent handoffs in waves", () => {
  const a = operation("book-1", "books", "books.manuscript", "draft");
  const b = operation("audio-1", "audiobooks", "audiobooks.produce", "validate_manuscript", ["book-1"]);
  const assignments = [
    { studioId: "books", purpose: "Write the book", ownedOutputs: ["manuscript"], operationIds: ["book-1"], requiredInputs: [], optionalInputs: [], reason: "A manuscript is required." },
    { studioId: "audiobooks", purpose: "Prepare audio", ownedOutputs: ["audiobook"], operationIds: ["audio-1"], requiredInputs: ["book-1"], optionalInputs: [], reason: "The user requested an audiobook." }
  ];
  const compiled = compileWorkPlan(plan([a,b], assignments, true, "The audiobook requires the completed manuscript."), testCapabilityLookup);
  assert.deepEqual(compiled.executionWaves, [["book-1"], ["audio-1"]]);
});

test("decorative collaborators without concrete operations are rejected", () => {
  const op = operation("music-1", "music", "music.compose", "compose");
  const assignments = [
    { studioId: "music", purpose: "Compose music", ownedOutputs: ["music"], operationIds: ["music-1"], requiredInputs: [], optionalInputs: [], reason: "Music was requested." },
    { studioId: "film", purpose: "Unneeded collaborator", ownedOutputs: [], operationIds: [], requiredInputs: [], optionalInputs: [], reason: "Film was mentioned." }
  ];
  assert.throws(() => compileWorkPlan(plan([op], assignments, true, "No concrete film work."), testCapabilityLookup), WorkPlanError);
});

test("required dependency cycles are rejected before execution", () => {
  const a = operation("a", "books", "books.manuscript", "draft", ["b"]);
  const b = operation("b", "books", "books.manuscript", "revise", ["a"]);
  assert.throws(() => buildExecutionWaves([a,b]), error => error.code === "DEPENDENCY_CYCLE");
});

test("optional handoffs never block otherwise independent studio work", () => {
  const a = operation("film-1", "film", "film.develop", "screenplay");
  const b = operation("audio-1", "audio", "audio.design_mix", "mix_audio", [], ["film-1"]);
  assert.deepEqual(buildExecutionWaves([a,b]), [["film-1","audio-1"]]);
});

test("production plans cannot execute capabilities until a verified adapter is registered", () => {
  const op = operation("book-unavailable", "books", "books.manuscript", "draft");
  const assignment = [{ studioId: "books", purpose: "Write", ownedOutputs: ["book"], operationIds: ["book-unavailable"], requiredInputs: [], optionalInputs: [], reason: "Writing request." }];
  assert.throws(() => compileWorkPlan(plan([op], assignment), plannedCapabilityLookup), error => error.code === "CAPABILITY_NOT_EXECUTABLE");
});

test("capability actions cannot be invented outside a studio's charter", () => {
  const op = operation("book-1", "books", "books.manuscript", "publish_to_social");
  const assignment = [{ studioId: "books", purpose: "Write", ownedOutputs: ["book"], operationIds: ["book-1"], requiredInputs: [], optionalInputs: [], reason: "Writing request." }];
  assert.throws(() => compileWorkPlan(plan([op], assignment), testCapabilityLookup), error => error.code === "UNSUPPORTED_CAPABILITY_ACTION");
});

rmSync(temp, { recursive: true, force: true });
