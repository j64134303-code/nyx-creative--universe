# NYX production engine and readiness matrix



## Current completion audit — 2026-12-15

This audit supersedes older status statements below where they conflict. It distinguishes code paths and automated checks from real creator-device acceptance tests.

### Shared architecture verified in source

- All 12 studios have registered execution routes and specialist workspaces.
- Studio operation dependencies are normalized so optional research/context and optional mix inputs do not block independent work. Required dependencies remain reserved for genuine prerequisites.
- Collaboration is conditional: a focused request is owned by its responsible studio; collaborators must have a concrete task in the active work order.
- New regression coverage checks all 12 studios can be ordered as standalone operations, that standalone Audio stays Audio-only, and that explicitly requested multi-studio work can share source outputs without failure-coupling.
- Voice, Audio Production and Character projects now have distinct production manifest types and deliverable lists; they no longer inherit Music/Audiobook/Film project types by default.
- Audio registry metadata now describes the licensed-recording import and mix path rather than the retired procedural sound generator.

### Studio readiness — code present, not blanket approval

| Studio | Current supported path | Remaining completion gate |
|---|---|---|
| Film & Video | Browser multi-track editor, per-shot Cloudflare Workers AI scene-image generation, shared character identity references, director continuity bible, cue-timed dialogue, licensed Foley sourcing, music composition and MP4 export | AI scene images are still frames, not generated moving video; stylized procedural 3D is not photoreal character animation; live provider, Android export/playback, audio sync and long-render tests remain |
| Music | Local four-stem procedural beat/arrangement renderer with WAV and stem exports; songwriting and lyrics | Not a full sampled-instrument DAW; sampled/live instrument realism, vocals, advanced arrangement, mixing/mastering and mobile quality remain incomplete |
| Books & Writing | Specialist writing, chapter/manuscript editing, EPUB/TXT/Markdown export and project storage | Full-book editorial quality, robust export/reopen validation and long-manuscript recovery |
| Storytelling & Voice | Groq Orpheus speech generation, WAV saving and voice direction workflows | Fresh multi-segment live playback/QC, provider quota recovery, pronunciation and long-form reliability |
| Game Creation | Playable 2D HTML5 Canvas templates, touch/keyboard input and standalone HTML export | Broader gameplay/tooling, asset pipeline, automated play tests, 3D engine and native/store builds |
| Marketing | Campaign copy, brand/campaign planning, content calendars and exports | Real image/video creative generation, authorized publishing integrations, analytics and live campaign tests |
| Character Studio | Character bibles, canon metadata and Cloudflare Workers AI identity-reference image generation | Live provider credentials/permissions, repeatable face/costume identity across multiple generated shots, fresh PNG decode and visual editing controls |
| Audio Production | Searches reusable licensed recordings, imports and verifies source files, preserves attribution, mixes saved tracks into WAV; no silent synthetic substitute | Live end-to-end source search/import/decode/mix/playback on the creator app, catalogue coverage and final sound-quality review |
| Animation | 2D Canvas motion plus a WebGL 18-bone procedural 3D rig with canon-derived colours and directed idle/walk/run/wave/reach/crouch/startled poses | The rig is stylized geometry, not image-to-3D or a production-quality character model; scene-background compositing, complex action choreography, long renders and Android playback need proof |
| Comedy & Entertainment | Specialist comedy writing, sketches, scenes and script export | Recorded performance workflows, voice/video capture and final playable skit production |
| Audiobook Production | Chapter narration, WAV chapter storage and assembly/export path | Fresh full-length audiobook assembly, playback, chapter continuity, mastering and quota recovery |
| Research & Discovery | Live research actions, source evaluation and rights-aware document/media import workflows | Provider health, independent source verification, direct-download/playback checks and rights validation for each asset |

### Shared platform release gates

- **Automated quality:** latest quality workflow for commit `b25eadc89ff690bf2dfe6cc048c5aed9cbe7bc4a` completed successfully, including Node tests, Edge Function parse and Vite production build.
- **NYX CORE:** Supabase reports `nyx-core` ACTIVE at version 491 with JWT verification enabled after the latest code changes.
- **Cloudflare Pages:** automatic Git integration is configured, but the custom production domain and latest frontend commit have not been independently verified in this audit. A successful Vite build is not proof of a live Pages deployment.
- **Account security:** Supabase reports leaked-password protection disabled. Enable it in Supabase Auth settings before public launch. The two TikTok token/state tables intentionally have no client-facing RLS policies; their migration revokes anon/authenticated access and grants service-role access only.
- **External providers:** a secret being present is not proof of a valid credential, quota, permission or successful media generation. Verify each provider with read-only health checks before depending on it. Do not start paid media generation without creator approval.
- **Creator-device acceptance:** real Android tests are still required for uploads, storage, audio/video decode, playback, export, project reopen, slow-network recovery and memory use.

