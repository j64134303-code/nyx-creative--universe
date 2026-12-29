/**
 * NYX universal production contract.
 *
 * Every studio writes durable project artifacts through this contract. A saved
 * file is not automatically a finished project: it must have an owner, a real
 * file type, non-zero bytes, a project record and a supported handoff type.
 * Capability declarations describe the current built-in engines honestly;
 * they are not claims that unsupported premium/3D/live services exist.
 */
export const PRODUCTION_CONTRACT_VERSION = 4;

// Versioned contract shared by NYX CORE, Game Creation, workers and QA.
export const GAME_ENGINE_CONTRACT_VERSION = 7;

export const GAME_CREATION_PRODUCTION_REQUIREMENTS = Object.freeze({
  version: GAME_ENGINE_CONTRACT_VERSION,
  templateFallbackAllowed: false,
  completionState: "finished-game",
  requiredWorkstreams: [
    "world-environment",
    "characters-animation",
    "ai-physics",
    "genre-gameplay",
    "audio-cinematics",
    "production-qa"
  ],
  conditionalWorkstreams: ["online-live-services", "large-world-streaming", "horror-survival-mechanics"],
  requiredEvidence: [
    "creator-brief-preserved",
    "genre-specific-runtime-identity",
    "asset-integrity-and-provenance",
    "distinct-main-character-and-population-models-and-animation-evidence-when-requested",
    "large-world-chunk-streaming-and-recovery-when-requested",
    "horror-threat-director-patrol-pursuit-and-ambush-when-requested",
    "horror-player-combat-and-independent-cooldowns-when-requested",
    "horror-key-gated-exit-and-survival-endings-when-requested",
    "survival-resource-gathering-and-consumption-when-requested",
    "survival-hunger-thirst-weather-and-day-cycle-when-requested",
    "survival-shelter-temperature-and-threat-mitigation-when-requested",
    "runtime-boot-and-no-critical-errors",
    "android-touch-controls",
    "desktop-keyboard-controls",
    "genre-mechanics-live-playthrough",
    "ai-and-physics-state-transitions",
    "objectives-progression-win-and-loss",
    "pause-restart-and-recovery",
    "save-close-reopen-resume",
    "unique-game-instance-identity-and-versioned-isolated-progress-storage",
    "audio-and-accessibility",
    "mobile-and-desktop-performance",
    "online-authoritative-session-and-state-sync-when-requested",
    "team-objective-and-scoring-sync-when-requested",
    "reconnect-latency-and-network-impairment-recovery-when-requested",
    "anti-cheat-and-server-validation-when-requested",
    "concurrent-player-load-and-soak-test-when-requested",
    "end-to-end-live-gameplay"
  ],
  rejectionConditions: [
    "generic-template-or-reskin",
    "prototype-only-build",
    "missing-genre-runtime",
    "missing-required-assets",
    "unverified-gameplay-state",
    "failed-live-playthrough",
    "incomplete-save-and-resume",
    "cross-game-progress-contamination",
    "unrecoverable-or-invalid-save"
  ]
});

export function createGameGenreProductionContract({ genres = [], profiles = [] } = {}) {
  const normalizedGenres = [...new Set((Array.isArray(genres) ? genres : []).map(value => String(value || "").trim()).filter(Boolean))];
  const normalizedProfiles = (Array.isArray(profiles) ? profiles : []).map(profile => ({
    genre: String(profile?.genre || "").trim(),
    profileStatus: profile?.profileStatus || "unsupported",
    gameplayLoop: Array.isArray(profile?.loop) ? [...profile.loop] : [],
    mechanics: Array.isArray(profile?.mechanics) ? [...profile.mechanics] : [],
    stateModel: Array.isArray(profile?.state) ? [...profile.state] : [],
    inputActions: Array.isArray(profile?.inputs) ? [...profile.inputs] : [],
    requiredAdapters: Array.isArray(profile?.needs) ? [...profile.needs] : [],
    runtimeAdapterId: profile?.runtimeAdapterId || null,
    productionReady: profile?.productionReady === true
  }));
  const unsupportedGenres = normalizedProfiles.filter(profile => profile.profileStatus !== "defined").map(profile => profile.genre);
  return {
    ...GAME_CREATION_PRODUCTION_REQUIREMENTS,
    genres: normalizedGenres,
    profiles: normalizedProfiles,
    unsupportedGenres,
    productionReady: normalizedProfiles.length > 0 &&
      normalizedProfiles.length === normalizedGenres.length &&
      unsupportedGenres.length === 0 &&
      normalizedProfiles.every(profile => profile.productionReady && Boolean(profile.runtimeAdapterId))
  };
}

