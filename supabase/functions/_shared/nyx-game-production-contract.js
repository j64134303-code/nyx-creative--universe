/**
 * Canonical NYX Game Creation production contract.
 * Imported by both the browser studio and NYX CORE so their readiness rules
 * cannot drift independently.
 */
export const NYX_GAME_PRODUCTION_CONTRACT_VERSION = 1;

export const NYX_GAME_PRODUCTION_CONTRACT = Object.freeze({
  version: NYX_GAME_PRODUCTION_CONTRACT_VERSION,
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
  requiredEvidence: [
    "creator-brief-preserved",
    "genre-specific-runtime-identity",
    "asset-integrity-and-provenance",
    "runtime-boot-and-no-critical-errors",
    "android-touch-controls",
    "desktop-keyboard-controls",
    "genre-mechanics-live-playthrough",
    "ai-and-physics-state-transitions",
    "objectives-progression-win-and-loss",
    "pause-restart-and-recovery",
    "save-close-reopen-resume",
    "audio-and-accessibility",
    "mobile-and-desktop-performance",
    "end-to-end-live-gameplay"
  ],
  rejectionConditions: [
    "generic-template-or-reskin",
    "prototype-only-build",
    "missing-genre-runtime",
    "missing-required-assets",
    "unverified-gameplay-state",
    "failed-live-playthrough",
    "incomplete-save-and-resume"
  ]
});

export function createNYXGameProductionContract({ genres = [], profiles = [] } = {}) {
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
    ...NYX_GAME_PRODUCTION_CONTRACT,
    genres: normalizedGenres,
    profiles: normalizedProfiles,
    unsupportedGenres,
    productionReady: normalizedProfiles.length > 0 &&
      normalizedProfiles.length === normalizedGenres.length &&
      unsupportedGenres.length === 0 &&
      normalizedProfiles.every(profile => profile.productionReady && Boolean(profile.runtimeAdapterId))
  };
}

export function isNYXGameProductionContractReady(contract) {
  return Boolean(
    contract &&
    contract.version === NYX_GAME_PRODUCTION_CONTRACT_VERSION &&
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

export function getNYXGameProductionContractBlockers(contract) {
  if (!contract) return ["Canonical NYX game production contract is missing"];
  const blockers = [];
  for (const genre of contract.unsupportedGenres || []) blockers.push("No dedicated gameplay profile exists for " + genre);
  for (const profile of contract.profiles || []) {
    if (profile.productionReady !== true || !profile.runtimeAdapterId) {
      blockers.push("Dedicated production runtime is not verified for " + profile.genre);
    }
  }
  if (contract.templateFallbackAllowed !== false) blockers.push("Generic template fallback is not disabled");
  if (contract.version !== NYX_GAME_PRODUCTION_CONTRACT_VERSION) blockers.push("Game production contract version mismatch");
  return [...new Set(blockers)];
}