### Completion rule

NYX is not complete merely because all studios appear in the directory, every route is registered, tests pass or the backend deploys. Each studio must independently complete and save its own supported deliverable; multi-studio projects must exchange verified saved assets; and the creator must be able to reopen, play or export the actual result on the target device. Unsupported premium, 3D, publishing or social features must remain clearly marked unavailable until their engines and permissions are connected.

## Shared twelve-studio engine binding audit — 2026-12-10

This section describes source-level connections, not a claim that every external credential is live or every output has passed a fresh end-to-end test.

| Studio | Registered execution workspace / engine | Actual execution path | Boundary that remains |
|---|---|---|---|
| Film & Video | FilmTimelineEditor + FilmSceneDirector + FilmSceneImageGenerator/FilmScenePrompt + FilmAudioComposer | Story-specific scene plans drive Cloudflare Workers AI shot images and shared identity references; director cues feed dialogue, music and licensed Foley into the editor; browser MP4 export remains available | AI video generation remains approval-gated; AI still frames are not animated footage; Android decode, long render, playback and provider credentials need live verification |
| Music | BeatMakerWorkspace + BeatMakerEngine + MusicCompositionEngine | Genre-aware automatic BPM and 4/4 timing, up to two-minute local beat/instrumental renders, stereo WAV mix, four separate stems, editable drum patterns and local mix/mastering presets; project save/playback verification remains in the workspace | No sung-vocal generation or live instrument performances; voice narration is not singing; procedural humanization adds controlled musical variation but cannot make synthetic instruments or future AI vocals inherently indistinguishable from human performances; not a full sampled-instrument DAW; Android memory/performance and full live production runs still require device verification |
| Books & Writing | BookProductionWorkspace + BookStudioEngine + NYX CORE specialist writing | Specialist-authored chapters/manuscripts, EPUB/TXT/Markdown packaging and Project Files save | Editorial quality and full-book export need end-to-end review |
| Storytelling & Voice | VoiceProductionWorkspace + NYX CORE film_narration / Groq Orpheus | Script-to-speech WAV generation, scene-cued character dialogue, time-aligned narration chunks and Project Files save | Provider quotas, full-length live playback, pronunciation QC and Android audio sync remain |
| Game Creation | GameProductionWorkspace + GameStudioEngine | Playable HTML5 Canvas starter game, preview and standalone HTML export | This is a 2D starter engine, not a 3D or console build pipeline |
| Marketing | MarketingProductionWorkspace + NYX CORE specialist writing | Campaign/ad-copy/content-calendar outputs, editable and exportable | Publishing and live analytics require authorized platform integrations |
| Character Studio | CharacterCreationEngine + NYX CORE character_generate_image / Cloudflare Workers AI | Generates and saves an identity-reference PNG with canon metadata | Requires configured Cloudflare account/token and fresh visual consistency test |
| Audio Production | AudioProductionWorkspace + Openverse licensed recording search + AudioStudioEngine mixer | Searches authentic recordings for each requested layer, accepts only CC0/Public Domain/CC BY/CC BY-SA reuse-compatible sources, imports originals with attribution, decodes and mixes saved source assets, then saves a provenance-linked WAV; manual and chat production use the same recorded-source path | Openverse catalogue coverage, source quality, duration, file decoding and final sound balance still require real per-request verification; no synthetic fallback is allowed for real-world or acoustic-instrument sounds |
| Animation | AnimationProductionWorkspace + AnimationStudioEngine + Animation3DEngine | 2D Canvas motion and WebGL 18-bone procedural 3D character rendering; scene actions choose poses and character canon supplies visual colours | Stylized procedural rig only; no photoreal image-to-3D conversion, advanced facial/lip animation, complex choreography or proven long-form mobile render |
| Comedy & Entertainment | ComedyProductionWorkspace + NYX CORE specialist writing | Specialist-authored sketches/scenes/stand-up saved and exported as scripts | Recorded performance/audio-video production requires connected capture/render tools |
| Audiobook Production | AudiobookProductionWorkspace + AudiobookStudioEngine + NYX CORE film_narration | Chapter text, TTS WAV chapters and audiobook assembly/export | Full-length fresh audiobook playback and quota recovery still need end-to-end proof |
| Research & Discovery | ResearchProductionWorkspace + NYX CORE research actions + ProjectAssets | Live search, source records, rights-aware media/document import and saved reports | Provider health, source accuracy, file playback and rights remain item-by-item checks |

