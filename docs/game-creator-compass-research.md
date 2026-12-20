# NYX Game Creation — Creator Compass research notes

**Research review:** 20 December 2026  
**Purpose:** Help creators discover design and production decisions they may not know to ask about.  
**Status:** Research and guidance source. This document does not certify the Game Studio or its live providers.

## Operating principle

NYX should preserve the creator's intent, explain important trade-offs in plain language, propose sensible options, and expose missing decisions early. It must not force a brief into a fixed genre template. If a required engine, provider, platform adapter or capability is not connected and tested, NYX must say so and offer a feasible prototype or an explicit production gap.

## What a creator may not know to ask

### 1. The player promise and core loop
Start with the intended player fantasy, target audience, player verbs, goals, obstacles, feedback and stakes. A premise or feature list is not a playable design. Prototype the repeated loop before investing in content. Observe whether the loop is enjoyable with placeholder art and audio.

### 2. Mechanics, dynamics and system interactions
A mechanic is a rule or action. Dynamics emerge when players combine mechanics. A progression, crafting, combat, inventory or economy system can affect other systems in unexpected ways. NYX should map dependencies, edge cases, exploits, failure states, recovery and progression before implementing a large feature set.

### 3. Genre is a vocabulary, not a cage
A genre label does not specify camera, pacing, controls, player role or production scale. A creator may want a hybrid or new form. NYX should identify useful references, explain what those references imply, and preserve deliberate differences. If an idea has no matching engine, it must not silently substitute a generic mini-game.

### 4. 2D, 2.5D and 3D choices
2D and 3D both begin at Level 1. The choice should follow the intended experience and camera: side-on, top-down, isometric, first-person, third-person, cinematic or free camera. A 3D scene requires depth-aware controls, camera collision and clipping, occlusion, lighting, materials, physics, navigation, animation, spatial audio and motion-comfort decisions. A WebGL prototype does not prove native Android, desktop or console support.

### 5. Prototype, vertical slice and horizontal slice
A prototype tests a risky assumption quickly. A vertical slice is a small, integrated section at representative target quality. A horizontal slice tests one asset or feature through its full pipeline—from source creation/import through integration and export. A design document or isolated beautiful scene is not proof of a repeatable production pipeline.

### 6. Production-ready 3D assets
A model that looks good in a modelling tool may still be unsuitable for a game. Consider scale, pivots, topology, normals, UV layout, texel density, material count, texture memory, collision proxies, level of detail, rig hierarchy, skin weights, animation clips and export format. glTF/GLB can carry meshes, materials, textures, cameras, lights and animation data, but an importer accepting a file is not proof that every feature renders or deforms correctly in the target runtime.

### 7. Physics, AI and procedural systems
Choose collision shapes and layers intentionally. Separate visual geometry from collision geometry. Distinguish scripted movement from physical simulation. NPC systems need perception, decisions, memory, navigation, state transitions, recovery and performance budgets. Procedural generation needs stable seeds, constraints, validation and save/restore rules. Physics is not automatically deterministic; replay and multiplayer systems need explicit simulation assumptions.

### 8. Open worlds and persistent simulations
An open world is not just a large map. It requires world partitioning, chunk streaming, loading boundaries, LOD, memory budgets, spawn/despawn policies, distant AI update rules, persistence, save migration, fast travel and recovery after failed loads. Large-scale claims need stress tests across long sessions and low-memory devices.

### 9. Multiplayer architecture and fairness
Choose peer-to-peer, listen-server or dedicated authoritative-server architecture according to the game. Define which side owns player positions, inventory, combat, currency, match results and persistent progression. Treat client input as untrusted, validate critical actions, rate-limit requests, secure room membership and plan for latency, packet loss, reconnects, host departure and moderation. A room code, lobby or signalling path does not prove synchronised or secure gameplay. Capacity depends on deployed infrastructure and load testing; never promise infinite players.

### 10. Accessibility and mobile experience
Accessibility should influence design from the beginning. Consider remappable controls, adjustable sensitivity and game speed, difficulty options, readable text, contrast, captions, separate dialogue/music/effects controls, visual alternatives to audio-only cues, colour-independent signals, large touch targets, pause/practice options and saved settings. Test with varied players and actual lower-end phones.

### 11. Audio and feedback
Audio can carry gameplay-critical information: danger direction, interaction confirmation, distance, identity, timing and emotional tone. Build a cue map. Separate dialogue, music and effects. Check mix balance, clipping, loops, positional direction and subtitle timing. Important information should not be conveyed by sound alone.

### 12. Playtesting, profiling and quality
Unit tests prove narrow rules; build success proves compilation. Neither proves that a new player can understand, complete and enjoy the game on the intended device. Use smoke tests, first-time-player tests, full playthroughs, save/reload tests, regression tests, interruption/reconnect tests and target-device profiling. Measure frame time, memory, load time, crashes, softlocks and input responsiveness. Fix observed bottlenecks rather than guessing.

