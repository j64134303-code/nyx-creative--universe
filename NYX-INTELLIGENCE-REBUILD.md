# NYX Intelligence Rebuild — Ground-up Architecture

Status: active rebuild specification
Target branch: rebuild/nyx-intelligence-core
Production branch: main (must remain untouched until acceptance)

## Non-negotiable product contract

NYX is one intelligent creative system with twelve deep specialist studios. The creator communicates in ordinary language. NYX understands the intended outcome, reasons about the best method, plans, executes through real capabilities, coordinates only when needed, and verifies the actual result. It must never depend on keyword lists, magic phrases, studio names, or a user learning internal commands.

The core is being rebuilt as new code. Existing code is reference material for discovering real capabilities, data contracts, provider integrations, security rules and assets—not a base to patch or copy wholesale. Existing projects, media, account identities and integrations are protected and must be migrated or connected deliberately.

## Intelligence architecture

1. **Conversation and intent interpreter**
   - Understand the current message, conversation meaning, explicit constraints, requested output and implied acceptance criteria.
   - Separate finding existing material, creating new material, editing, explaining, researching, diagnosing, managing projects and mixed requests.
   - Distinguish the user's goal from examples, quoted text, context and incidental topic mentions.
   - Preserve the user's exact intent through planning, retries, delegation and result presentation.
   - Use project context only when the current conversation or selected project makes it relevant.

2. **Reasoning and decision engine**
   - Determine what is known, what is uncertain, what resources are needed and which actions are justified.
   - Select the smallest sufficient set of studios and tools.
   - Decide when research is necessary and when it is not.
   - Make reversible, low-risk assumptions; ask one focused question only when an essential decision cannot be inferred safely.
   - Discover capabilities from a typed capability catalogue rather than hard-coded phrase matching.

3. **Adaptive planner**
   - Produce a typed work order with goal, deliverable contracts, selected studios, concrete responsibilities, operation IDs, dependencies, required inputs, tools, budget/permission gates, checkpoints and verification criteria.
   - Represent dependencies as a directed acyclic graph; detect cycles and invalid/missing dependencies before execution.
   - Keep independent branches runnable even if an unrelated optional collaborator fails.
   - Re-plan from verified outputs and explicit failures, never from invented completion claims.
   - Support unfamiliar tasks by decomposing them into available capabilities and reporting genuine capability gaps.

4. **Execution coordinator**
   - Dispatch only registered operations to typed studio adapters.
   - Run independent work concurrently where safe; run dependent work only after required inputs are verified.
   - Enforce ownership, user/project scope, cancellation, idempotency, timeouts, retry policy, quotas and approval gates.
   - Persist execution events and deliverable provenance.
   - Keep the user's original task and acceptance criteria attached to every operation.

5. **Twelve specialist studio engines**
   - Each studio owns a complete specialist lifecycle: interpret its assignment, refine a domain-specific plan, prepare inputs, execute, inspect quality, save outputs, and return a structured handoff.
   - A studio must work alone without a collaborator being artificially added.
   - Each studio exposes capabilities and limitations explicitly. A UI panel, prompt, plan, placeholder or route registration is not an execution engine.

6. **Collaboration fabric**
   - Collaboration is a first-class core feature, not a special keyword route.
   - Studios are delegated only concrete work they own.
   - Handoffs contain immutable asset references, type/format, provenance, rights, metadata, quality report, source operation and project/user scope.
   - The receiving studio validates handoffs before use.
   - Shared project context does not imply shared responsibility.
   - A failed optional branch does not invalidate completed independent work; required dependency failure blocks only dependent work and triggers recovery/replanning.

7. **Verification and delivery**
   - Verify the artifact, not the model's claim: inspect file existence, type, size, decode/playback where relevant, source relevance, rights, completeness, project association and reopenability.
   - Match the final response to verified state: completed, partially completed, blocked, failed or awaiting creator decision.
   - Never label a plan, URL, text preview, placeholder or provider acknowledgement as a finished media deliverable.
   - Show the real output and the next useful action.