The shared StudioExecutionPipeline.js registry is now the single source of truth for supported operation names and engine/workspace bindings. StudioWorkspace.jsx mounts each specialist workspace through that registry and rejects unregistered operations before they can sit in the queue until timeout. Character rendering remains a dedicated pre-queue execution; Film remains the lead editor/export path. Dependency ordering and saved-asset handoffs are handled by the same pipeline.

Last source audit: 2026-12-07
Current main commit at update: 0c01ada186496265981556daa9cca7f6f0bd32e7

This file records what the repository actually implements. A provider name in code is not proof that its credentials are configured, its account is active, or a workflow has passed an end-to-end test.

## Latest live production audit — 2026-12-07

### Verified now
- **Automated quality:** 125 tests passed; Vite production build completed successfully (GitHub Actions run 47839202046).
- **Supabase backend:** `nyx-core` is ACTIVE at version 214, deployed 2026-12-07 14:14:21 UTC, with JWT verification enabled. The deployed source contains the vision-recovery path, provider input/output budgets, sequential specialist handoffs, lead integration prompt and stale-task cleanup.
- **Storage integrity:** all 56 rows in `nyx_project_assets` have matching objects in the private `nyx-project-assets` bucket: 21 videos, 18 audio files, 16 documents and one image. No missing objects were found.
- **Task state:** 322 studio tasks are completed and 64 are failed; zero tasks remain in planned, queued or running status. Three old text-only handoffs that had stopped updating were marked failed rather than left appearing active. The 64 failed rows are historical evidence and are not all repaired retroactively.
- **Studio action coverage:** Film UI actions for research, narration, transcription, music search, shot analysis and video generation/status/inspection/save all have matching `nyx-core` handlers.
- **Film workspace:** the Continuity Bible is now accessible from the workspace; the Scene & Shot Manager is connected, saves to Project Files, and its saved plan is passed into production context. Only READY/COMPLETED shots are appended to original AI-video prompts.
- **Automatic sound:** auto-directed productions search/import licensed Openverse music and scene-matched sound effects, save them as project assets, and place them on separate timeline tracks. Each track is tagged to the current production command. Automatic full-film export now requires both a usable music track and a usable SFX track from that command; old unrelated project audio cannot satisfy the gate.
- **Vision analysis:** incomplete model responses are retried through the configured free multimodal fallback when available. Missing sampled frames are explicitly marked unassessed with zero relevance/quality and are not treated as approved matching footage.
- **Provider limits:** specialist input/output budgets are now actually applied to Groq/OpenRouter calls. Specialist work is sequential and the lead studio receives completed contributions in a separate bounded prompt.

### Deployment status
- The GitHub main branch contains the merged Film production changes.
- The live Supabase `nyx-core` deployment was separately verified at version 214 after the main merge.
- Cloudflare Pages reported a successful branch preview for commit `2de9b72`: https://8ee9630a.nyx-creative--universe.pages.dev. The subsequent `c221ca9` change updated tests only. The custom production alias https://nyx-creative--universe.pages.dev/ was not independently verified against the merged build in this audit.

### Important boundaries — not yet complete
- **No full live render was run:** no paid Runway/Kling generation was started. A real AI-generated video has not yet been taken through automatic music + SFX, export, download and playback on Android. The browser's MP4/WebM support and audio sync therefore remain unverified on-device.
- **Automatic music/SFX now has an original local renderer.** The Film chat command can synthesize procedural score and prompt-matched soundscape WAVs on-device, save them to Project Files and attach them to the same production timeline; licensed Openverse audio remains the fallback. This is a basic procedural composer, not a full professional DAW or realistic sampled-instrument/Foley engine.
- **Image generation is now connected as a rendered output:** Film can request Cloudflare Workers AI scene frames and generate reusable character identity references, but provider credentials and repeated visual consistency have not passed a fresh live test. The generated scene frames are still images, not AI-generated moving shots. Animation now has a procedural WebGL 3D rig, but it is not a complete photoreal or advanced character-animation system.
- **Audiobook assembly and full-length narration export still need an end-to-end playable test.** Groq TTS and transcription paths exist but are subject to provider quotas.
- **TikTok publishing and the NYX social network remain separate release gates.** Publishing requires account credentials/scopes and live creator-account tests; the Reels/social-network route is not a complete social network.

