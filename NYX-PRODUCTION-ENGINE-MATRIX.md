# NYX production engine and readiness matrix

> **Correction — 2026-12-09:** The audit below dated 2026-12-07 is historical. Several status rows below no longer describe the current source. Use this current-source correction first; do not interpret a built-in renderer as a completed live production test.

## Current source and verification status — 2026-12-09

| Capability | What the current source implements | What is still unverified / unsupported |
|---|---|---|
| Film editing | Browser timeline, layered compositing, transitions, captions, separate audio tracks, local project state and browser export with output metadata/playback checks | Android playback, audio sync, long exports, memory use and actual end-to-end film delivery still require device tests |
| Character image generation | NYX CORE has an authenticated Cloudflare Workers AI FLUX.2 Klein handler; it can use approved image references and save a generated PNG into the owned project | Requires `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`; secret presence and a real generated/saved image must be checked separately |
| Music | Local procedural beat and instrumental arrangement renderers; stereo WAV plus separate rhythm, bass, chord-pad and melody stems | Basic synthetic composition only; no human vocals, live instrument performance, sample-library DAW or professional mastering |
| Audio Production | Procedural sound-effect WAV generation and offline stereo multitrack mixing with gain, pan, mute, playback speed and start offset | No live recording, advanced spectral editing, denoising or professional mastering; Android performance and listening QC remain |
| Audiobooks / Voice | Groq Orpheus narration path, chapter chunking, WAV segment combination and project saving | Provider quotas apply; complete long-book generation, full-length playback, pronunciation QC and commercial mastering/distribution remain unverified |
| Animation | 2D Canvas previews and short WebM recording; approved character images can move as whole-image sprites | No skeletal rigging, articulated limbs, facial acting, lip-sync, 3D or long-form rendering |
| Games | Playable 2D HTML5 Canvas starter games with touch/keyboard controls and standalone HTML export | Not a general-purpose 3D engine; exported games still need live browser/device play tests |
| Research & Discovery | Shared live research action and source workflows for web, image, video, audio and documents; media import requires direct-file validation and project save | Provider availability, direct-download success, attribution and reuse rights are item-specific; a search result is not proof of a reusable asset |
| Books & Writing | Chapter/manuscript workspace and EPUB, TXT/Markdown export paths | Storefront publishing, print distribution and external publisher integrations are not connected |
| Marketing | Campaign calendars, ad-copy deliverables and Markdown/CSV export paths | Publishing, ad spend and analytics require authorized platform connections |
| TikTok publishing | OAuth and publishing integration code exists | Requires configured secrets, approved scopes/app review, connected creator account and real publish tests |
| NYX social network | Reels entry point exists | Full social feed, follows, comments, likes, inbox and two-account data isolation are not implemented |

### Current automated build evidence

- Main commit before this diagnostics correction: `75b4ccd7891ead2ebd17f64c35e5040b33928578`.
- Existing main-branch quality run: 239 tests passed; Vite production build passed.
- Diagnostics correction branch: 240 tests passed; Vite production build passed at commit `9b9128ff004adc16b985d10011e02327bdc22f74`.
- Cloudflare Pages produced a successful branch preview for that commit: https://9fc044a4.nyx-creative--universe.pages.dev.
- The preview is not the production alias and the branch is not yet merged.
- The production bundle emits a large-chunk warning; the build output includes a roughly 21.9 MB ONNX Runtime WASM asset and a roughly 1.15 MB main JavaScript bundle before gzip. Treat low-memory Android performance as an open release test.
- No paid Runway/Kling generation was started. No real Android render, audiobook playback or social publishing test is claimed by this audit.

**Release decision:** Automated tests and build are green, but NYX is not fully production-certified until each promised media workflow is exercised end-to-end, the resulting files are played back on Android, storage save/reopen and failure recovery are verified, and account/provider requirements are tested. The engine-status endpoint reports capability/configuration presence only; it does not run media jobs.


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
- **Image generation, consistent character-image rendering, full animation/3D rendering and executable game builds remain unimplemented as rendered/build outputs.** Their studio planning interfaces do not count as functioning render engines.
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
| Image generation | No provider integration found | NOT IMPLEMENTED as a rendered output |
| Music / beat generation | New on-device OfflineAudioContext composer renders original procedural cinematic score WAV files (chord beds, bass, pulse/percussion and mood presets) directly into Project Files and the Film timeline; licensed Openverse remains fallback | IMPLEMENTED as a basic procedural audio renderer; not yet a full DAW, sample library, MIDI arranger, stem mixer or human-quality instrument model; Android performance and audio-quality review required |
| Sound effects / audio generation | New on-device OfflineAudioContext composer renders prompt-matched procedural ambience and synthetic cue layers (wind/rain/crowd/gate/siren/footsteps/wildlife/water/fire) as WAV; Openverse licensed recordings remain fallback | Basic procedural soundscape rendering implemented; not yet a comprehensive Foley library, realistic field-recording synthesizer or multitrack sound-design workstation; verify cue realism and Android performance |
| Audiobook production | Writing/production workflow descriptions exist; no TTS rendering engine found | PARTIAL; cannot claim a finished narrated audiobook without TTS and export verification |
| Character visual rendering | Character bibles, approved identity references, and actor/cast/scene-performance continuity fields; no image-generation provider found | Character and actor planning/consent tracking are supported; image generation, consistent visual identity rendering and external casting/booking are not connected |
| Animation / 3D / game builds | Planning workflows in studio registry; no connected render/build engine found | Planning only until a real engine and build pipeline are integrated |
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
