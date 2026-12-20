/**
 * NYX universal production contract.
 *
 * Every studio writes durable project artifacts through this contract. A saved
 * file is not automatically a finished project: it must have an owner, a real
 * file type, non-zero bytes, a project record and a supported handoff type.
 * Capability declarations describe the current built-in engines honestly;
 * they are not claims that unsupported premium/3D/live services exist.
 */
export const PRODUCTION_CONTRACT_VERSION = 2;

export const NYX_STUDIO_PRODUCTION_CONTRACTS = Object.freeze({
  film: { name: "Film & Video", deliverables: ["video", "audio", "image", "document", "project"], formats: ["video/mp4", "video/webm", "audio/wav", "image/png", "image/jpeg", "application/json", "text/plain"], qualityGates: ["timeline_valid", "media_decodable", "duration_verified", "audio_mix_valid", "export_reopened"] },
  music: { name: "Music", deliverables: ["audio", "document", "project"], formats: ["audio/wav", "audio/mpeg", "audio/ogg", "audio/webm", "audio/mp4", "audio/aac", "application/json", "text/plain", "text/markdown"], qualityGates: ["audio_decodable", "duration_verified", "stems_manifested"] },
  books: { name: "Books & Writing", deliverables: ["document", "image", "project"], formats: ["application/pdf", "application/epub+zip", "text/markdown", "text/plain", "application/json", "image/png"], qualityGates: ["manuscript_nonempty", "chapter_order_valid", "export_reopened"] },
  voice: { name: "Storytelling & Voice", deliverables: ["audio", "document", "project"], formats: ["audio/wav", "audio/mpeg", "text/plain", "text/markdown", "application/json"], qualityGates: ["script_present", "audio_decodable", "duration_verified"] },
  games: { name: "Game Creation", deliverables: ["game", "document", "image", "audio", "project"], formats: ["text/html", "application/zip", "application/json", "image/png", "audio/wav"], qualityGates: ["game_html_structure_verified", "canvas_loop_present", "input_handlers_present"] },
  marketing: { name: "Marketing", deliverables: ["campaign", "document", "image", "video", "project"], formats: ["application/pdf", "text/markdown", "text/plain", "application/json", "image/png", "video/mp4"], qualityGates: ["campaign_metadata_present", "objective_and_audience_present", "content_calendar_present", "cta_present"] },
  characters: { name: "Character Studio", deliverables: ["image", "document", "project"], formats: ["image/png", "image/jpeg", "image/webp", "application/json", "text/plain", "text/markdown"], qualityGates: ["image_decodable", "identity_metadata_present", "canon_manifest_saved"] },
  audio: { name: "Audio Production", deliverables: ["audio", "project"], formats: ["audio/wav", "audio/mpeg", "audio/ogg", "application/json"], qualityGates: ["source_tracks_resolved", "wav_mix_structure_verified", "mix_duration_verified"] },
  animation: { name: "Animation", deliverables: ["video", "image", "document", "project"], formats: ["video/webm", "video/mp4", "image/png", "application/json", "text/markdown", "text/plain"], qualityGates: ["webgl_or_canvas_frames_rendered", "motion_verified", "video_reopened"] },
  comedy: { name: "Comedy & Entertainment", deliverables: ["document", "audio", "video", "project"], formats: ["text/markdown", "text/plain", "application/json", "audio/wav", "video/webm", "video/mp4"], qualityGates: ["script_nonempty", "scene_structure_valid", "script_export_saved"] },
  audiobooks: { name: "Audiobook Production", deliverables: ["audio", "document", "project"], formats: ["audio/wav", "audio/mpeg", "application/pdf", "text/plain", "application/json"], qualityGates: ["chapter_text_present", "chapter_audio_verified", "chapter_order_valid", "assembly_reopened"] },
  research: { name: "Research & Discovery", deliverables: ["document", "image", "video", "audio", "project"], formats: ["application/pdf", "text/markdown", "text/plain", "application/json", "image/png", "image/jpeg", "video/mp4", "audio/wav"], qualityGates: ["source_urls_present", "publisher_text_verified", "reuse_status_recorded"] }
});

const MIME_TO_DELIVERABLE = Object.freeze({
  "video/mp4": "video", "video/webm": "video", "video/quicktime": "video",
  "audio/wav": "audio", "audio/x-wav": "audio", "audio/mpeg": "audio", "audio/ogg": "audio",
  "image/png": "image", "image/jpeg": "image", "image/webp": "image",
  "application/pdf": "document", "application/epub+zip": "document",
  "text/plain": "document", "text/markdown": "document", "text/html": "document",
  "application/json": "document", "application/zip": "game"
});

export function inferDeliverableType(asset = {}) {
  const explicit = String(asset.deliverable_type || asset.deliverableType || asset.metadata?.deliverableType || "").toLowerCase();
  if (["video", "audio", "image", "document", "game", "campaign", "project"].includes(explicit)) return explicit;
  if (/webm|mp4|mov|video/.test(explicit)) return "video";
  if (/wav|mp3|ogg|audio/.test(explicit)) return "audio";
  if (/png|jpe?g|webp|image/.test(explicit)) return "image";
  const mime = String(asset.mime_type || asset.mimeType || "").toLowerCase().split(";")[0].trim();
  if (MIME_TO_DELIVERABLE[mime]) return MIME_TO_DELIVERABLE[mime];
  const type = String(asset.asset_type || asset.assetType || "").toLowerCase();
  return ["video", "audio", "image", "document"].includes(type) ? type : null;
}

/** Validate the durable artifact record before allowing a cross-studio handoff. */
export function validateStudioArtifact(asset, expectedStudioId) {
  const errors = [];
  if (!asset || typeof asset !== "object") return { valid: false, errors: ["missing_artifact"] };
  if (!asset.id) errors.push("missing_asset_id");
  const owner = asset.studio_id || asset.studioId || asset.metadata?.ownerStudioId;
  if (!owner) errors.push("missing_owner_studio");
  if (expectedStudioId && owner !== expectedStudioId) errors.push("owner_mismatch");
  const size = Number(asset.size_bytes ?? asset.sizeBytes ?? asset.size ?? 0);
  if (!Number.isFinite(size) || size <= 0) errors.push("empty_artifact");
  const mime = String(asset.mime_type || asset.mimeType || "").toLowerCase().split(";")[0].trim();
  const deliverableType = inferDeliverableType(asset);
  if (!mime && !deliverableType) errors.push("missing_file_type");
  const contract = NYX_STUDIO_PRODUCTION_CONTRACTS[owner];
  if (!contract) errors.push("unknown_studio");
  if (contract && deliverableType && !contract.deliverables.includes(deliverableType)) errors.push("unsupported_deliverable_type");
  const metadata = asset.metadata && typeof asset.metadata === "object" ? asset.metadata : {};
  if (metadata.handoffReady === false) errors.push("handoff_disabled");
  if (metadata.qualityStatus === "failed") errors.push("quality_verification_failed");
  if (metadata.rightsStatus === "blocked" || metadata.licenseStatus === "blocked") errors.push("rights_blocked");
  return {
    valid: errors.length === 0,
    handoffReady: errors.length === 0 && metadata.qualityStatus !== "reference_only" && metadata.handoffReady !== false,
    errors,
    studioId: owner || null,
    deliverableType,
    mimeType: mime || null,
    sizeBytes: Number.isFinite(size) ? size : 0,
    requiresQualityReview: true
  };
}

/** Capability check shared by planners, studio workspaces and integration tests. */
export function getStudioProductionContract(studioId) {
  return NYX_STUDIO_PRODUCTION_CONTRACTS[studioId] || null;
}