This audit supersedes older status notes above wherever they conflict. It does not mark NYX as fully production-approved: a real, creator-approved video render and Android playback test are still required.

## Shared platform

| Capability | Current implementation found | Status / remaining proof |
|---|---|---|
| Web application | React 19 + Vite 6, Cloudflare Pages deployment configuration | Build is tested. Latest main commit has a successful Pages deployment check and unique preview URL; custom production domain alias still needs verification |
| Authentication | Supabase Auth session and user checks | Code present; multi-account isolation and recovery need end-to-end tests |
| Database | Supabase tables and RLS migrations | Migrations exist; deployed schema and every RLS policy need verification against live project |
| Project assets | Supabase Storage bucket `nyx-project-assets`, signed URLs, owner checks, 50 MB app limit | Code present; real upload/download/delete and storage policy tests required |
| AI conversation | Groq primary and OpenRouter fallback in `nyx-core` | Code present; Account now has an authenticated engine-status panel that reports secret presence only. Secret validity, quotas, failover and latency still require live checks |
| Research | Tavily live search in `nyx-core`; Film chat and the Film Video Retrieval interface share the authenticated `film_research` action; Commons and Internet Archive are archive fallbacks | Account connection check now performs one read-only Tavily search and reports connected/rate-limited/provider-error/timeout. A live result still needs to be confirmed in the signed-in app. Search results are leads; page inspection, direct-file validation and rights review remain separate gates |
| Speech transcription | Groq Whisper large-v3-turbo used for audio/video attachment transcription | STT path exists; no equivalent complete speech input/output test recorded |
| Text-to-speech / voice rendering | Groq Orpheus speech synthesis; completed segments are retained when a later segment is rate-limited, and scripts/caption drafts survive when no audio is returned | IMPLEMENTED with provider quota limitations; a fresh full-length playable narration still needs a live run and audio QC |
| Usage and cost controls | Paid Runway generation requires explicit creator confirmation and records a task first | Verify current provider pricing, actual account balance and edge cases before launch |\n| Engine diagnostics | Authenticated `engine_status` action in `nyx-core`, displayed in Account | Deployed on main commit `2120d4f`; reports presence only and never exposes secret values or starts paid generation |

## Creative engines

| Engine / function | Provider or implementation | Status / remaining proof |
|---|---|---|
| Video editing | Built-in browser timeline/editor using canvas capture and MediaRecorder; supports layered video/graphics, separate audio tracks, captions, transitions, colour controls and project export | Implemented in browser; actual Android export playback, large-project memory use, audio sync and long-render stability still require device testing |
| AI video generation | Runway API using the `kling_4` model; secret `RUNWAYML_API_SECRET` | Integration code exists for Film Studio only; no evidence in source audit that secret is configured or a real generation passed |
| Video retrieval | Film UI calls authenticated live Tavily + Commons + Internet Archive research; subject-first footage-only query; stock-library pages are references; direct media URLs are previewed/imported only after file checks | Partial: live provider credentials are verified by Account check; direct-file availability, CORS/download success, playback, attribution and item-level rights still require end-to-end testing |
| Image generation | NYX CORE character_generate_image using Cloudflare Workers AI `@cf/black-forest-labs/flux-2-klein-4b`; FilmSceneImageGenerator creates per-scene frames and character reference sheets, then saves the resulting assets | Connected code path and saved-asset contract implemented; live credentials, PNG decode, reference conditioning and multi-shot identity consistency still require an authenticated run |
| Music / beat generation | New on-device OfflineAudioContext composer renders original procedural cinematic score WAV files (chord beds, bass, pulse/percussion and mood presets) directly into Project Files and the Film timeline; licensed Openverse remains fallback | IMPLEMENTED as a basic procedural audio renderer; not yet a full DAW, sample library, MIDI arranger, stem mixer or human-quality instrument model; Android performance and audio-quality review required |
| Sound effects / audio generation | Film director soundCueSheet now supplies scene-timed Foley searches; Film auto-production imports only verified CC0/Public Domain/CC BY/CC BY-SA recordings for SFX and does not replace missing real-world Foley with synthetic noise. Original procedural OfflineAudioContext composition remains available for music | Authentic catalogue coverage, exact source quality, licence/attribution checks, source decoding, cue timing and Android playback still need live review |
| Audiobook production | Writing/production workflow descriptions exist; no TTS rendering engine found | PARTIAL; cannot claim a finished narrated audiobook without TTS and export verification |
| Character visual rendering | Character bibles, approved identity references, and actor/cast/scene-performance continuity fields; no image-generation provider found | Character and actor planning/consent tracking are supported; image generation, consistent visual identity rendering and external casting/booking are not connected |
| Animation / 3D / game builds | Animation has a working 2D Canvas renderer and WebGL articulated 3D procedural rig; Game Creation has a playable 2D HTML5 starter engine | The animation rig is not a full DCC/photoreal production pipeline; game output is not a native/console 3D build; each still needs device playback/build verification |
| Social publishing | TikTok OAuth/account/publish Edge Functions and account UI | Integration code exists; requires TikTok credentials, app review/scopes and real creator-account tests |
| NYX social network | Reels route in `App.jsx` is an empty-state placeholder; no inbox/profile feed implementation or social tables were found in the audited migrations | NOT IMPLEMENTED as a functioning social network; needs schema, RLS, feed UI and two-account tests |

