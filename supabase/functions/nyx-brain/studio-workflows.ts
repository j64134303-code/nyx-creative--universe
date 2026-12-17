import type { StudioId } from "./contracts.ts";

export type WorkflowStageKind =
  | "understand" | "discover" | "inspect" | "research" | "prepare"
  | "design" | "create" | "edit" | "assemble" | "review"
  | "verify" | "save" | "preview" | "import" | "export" | "publish";

export interface StudioWorkflowStage {
  id: string;
  name: string;
  kind: WorkflowStageKind;
  purpose: string;
  required: boolean;
  dependsOn: string[];
  outputs: string[];
  qualityGate: string[];
  conditional?: "if_research_needed" | "if_existing_material" | "if_editing" | "if_external_delivery" | "if_publish_requested";
  maxAttempts: number;
  timeoutMs: number;
}

export interface StudioWorkflowDefinition {
  studioId: StudioId;
  version: number;
  capabilities: string[];
  stages: StudioWorkflowStage[];
  finalDeliverableRequirements: string[];
}

const s = (
  id: string, name: string, kind: WorkflowStageKind, purpose: string,
  outputs: string[], qualityGate: string[], dependsOn: string[] = [],
  conditional?: StudioWorkflowStage["conditional"], required = true
): StudioWorkflowStage => ({ id, name, kind, purpose, outputs, qualityGate, dependsOn, conditional, required, maxAttempts:2, timeoutMs:id==="render"||id==="assemble"||kind==="export"?900000:kind==="create"?300000:120000 });

const delivery = (prefix: string, input: string) => [
  s(prefix+"_review","Specialist review","review","Review the actual result against the creator's brief, constraints and studio standards.",["review_report"],["brief_alignment","completeness"],[input],prefix==="research"?"if_evidence_research":undefined),
  s(prefix+"_verify","Technical and content verification","verify","Run the relevant content, file-integrity, rights, decode or playback checks. A status message is not proof.",["verification_report"],["required_checks_passed"],[prefix+"_review"],prefix==="research"?"if_evidence_research":undefined),
  s(prefix+"_save","Save the finished result","save","Persist the real deliverable and its metadata in the creator's project or studio workspace.",["saved_asset"],["asset_exists","owner_matches","storage_path_valid"],[prefix+"_verify"],prefix==="research"?"if_evidence_research":undefined),
  s(prefix+"_import","Prepare project import","import","Register the saved asset with the project workspace and prepare its supported import metadata for other studios or editing tools.",["import_reference","import_metadata"],["asset_registered","mime_matches","import_compatibility"],[prefix+"_save"]),
  s(prefix+"_preview","Prepare preview and playback","preview","Create a usable preview or playback entry when the asset format supports it.",["preview_reference"],["preview_opens","playback_when_applicable"],[prefix+"_import"]),
  s(prefix+"_export","Prepare download and interchange","export","Expose the original file, supported interchange formats and a verified download route.",["download_reference"],["download_resolves","mime_matches","file_size_matches"],[prefix+"_import"])
];