### 13. Rights, privacy, safety and monetisation
Keep a rights ledger for every model, image, font, sound, voice, story, code dependency and adaptation. Track source, creator, licence, attribution and commercial-use permission. For online games, plan moderation, reporting, blocking, rate limits, abuse response and player privacy. Disclose data collection, retention and deletion. Estimate net revenue after platform fees, taxes, refunds, payment costs, hosting, moderation, customer support and marketing. A self-attested age gate is not legal age verification, and a publishing plan is not store approval.

## Six cumulative creation levels

| Level | Scope | Required proof before claiming the level |
|---|---|---|
| 1 — Core creation | Playable 2D and 3D foundations, core controls, scenes, objects, characters, basic physics, camera and saveable prototypes | Real 2D and 3D creator workflows; playable outputs; input/collision/save tests on declared targets |
| 2 — Advanced creation | Advanced 2D/3D systems, animation, materials, rigging, AI, tools, level editing and reusable assets | Imported and generated assets survive edit, animation, runtime and export checks |
| 3 — Genre breadth and experimentation | Many genres, hybrids and experimental concepts without fixed-template coercion | Distinct playable genre systems and a clear path for unsupported concepts; no silent substitution |
| 4 — Multiplayer and scale | Offline, local, LAN, online and scalable architectures | Multi-device sessions, server authority, security, disconnect/reconnect, moderation and load evidence |
| 5 — Advanced production | World building, physics, animation, AI, audio, cinematics, procedural systems, asset pipelines, profiling and optimisation | Integrated production pipeline with measured performance and reliable handoffs |
| 6 — Complete production and play station | Editing, testing, playable builds, save/reopen, export, target-device validation, release preparation and publishing handoff | Full creator workflow from idea to a tested playable release candidate; all earlier levels remain included |

## Evidence sources

- Godot's official introduction describes a general-purpose 2D/3D engine, editor, debugger, profiler and supported deployment targets: https://docs.godotengine.org/en/latest/getting_started/introduction/introduction_to_godot.html
- Godot's 2D documentation covers a dedicated 2D renderer, physics, tilemaps, animation, lighting, particles and shaders: https://docs.godotengine.org/en/latest/tutorials/2d/introduction_to_2d.html
- Godot's 3D feature list covers scene tools, physics bodies, collision shapes, shaders, animation and glTF export: https://docs.godotengine.org/en/latest/about/list_of_features.html
- Godot's physics guide explains collision detection/response and warns that physics is not guaranteed deterministic: https://docs.godotengine.org/en/stable/tutorials/physics/physics_introduction.html
- Godot's web-export guide notes that native mobile exports perform significantly better than web exports and highlights CPU/GPU constraints on mobile: https://docs.godotengine.org/en/latest/tutorials/export/exporting_for_web.html
- Blender's manual documents the modelling, rigging, animation, simulation, rendering, compositing and video-editing pipeline: https://docs.blender.org/manual/en/4.4/getting_started/about/index.html
- Blender's asset-creation guide describes topology, UVs, texture baking, scale, reference material and deformation preparation: https://studio.blender.org/tools/artist-guide/asset-creation/modeling
- Blender's glTF documentation describes interchange support for meshes, materials, textures, cameras, lights and animation: https://docs.blender.org/manual/en/latest/addons/scene_gltf2.html
- Game Accessibility Guidelines provide basic, intermediate and advanced recommendations for motor, cognitive, vision, hearing, speech and general accessibility: https://gameaccessibilityguidelines.com/full-list/
- OWASP Game Security Framework provides a game-specific security verification framework, including authoritative server principles, client trust boundaries and protection of game economies: https://owasp.org/projects/gamesec-framework
- Godot's multiplayer documentation explains high- and low-level networking, authority, channels and why server validation matters: https://docs.godotengine.org/en/stable/tutorials/networking/high_level_multiplayer.html
- Godot's profiling guide explains why optimisation should be based on profiler evidence: https://docs.godotengine.org/en/latest/engine_details/development/profiling/
- Google Play's review preparation guide covers privacy policy, ads, target audience, content rating, data safety and required declarations: https://support.google.com/googleplay/android-developer/answer/9859455

- Hunicke, LeBlanc and Zubek's MDA framework formalises the relationship between mechanics, dynamics and player-facing aesthetics, supporting iterative design from intended experience back to implementation: https://aaai.org/papers/ws04-04-001-mda-a-formal-approach-to-game-design-and-game-research/

## NYX honesty rules

1. Distinguish **code present**, **automated test passed**, **provider connected**, **live workflow passed**, **creator accepted**, and **target-device verified**. They are different states.
2. Never mark a studio feature complete because a file exists, a planner generated a plan, a test passed, a build succeeded or a button is visible.
3. For a live feature, record the exact test: input, target, device/browser, expected result, actual result, saved artifact, playback/reopen result and known limitations.
4. Keep failed tests as failed evidence; do not turn them into completed project history or delete their failure status to make a dashboard look green.
5. If a capability is missing, show what works, what does not, the dependency required and a realistic next test.
6. Do not claim console, native mobile, large-scale multiplayer, photoreal rendering or store publishing without the actual target pipeline and verification.