## Real-actor and scene-performance workflow

- Film Continuity Bible now records actor/casting IDs, character assignments, likeness/voice consent, release status, dialogue/pronunciation notes, scene assignments, blocking, eyelines, performance beats and safety constraints.
- Film direction prompts require playable objectives, subtext, reactions/listening, movement, entrances/exits, prop interaction and scene-to-scene continuity.
- This is a production-planning and rights-control workflow. It does not recruit, contact, contract, schedule, physically film or pay real actors; those actions still require a human production team or an authorised casting/production integration.

## Secrets and external account dependencies found in source

Secrets read by Edge Functions:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `GROQ_API_KEY`
- `OPENROUTER_API_KEY`
- `TAVILY_API_KEY`
- `RUNWAYML_API_SECRET`
- `TIKTOK_CLIENT_KEY`
- `TIKTOK_CLIENT_SECRET`
- `TIKTOK_TOKEN_ENCRYPTION_KEY`

Secret presence is not verified by this source audit. Do not put provider secrets in Vite/client-side environment variables or commit them to Git.

## Deployment automation and verified runs

- `deploy-nyx-core.yml` now runs on every push to main, checks `SUPABASE_ACCESS_TOKEN`, serializes deployments and deploys `nyx-core`.
- The deployment workflow completed successfully for main commit `89f47bb` (GitHub Actions run 47090488540).\n- NYX CORE was redeployed successfully after the video-handler fix (main commit `e21cab5`, run 47093198762) and after adding engine diagnostics (main commit `2120d4f`, run 47093614470).\n- TikTok OAuth and publishing Edge Functions were redeployed successfully after the video-handler fix (run 47093198700).
- `deploy-tiktok-functions.yml` deploys TikTok functions when Supabase function sources/config change on main.
- `deploy.yml` deploys the older `nyx-intelligence` function, not `nyx-core`.
- `nyx-quality-check.yml` now runs Node tests for the twelve-studio registry and collaboration graph before the Vite build. The test and build workflow passed for main commit `89f47bb` (run 47090488568).
- Cloudflare Pages reports a successful deployment check for main commit `89f47bb` at `https://9d5a8e13.nyx-creative--universe.pages.dev`. This is a unique Pages deployment URL; the custom production domain `https://nyx-creative--universe.pages.dev/` has not yet been verified against that exact build.

## Release gate

NYX is not production-approved until:
1. The custom production Pages domain is confirmed against the latest main commit.
2. Supabase Edge Functions and migrations are confirmed deployed.
3. Provider credentials are tested with read-only health checks.
4. Every studio passes a real workflow test, including save/reopen and error recovery.
5. Media engines produce actual playable/exportable files where the studio promises them.
6. Social actions are backed by database writes, RLS and two-account isolation tests.
7. Mobile performance, security, backup and deletion/recovery are tested.


## Audio Production sound-design expansion — 2026-12-15