## Studio capability charters

Each charter is a capability contract. The exact adapters are bound only after inspecting the existing engine and proving its inputs/outputs. A capability marked unavailable remains unavailable until a real adapter is implemented and tested.

### Film & Video
Owns film development and audiovisual assembly: brief interpretation, creative treatment, story and continuity bible, scene/shot breakdown, storyboard, shot requirements, footage discovery and relevance inspection, media ingest, timeline editing, tracks, transitions, captions, effects, colour/audio arrangement, render/export and playback verification. It can run standalone for video retrieval, editing, storyboards or film production. Collaborates with Books/Storytelling for scripts, Character for identity references, Music for original score, Audio for real-world sound, Animation for animated sequences, Research for evidence/reference and Marketing for campaign cut-downs only when the deliverable needs them. Must distinguish finding existing footage from generating new footage.

### Music
Owns original music and beat production: brief and genre interpretation, tempo/key/mood, composition, arrangement, instrumentation, rhythm, harmony, melody, structure, stems, sound design, mixing/mastering where supported, export and audio quality checks. Standalone music requests stay in Music. Collaborates with Film, Animation, Games, Marketing or Audiobooks only when they need an original score/song/sting. Does not silently substitute loops or synthetic tones for a requested realistic instrument or licensed recording.

### Books & Writing
Owns long-form and short-form written deliverables: idea development, audience/genre, research integration, outline, chapter architecture, drafting, revision, fact-checking, editorial consistency, citations where needed, manuscript formatting, EPUB/PDF/Markdown/TXT export and reopen validation. Can complete a manuscript alone. Collaborates with Research for evidence, Marketing for promotional copy, Audiobook for narration-ready structure, and Film/Comedy for adaptation only when requested or required.

### Storytelling & Voice
Owns narrative craft and spoken performance: narrative structure, scene/dialogue writing, voice direction, character voice distinction, narration scripts, pronunciation guidance, speech generation where connected, segment timing, audio assembly and playback checks. It is distinct from Books (manuscript publishing) and Audiobooks (book-length chapter production). It can complete voice-led standalone work. Collaborates with Film, Games, Animation, Comedy, Books or Audiobooks where their deliverable needs narrative or spoken performance.

### Game Creation
Owns playable game production: concept, core loop, mechanics, rules, progression, interaction model, level/world design, UI, asset requirements, implementation, runtime preview, automated/manual play testing, bug fixing, packaging and playable export. It can deliver a standalone playable game within the actual supported runtime. Collaborates with Character, Animation, Music, Audio, Books/Storytelling and Marketing only for concrete game assets or deliverables. Must state 2D/3D/platform limits honestly.

### Marketing
Owns market-facing strategy and campaign assets: audience and objective, positioning, message architecture, brand voice, channel strategy, campaign plan, copy, calendar, ad variants, creative briefs, analytics interpretation and export. It can complete a campaign strategy/copy package alone. It collaborates with Film, Music, Character, Books or Comedy only when actual creative media are required. Publishing or analytics actions require authorized platform integrations.

### Character Studio
Owns character identity and visual continuity: brief, character bible, appearance, personality, backstory, motivations, relationships, expression/pose sets, visual references, image generation/editing where available, canon versioning and consistency review. It can produce a character bible and supported reference image alone. It collaborates with Film, Animation, Games, Books, Comedy or Marketing when a character asset is needed. Never claims consistent image generation if the provider/output cannot prove it.

### Audio Production
Owns sound recording discovery and sound design: parse scene/sound needs, identify individual layers, find genuine recordings where requested, verify relevance and rights, import/decode, edit, clean, layer, mix, master within supported scope, preserve attribution/provenance, export WAV and verify playback. Standalone audio requests remain Audio-only. Collaborates with Film, Animation, Games, Marketing, Voice or Audiobooks only when they need sound. No fake source records and no silent synthetic substitute for real-world recordings.