export function isGameGenreProductionContractReady(contract) {
  return Boolean(
    contract &&
    contract.version === GAME_ENGINE_CONTRACT_VERSION &&
    contract.templateFallbackAllowed === false &&
    contract.productionReady === true &&
    Array.isArray(contract.genres) &&
    contract.genres.length > 0 &&
    Array.isArray(contract.profiles) &&
    contract.profiles.length === contract.genres.length &&
    contract.unsupportedGenres?.length === 0 &&
    contract.profiles.every(profile => profile.productionReady === true && Boolean(profile.runtimeAdapterId))
  );
}

export function getGameGenreProductionContractBlockers(contract) {
  if (!contract) return ["Canonical NYX game production contract is missing"];
  const blockers = [];
  for (const genre of contract.unsupportedGenres || []) blockers.push("No dedicated gameplay profile exists for " + genre);
  for (const profile of contract.profiles || []) {
    if (profile.productionReady !== true || !profile.runtimeAdapterId) {
      blockers.push("Dedicated production runtime is not verified for " + profile.genre);
    }
  }
  if (contract.templateFallbackAllowed !== false) blockers.push("Generic template fallback is not disabled");
  if (contract.version !== GAME_ENGINE_CONTRACT_VERSION) blockers.push("Game production contract version mismatch");
  return [...new Set(blockers)];
}

// The only request planner/orchestrator used by the production application.
// Studio-specific actions are worker capabilities on this same authenticated API.
export const NYX_EXECUTION_FUNCTION = "nyx-core";

export const NYX_STUDIO_PRODUCTION_CONTRACTS = Object.freeze({
  film: { name: "Film & Video", deliverables: ["video", "audio", "image", "document", "project"], formats: ["video/mp4", "video/webm", "audio/wav", "image/png", "image/jpeg", "application/json", "text/plain"], qualityGates: ["timeline_valid", "media_decodable", "duration_verified", "audio_mix_valid", "export_reopened"] },
  music: { name: "Music", deliverables: ["audio", "document", "project"], formats: ["audio/wav", "audio/mpeg", "audio/ogg", "audio/webm", "audio/mp4", "audio/aac", "application/json", "text/plain", "text/markdown"], qualityGates: ["audio_decodable", "duration_verified", "stems_manifested"] },
  books: { name: "Books & Writing", deliverables: ["document", "image", "project"], formats: ["application/pdf", "application/epub+zip", "text/markdown", "text/plain", "application/json", "image/png"], qualityGates: ["manuscript_nonempty", "chapter_order_valid", "export_reopened"] },
  voice: { name: "Storytelling & Voice", deliverables: ["audio", "document", "project"], formats: ["audio/wav", "audio/mpeg", "text/plain", "text/markdown", "application/json"], qualityGates: ["script_present", "audio_decodable", "duration_verified"] },
  games: { name: "Game Creation", deliverables: ["game", "document", "image", "audio", "project"], formats: ["text/html", "application/zip", "application/json", "image/png", "audio/wav"], qualityGates: ["game_engine_contract_version_match", "no_default_template_substitution", "genre_specific_loop_verified", "game_html_structure_verified", "asset_integrity_verified", "runtime_boot_verified", "input_handlers_present", "requested_mechanics_verified", "win_loss_states_verified", "runtime_save_restore_verified", "audio_accessibility_verified", "performance_budget_verified", "desktop_browser_playtest", "mobile_browser_playtest_when_requested"] },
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
  "text/plain": "document", "text/markdown": "document", "text/html": "game",
  "application/json": "document", "application/zip": "game"
});