- The earlier procedural AudioSoundDesignEngine was removed from the production path because oscillator/noise approximations sounded artificial and could be mistaken for real recordings.
- AudioProductionWorkspace now searches licensed source recordings, imports the original assets, and mixes only those saved recordings. If a matching source is unavailable, production fails clearly rather than falling back to synthetic audio.
- The sound catalogue remains broad and is used for source discovery labels, not for synthesizing animals, people, ambience or instruments.
- Audio Production remains separate from Music Studio: Music owns full songs, beats and complete arrangements; Audio owns sound effects, scene ambience, emotional sound design, foley-style cues and short musical sound elements. Film and other studios can request these Audio layers through normal project orchestration.
- The renderer emits actual PCM WAV data and records its render mode and source kind in asset metadata. Unknown requested layers fail explicitly instead of silently becoming a generic impact.
- Important limitation: creature profiles and instrument cues in this local renderer are procedural synthesis, not authentic animal field recordings or sampled/live performances. This is a usable first sound-design engine, not yet the final realism standard. Real wildlife and acoustic Foley should be sourced through a verified reusable recording workflow, with licence and attribution retained. Do not claim realistic field-recorded sound until that path is connected and verified.


## Game Creation source audit — 2026-12-20 (supersedes older Game Creation descriptions)

The older entries above are stale for Game Creation. Current main-branch source contains a broader set of systems than the earlier 2D-only summary. This is a repository/source inspection, **not** a live creator acceptance test.

### Code found on main
- 2D Canvas game generator and multiple genre-specific browser starter engines.
- Separate WebGL 3D browser starter, editable scene blueprint/object library, 3D camera/profile data and render-budget configuration.
- 3D asset inspection for GLTF/GLB/OBJ/FBX; a Three.js runtime asset compiler; mesh preview; rig editor; skeleton and animation sampling/retargeting code.
- Runtime/gameplay systems, physics foundations, procedural world/chunk generation, NPC/gameplay systems and project progress/save normalisation.
- Local multiplayer controls, LAN WebRTC path, authenticated online room/server code, multiplayer session/transport logic and live-streaming/moderation interfaces.
- Game project specifications, production/player/publishing documents, rights metadata, maturity profiles and a release gate.
- A Game Creator Compass with research-backed design, asset-pipeline, accessibility, multiplayer, security, performance and release guidance has been added to the studio.

### What is not thereby proven
- The 3D renderer is a custom browser WebGL starter, not a full Godot/Unreal-class general-purpose engine. Importing or parsing a model is not proof that every material, texture, skin, animation, physics feature or shader works correctly in the playable runtime.
- The presence of physics, AI, procedural world, multiplayer or streaming modules does not prove full game simulation, production-grade anti-cheat, resilient multi-region scale, public streaming or stable operation on creator devices.
- The current workspace's own explanatory copy identifies limitations: some specialist local co-op adapters are missing; online 3D movement is not yet fully authoritative for all gameplay; authoritative physics/collision/anti-cheat and genre-specific simulation still need adapters and load tests; public broadcasting needs SFU/CDN infrastructure; native packages and console builds need platform adapters.
- The Game Studio's visible release checklist requires creator playthrough, mechanics, guide/accessibility, rights, and target-device checks. A saved HTML prototype or green automated test is not a release approval.
- The prior dedicated Game Studio workflows are configured for the feat/nyx-advanced-game-creation branch and pull requests, not ordinary main pushes. The main NYX Quality Check is the relevant automated check for main. Verify exact current run results for any new commit.

### Current honest status
**Code foundations present:** substantial 2D and 3D starter systems, scene/asset/rigging tools, multiple genre starters, save/export, multiplayer and streaming paths, release documentation, and creator guidance.

**Live studio completion:** NOT VERIFIED by this source audit. No claim is made that any Game Creation level is complete. Levels 1–6 remain cumulative acceptance targets, with both 2D and 3D required from Level 1. Level 6 must include all earlier capabilities plus editing, testing, playing, saving/reopening, exporting, target-device validation and publishing handoff.

**Next proof required:** run the complete main-branch test/build workflow; open the deployed signed-in Game Studio; run fresh 2D and 3D projects; import and animate a real GLB; save/reopen; test touch controls on Android; test two real devices for online play and disconnect recovery; test release gates. Record failures as failures and do not mark a level complete until the creator-facing workflow passes.
