import type { StudioCapability, StudioId } from "./contracts.ts";

/**
 * Capability catalogue for the new brain. It describes specialist ownership,
 * not phrase triggers. A capability is executable only when a tested adapter
 * registers a matching implementation.
 */
const capability = (
  studioId: StudioId,
  id: string,
  name: string,
  description: string,
  outputKinds: StudioCapability["outputKinds"],
  operationKinds: string[],
  qualityChecks: string[],
  limitations: string[] = [],
  requiresExternalProvider = false,
  requiresCreatorApproval = false,
  availability: StudioCapability["availability"] = "planned",
  availabilityEvidence = "No verified NYX Brain adapter is connected to this capability yet; it must not be represented as executable."
): StudioCapability => ({
  id, availability, availabilityEvidence, studioId, name, description,
  inputs: [{ name: "creator_brief", description: "The complete interpreted assignment and constraints", required: true, schema: { type: "object" } }],
  outputKinds, operationKinds, qualityChecks, limitations,
  requiresExternalProvider, requiresCreatorApproval, independent: true
});

export const STUDIO_CATALOG: Record<StudioId, StudioCapability[]> = {
  film: [
    capability("film","film.timeline","Editable film timeline planning","Build a continuity-aware edit decision list with scene order, source asset references, timings, transitions, captions, soundtrack brief and procedural visual directions.",["project"],["build_timeline","arrange_clips","caption_timeline","edit_timeline","export_project"],["timeline_integrity","scene_coverage","asset_ownership","continuity","saved_project"]),
    capability("film","film.develop","Film development","Develop a treatment, story/continuity bible, scenes, shots and production plan.",["document"],["treatment","continuity_bible","screenplay","storyboard","shot_plan"],["brief_alignment","story_continuity","scene_coverage","saved_document"]),
    capability("film","film.retrieve","Existing media discovery","Find existing videos and images, inspect the actual source, content metadata, duration, provenance and reuse rights, then import the real file into the project.",["video","image"],["search_video","inspect_video","verify_duration","import_video","search_image","inspect_image","import_image"],["source_identity","content_relevance","duration","rights","file_signature","storage_readback","playback"],["Catalogue coverage varies; audio discovery is not yet connected through this capability."],true),
    capability("film","film.edit_export","Video editing and delivery","Ingest and arrange clips, edit timeline/tracks, captions, transitions, effects, audio and export.",["video"],["ingest_media","edit_timeline","caption","compose","render","export"],["timeline_integrity","media_decode","audio_sync","export_decode","playback"],["Advanced generative footage depends on a connected provider."],true,true)
  ],
  music: [
    capability("music","music.compose","Music composition","Compose original music from mood, genre, tempo, key, structure, melody, harmony and instrumentation.",["music","audio"],["compose","arrange","instrument","stem_render"],["musical_structure","timing","clip_integrity","stem_decode"]),
    capability("music","music.songwriting","Songwriting and lyric production","Write complete original songs with lyrical arcs, hooks, sections, rhyme, meter and vocal performance direction.",["document"],["write_song"],["lyrical_structure","hook_quality","section_completeness","brief_alignment"]),
    capability("music","music.mix_master","Mixing and mastering","Balance, process and export supported music stems and masters.",["audio"],["mix","master","export_stems","export_master"],["peak","clipping","loudness","decode","playback"],["Sampled instrument realism and advanced DAW features depend on available engines."])
  ],
  books: [
    capability("books","books.export_formats","EPUB publishing and package validation","Convert a completed manuscript into a navigable EPUB 3 book with metadata, chapter structure, stylesheet, package manifest and validated ZIP container.",["document"],["export_epub"],["epub_zip_structure","epub_mimetype_first","epub_package_metadata","epub_chapter_content","storage_readback"],["The offline exporter preserves Markdown chapter headings and builds EPUB 3 navigation; embedded image packaging, advanced typography and PDF typesetting are separate capabilities."]),
    capability("books","books.manuscript","Manuscript production","Develop, outline, draft, revise, fact-check and format complete manuscripts and structured written work.",["manuscript","document"],["outline","draft","revise","fact_check","format","export_epub","export_document"],["brief_alignment","chapter_completeness","continuity","citations","export_reopen"])
  ],
  voice: [
    capability("voice","voice.narrative","Story and voice production","Create narrative structures, dialogue, performance direction, narration scripts and supported spoken audio.",["document","audio"],["story_structure","dialogue","voice_direction","narration_script","synthesize_speech","assemble_voice"],["narrative_coherence","speaker_consistency","pronunciation","audio_decode","playback"],["Speech generation depends on a configured provider and quota."],true)
  ],
  games: [
    capability("games","games.build_playable","Playable game production","Design mechanics, game loop, levels, interaction, implement a playable build and test/export it.",["game"],["game_design","build_scene","implement_mechanics","playtest","package_game"],["runtime_start","controls","game_loop","playtest","standalone_export"],["Current engine scope may be 2D browser games; 3D/native builds require a capable renderer."])
  ],
  marketing: [
    capability("marketing","marketing.visual_assets","Campaign visual asset production","Create editable campaign graphics, social tiles, posters and infographic artwork as self-contained vector assets.",["image"],["generate_campaign_visual","create_social_graphic","create_infographic","export_visual"],["svg_document","visual_hierarchy","campaign_message","self_contained_artwork","storage_readback"],["This component creates editable SVG artwork; raster photography and live publishing require separate engines and approvals."]),
    capability("marketing","marketing.campaign","Marketing campaign production","Develop audience insight, positioning, message architecture, channel strategy, campaign assets and content calendar.",["campaign","document"],["audience_research","positioning","campaign_plan","ad_copy","content_calendar","campaign_export"],["audience_fit","message_consistency","channel_fit","claim_review"],["Publishing and live analytics require authorized account integrations."]),
    capability("marketing","marketing.publish","Authorized publishing","Publish approved campaign assets and verify their live state.",["other"],["publish_campaign","verify_publication"],["creator_approval","account_authorization","live_url"],["Never publish without explicit approval."],true,true)
  ],
  characters: [
    capability("characters","characters.design","Character design and canon","Create character identity, visual description, personality, background, relationships, expression and canon bible.",["document"],["character_bible","canon_version","expression_sheet"],["identity_completeness","canon_consistency","saved_document"]),
    capability("characters","characters.render_reference","Character reference rendering","Generate and inspect identity reference images where a real image engine is available.",["image"],["generate_character_image","inspect_image","save_reference"],["image_decode","brief_match","identity_consistency"],["Image provider availability and repeatable consistency must be verified."],true)
  ],
  audio: [
    capability("audio","audio.discover_recordings","Authentic recording discovery","Find real-world or musical recordings, inspect source content and duration, verify rights and attribution.",["audio"],["search_recordings","inspect_recording","verify_license","import_recording"],["source_relevance","rights","attribution","file_decode"],["Catalogue coverage varies; never fabricate a recording."],true),
    capability("audio","audio.design_mix","Audio production","Edit, clean, layer and mix imported/recorded audio into a provenance-linked deliverable.",["audio"],["edit_audio","clean_audio","layer_audio","mix_audio","master_audio","export_wav"],["layer_alignment","peak","clipping","decode","playback","provenance"])
  ],
  animation: [
    capability("animation","animation.motion_2d","2D motion production","Create self-contained animated scenes with visual timing, key poses, motion curves, controls and browser-playable export.",["animation"],["storyboard_motion","keyframe","animate_scene","export_animation"],["motion_markup","timeline_controls","self_contained_scene","browser_playback"],["This component produces browser-playable 2D animation scenes, not MP4 video renders or full 3D rigging."]),
    capability("animation","animation.scene_3d","Interactive 3D scene and rig prototype","Build a self-contained WebGL scene with procedural geometry, camera, lighting, a hierarchical rig, animated joints and an editable geometry export.",["animation"],["build_rigged_scene","animate_3d","export_rigged_scene"],["webgl_scene","mesh_geometry","bone_hierarchy","joint_animation","obj_export"],["A browser-playable rig prototype is not a production skeletal animation render or MP4 export."]),
    capability("animation","animation.create","Animation and 3D production","Design scenes, build procedural 3D meshes, create materials, cameras and lighting, rig characters, animate keyframes, render and export inspectable 3D scenes.",["animation","video"],["storyboard_motion","keyframe","rig","create_3d_model","rig_3d","animate_3d","export_3d_scene","animate_scene","render_animation","export_animation"],["mesh_topology","scene_camera_lighting","material_integrity","rig_hierarchy","keyframe_continuity","render_decode","playback","model_export"],["The verified adapter currently exports editable Wavefront OBJ mesh geometry. Rigging, skinning, keyframe animation, UV/material packaging, native project files and rendered video are not yet implemented by this adapter."])
  ],
  comedy: [
    capability("comedy","comedy.write_perform","Comedy and entertainment writing","Develop premises, comic perspective, setups, punchlines, timing, escalation, sketches and performance direction.",["document"],["premise","joke_writing","sketch","standup","punch_up","performance_direction"],["comic_structure","timing","originality","brief_alignment","saved_document"])
  ],
  audiobooks: [
    capability("audiobooks","audiobooks.produce","Audiobook production","Validate manuscript, segment chapters, prepare narrator direction, generate/record chapters, assemble and master a complete audiobook.",["audio"],["validate_manuscript","segment_chapters","narrate_chapter","retake_chapter","assemble_audiobook","export_audiobook"],["chapter_coverage","chapter_order","pronunciation","loudness","full_decode","full_playback"],["A sample chapter is not a completed audiobook."],true)
  ],
  research: [
    capability("research","research.investigate","Evidence-led research","Formulate questions, inspect multiple independent sources, compare evidence, cite findings and distinguish certainty from uncertainty.",["research_report","document"],["formulate_questions","search_sources","inspect_source","compare_evidence","synthesize_report"],["source_independence","publisher_page_inspected","claim_support","date_relevance","citation_integrity"],["Search results alone do not count as inspected sources."],true),
    capability("research","research.media_discovery","Research media discovery","Find and inspect relevant videos, images, audio and datasets; verify source, content, duration and reuse rights.",["video","image","audio","dataset"],["search_media","inspect_media","verify_relevance","verify_duration","verify_rights","import_media"],["content_match","source_identity","duration","rights","file_decode","playback"],["Search coverage and reuse permissions vary by platform."],true)
  ]
};

export const STUDIO_IDS = Object.freeze(Object.keys(STUDIO_CATALOG) as StudioId[]);

export function listCapabilities(): StudioCapability[] {
  return STUDIO_IDS.flatMap(id => STUDIO_CATALOG[id]);
}

export function getStudioCapabilities(studioId: StudioId): StudioCapability[] {
  return STUDIO_CATALOG[studioId] ?? [];
}

export function findCapability(capabilityId: string): StudioCapability | undefined {
  return listCapabilities().find(item => item.id === capabilityId);
}