export function inferDeliverableType(asset = {}) {
  const explicit = String(asset.deliverable_type || asset.deliverableType || asset.metadata?.deliverableType || "").toLowerCase();
  if (["video", "audio", "image", "document", "game", "campaign", "project"].includes(explicit)) return explicit;
  if (/^playable-html5-(?:game|[a-z0-9-]*prototype)$/.test(explicit)) return "game";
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
  const rawMime = String(asset.mime_type || asset.mimeType || "").toLowerCase().split(";")[0].trim();
  const mime = rawMime === "audio/x-wav" ? "audio/wav" : rawMime;
  const deliverableType = inferDeliverableType(asset);
  if (!mime && !deliverableType) errors.push("missing_file_type");
  const contract = NYX_STUDIO_PRODUCTION_CONTRACTS[owner];
  if (!contract) errors.push("unknown_studio");
  if (contract && deliverableType && !contract.deliverables.includes(deliverableType)) errors.push("unsupported_deliverable_type");
  if (contract && mime && !contract.formats.includes(mime)) errors.push("unsupported_file_format");
  const metadata = asset.metadata && typeof asset.metadata === "object" ? asset.metadata : {};
  const savedGamePrototype = owner === "games" && deliverableType === "game" && metadata.prototypeOnly === true && metadata.finishedGame !== true;
  if (metadata.handoffReady === false && !savedGamePrototype) errors.push("handoff_disabled");
  if (metadata.qualityStatus === "failed") errors.push("quality_verification_failed");
  if (metadata.qualityStatus && !["verified", "reference_only"].includes(metadata.qualityStatus)) errors.push("quality_not_verified");
  if (metadata.rightsStatus === "blocked" || metadata.licenseStatus === "blocked") errors.push("rights_blocked");
  return {
    valid: errors.length === 0,
    handoffReady: errors.length === 0 && metadata.qualityStatus !== "reference_only" && metadata.handoffReady !== false && !(owner === "games" && deliverableType === "game" && (metadata.prototypeOnly === true || metadata.finishedGame !== true)),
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

/**
 * One source of truth for turning a creator's plain-language game brief into
 * required verification evidence. The same checks are consumed by the Worker,
 * completion gate and recovery reconciler.
 */
export function getRequiredGameVerificationChecks(brief = "") {
  const text = String(brief || "").toLowerCase();
  const checks = new Set(["desktopBrowser"]);
  const requirements = [
    [/\b(?:mobile|android|touch)\b/, ["androidBrowser", "mobileControls"]],
    [/\bhealth\b/, ["health"]],
    [/\b(?:combat|fight|attack|baton|weapon)\b/, ["combat"]],
    [/\bobjective\b/, ["objectiveTracking"]],
    [/\b(?:save|resume|progress)\b/, ["saveResume"]],
    [/\b(?:guard|enemy|hostile)\b/, ["guardAI"]],
    [/\b(?:aggressive|challenging)\b/, ["aggressiveGuard"]],
    [/\bbrass key\b/, ["brassKey"]],
    [/\bservice baton\b/, ["serviceBaton"]],
    [/\b(?:locked emergency exit|locked exit)\b/, ["lockedExit"]],
    [/\b(?:unlock|key)\b.*\bexit\b|\bexit\b.*\b(?:unlock|key)\b/, ["exitUnlock"]],
    [/\b(?:subway|station)\b/, ["abandonedStation"]],
    [/\bdark tunnels?\b/, ["darkTunnels"]],
    [/\bflickering lights?\b/, ["flickeringLights"]]
  ];
  for (const [pattern, names] of requirements) {
    if (pattern.test(text)) names.forEach(name => checks.add(name));
  }
  const survivalRequest = /\b(?:survival|survive|hunger|thirst|shelter|gather|craft)\b/.test(text);
  if (survivalRequest) {
    checks.add("survivalResourceLoop");
    checks.add("survivalNeedsAndDayCycle");
    checks.add("survivalShelterAndThreat");
  }
  const horrorRequest = /\b(?:horror|survival horror|slasher|paranormal horror|psychological horror)\b/.test(text);
  if (horrorRequest && /\b(?:guard|enemy|hostile|ambush|threat director)\b/.test(text)) checks.add("horrorThreatDirector");
  if (horrorRequest && /\b(?:combat|fight|attack|baton|weapon)\b/.test(text)) checks.add("horrorCombatCooldowns");
  if (horrorRequest && /\b(?:key|locked exit|emergency exit|escape)\b/.test(text)) checks.add("horrorKeyGatedExit");
  if (/\b(?:open.?world|massive world|large world|persistent world|seamless world)\b/.test(text)) {
    checks.add("worldStreaming");
  }
  // Remove explicitly negated population terms before inferring a living-world
  // requirement. "No people or animals" must not turn an abandoned setting
  // into a populated-world asset requirement.
  const positivePopulationText = text.replace(
    /\b(?:no|without|zero)\s+(?:people|persons|personnel|crowds?|villagers|civilians|residents|farmers|workers|animals|wildlife|dinosaurs?|monsters?|dragons?|creatures|beasts)\b(?:\s+(?:or|and)\s+(?:people|persons|personnel|crowds?|villagers|civilians|residents|farmers|workers|animals|wildlife|dinosaurs?|monsters?|dragons?|creatures|beasts)\b)*/g,
    " "
  );
  if (/\b(?:people|persons|personnel|crowd|crowds|villagers|civilians|residents|farmers|workers|animals|wildlife|dinosaurs?|monsters?|dragons?|creatures|beasts|inhabited|living world|busy city|populated world)\b/.test(positivePopulationText)) {
    checks.add("worldPopulationAssets");
  }
  if (/\b(?:online|multiplayer|co.?op|cooperative|team game|team play|live session|shared world)\b/.test(text)) {
    for (const check of [
      "onlineSessionLifecycle",
      "authoritativeStateSync",
      "teamObjectiveSync",
      "reconnectAndLatencyRecovery",
      "networkSecurityAndAntiCheat",
      "concurrentPlayerLoad"
    ]) checks.add(check);
  }
  return [...checks];
}

/**
 * A game build is not a completed game merely because an HTML file was saved.
 * Completion requires the saved game artifact plus explicit verification for
 * every feature inferred from the original brief.
 */
export function validateGameCompletionEvidence(asset, brief = "") {
  const metadata = asset?.metadata && typeof asset.metadata === "object" ? asset.metadata : {};
  const gameplay = metadata.gameplayVerification && typeof metadata.gameplayVerification === "object"
    ? metadata.gameplayVerification : {};
  const requiredChecks = getRequiredGameVerificationChecks(brief);
  const errors = [];
  if (!asset?.id || !asset?.signedUrl) errors.push("game_build_not_saved_and_reopenable");
  if (metadata.deliverableType !== "playable-html5-game") errors.push("playable_game_artifact_missing");
  if (metadata.prototypeOnly === true || metadata.finishedGame !== true) errors.push("prototype_not_finished_game");
  if (metadata.qualityStatus !== "verified") errors.push("game_quality_not_verified");
  if (metadata.handoffReady !== true || metadata.artifactValidation?.valid !== true) errors.push("game_artifact_not_handoff_verified");
  if (gameplay.passed !== true) errors.push("gameplay_verification_not_passed");
  if (requiredChecks.includes("worldPopulationAssets")) {
    const readiness = metadata.worldPopulationAssetReadiness && typeof metadata.worldPopulationAssetReadiness === "object"
      ? metadata.worldPopulationAssetReadiness : {};
    if (readiness.ready !== true || (Array.isArray(readiness.blockers) && readiness.blockers.length > 0)) {
      errors.push("world_population_assets_not_ready");
    }
  }
  for (const check of requiredChecks) {
    if (gameplay[check] !== true) errors.push("missing_gameplay_check:" + check);
  }
  return { valid: errors.length === 0, errors, requiredChecks };
}

/**
 * Stable request identity for a creator intent inside one conversation/project.
 * Retries of the same brief resolve to the same production run instead of
 * generating a fresh random run ID. A deliberate new project or changed brief
 * receives a different identity.
 */
export function createStableProductionRunId({ conversationId, projectId, brief } = {}) {
  const normalizedBrief = String(brief || "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
  const identity = [String(conversationId || ""), String(projectId || ""), normalizedBrief].join("\u001f");
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < identity.length; index += 1) {
    const code = identity.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ (code + index), 0x85ebca6b) >>> 0;
  }
  return "nyx-" + first.toString(36) + second.toString(36);
}

/** Checks that a creator can reasonably attest during a manual playthrough.
 * Desktop/mobile browser automation remains a separate NYX verification step.
 */
export function getCreatorManualGameplayChecks(brief = "") {
  return getRequiredGameVerificationChecks(brief).filter(check =>
    check !== "desktopBrowser" && check !== "androidBrowser"
  );
}