### Animation
Owns motion and animated production: visual brief, style, storyboard, timing, key poses, motion curves, rigs where supported, scene layout, assets, animation, render/record, compositing, export and playback verification. It can create a standalone animation within available engine limits. Collaborates with Character, Film, Music, Audio, Storytelling and Games when required. Clearly separates 2D preview/capture from true rigged or 3D rendering.

### Comedy & Entertainment
Owns comedic concepts and performance writing: premise, comic point of view, joke construction, timing, escalation, character dynamics, sketches, stand-up, dialogue, punch-up, revisions, performance direction and supported recorded output. Can complete a written comedy deliverable alone. Collaborates with Storytelling/Voice, Film, Character, Music or Marketing only for specific performance/media/campaign outputs.

### Audiobook Production
Owns book-to-audio production: manuscript validation, chapter segmentation, narrator direction, voice selection where supported, pronunciation dictionary, chapter-level synthesis/recording, retakes, loudness and noise checks, chapter metadata, assembly, mastering, chapter navigation, export and full playback verification. It can complete an audiobook from a supplied/available manuscript when TTS/recording capability is live. Collaborates with Books, Storytelling/Voice, Music or Audio only for concrete manuscript, narration or sound needs. Never presents one sample chapter as a complete audiobook.

### Research & Discovery
Owns evidence gathering and source evaluation: formulate research questions, discover independent sources, inspect publisher/source pages, compare evidence, assess source quality and dates, distinguish verified facts from uncertainty, capture citations, search for media, inspect actual content/duration/relevance, assess usage rights, import eligible assets, and save a traceable research dossier. It can complete research independently. It also supports other studios when their task genuinely needs evidence, reference material or licensed assets. Research is not a generic step automatically inserted into unrelated creative work.

## Studio adapter contract

Every studio adapter must expose:
- stable studio ID and version;
- capability declarations with input/output schemas;
- operation validation and domain planning;
- required/optional input declarations;
- execution method with cancellation and timeout;
- structured result and asset manifest;
- quality verification method;
- recovery classification and safe retry metadata;
- explicit unsupported-capability responses.

The shared coordinator must not know studio-specific creative logic. Each studio engine owns that logic and returns typed results.

## Data and safety boundaries

- Authenticate every request and authorize user/project/asset ownership server-side.
- Keep provider secrets server-side.
- Preserve current Supabase users, project IDs, project assets, private storage, memories, conversations, and connected social-account records.
- New run/operation/asset references must be scoped to the authenticated user and project.
- Never overwrite or delete existing user assets as part of migration.
- Never trigger paid providers or publishing without explicit creator approval.
- Keep the production branch and live deployment untouched until the new system passes staged acceptance.

## Rebuild sequence

1. Capability and data-contract inventory (read-only; identify real engine entry points, schemas, provider credentials/configuration names, RLS and storage rules).
2. New typed domain contracts and studio capability catalogue.
3. New intent interpreter, reasoning interface and adaptive planner.
4. New dependency-graph scheduler and collaboration/handoff fabric.
5. Twelve studio adapters, built and tested individually against their capability charters.
6. Asset/provenance persistence, memory/project context and verification layer.
7. New conversation endpoint and frontend integration behind a controlled feature switch.
8. Independent studio acceptance tests, collaboration tests, regression tests, Android/device tests and production-readiness review.
9. Only then plan a controlled cutover. Do not overwrite old production services before approval.

## Acceptance gates

A studio is approved only when it completes a representative standalone task end-to-end, persists the correct artifact, reopens it, verifies it, reports limitations honestly and passes its studio contract tests. A collaboration scenario must show concrete task ownership, valid asset handoff, dependency ordering, failure isolation and a verified final result. Natural-language tests must include varied phrasing, paraphrases, indirect requests, mixed requests and adversarial irrelevant keyword mentions. No keyword-only routing is accepted.

A green build or registered route alone is never an acceptance result.
