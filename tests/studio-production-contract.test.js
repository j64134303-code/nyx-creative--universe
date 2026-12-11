import test from "node:test";
import assert from "node:assert/strict";
import { getStudioProductionContract, inferDeliverableType, validateStudioArtifact, NYX_STUDIO_PRODUCTION_CONTRACTS, PRODUCTION_CONTRACT_VERSION } from "../src/studios/StudioProductionContract.js";

test("production contract covers all twelve NYX studios", () => {
  assert.equal(PRODUCTION_CONTRACT_VERSION, 2);
  assert.equal(Object.keys(NYX_STUDIO_PRODUCTION_CONTRACTS).length, 12);
  for (const id of ["film","music","books","voice","games","marketing","characters","audio","animation","comedy","audiobooks","research"]) {
    const contract = getStudioProductionContract(id);
    assert.ok(contract, id + " contract missing");
    assert.ok(contract.deliverables.length, id + " has no deliverable types");
    assert.ok(contract.qualityGates.length, id + " has no quality gates");
  }
});

test("real artifact types are inferred from MIME and asset metadata", () => {
  assert.equal(inferDeliverableType({ mime_type: "video/webm" }), "video");
  assert.equal(inferDeliverableType({ mime_type: "audio/wav" }), "audio");
  assert.equal(inferDeliverableType({ metadata: { deliverableType: "rendered-2d-animation-webm" } }), "video");
  assert.equal(inferDeliverableType({ mime_type: "application/pdf" }), "document");
});

test("artifact handoff rejects empty, ownerless, blocked and mismatched outputs", () => {
  assert.equal(validateStudioArtifact({ id: "a", studio_id: "music", size_bytes: 4096, mime_type: "audio/wav" }, "music").valid, true);
  assert.ok(validateStudioArtifact({ id: "a", studio_id: "music", size_bytes: 0, mime_type: "audio/wav" }, "music").errors.includes("empty_artifact"));
  assert.ok(validateStudioArtifact({ id: "a", size_bytes: 4096, mime_type: "audio/wav" }, "music").errors.includes("missing_owner_studio"));
  assert.ok(validateStudioArtifact({ id: "a", studio_id: "books", size_bytes: 4096, mime_type: "application/pdf" }, "music").errors.includes("owner_mismatch"));
  assert.ok(validateStudioArtifact({ id: "a", studio_id: "music", size_bytes: 4096, mime_type: "audio/wav", metadata: { rightsStatus: "blocked" } }, "music").errors.includes("rights_blocked"));
});

test("unsupported media is never promoted to a handoff-ready artifact", () => {
  const result = validateStudioArtifact({ id: "x", studio_id: "books", size_bytes: 1000, mime_type: "video/mp4" }, "books");
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("unsupported_deliverable_type"));
});

test("reference-only research can be saved but is not eligible for a factual handoff",()=>{
 const result=validateStudioArtifact({id:"r",studio_id:"research",size_bytes:1200,mime_type:"text/markdown",metadata:{qualityStatus:"reference_only"}},"research");
 assert.equal(result.valid,true);
 assert.equal(result.handoffReady,false);
});
test("failed quality verification blocks artifact handoff",()=>{
 const result=validateStudioArtifact({id:"x",studio_id:"audio",size_bytes:1200,mime_type:"audio/wav",metadata:{qualityStatus:"failed"}},"audio");
 assert.equal(result.valid,false);
 assert.ok(result.errors.includes("quality_verification_failed"));
});
