import { PRODUCTION_CONTRACT_VERSION, getStudioProductionContract } from "./StudioProductionContract.js";
/**
 * Project-level orchestration contract shared by every NYX production type.
 * Project type is data from the semantic planner, never a magic user keyword.
 */
export const NYX_PROJECT_TYPES = Object.freeze({
  film: { family: "video", continuity: true, deliverables: ["script", "storyboard", "timeline", "master_video", "audio_mix"] },
  film_edit: { family: "video", continuity: true, deliverables: ["edited_timeline", "master_video", "audio_mix"] },
  series: { family: "episodic", continuity: true, deliverables: ["series_bible", "season_plan", "episode_scripts", "episode_masters"] },
  documentary: { family: "factual_video", continuity: true, deliverables: ["research_dossier", "fact_checks", "script", "master_video", "source_credits"] },
  trailer: { family: "promotional_video", continuity: true, deliverables: ["creative_brief", "shot_plan", "master_video", "audio_mix"] },
  short_video: { family: "video", continuity: false, deliverables: ["timeline", "master_video", "audio_mix"] },
  book: { family: "publishing", continuity: true, deliverables: ["manuscript", "cover", "ebook_export"] },
  audiobook: { family: "publishing_audio", continuity: true, deliverables: ["narration_scripts", "chapter_audio", "assembled_audiobook"] },
  game: { family: "interactive", continuity: true, deliverables: ["game_design", "playable_build", "test_report"] },
  marketing_campaign: { family: "marketing", continuity: true, deliverables: ["campaign_strategy", "creative_assets", "content_calendar", "measurement_plan"] },
  music: { family: "music", continuity: true, deliverables: ["lyrics", "composition", "arrangement", "vocal_take", "finished_song_mix", "stems"] },
  voice: { family: "voice", continuity: true, deliverables: ["voice_direction", "narration_script", "voice_performance"] },
  audio_production: { family: "sound_design", continuity: true, deliverables: ["sound_design_brief", "source_recordings", "sound_mix", "source_attribution"] },
  character: { family: "character_design", continuity: true, deliverables: ["character_bible", "identity_reference", "canon_manifest"] },
  animation: { family: "motion", continuity: true, deliverables: ["storyboard", "animation_render", "audio_mix"] },
  comedy: { family: "performance", continuity: true, deliverables: ["script", "performance_asset"] },
  research: { family: "research", continuity: true, deliverables: ["source_register", "verified_findings", "research_report"] }
});

export function resolveNYXProjectType(plan = {}, leadStudio = "") {
  const requested = String(plan.projectType || plan.productionType || plan.project_type || "").toLowerCase().replace(/[\s-]+/g, "_");
  if (NYX_PROJECT_TYPES[requested]) return requested;
  if (requested === "movie" || requested === "feature_film" || requested === "video") return "film";
  if (requested === "edit" || requested === "video_edit") return "film_edit";
  if (requested === "series_episode" || requested === "tv_series") return "series";
  if (requested === "promo" || requested === "promotional_trailer") return "trailer";
  if (requested === "documentary_film") return "documentary";
  if (requested === "ebook" || requested === "novel" || requested === "manuscript") return "book";
  if (requested === "game_development" || requested === "games") return "game";
  if (requested === "books") return "book";
  if (requested === "audiobooks") return "audiobook";
  if (requested === "marketing") return "marketing_campaign";
  if (requested === "voice" || requested === "voice_production" || requested === "narration") return "voice";
  if (requested === "audio" || requested === "soundscape" || requested === "sound_design") return "audio_production";
  if (requested === "campaign") return "marketing_campaign";
  if (requested === "song") return "music";
  const studioProjectTypes = { film: "film", music: "music", books: "book", voice: "voice", games: "game", marketing: "marketing_campaign", characters: "character", audio: "audio_production", animation: "animation", comedy: "comedy", audiobooks: "audiobook", research: "research" };
  const mappedLeadStudio = studioProjectTypes[leadStudio] || leadStudio;
  if (NYX_PROJECT_TYPES[mappedLeadStudio]) return mappedLeadStudio;
  return "film";
}

export function createNYXProductionManifest({ projectId, productionRunId, plan = {}, leadStudio = "", brief = "", operations = [], knownAssets = [] } = {}) {
  const projectType = resolveNYXProjectType(plan, leadStudio);
  const type = NYX_PROJECT_TYPES[projectType];
  return Object.freeze({
    contractVersion: 1,
    artifactContractVersion: PRODUCTION_CONTRACT_VERSION,
    projectId: projectId || null,
    productionRunId: productionRunId || null,
    projectType,
    family: type.family,
    brief: String(brief || "").slice(0, 12000),
    continuityRequired: type.continuity,
    requiredDeliverables: [...type.deliverables],
    stages: (Array.isArray(operations) ? operations : []).map((operation, index) => ({
      stageId: String(operation.studioId || "unknown") + ":" + String(operation.operation || "unknown"),
      studioId: operation.studioId || null,
      operation: operation.operation || null,
      order: index,
      dependsOn: Array.isArray(operation.dependsOn) ? [...operation.dependsOn] : [],
      outputContract: getStudioProductionContract(operation.studioId)
        ? { ...getStudioProductionContract(operation.studioId), contractVersion: PRODUCTION_CONTRACT_VERSION }
        : null,
      status: "queued"
    })),
    inputAssetIds: [...new Set((Array.isArray(knownAssets) ? knownAssets : []).map(asset => asset?.id).filter(Boolean))]
  });
}