export const STUDIO_WORKFLOWS: Record<StudioId, StudioWorkflowDefinition> = {
  film: {
    studioId:"film",version:1,capabilities:["film.develop","film.retrieve","film.edit_export"],
    stages:[
      s("brief","Interpret film brief","understand","Establish intended audience, format, runtime, aspect ratio, style, story, constraints and required deliverables.",["film_brief"],["brief_complete"]),
      s("film_research","Research film craft and references","research","Research relevant film scenes, visual language, camera and lighting techniques, editing approaches, production design, locations and distribution or licensing details when useful.",["film_research"],["source_inspection","reference_relevance","rights_disclosed"],["brief"],"if_research_needed",false),
      s("reference_discovery","Find visual and factual references","discover","Find existing footage, visual references or evidence only when the task needs them.",["reference_candidates"],["source_relevance"],["brief"],"if_research_needed",false),
      s("reference_inspection","Inspect and clear references","inspect","Inspect the actual media, confirm relevance, source identity, duration and reuse rights.",["approved_references"],["content_match","duration","rights"],["reference_discovery"],"if_existing_material",false),
      s("development","Develop the production","design","Create treatment, continuity bible, script, scene breakdown, shot list and production plan appropriate to the request.",["production_package"],["story_continuity","brief_alignment"],["brief"]),
      s("asset_creation","Create or acquire production assets","create","Generate or import the required visuals, dialogue, music and sound assets.",["production_assets"],["asset_identity","rights"],["development"]),
      s("edit","Assemble and edit timeline","edit","Arrange scenes, tracks, timing, transitions, captions, effects and sound into an editable timeline.",["editable_timeline"],["timeline_integrity","media_sync"],["asset_creation"]),
      s("render","Render final video","assemble","Render the requested format, resolution, aspect ratio and duration.",["video_master"],["render_complete","duration","resolution"],["edit"]),
      ...delivery("film","render")
    ],
    finalDeliverableRequirements:["video_master","saved_asset","import_reference","verification_report","preview_reference","download_reference"]
  },
  music: {
    studioId:"music",version:1,capabilities:["music.compose","music.mix_master"],
    stages:[
      s("brief","Interpret musical brief","understand","Determine mood, genre, tempo, key, structure, instrumentation, duration, vocal needs and use case.",["music_brief"],["musical_brief_complete"]),
      s("music_research","Research music and sound references","research","Research genre context, music theory, instrument references, sound sources, production techniques, rights and relevant music marketplaces when the task needs it.",["music_research"],["source_inspection","reference_relevance","rights_disclosed"],["brief"],"if_research_needed",false),
      s("reference","Research musical references","discover","Find reference material only when requested or useful; distinguish inspiration from copying.",["reference_notes"],["reference_provenance"],["brief"],"if_existing_material",false),
      s("composition","Compose original music","create","Develop musical themes, harmony, melody, rhythm and arrangement.",["composition"],["musical_structure","originality"],["brief"]),
      s("arrangement","Arrange and render parts","assemble","Create supported instrument parts and separate stems.",["stems"],["timing","stem_integrity"],["composition"]),
      s("mix","Mix and master","edit","Balance tracks, apply processing and prepare the requested master.",["master_audio"],["peak","clipping","loudness"],["arrangement"]),
      ...delivery("music","mix")
    ],
    finalDeliverableRequirements:["master_audio","saved_asset","import_reference","verification_report","preview_reference","download_reference"]
  },
  books: {
    studioId:"books",version:1,capabilities:["books.manuscript"],
    stages:[
      s("brief","Interpret writing brief","understand","Identify format, audience, voice, length, structure, genre and factual requirements.",["writing_brief"],["brief_complete"]),
      s("research","Research and source material","research","Investigate claims, context and references when the writing task requires factual grounding.",["research_notes"],["source_inspection","claim_support"],["brief"],"if_research_needed",false),
      s("outline","Build structure","design","Create a coherent outline, chapters, sections and narrative or argument arc.",["outline"],["structure_completeness"],["brief"]),
      s("draft","Write complete manuscript","create","Draft the full requested work, maintaining voice, continuity and requested scope.",["manuscript_draft"],["coverage","continuity"],["outline"]),
      s("edit","Edit and fact-check","review","Revise prose, structure, accuracy, citations, consistency and language.",["edited_manuscript"],["fact_accuracy","citation_integrity","style_consistency"],["draft"]),
      s("format","Format publication files","assemble","Prepare clean document layouts and supported publishing formats.",["formatted_manuscript"],["format_integrity"],["edit"]),
      ...delivery("books","format")
    ],
    finalDeliverableRequirements:["formatted_manuscript","saved_asset","import_reference","verification_report","preview_reference","download_reference"]
  },
  voice: {
    studioId:"voice",version:1,capabilities:["voice.narrative"],
    stages:[
      s("brief","Interpret voice brief","understand","Determine speaker, language, tone, pacing, pronunciation, audience and output format.",["voice_brief"],["brief_complete"]),
      s("script","Prepare spoken script","design","Write or adapt the requested spoken content and pronunciation guidance.",["voice_script"],["script_alignment","pronunciation_notes"],["brief"]),
      s("direction","Set performance direction","prepare","Define speaker delivery, pacing, emotion, pauses and pronunciation.",["performance_direction"],["direction_completeness"],["script"]),
      s("research","Research story and voice context","research","Research subject matter, language and pronunciation, cultural context, voice references and factual details when the task benefits from it.",["voice_research"],["source_inspection","claim_support"],["brief"],"if_research_needed",false),
      s("record","Record or synthesize speech","create","Generate or record the requested speech through an available approved voice engine.",["raw_voice"],["speaker_consistency","provider_result"],["direction"]),
      s("edit","Edit and assemble narration","edit","Clean, pace, sequence and assemble the spoken performance.",["narration_master"],["silence","clipping","audio_decode"],["record"]),
      ...delivery("voice","edit")
    ],
    finalDeliverableRequirements:["narration_master","saved_asset","import_reference","verification_report","preview_reference","download_reference"]
  },
  games: {
    studioId:"games",version:1,capabilities:["games.build_playable"],
    stages:[
      s("brief","Interpret game brief","understand","Determine platform, genre, audience, mechanics, controls, art direction and play goal.",["game_brief"],["brief_complete"]),
      s("research","Research game domain","research","Research relevant game genres, mechanics, player expectations, engines, platform constraints, competitors, monetisation and technical references for this specific game brief.",["game_research"],["source_inspection","technical_relevance","market_evidence"],["brief"],"if_research_needed",false),
      s("design","Design game experience","design","Define core loop, rules, levels, feedback, progression and interface.",["game_design"],["play_loop_defined","controls_defined"],["brief"]),
      s("assets","Create game assets","create","Prepare the required sprites, scenes, audio and interface assets.",["game_assets"],["asset_completeness"],["design"]),
      s("implementation","Implement playable game","create","Build the actual interactive game using a supported runtime.",["playable_build"],["runtime_start","controls","game_loop"],["assets"]),
      s("testing","Playtest and fix","review","Exercise game flow, controls, progression and failure states.",["playtest_report"],["playtest_passed","blocking_bugs_absent"],["implementation"]),
      s("package","Package game","assemble","Prepare a runnable project and supported export.",["game_package"],["package_integrity"],["testing"]),
      ...delivery("games","package")
    ],
    finalDeliverableRequirements:["game_package","saved_asset","import_reference","verification_report","preview_reference","download_reference"]
  },
  marketing: {
    studioId:"marketing",version:1,capabilities:["marketing.campaign","marketing.publish"],
    stages:[
      s("brief","Interpret campaign goal","understand","Identify audience, objective, offer, channels, geography, timing, budget and brand constraints.",["campaign_brief"],["goal_defined","audience_defined"]),
      s("research","Research audience and market","research","Gather relevant market, audience, competitor and platform evidence when required.",["market_research"],["source_quality","date_relevance"],["brief"],"if_research_needed",false),
      s("strategy","Develop campaign strategy","design","Define positioning, message pillars, channel strategy and measurable outcomes.",["campaign_strategy"],["audience_fit","message_consistency"],["brief"]),
      s("assets","Create campaign assets","create","Produce copy, visual concepts, content calendar and platform-specific assets.",["campaign_assets"],["claim_review","channel_fit"],["strategy"]),
      s("approval","Creator review","review","Present the campaign for approval before any external publication.",["approval_record"],["creator_approval"],["assets"],"if_publish_requested",false),
      s("publish","Publish approved campaign","publish","Publish only through an authorized connected account after explicit approval.",["published_campaign"],["account_authorization","live_url"],["approval"],"if_publish_requested",false),
      ...delivery("marketing","assets")
    ],
    finalDeliverableRequirements:["campaign_assets","saved_asset","import_reference","verification_report","download_reference"]
  },
  characters: {
    studioId:"characters",version:1,capabilities:["characters.design","characters.render_reference"],
    stages:[
      s("brief","Interpret character brief","understand","Establish identity, role, personality, world, visual style and continuity requirements.",["character_brief"],["identity_defined"]),
      s("research","Research character and visual references","research","Research visual references, relevant cultural or historical context, anatomy, costume, materials and world-building when useful.",["character_research"],["source_inspection","reference_relevance"],["brief"],"if_research_needed",false),
      s("canon","Develop character canon","design","Create identity, history, relationships, motivations, traits and canonical visual description.",["character_bible"],["canon_completeness","internal_consistency"],["brief"]),
      s("visuals","Create visual references","create","Generate or prepare front, side, back, expression and pose references when requested.",["character_references"],["visual_match","identity_consistency"],["canon"]),
      s("review","Check character consistency","review","Compare all generated references with the canonical character specification.",["character_review"],["canon_match"],["visuals"]),
      ...delivery("characters","review")
    ],
    finalDeliverableRequirements:["character_bible","saved_asset","import_reference","verification_report","preview_reference","download_reference"]
  },
  audio: {
    studioId:"audio",version:1,capabilities:["audio.discover_recordings","audio.design_mix"],
    stages:[
      s("brief","Interpret audio brief","understand","Identify sounds, environment, mood, timing, duration, layers, format and intended use.",["audio_brief"],["brief_complete"]),
      s("discovery","Find authentic source recordings","discover","Search for real recordings or licensed source material when authenticity or source audio is requested.",["recording_candidates"],["source_identity","source_relevance"],["brief"],"if_existing_material",false),
      s("inspection","Inspect recording and rights","inspect","Listen to or inspect the actual source, verify duration, content, licence and attribution.",["approved_recordings"],["content_match","rights","attribution"],["discovery"],"if_existing_material",false),
      s("research","Research sound and audio references","research","Find relevant authentic sound recordings, sound libraries, meme and trend audio references, production techniques and licensing details when needed.",["audio_research"],["source_inspection","content_relevance","rights_disclosed"],["brief"],"if_research_needed",false),
      s("design","Design soundscape","design","Plan sound layers, timing, spatial position, dynamics and transitions.",["sound_design"],["layer_plan","timing"],["brief"]),
      s("production","Create or record sound","create","Record, synthesize or create only the requested sounds using available engines.",["raw_audio_layers"],["source_truth","layer_integrity"],["design"]),
      s("mix","Edit and mix audio","edit","Clean, arrange, layer, balance and master the sound.",["audio_master"],["peak","clipping","loudness","mix_integrity"],["production"]),
      ...delivery("audio","mix")
    ],
    finalDeliverableRequirements:["audio_master","saved_asset","import_reference","verification_report","preview_reference","download_reference"]
  },
  animation: {
    studioId:"animation",version:1,capabilities:["animation.create"],
    stages:[
      s("brief","Interpret animation brief","understand","Identify subject, style, duration, frame rate, aspect ratio, motion, camera and delivery format.",["animation_brief"],["brief_complete"]),
      s("research","Research animation references and techniques","research","Research motion references, animation techniques, software and rendering constraints, visual styles and production examples when useful.",["animation_research"],["source_inspection","reference_relevance"],["brief"],"if_research_needed",false),
      s("development","Develop visual sequence","design","Create visual direction, storyboard, scene plan, key poses and timing.",["animation_plan"],["scene_coverage","motion_intent"],["brief"]),
      s("assets","Prepare animation assets","prepare","Create or import characters, backgrounds, props, rigs and other assets.",["animation_assets"],["asset_completeness","rig_readiness"],["development"]),
      s("animation","Animate scenes","create","Create keyframes, motion, camera and scene transitions in a supported animation engine.",["animated_scenes"],["frame_continuity","motion_quality"],["assets"]),
      s("render","Render animation","assemble","Render the requested sequence and format.",["animation_master"],["render_complete","frame_integrity"],["animation"]),
      ...delivery("animation","render")
    ],
    finalDeliverableRequirements:["animation_master","saved_asset","import_reference","verification_report","preview_reference","download_reference"]
  },
  comedy: {
    studioId:"comedy",version:1,capabilities:["comedy.write_perform"],
    stages:[
      s("brief","Interpret entertainment brief","understand","Identify audience, format, tone, subject, boundaries, length and performance context.",["comedy_brief"],["brief_complete"]),
      s("research","Research context","research","Check real-world context when topical accuracy or a specific subject matters.",["context_notes"],["fact_accuracy"],["brief"],"if_research_needed",false),
      s("premise","Develop comic premise","design","Find a clear comedic perspective, setup, tension and payoff.",["comic_premise"],["premise_clarity"],["brief"]),
      s("writing","Write and refine material","create","Create jokes, sketches, bits, escalation and callbacks suited to the requested format.",["comedy_script"],["comic_structure","originality","timing"],["premise"]),
      s("performance","Prepare performance","prepare","Add timing, delivery, staging and performance notes where relevant.",["performance_notes"],["performability"],["writing"]),
      ...delivery("comedy","performance")
    ],
    finalDeliverableRequirements:["comedy_script","saved_asset","import_reference","verification_report","preview_reference","download_reference"]
  },
  audiobooks: {
    studioId:"audiobooks",version:1,capabilities:["audiobooks.produce"],
    stages:[
      s("brief","Interpret audiobook brief","understand","Determine manuscript, language, narrator, voice, chapter structure and output format.",["audiobook_brief"],["brief_complete"]),
      s("manuscript","Validate source manuscript","inspect","Check completeness, chapter order, text integrity and rights to produce the audiobook.",["validated_manuscript"],["manuscript_complete","chapter_order","rights"],["brief"]),
      s("research","Research audiobook requirements","research","Research narrator and pronunciation references, accessibility, format specifications, distribution platform requirements, rights and royalty models when relevant.",["audiobook_research"],["source_inspection","platform_requirements","rights_disclosed"],["brief"],"if_research_needed",false),
      s("prepare","Prepare narration","prepare","Segment chapters, prepare pronunciation, speaker and performance direction.",["chapter_scripts"],["chapter_coverage","pronunciation"],["manuscript"]),
      s("narrate","Produce all chapters","create","Record or synthesize every chapter; track retakes and never substitute a sample for a full book.",["chapter_audio"],["all_chapters_present","speaker_consistency"],["prepare"]),
      s("assemble","Assemble and master audiobook","assemble","Sequence chapters, master audio and create supported chapter and complete-book formats.",["audiobook_master"],["chapter_order","loudness","full_decode"],["narrate"]),
      ...delivery("audiobooks","assemble")
    ],
    finalDeliverableRequirements:["audiobook_master","saved_asset","import_reference","verification_report","preview_reference","download_reference"]
  },
  research: {
    studioId:"research",version:1,capabilities:["research.investigate","research.media_discovery"],
    stages:[
      s("question","Frame research question","understand","Translate the request into answerable subquestions, scope, timeframe and evidence standards.",["research_questions"],["question_coverage"]),
      s("strategy","Design source strategy","design","Identify relevant source types, independent publishers, primary evidence and search approach.",["source_strategy"],["source_diversity"]),
      s("discovery","Run shared evidence and media discovery","research","Use NYX shared Research & Discovery to search, open and inspect independent sources or relevant media, verify content and provenance, and compare evidence.",["research_evidence"],["source_inspection","source_independence","claim_support","rights_disclosed"],["strategy"]),
      s("inspection","Open and inspect actual sources","inspect","Inspect source pages and actual media; search snippets alone do not count as evidence.",["inspected_sources"],["publisher_page_inspected","media_content_inspected"],["discovery"],"if_evidence_research"),
      s("verification","Compare and verify evidence","verify","Check authorship, dates, source independence, claim support, conflicts and uncertainty.",["evidence_matrix"],["source_independence","claim_support","date_relevance"],["inspection"],"if_evidence_research"),
      s("synthesis","Synthesize findings","create","Produce a structured, cited report or curated media collection that answers the original question.",["research_deliverable"],["citation_integrity","uncertainty_disclosed"],["verification"],"if_evidence_research"),
      ...delivery("research","synthesis")
    ],
    finalDeliverableRequirements:["research_deliverable","saved_asset","import_reference","verification_report","preview_reference","download_reference"]
  }
};

export function getStudioWorkflow(studioId: StudioId): StudioWorkflowDefinition {
  return STUDIO_WORKFLOWS[studioId];
}

export function validateStudioWorkflow(definition: StudioWorkflowDefinition): void {
  if (!definition.stages.length) throw new Error("Studio workflow has no stages: "+definition.studioId);
  const ids = new Set<string>();
  for (const stage of definition.stages) {
    if (!stage.id || ids.has(stage.id)) throw new Error("Duplicate or missing workflow stage: "+definition.studioId);
    ids.add(stage.id);
  }
  for (const stage of definition.stages) for (const dependency of stage.dependsOn) {
    if (!ids.has(dependency)) throw new Error("Unknown stage dependency "+dependency+" in "+definition.studioId);
  }
  const remaining = new Set(ids);
  const complete = new Set<string>();
  while (remaining.size) {
    const ready = [...remaining].filter(id => definition.stages.find(stage=>stage.id===id)!.dependsOn.every(dep=>complete.has(dep)));
    if (!ready.length) throw new Error("Workflow dependency cycle in "+definition.studioId);
    for (const id of ready) { remaining.delete(id); complete.add(id); }
  }
}

export function validateAllStudioWorkflows(): void {
  for (const workflow of Object.values(STUDIO_WORKFLOWS)) validateStudioWorkflow(workflow);
}
