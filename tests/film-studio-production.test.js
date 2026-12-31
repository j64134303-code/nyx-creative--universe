import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { inferTargetRuntime } from "../src/studios/FilmAutoDirector.js";
import { analyzeMotionSequence } from "../src/studios/FilmMotionQuality.js";
import { resolveFilmVisualDuration, routeFilmVideoOperationToLocal, createLocalFilmVideoFallbackOperation, createFilmVideoGenerationFallbackOperation, isExplicitFilmVideoCreationRequest, parseRequestedFilmDuration } from "../src/studios/FilmProceduralVisuals.js";
import { orderStudioOperations, selectStudioHandoffAssets, normalizeStudioOperationDependencies } from "../src/studios/StudioExecutionPipeline.js";
import { buildDirectedFilmScenePlan, validateDirectedFilmScenePlan } from "../src/studios/FilmSceneDirector.js";
import { buildFilmVideoSceneQueue } from "../src/studios/FilmVideoProductionQueue.js";
import { extractFilmDirectorScenePlan, validateFilmDirectorScenePlan } from "../src/studios/FilmDirectorResponse.js";
import { buildFilmSceneImagePrompt } from "../src/studios/FilmScenePrompt.js";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
test("Film Director extracts scene plans from the NYX work order, JSON response and saved deliverables", () => {
  const scene = {
    id: "opening", title: "The first letter", storyPurpose: "Introduce the mystery",
    description: "Mara opens her apartment door and finds a sealed letter.",
    location: "Apartment doorway", timeOfDay: "Night", durationSeconds: 10,
    shotType: "medium close-up", cameraMovement: "slow push-in", cameraLens: "50mm",
    framing: "Mara foreground, dark corridor behind", lighting: "cool hallway light",
    continuityNotes: "Mara wears the same teal sweater.", transitionIn: "fade up",
    transitionOut: "cut on the letter", characters: [{
      id: "mara", name: "Mara", visualDescription: "Young woman with short coiled dark hair",
      wardrobe: "Deep teal sweater", action: "Pick up the envelope", emotion: "uneasy"
    }],
    shots: [{
      id: "opening-a", title: "Door reveal", durationSeconds: 10,
      description: "Mara opens the door and looks down at the envelope.",
      action: "Reach for the letter", shotType: "medium close-up",
      cameraMovement: "slow push-in", cameraLens: "50mm",
      framing: "Mara foreground, envelope in lower frame", lighting: "cool hallway light"
    }]
  };
  const fromOperation = extractFilmDirectorScenePlan({
    executionPlan: { operations: [{ studioId: "film", operation: "create_timeline", parameters: { scenePlan: [scene] } }] }
  });
  const fromResponse = extractFilmDirectorScenePlan({
    response: JSON.stringify({ executionPlan: { operations: [{ studioId: "film", operation: "create_timeline", parameters: { scenePlan: [scene] } }] } })
  });
  const fromDeliverable = extractFilmDirectorScenePlan({
    deliverables: [{ content: JSON.stringify({ scenePlan: [scene] }) }]
  });
  for (const plan of [fromOperation, fromResponse, fromDeliverable]) {
    assert.equal(plan.length, 1);
    assert.equal(validateFilmDirectorScenePlan(plan, 10).valid, true);
  }
});

test("Film Director rejects incomplete, oversized and incorrectly timed shot plans", () => {
  const result = validateFilmDirectorScenePlan([{
    id: "long", title: "Long scene", storyPurpose: "Build tension",
    description: "A long unbroken shot", location: "Apartment", timeOfDay: "Night",
    durationSeconds: 60, shotType: "wide", cameraMovement: "static", cameraLens: "35mm",
    framing: "Centered", lighting: "low key", characters: []
  }], 60);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => /divided into directed shots/.test(error)));
});

test("Film video queue converts the director scene plan into separate moving-video shots", () => {
  const queue = buildFilmVideoSceneQueue({
    prompt: "Create a suspenseful short film about a woman receiving mysterious letters.",
    targetDuration: 60,
    aspectRatio: "16:9",
    scenePlan: [
      { id: "opening", title: "The first letter", durationSeconds: 20, description: "She opens the door and finds a letter.", characters: [{ name: "Mara", visualDescription: "Short coiled dark hair", wardrobe: "Teal sweater" }] },
      { id: "clue", title: "The handwriting", durationSeconds: 20, shots: [
        { id: "clue-close", durationSeconds: 10, description: "She examines the handwriting.", shotType: "close-up" },
        { id: "clue-listen", durationSeconds: 10, description: "She hears a sound behind the door.", cameraMovement: "slow push-in" }
      ] },
      { id: "reveal", title: "The second letter", durationSeconds: 20, description: "A second letter appears outside." }
    ]
  });
  assert.equal(queue.length, 4);
  assert.equal(queue.reduce((sum, shot) => sum + shot.duration, 0), 60);
  assert.ok(queue.every(shot => shot.duration >= 3 && shot.duration <= 30));
  assert.ok(queue.every(shot => shot.prompt.includes("fully moving video footage")));
  assert.ok(queue[0].prompt.includes("Teal sweater"));
  assert.equal(queue[0].ratio, "1280:720");
  assert.equal(queue[1].title, "clue-close");
});

test("Film video queue refuses to truncate long films or silently repeat oversized scenes", () => {
  assert.throws(() => buildFilmVideoSceneQueue({
    prompt: "Create a 60-second film.",
    targetDuration: 60,
    scenePlan: [{ id: "one", title: "One long scene", durationSeconds: 60, description: "A continuous action." }]
  }), /divide longer scenes into distinct shots/);
  assert.throws(() => buildFilmVideoSceneQueue({
    prompt: "Create a 60-second film.",
    targetDuration: 60
  }), /director's scene and shot breakdown/);
  assert.throws(() => buildFilmVideoSceneQueue({
    prompt: "Create a short film.",
    targetDuration: 45,
    scenePlan: [
      { id: "one", durationSeconds: 20, description: "First scene." },
      { id: "two", durationSeconds: 20, description: "Second scene." }
    ]
  }), /shot plan totals 40 seconds/);
});

test("NYX estimates all directed shots together before any paid video generation", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /action === "video_estimate_batch"/);
  assert.match(core, /durations\.length > 200/);
  assert.match(core, /estimatedCredits = sceneEstimates\.reduce/);
  assert.match(core, /approvedCredits !== expectedCredits/);
  assert.match(core, /productionQueueId: typeof body\.queueId/);
  assert.match(core, /sceneIndex: savedTask\.input_context\?\.sceneIndex/);
  assert.match(core, /handoffReady: true/);
});
test("the Film video queue hands every saved shot to the editor in directed order", async () => {
  const generator = await read("../src/studios/FilmChatVideoGenerator.jsx");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(generator, /buildFilmVideoSceneQueue/);
  assert.match(generator, /action: "video_estimate_batch"/);
  assert.match(generator, /await startScene\(nextIndex\)/);
  assert.match(generator, /isLast: sceneIndex === sceneQueue\.length - 1/);
  assert.match(workspace, /scenePlan: videoScenePlan/);
  assert.match(workspace, /INTERNAL FILM DIRECTOR PASS/);
  assert.match(workspace, /extractFilmDirectorScenePlan\(output\)/);
  assert.match(workspace, /validateFilmDirectorScenePlan\(videoScenePlan, videoTargetDuration\)/);
  assert.match(workspace, /One structured repair attempt/);
  assert.match(workspace, /directorValidation\.errors/);
  assert.match(workspace, /No provider credits were spent/);
  assert.match(workspace, /Do not use DEFAULT_BEATS/);
  assert.match(generator, /saveGeneratedVideo\(\)/);
  assert.match(generator, /inspection\?\.verdict !== "PASS"/);
  assert.match(core, /FILM DIRECTOR CONTRACT — REQUIRED FOR EVERY NEW VIDEO/);
  assert.match(core, /nested shots array/);
  assert.match(workspace, /sourceAssetIds/);
  assert.match(editor, /requestedSourceOrder/);
  assert.match(editor, /requestedSourceOrder \? requestedSourceOrder\.size : 24/);
  assert.match(editor, /asset\.asset_type === "video"/);
  assert.match(editor, /will not substitute still images or export an incomplete film/);
  assert.match(workspace, /requireVideoOnlySources: true/);
});



test("The suspense-film benchmark is handled as a supplied brief, not a hardcoded Film template", () => {
  const suspenseBrief = "Create a suspenseful 60-second animated short about Mara, a young woman who discovers mysterious letters outside her apartment door.";
  const suspenseCharacter = {
    id: "mara",
    name: "Mara",
    visualDescription: "A young woman with warm brown skin, short coiled dark hair, a small silver ear cuff and expressive dark eyes.",
    wardrobe: "Deep teal knit sweater, charcoal trousers and worn house slippers.",
    wardrobeColor: "#245b61"
  };
  const suspenseScenes = [
    { id: "suspense-01", title: "An envelope at dawn", description: "Mara opens her apartment door and notices a cream envelope on the mat.", storyPurpose: "Introduce the unexplained intrusion.", durationSeconds: 12, shotType: "wide-to-medium", cameraMovement: "slow push toward the threshold", cameraLens: "35mm", framing: "Mara framed inside the doorway with the envelope visible on the mat.", lighting: "Cool dawn light from the corridor with a warm apartment practical.", location: "Apartment hallway", timeOfDay: "dawn", characters: [{ ...suspenseCharacter, action: "notices the envelope", emotion: "uneasy curiosity", blocking: "inside the doorway" }], soundCues: ["quiet apartment room tone", "soft paper rustle"] },
    { id: "suspense-02", title: "The handwriting", description: "Mara studies the unfamiliar handwriting and hears a faint sound behind the door.", visualPrompt: "Keep the cream envelope and its red seal identical to the previous shot.", storyPurpose: "Build uncertainty and tension.", durationSeconds: 20, shotType: "close-up", cameraMovement: "restrained handheld drift", cameraLens: "85mm", framing: "The envelope fills the foreground while Mara listens in soft focus.", lighting: "Narrow window side-light with deep shadow behind the door.", location: "Apartment interior", props: ["Envelope"], timeOfDay: "morning", characters: [{ ...suspenseCharacter, action: "turns the envelope over and listens", emotion: "fear held in check" }], soundCues: ["paper handling", { cue: "single distant footstep", offsetSeconds: 5, durationSeconds: 2, timing: "after the envelope turns" }] },
    { id: "suspense-03", title: "Someone is still there", description: "Mara looks through the peephole and sees the hallway empty, then finds a second letter.", storyPurpose: "Deliver the reveal and leave a final question.", durationSeconds: 28, shotType: "extreme close-up to wide", cameraMovement: "slow pull back", cameraLens: "50mm", framing: "Begin on the peephole, reveal Mara and the second letter in one composed frame.", lighting: "Cold hallway practicals and a faint dawn rim light.", location: "Apartment door", timeOfDay: "morning", characters: [{ ...suspenseCharacter, action: "steps back from the peephole", emotion: "shaken disbelief" }], soundCues: ["door latch", "low hallway ambience"] }
  ];
  const suspensePlan = buildDirectedFilmScenePlan({
    prompt: suspenseBrief,
    title: "The Letters",
    targetDuration: 60,
    aspectRatio: "16:9",
    characterBible: [suspenseCharacter],
    locationBible: [{ id: "apartment-interior", name: "Apartment interior", description: "A narrow old apartment with a brass door, warm wooden floorboards and a dim wall sconce." }],
    propBible: [{ id: "envelope", name: "Envelope", description: "A cream paper envelope with a tiny dark red wax seal and slightly worn edges." }],
    scenePlan: suspenseScenes
  });
  assert.equal(suspensePlan.scenes.length, 3);
  assert.equal(suspensePlan.targetDuration, 60);
  assert.deepEqual(suspensePlan.scenes.map(scene => scene.durationSeconds), [12, 20, 28]);
  const suspenseFootstep = suspensePlan.soundCueSheet.find(cue => cue.cue === "single distant footstep");
  assert.equal(suspenseFootstep.startSeconds, 17);
  assert.equal(suspenseFootstep.endSeconds, 19);
  assert.equal(validateDirectedFilmScenePlan(suspensePlan).valid, true);
  const suspenseImagePrompt = buildFilmSceneImagePrompt({
    filmBrief: suspenseBrief,
    scene: suspensePlan.scenes[1],
    productionBible: suspensePlan.productionBible
  });
  assert.match(suspenseImagePrompt, /Mara/);
  assert.match(suspenseImagePrompt, /The handwriting/);
  assert.match(suspenseImagePrompt, /unfamiliar handwriting/);
  assert.match(suspenseImagePrompt, /Deep teal knit sweater/);
  assert.match(suspenseImagePrompt, /paper handling/);
  assert.match(suspenseImagePrompt, /brass door, warm wooden floorboards/);
  assert.match(suspenseImagePrompt, /dark red wax seal/);
  assert.match(suspenseImagePrompt, /identical to the previous shot/);

  const musicalBrief = "Create a joyful animated musical about a tiny robot learning to dance in a floating city.";
  const musicalCharacter = { id: "pip", name: "Pip", visualDescription: "A small brass-and-cobalt robot with round amber eyes and spring-like ankles.", wardrobe: "A bright orange scarf." };
  const musicalPlan = buildDirectedFilmScenePlan({
    prompt: musicalBrief,
    targetDuration: 45,
    characterBible: [musicalCharacter],
    scenePlan: [{ id: "music-01", title: "First rhythm", description: "Pip hears a street drummer and tries a new dance step.", durationSeconds: 15, action: "attempts a dance step", emotion: "curious delight", shotType: "medium", cameraMovement: "gentle tracking arc", cameraLens: "40mm", framing: "Pip and the drummer share the floating plaza foreground with the city beyond.", lighting: "Golden afternoon light reflected from the brass buildings.", characters: [{ ...musicalCharacter, action: "tries a new dance step", emotion: "curious delight", dialogue: "I think I can find the rhythm." }, { id: "street-drummer", name: "Street drummer", visualDescription: "An older street musician with silver locs, a mustard jacket and a hand-painted drum.", action: "plays a welcoming rhythm", emotion: "warm encouragement", dialogue: "Listen to the beat. Let it guide you." }] }, { id: "music-02", title: "The whole city dances", description: "Neighbours join Pip on the floating plaza.", durationSeconds: 30, action: "dances with the crowd", emotion: "joyful release", shotType: "wide", cameraMovement: "crane up and pull back", cameraLens: "24mm", framing: "Pip leads a growing circle of neighbours across the floating plaza.", lighting: "Vibrant sunset glow with warm city reflections.", characters: [{ ...musicalCharacter, action: "leads the crowd in a joyful dance", emotion: "joyful release" }] }]
  });
  const musicalImagePrompt = buildFilmSceneImagePrompt({ filmBrief: musicalBrief, scene: musicalPlan.scenes[0], productionBible: musicalPlan.productionBible });
  assert.equal(musicalPlan.dialogueCueSheet.length, 2);
  assert.equal(musicalPlan.dialogueCueSheet[0].startSeconds, musicalPlan.scenes[0].startSeconds);
  assert.ok(musicalPlan.dialogueCueSheet[1].startSeconds > musicalPlan.dialogueCueSheet[0].startSeconds, "dialogue turns in the same scene must not overlap by default");
  assert.match(musicalImagePrompt, /floating city/);
  assert.match(musicalImagePrompt, /Pip/);
  assert.match(musicalImagePrompt, /street drummer/);
  assert.doesNotMatch(musicalImagePrompt, /mysterious letters|apartment hallway|Mara/);
});

test("Film director preserves authored sound-effect offsets and durations across scenes", () => {
  const plan = buildDirectedFilmScenePlan({
    prompt: "A quiet mystery in an old station.",
    targetDuration: 18,
    scenePlan: [
      { id: "station-arrival", title: "Arrival", description: "A train leaves the platform.", durationSeconds: 10, soundCues: ["distant train rumble"] },
      { id: "station-latch", title: "The latch", description: "A metal latch clicks in the empty waiting room.", durationSeconds: 8, soundCues: [{ cue: "metal latch click", offsetSeconds: 4, durationSeconds: 1.5, priority: "foreground" }] }
    ]
  });
  const latch = plan.soundCueSheet.find(cue => cue.cue === "metal latch click");
  assert.equal(latch.startSeconds, 14);
  assert.equal(latch.endSeconds, 15.5);
  assert.equal(latch.priority, "foreground");
});

test("Film director schedules multiple character dialogue cues in natural speaking order", () => {
  const plan = buildDirectedFilmScenePlan({
    prompt: "A tense conversation in a quiet train station.",
    targetDuration: 24,
    characterBible: [
      { id: "aya", name: "Aya", visualDescription: "A woman in a rust coat." },
      { id: "noah", name: "Noah", visualDescription: "A man in a grey jacket." }
    ],
    scenePlan: [{
      id: "station-conversation",
      title: "Last train",
      description: "Aya and Noah speak before the last train arrives.",
      durationSeconds: 24,
      characters: [
        { id: "aya", name: "Aya", dialogue: "You said you would come back before the last train.", emotion: "hurt" },
        { id: "noah", name: "Noah", dialogue: "I tried, but I was afraid to tell you what happened.", emotion: "regret" }
      ]
    }]
  });
  assert.equal(plan.dialogueCueSheet.length, 2);
  assert.equal(plan.dialogueCueSheet[0].startSeconds, 0);
  assert.ok(plan.dialogueCueSheet[1].startSeconds > plan.dialogueCueSheet[0].startSeconds);
  assert.ok(plan.dialogueCueSheet.every(cue => cue.sceneId === "station-conversation"));
});

test("Animated Film timeline has a hard dependency on every scene Animation render", () => {
  const operations = normalizeStudioOperationDependencies([
    { studioId: "film", operation: "create_timeline", parameters: { prompt: "Create an animated short film about a fox." } },
    { studioId: "animation", operation: "create_animation", parameters: { sceneId: "fox-arrives" } },
    { studioId: "animation", operation: "create_animation", parameters: { sceneId: "fox-finds-home" } }
  ]);
  const film = operations.find(item => item.studioId === "film");
  assert.ok(film.dependsOn.includes("animation:create_animation"));
  const ordered = orderStudioOperations(operations);
  const filmIndex = ordered.findIndex(item => item.studioId === "film");
  assert.ok(ordered.slice(0, filmIndex).filter(item => item.studioId === "animation").length === 2);
  assert.throws(() => normalizeStudioOperationDependencies([
    { studioId: "film", operation: "create_timeline", parameters: { prompt: "Create an animated short film." } }
  ]), /no scene-specific Animation create_animation operations/);
  const ordinaryFilm = normalizeStudioOperationDependencies([
    { studioId: "film", operation: "create_timeline", parameters: { prompt: "Edit a live-action travel film." } }
  ])[0];
  assert.ok(!ordinaryFilm.dependsOn.includes("animation:create_animation"));
});

test("Animated Film plans require real scene-specific Animation video handoffs, not camera moves over stills", async () => {
  const engine = await read("../src/studios/StudioEngine.js");
  const animation = await read("../src/studios/AnimationProductionWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(engine, /ANIMATED FILM EXECUTION/);
  assert.match(engine, /camera movement over a still image is not a substitute for character animation/);
  assert.match(engine, /scene-specific Animation studio create_animation operation/);
  assert.match(engine, /Film create_timeline operation depend on every required Animation scene operation/);
  assert.match(engine, /requiresCharacterAnimation=true/);
  assert.match(engine, /MISSING CHARACTER REFERENCES/);
  assert.match(engine, /Characters Studio generate_character operation/);
  assert.match(engine, /Make the dependent Animation operation depend on characters:generate_character/);
  assert.match(engine, /dimension 3D when articulated character motion is required/);
  assert.match(animation, /p\.requiresCharacterAnimation===true/);
  assert.match(animation, /asset\.metadata\?\.qualityStatus==="verified"/);
  assert.match(animation, /asset\.metadata\?\.handoffReady===true/);
  assert.match(animation, /asset\.metadata\?\.imageDecoded===true/);
  assert.match(animation, /const requiresVerifiedIdentity=/);
  assert.match(animation, /if\(requiresVerifiedIdentity&&!matchedAsset\)/);
  assert.doesNotMatch(animation, /\|\|identityAssets\[0\]/);
  assert.match(workspace, /"createVisuals", "requiresCharacterAnimation", "visualSpec"/);
  assert.match(engine, /natural scene duration, visible action, stable character IDs, full character bible/);
  assert.match(animation, /p\.durationSeconds\|\|p\.duration/);
  assert.match(animation, /p\.characterBible/);
  assert.match(animation, /p\.action\|\|p\.characterAction\|\|p\.sceneAction/);
  assert.match(animation, /deliverableType:"rendered-"\+dimension\+"-animation-webm"/);
  assert.match(editor, /asset\.asset_type === "video"/);
  assert.match(editor, /const requiresCharacterAnimation = autoCommand\.requiresCharacterAnimation/);
  assert.match(editor, /sceneAssets = scenePlan\.scenes\.map/);
  assert.match(editor, /asset\.metadata\?\.sceneId/);
  assert.match(editor, /Still images and camera moves will not be passed off as completed character animation/);
  assert.match(animation, /sceneId:String\(execution\.plan\?\.operations/);
  assert.match(animation, /shotId:String\(execution\.plan\?\.operations/);
});

test("Long Film creation cannot silently fall back to a generic scene template", async () => {
  const engine = await read("../src/studios/StudioEngine.js");
  const director = await read("../src/studios/FilmSceneDirector.js");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(engine, /STORY-SPECIFIC SCENE PLAN/);
  assert.match(engine, /do not reuse a fixed five-beat sequence/);
  assert.match(editor, /requireStorySpecificPlan: requiresCharacterAnimation || \(autoCommand\.autoDirector === true && autoCommand\.createVisuals === true\)/);
  assert.match(director, /requireStorySpecificPlan === true && !supplied\.length/);
  assert.throws(() => buildDirectedFilmScenePlan({
    autoDirector: true,
    requireStorySpecificPlan: true,
    targetDuration: 60,
    prompt: "Create a 60-second original narrative film."
  }), /No generic template will be substituted/);
  assert.throws(() => buildDirectedFilmScenePlan({ requireStorySpecificPlan: true, targetDuration: 15, scenePlan: [{ title: "A scene", durationSeconds: 15 }], prompt: "Create a 15-second original short." }), /incomplete story-specific plan/, "an incomplete short-film plan must not receive generic shot defaults");
  assert.throws(() => buildDirectedFilmScenePlan({ requireStorySpecificPlan: true, targetDuration: 15, scenePlan: [{ title: "A scene", storyPurpose: "Introduce the hero", description: "A hero enters a quiet courtyard.", shotType: "wide", cameraMovement: "slow push-in", cameraLens: "35mm", framing: "Hero enters from frame left.", lighting: "soft morning side light", durationSeconds: 15, characters: [{ id: "hero", name: "Hero", action: "walks into the courtyard", emotion: "cautious curiosity" }] }], prompt: "Create a 15-second original short." }), /visual identity canon/, "cast members need actual identity details, not just names");
  const landscapeOnly = buildDirectedFilmScenePlan({ requireStorySpecificPlan: true, targetDuration: 10, scenePlan: [{ title: "An empty valley", storyPurpose: "Establish isolation", description: "A broad empty valley sits beneath gathering storm clouds.", shotType: "extreme wide", cameraMovement: "slow lateral pan", cameraLens: "24mm", framing: "The empty valley fills the frame with the horizon high.", lighting: "Heavy storm light with a thin break of sun.", durationSeconds: 10 }] });
  assert.equal(landscapeOnly.scenes[0].characters.length, 0, "a scene without a cast must stay empty rather than gaining a generic lead");
  assert.throws(() => buildDirectedFilmScenePlan({ requireStorySpecificPlan: true, targetDuration: 15, prompt: "Create a 15-second original short." }), /No generic template will be substituted/, "short original films also require their own story plan");
});

test("studio execution respects declared dependencies instead of only fixed studio order", () => {
  const operations = [
    { studioId: "film", operation: "create_timeline", dependsOn: ["music:create_beat", "voice"] },
    { studioId: "music", operation: "create_beat", dependsOn: [] },
    { studioId: "voice", operation: "generate_voice", dependsOn: ["books"] },
    { studioId: "books", operation: "write_chapter", dependsOn: [] }
  ];
  const ordered = orderStudioOperations(operations);
  const index = (studioId) => ordered.findIndex(item => item.studioId === studioId);
  assert.ok(index("books") < index("voice"));
  assert.ok(index("voice") < index("film"));
  assert.ok(index("music") < index("film"));
});

test("studio handoffs expose only saved assets owned by declared dependencies", () => {
  const operation = { studioId: "film", operation: "create_timeline", dependsOn: ["voice", "music:create_beat"] };
  const assets = [
    { id: "voice-1", studio_id: "voice", asset_type: "audio", metadata: { handoffReady: true, qualityStatus: "verified" } },
    { id: "music-1", studio_id: "music", asset_type: "audio", metadata: { handoffReady: true, qualityStatus: "verified" } },
    { id: "research-1", studio_id: "research", asset_type: "document" },
    { id: "film-1", studio_id: "film", asset_type: "video" }
  ];
  assert.deepEqual(
    selectStudioHandoffAssets(operation, assets).map(asset => asset.id),
    ["voice-1", "music-1"]
  );
  assert.deepEqual(selectStudioHandoffAssets({ studioId: "film" }, assets), []);
});

test("studio dependency cycles stop the queue rather than silently running out of order", () => {
  assert.throws(() => orderStudioOperations([
    { studioId: "voice", operation: "generate_voice", dependsOn: ["music"] },
    { studioId: "music", operation: "create_beat", dependsOn: ["voice"] }
  ]), /dependencies contain a cycle/);
});

test("missing audiobook narration is isolated as a failed stage instead of cancelling the entire queue", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /audiobooks: required saved Voice narration asset was unavailable/);
  assert.match(workspace, /Audiobook assembly was skipped because no saved Voice narration was available\. Independent studio stages will continue/);
  assert.match(workspace, /dispatchNextStudioOperation\(\);\s*return;/);
});

test("a failed pre-queue Character Studio render is recorded before dependent stages dispatch", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /failedOperations: characterJobResults\s*\.filter\(result => result\.characterCreated !== true\)/);
  assert.match(workspace, /for \(const result of characterJobResults\)/);
  assert.match(workspace, /ledgerOperations\[result\.operationIndex\]/);
  assert.match(workspace, /studioId: "characters"[\s\S]*?operation: "generate_character"/);
});

test("a failed studio blocks only its declared dependants while independent stages can proceed", async () => {
  const { getFailedStudioDependency } = await import("../src/studios/StudioExecutionPipeline.js");
  const failed = [{ studioId: "voice", operation: "generate_voice" }];
  assert.equal(getFailedStudioDependency({
    studioId: "audiobooks", operation: "assemble_audiobook", dependsOn: ["voice"]
  }, failed), "voice");
  assert.equal(getFailedStudioDependency({
    studioId: "marketing", operation: "create_campaign", dependsOn: ["research"]
  }, failed), null);
});

test("NYX CORE retries prose or studio-roster responses as executable work orders", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /WORK-ORDER RECOVERY — the previous response was a planning roster or prose/);
  assert.match(core, /parsed\.executionPlan\.operations\.length === 0/);
  assert.match(core, /recoveredOperations\.every\(operation =>/);
  assert.match(core, /orchestration\.selectedStudios\.includes\(operation\.studioId\)/);
  assert.match(core, /NYX structured work-order recovery failed/);
  assert.match(core, /productionStatus: "requires_service"/);
});

test("an empty planner response still routes explicit Film video creation to the real video generator", async () => {
  assert.equal(isExplicitFilmVideoCreationRequest("Create a 5-second video titled NYX test"), true);
  assert.equal(isExplicitFilmVideoCreationRequest("Why is video production failing?"), false);
  const operation = createFilmVideoGenerationFallbackOperation('Create a 60-second vertical 9:16 video titled “NYX — VIDEO TEST”');
  assert.equal(operation.studioId, "film");
  assert.equal(operation.operation, "generate_video");
  assert.equal(operation.parameters.requestedDurationSeconds, 60);
  assert.equal(operation.parameters.durationSeconds, 30);
  assert.equal(operation.parameters.aspectRatio, "9:16");
  assert.equal(createFilmVideoGenerationFallbackOperation(""), null);
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.ok(workspace.includes('const explicitlyRequestedVideo = !plannerNeedsClarification &&'));
  assert.ok(workspace.includes('if (!plannerNeedsClarification && explicitImageRequest && !hasCharacterImageOperation)'));
  assert.ok(workspace.includes("isExplicitFilmVideoCreationRequest(creatorMessage)"));
  assert.ok(workspace.includes("if (explicitlyRequestedVideo && !plannedOperations.some(operation =>"));
  assert.ok(workspace.includes('operation.operation === "generate_video"'));
  assert.ok(workspace.includes("const isVideoCreationRequest = explicitlyRequestedVideo"));
  assert.ok(workspace.includes('mode: "create", leadStudio: "film", operations: plannedOperations'));
  assert.ok(workspace.includes("const requestedDurationFromBrief = parseRequestedFilmDuration(creatorMessage)"));
  assert.ok(workspace.includes("requestedDurationFromBrief || output.targetDuration"));
  assert.ok(workspace.includes("plannedOperations = [...plannedOperations, fallbackOperation]"));
  assert.ok(workspace.includes('["create_timeline", "generate_video"].includes(operation.operation)'));
  assert.ok(workspace.includes("createFilmVideoGenerationFallbackOperation("));
  assert.ok(workspace.includes("originalFilmBrief || creatorMessage"));
  assert.ok(workspace.includes('leadStudio: "film"'));
  const generator = await read("../src/studios/FilmChatVideoGenerator.jsx");
  assert.match(generator, /setGeneratedPrompt\(scene\.prompt\)/);
  assert.match(generator, /onSaveVideo\(data\.asset \|\| null, duration, generatedPrompt \|\| prompt, \{/);
});

test("specialist production workspaces load on demand instead of inflating the initial studio bundle", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const lazyComponents = [
    "BookProductionWorkspace", "AudiobookProductionWorkspace", "BeatMakerWorkspace",
    "VoiceProductionWorkspace", "ResearchProductionWorkspace",
    "AudioProductionWorkspace", "AnimationProductionWorkspace", "MarketingProductionWorkspace",
    "ComedyProductionWorkspace", "FilmTimelineEditor"
  ];
  for (const component of lazyComponents) {
    assert.match(workspace, new RegExp("const " + component + " = (?:React\\.lazy\\(\\(\\) => import\\(|lazyWithDeploymentRefresh\\(\\(\\) => import\\()"));
  }
  assert.match(workspace, /<React\.Suspense fallback=\{<div className="nyx-workspace-loading"/);
  assert.match(workspace, /<FilmTimelineEditor[\s\S]*?autoCommand=\{filmEditCommand\}/);
});

test("Film Studio mounts footage retrieval and the conversational timeline editor", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /import VideoRetrievalEngine from "\.\/VideoRetrievalEngine"/);
  assert.match(workspace, /const FilmTimelineEditor = React\.lazy\(\(\) => import\("\.\/FilmTimelineEditor"\)\);/);
  assert.match(workspace, /className="nyx-film-production-workspace"/);
  assert.match(workspace, /Production workspace[\s\S]*Footage · storyboard · editing · sound · subtitles · export/);
  assert.ok(workspace.indexOf('className="nyx-film-production-workspace"') < workspace.indexOf('<section className="nyx-chat-scroll">'), "the optional production workspace must sit within the studio above the conversation, without replacing it");
  assert.match(workspace, /<VideoRetrievalEngine projectId=\{studioExecution\?\.projectId \|\| projectId\}/);
  assert.match(workspace, /<FilmTimelineEditor[\s\S]*?autoCommand=\{filmEditCommand\}/);
  assert.doesNotMatch(workspace, /<FilmTimelineEditor[\s\S]*?hidden\s+autoCommand=\{filmEditCommand\}/);
  assert.match(workspace, /onSaveExport=\{async file =>/);
});

test("footage retrieval resolves Internet Archive metadata and direct video files", async () => {
  const retrieval = await read("../src/studios/VideoRetrievalEngine.jsx");
  assert.match(retrieval, /https:\/\/archive\.org\/metadata\//);
  assert.match(retrieval, /function archiveVideoFile/);
  assert.match(retrieval, /function archiveLicense/);
  assert.match(retrieval, /https:\/\/archive\.org\/download\//);
  assert.match(retrieval, /if \(!item\.downloadUrl \|\| !VIDEO_EXT\.test\(item\.downloadUrl\)\)/);
  assert.ok(retrieval.includes("importResearchMedia("));
  assert.ok(retrieval.includes('reuseStatus: item.reuseStatus || "reference-only"'));
  const assets = await read("../src/studios/ProjectAssets.js");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.ok(assets.includes('action: "research_import_media"'));
  assert.ok(core.includes("async function handleResearchMediaImportRequest"));
  assert.ok(core.includes('draftUseOnly: reuseStatus !== "reuse-cleared"'));
  assert.ok(core.includes("50 * 1024 * 1024"));
  assert.ok(core.includes('.from("nyx-project-assets")'));
  assert.ok(core.includes("videoSignature"));
  assert.ok(core.includes("AbortSignal.timeout(45000)"));
  assert.ok(core.includes("publicationReuseStatus:"));
  assert.match(retrieval, /External preview only — source file unavailable/);
  assert.match(retrieval, /locationRequired = Boolean\(requestedPlace\)/);
  assert.match(retrieval, /location metadata is not required for this search/);
  assert.ok(core.includes("AbortSignal.timeout(45000)"));
});

test("Film timeline encodes verified MP4 with WebCodecs and saves project exports", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /typeof window\.VideoEncoder === "undefined"/);
  assert.match(editor, /const evenDimension = value => Math\.max\(2, Math\.round\(value \/ 2\) \* 2\)/);
  assert.match(editor, /findSupportedMp4ExportProfile\(/);
  assert.match(editor, /buildMp4ExportProfiles\(/);
  assert.match(editor, /for \(const codec of \["aac", "opus"\]\)/);
  assert.match(editor, /MP4-compatible video encoder \(H\.264, VP9 or VP8\)/);
  assert.match(editor, /cannot encode AAC or Opus audio for the MP4/);
  assert.match(editor, /import\("mediabunny"\)/);
  assert.match(editor, /new Output\(\{ format: new Mp4OutputFormat\(\), target: outputTarget \}\)/);
  assert.match(editor, /new CanvasSource\(canvas/);
  assert.match(editor, /new MediaStreamAudioTrackSource\(mixedAudioTrack/);
  assert.match(editor, /new StreamTarget\(writable/);
  assert.match(editor, /await output\.finalize\(\)/);
  assert.match(editor, /verifyRenderedVideoBlob\(blob, total\)/);
  assert.match(editor, /A timeline clip is missing from this project's media library/);
  assert.match(editor, /NYX cannot access/);
  assert.match(editor, /!\["image", "video"\]\.includes\(asset\.asset_type\)/);
  assert.match(editor, /await onSaveExport\(new File\(/);
  assert.match(editor, /saveEditableProject\(\)/);
  assert.match(editor, /onAutoResult\?\.\(\{ id: autoCommand\.id, success: true/);
});

test("project media imports enforce owner checks and the file-size ceiling", async () => {
  const assets = await read("../src/studios/ProjectAssets.js");
  assert.match(assets, /MAX_FILE_BYTES = 50 \* 1024 \* 1024/);
  assert.match(assets, /supabase\.auth\.getUser\(\)/);
  assert.match(assets, /assertProjectOwner\(projectId, user\.id\)/);
});

test("film continuity drafts are never labelled approved without creator approval", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const manager = await read("../src/studios/FilmContinuityManager.jsx");
  assert.match(workspace, /continuityPayload\.approvalState === "creator-approved"/);
  assert.match(workspace, /UNAPPROVED FILM CONTINUITY DRAFT/);
  assert.match(manager, /useState\("draft"\)/);
  assert.match(manager, /Approve as project canon/);
  assert.match(manager, /Editing any section revokes approval/);
});

test("Film Studio chat commands can split and reorder timeline clips", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(workspace, /"splitAtSeconds"/);
  assert.match(workspace, /"reorderClips"/);
  assert.match(core, /splitAtSeconds/);
  assert.match(editor, /Number\.isFinite\(autoCommand\.splitAtSeconds\)/);
  assert.match(editor, /autoCommand\.reorderClips === "reverse"/);
  assert.match(editor, /nyx-auto-split-/);
});

test("twelve-studio planning is semantic and optional handoffs are normalized without fabricated work orders", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const pipeline = await read("../src/studios/StudioExecutionPipeline.js");
  const start = core.indexOf("function completeExplicitAllStudioExecutionPlan");
  const end = core.indexOf("async function generateNYXStructuredResponse", start);
  assert.match(core, /function completeExplicitAllStudioExecutionPlan\(/);
  assert.match(core, /parsed = completeExplicitAllStudioExecutionPlan\(context, parsed\)/);
  assert.match(core.slice(start, end), /return parsed/);
  assert.doesNotMatch(core, /function buildDeterministicAllStudioFallback/);
  assert.match(pipeline, /optionalDependsOn/);
  assert.match(pipeline, /operation.studioId === "audio" && operation.operation === "mix_audio"/);
});

test("Research failures cannot block the validated operation plan, and generic text handoffs are not dispatched", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const planPosition = core.indexOf("const plannedExecution = planningResult.parsed.executionPlan;");
  const researchPosition = core.indexOf("research = await createResearchResult(true, context, client, false, true);");
  assert.ok(planPosition > 0 && researchPosition > planPosition, "validate the executable plan before optional research");
  assert.match(core, /NYX research failed; continuing studio execution/);
  assert.match(core, /Studio execution continued without external research/);
  assert.match(core, /const taskPlan: Array<\{ id: string; studioId: string; status: string; sequence: number \}> = \[\];/);
  assert.doesNotMatch(core, /const collaboration = await executeStudioCollaboration\(/);
  assert.match(core, /const generated = planningResult;/);
  assert.doesNotMatch(core, /(?<!const )generated = planningResult;/);
  assert.match(core, /status: generated\.parsed\.executionPlan\.operations\.length > 0\s*\? "execution_plan_ready"/);
});

test("Internet Archive event research defines its event scope locally", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const start = core.indexOf("async function searchInternetArchiveVideos");
  const end = core.indexOf("\nasync function ", start + 1);
  const archiveSearch = core.slice(start, end > start ? end : undefined);
  assert.match(archiveSearch, /const isKenyaEventRequest =/);
  assert.match(archiveSearch, /const eventTerms = isKenyaEventRequest/);
});

test("Kenya Finance Bill retrieval surfaces five event-matched playable publisher previews", async () => {
  const retrieval = await read("../src/studios/VideoRetrievalEngine.jsx");
  assert.equal((retrieval.match(/videoId:/g) || []).length, 5);
  assert.match(retrieval, /youtube-nocookie\.com\/embed\//);
  assert.match(retrieval, /function isKenyaProtestQuery/);
  assert.match(retrieval, /function isRelevantKenyaProtestRecord/);
  assert.match(retrieval, /const titleText = plain\(title\)\.toLowerCase\(\)/);
  assert.match(retrieval, /explicitEventDescription/);
  assert.match(retrieval, /join\(" OR "\)/);
  assert.match(retrieval, /reuseStatus: "reference-only"/);
  assert.match(retrieval, /private working draft/);
  assert.match(retrieval, /cannot place it on the editable timeline/);
});


test("Film Studio searches named song and cover sources through authenticated NYX CORE", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(workspace, /action: "film_music_search"/);
  assert.match(editor, /type: "named-song"/);
  assert.match(editor, /Coldplay The Scientist male vocal cover/);
  assert.match(editor, /musicResearchResults\.map/);
  assert.match(core, /handleFilmMusicSearchRequest/);
  assert.match(core, /api\.tavily\.com\/search/);
  assert.match(core, /listing or preview does not grant permission/);
});


test("Film chat commands control framing, transforms, and export rendering", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  for (const key of ["zoom", "panX", "panY", "rotation", "fitMode", "mirrorX", "mirrorY"]) assert.ok(workspace.includes('"'+key+'"'));
  assert.match(editor, /zoom: autoCommand\.autoReframe \? Math\.max/);
  assert.match(editor, /panX: autoCommand\.panX \|\| 0/);
  assert.ok(editor.includes("ctx.rotate(((Number(clip.rotation)"));
  assert.match(editor, /clip\.fitMode === "contain"/);
  assert.match(editor, /clip\.mirrorX \? -1 : 1/);
  assert.match(editor, /clip\.blur/);
});

test("Film chat applies clip filter presets and vignette during automatic export", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(workspace, /"clipEffect"/);
  assert.match(workspace, /"vignette"/);
  assert.match(editor, /effectFilters = \{ vintage:/);
  assert.match(editor, /clip\.clipEffect/);
  assert.match(editor, /if \(item\.clip\.vignette\)/);
});

test("Film chat follow-up style requests are routed back through the automatic editor", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /executionPlan\?\.mode === "edit"/);
  assert.match(workspace, /setFilmEditCommand\(\{/);
  assert.match(workspace, /filmOperations\.length > 0/);
  assert.match(workspace, /controllerAssignments:/);
});

test("Direct Film timeline edits use the shared NYX CORE controller before editor dispatch", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const coreCall = workspace.indexOf("const coreFilmResponse = await runStudioRequest(");
  const planRead = workspace.indexOf("let executionPlan = coreFilmResponse?.executionPlan", coreCall);
  const editorDispatch = workspace.indexOf("setFilmEditCommand(nextFilmEditCommand)", planRead);
  assert.ok(coreCall >= 0 && planRead > coreCall && editorDispatch > planRead);
  assert.match(workspace.slice(coreCall, planRead), /history: projectHistoryMessages/);
  assert.match(workspace.slice(coreCall, planRead), /projectId: projectForRequest \|\| null/);
  assert.match(workspace.slice(coreCall, planRead), /workspaceContext/);
  assert.match(workspace, /controllerAssignments:/);
});

test("Film timeline avoids the named-song temporal dead zone and keeps research results collapsed", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const namedSongDeclaration = editor.indexOf('const namedSongRequest =');
  const wantsMusicDeclaration = editor.indexOf('const wantsMusic =', namedSongDeclaration);
  assert.ok(namedSongDeclaration >= 0 && wantsMusicDeclaration > namedSongDeclaration, "namedSongRequest must be initialized before wantsMusic reads it");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /<details className="nyx-chat-sources"/);
  assert.doesNotMatch(workspace, /<details className="nyx-chat-sources" open=/);
});

test("Music-speed chat instruction routes to the existing audio track without research or timeline rebuild", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(workspace, /"musicPlaybackRate"/);
  assert.match(workspace, /preserveTimeline: executionPlan\?\.mode !== "create" && executionPlan\?\.preserveExistingAssets !== false/);
  assert.match(workspace, /executionPlan\?\.researchRequired/);
  assert.match(editor, /autoCommand\.preserveTimeline && !autoCommand\.autoDirector && Number\.isFinite\(autoCommand\.musicPlaybackRate\)/);
  assert.match(editor, /track\.type === "music"\s*\? \{ \.\.\.track, playbackRate: clamp\(autoCommand\.musicPlaybackRate/);
});

test("Film edit commands are routed separately from retrieval and research imports use the server downloader", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /executionPlan\?\.researchRequired && asksForRealMedia/);
  assert.match(workspace, /executionPlan\?\.mode === "edit" && !asksForRealMedia/);
  assert.match(workspace, /await importResearchMedia\(\{/);
  const researchImport = workspace.indexOf("await importResearchMedia({");
  const nextImport = workspace.indexOf("await importDirectVideoUrl({", researchImport);
  assert.ok(researchImport >= 0 && (nextImport < 0 || researchImport < nextImport));
  assert.match(workspace, /referenceLeads\.slice\(0, 3\)/);
});

test("Chat-directed Film edits preserve the existing timeline order and source ranges", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(workspace, /preserveTimeline:/);
  assert.match(editor, /const preservedTimelineClips = autoCommand\.preserveTimeline && clips\.length/);
  assert.match(editor, /const orderedVisualAssets = preservedTimelineClips\.length/);
  assert.match(editor, /const existingClip = preservedTimelineClips\.find/);
  assert.match(editor, /preservedEnd !== null/);
  assert.match(editor, /verifiedVideoDurations, clips, autoShotAnalysisCommandId, autoShotWindows, autoShotAnalysisError\]/);
});

test("Film transitions render each incoming clip with its own framing settings", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /drawClipImage = \(target, clip = item\.clip, alpha = 1, clipTime = elapsed\)/);
  assert.match(editor, /drawClipImage\(next, nextItem\.clip, fade, Math\.max/);
});

test("Film narration captions survive WAV timing decode issues and automatic scripts bypass chat completion", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /function readWavChunkDuration/);
  assert.match(editor, /chunkDuration = Math\.max\(1, wordCount \/ 2\.6\)/);
  assert.match(editor, /exactScript \? \{ script: narrationText \} : \{ prompt: narrationText \}/);
  assert.match(editor, /kenyaNarrationScript/);
  assert.match(editor, /In June 2024, a generation took to the streets/);
  assert.doesNotMatch(editor, /const kenyaNarrationScript = "Interviewer:/);
  assert.doesNotMatch(editor, /const kenyaNarrationScript = "[^"]*I’m sorry/);
  assert.match(editor, /createNarrationTrack\(suppliedScript \|\| String\(autoCommand\.prompt \|\| ""\), voice, direction, wantsDialogue, Boolean\(suppliedScript\), buildDirectedFilmScenePlan\(\{ \.\.\.autoCommand, requireStorySpecificPlan: requiresCharacterAnimation || \(autoCommand\.autoDirector === true && autoCommand\.createVisuals === true\), targetDuration: requestedDirectedRuntime \}\)\.dialogueCueSheet \|\| \[\]\)/);
});

test("Automatic Film polish removes duplicate text and corrects music-track classification", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /const seenText = new Set\(\)/);
  assert.match(editor, /piano\|soundscape\|soundtrack\|instrumental music\|cinematic score/);
  assert.match(editor, /correctedType === "music".*volume: Math\.min\(Number\(track\.volume \?\? 35\), 35\)/);
  assert.match(editor, /audioVolume: wantsNarration \? 38/);
  assert.match(editor, /asset\.metadata\?\.createdBy === "nyx-groq-narration"/);
  assert.match(editor, /const hasExistingMusic/);
  assert.match(editor, /const hasExistingSfxMatch/);
  assert.match(editor, /const selectedAudio = autoCommand\.autoDirector/);
});

test("Film export waits for slow media and decodes each clip before recording", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /timeoutMs = 25000/);
  assert.match(editor, /video\.preload = "metadata"/);
  assert.match(editor, /await waitForMediaLoad\(video, asset, 25000\)/);
  assert.match(editor, /element\.src = await getFreshRenderUrl\(asset\);\s*element\.load\(\);\s*await waitFor\(element, "loadedmetadata", timeoutMs\)/);
  assert.match(editor, /Preparing clip .* of .*:/);
  assert.match(editor, /await waitFor\(item\.element, "seeked", 90000\)/);
  assert.match(editor, /await waitFor\(item\.element, "canplay", 90000\)/);
  assert.match(editor, /after refreshing its file access/);
});

test("Film automatic audio mix deduplicates repeated files and classifies piano as music", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /const seenAudioFiles = new Set\(\)/);
  assert.match(editor, /piano\|soundscape\|soundtrack\|instrumental music\|cinematic score/);
  assert.match(editor, /nyx-generated-dialogue-and-narration/);
  assert.match(editor, /const key = name \+ "\|" \+ track\.type/);
  assert.match(editor, /dialogueCueRanges: voiceCaptions\.map/);
  assert.match(editor, /Array\.isArray\(track\.dialogueCueRanges\)/);
  assert.match(editor, /track\.dialogueCueRanges\.map\(range =>/);
  assert.match(editor, /const duckLevel = level \* 0\.32/);
});

test("Kenya Finance Bill export refuses to mislabel clips without matching source evidence", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /function hasVerifiedKenyaFinanceBillEvidence/);
  assert.match(editor, /identifiesFinanceBillProtests && identifies2024/);
  assert.match(editor, /Subject and event-date evidence matter; filming location is optional/);
  assert.match(editor, /requiresKenyaFinanceBillEvidence/);
  assert.match(editor, /NYX stopped the export to avoid misrepresenting footage/);
});

test("Film project opening automatically removes duplicate audio tracks after media loads", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /Clean an already-saved mix as soon as its project media is available/);
  assert.match(editor, /if \(!assetsReady \|\| !audioTracks\.length\) return/);
  assert.match(editor, /JSON\.stringify\(normalized\) !== JSON\.stringify\(audioTracks\)/);
});


test("Vague Film feedback returns through the shared chat controller", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /const isVagueFilmFeedback = executionPlan\?\.mode === "clarification"/);
  assert.match(workspace, /executionPlan\?\.mode === "clarification" \|\| isVagueFilmFeedback/);
  assert.match(workspace, /const coreFilmResponse = await runStudioRequest\(/);
  assert.match(workspace, /history: projectHistoryMessages/);
});

test("NYX CORE defaults to concise, execution-focused replies without tables", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /DEFAULT RESPONSE STYLE/);
  assert.match(core, /Do not use tables, long checklists, progress reports/);
  assert.match(core, /Ask one short, specific question only when a necessary creative decision cannot be inferred/);
  assert.match(core, /show the finished result/);
});


test("Film chat shows a concise actionable message for AI rate limits", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /const conciseError = \/429\|rate\.\?limit\|tokens per minute\|TPM\/i/);
  assert.match(workspace, /AI service hit a temporary usage limit/);
});


test("Film chat routes advanced editor commands and maps freeze, chroma key, reframe and grading", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  for (const key of ["freezeFrameAt", "chromaKeyColor", "autoReframe", "stabilize", "motionTrack", "backgroundRemoval", "opticalFlow", "brightness", "contrast", "saturation"]) assert.ok(workspace.includes('"'+key+'"'));
  assert.match(editor, /freezeFrameAt/);
  assert.match(editor, /if \(item\.clip\.freezeFrame\) item\.element\.pause\(\)/);
  assert.match(editor, /getChromaKeyCanvas\(keyedTarget, item\.keyCanvas/);
  assert.match(editor, /colourTemperature/);
  assert.match(editor, /autoReframe/);
  assert.match(editor, /estimateFrameTranslation/);
  assert.match(editor, /personSegmenter\.segmentForVideo/);
  assert.match(editor, /applyPersonMaskToImageData/);
  assert.match(editor, /interpolateMotionCompensatedFrames/);
  assert.match(editor, /createRifeInterpolator/);
  assert.match(editor, /rifeInterpolator\.interpolate/);
});

test("stabilization and person-mask helpers handle missing or bounded data safely", async () => {
  const effects = await read("../src/studios/FilmAdvancedEffects.js");
  assert.match(effects, /if \(!previous \|\| !current/);
  assert.match(effects, /if \(!mask \|\| !width \|\| !height\) return null/);
  assert.match(effects, /confidence - threshold/);
});


test("Film chat can create eased keyframe curves for clip transforms and colour", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const effects = await read("../src/studios/FilmAdvancedEffects.js");
  assert.match(workspace, /"motionKeyframes"/);
  assert.match(editor, /evaluateKeyframeCurves\(clip, clipTime\)/);
  assert.match(editor, /drawClipImage\(next, nextItem\.clip, fade, Math\.max/);
  assert.match(effects, /export function evaluateKeyframeCurves/);
});

test("Real-footage research requests run retrieval before the local timeline editor", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /operation\.operation === "search_videos"/);
  assert.match(workspace, /executionPlan\?\.researchRequired && asksForRealMedia/);
  assert.match(workspace, /executionPlan\?\.mode === "edit" && !asksForRealMedia/);
  assert.match(workspace, /await importResearchMedia\(\{/);
});

test("Film production coordinates research, characters, voice, music, audio and animation", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /supportingStudios: string\[\]/);
  assert.match(core, /only studios with concrete required work/);
  assert.match(core, /Create or retrieve only the characters required by the approved brief/);
  assert.match(core, /Prepare the requested dialogue, narration and speaker assignments/);
  assert.match(core, /Develop the soundtrack direction/);
  assert.match(core, /Design and assemble ambience, effects, dialogue cleanup/);
  assert.match(core, /Create titles, motion graphics, transitions and overlays/);
  assert.match(core, /write outputs and asset references back to the same project/i);
});

test("Film edge-function failures display the server's actual error body", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /async function getFilmFunctionError/);
  assert.match(workspace, /response\.clone\(\)\.text\(\)/);
  assert.match(workspace, /NYX visual scene-analysis request failed/);
});


test("Automatic Film assembly keeps full source files in Project Files until the director selects shots", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /Imported footage stays in Project Files until the Auto Director/);
  assert.doesNotMatch(editor, /pendingAutoAssetIdsRef|New uploads are added only after their real source duration is known/);
  assert.doesNotMatch(editor, /MIN_EXPORT_SECONDS|uniquePlayableVideoSeconds/);
  assert.doesNotMatch(editor, /requires at least 15 seconds of unique, playable video footage/);
  assert.match(editor, /wantsCaptions = .*kenya.*wantsNarration/s);
});


test("Visual scene analysis falls back to OpenRouter free vision when Groq is rate limited", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const handler = core.slice(core.indexOf("async function handleFilmShotAnalysisRequest"), core.indexOf("\nasync function ", core.indexOf("async function handleFilmShotAnalysisRequest") + 10));
  assert.match(handler, /response\.status === 429 && OPENROUTER_API_KEY/);
  assert.match(handler, /OPENROUTER_URL/);
  assert.ok(handler.includes('model: "openrouter/free"'));
  assert.ok(handler.includes('analysisModel = "openrouter/free"'));
});


test("explicit film runtimes parse hyphenated minutes and seconds", () => {
  assert.equal(inferTargetRuntime("Create and complete a 3-minute vertical cinematic film", 0), 180);
  assert.equal(inferTargetRuntime("Make a 60-second vertical film", 0), 60);
  assert.equal(inferTargetRuntime("Use 5 seconds per clip in this edit", 0), 60);
});

test("real-footage creation starts the local editor before project videos are imported", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(workspace, /executionPlan\?\.researchRequired && asksForRealMedia/);
  assert.match(workspace, /filmOperations\.length > 0/);
  assert.match(editor, /Do not consume a full-film command because footage has not arrived yet/);
});

test("fresh Auto Director edits remove stale overlays and captions and exclude previous NYX exports", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /isPreviousNYXExport/);
  assert.match(editor, /nyx-conversational-film-editor/);
  assert.match(editor, /autoCommand\.autoDirector && !autoCommand\.preserveTimeline/);
  assert.match(editor, /setOverlayLayers\(\[\]\)/);
  assert.match(editor, /setCaptions\(\[\]\)/);
  assert.match(editor, /allowDeterministicFallback/);
  assert.match(editor, /sourceVideosStillCheckingDuration/);
  assert.match(editor, /unreadableSourceVideos/);
  assert.match(editor, /requiresVerifiedKenyaFinanceBillEvidence/);
  assert.match(editor, /isUnverifiedKenyaFootage/);
  assert.match(editor, /Do not consume a full-film command because footage has not arrived yet/);
  assert.match(editor, /noRelevantScenes[\s\S]*onAutoResult\?\./);
  assert.match(editor, /Scene analysis stopped:[\s\S]*onAutoResult\?\./);
  const director = await read("../src/studios/FilmAutoDirector.js");
  assert.match(director, /\[0\.12, 0\.5, 0\.88\]/);
  assert.match(director, /options\.allowDeterministicFallback/);
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /i \+= 16\) batches\.push\(counties\.slice\(i, i \+ 16\)\)/);
  assert.match(core, /finance bill\|anti\.\?tax\|reject finance bill/);
});


test("Direct video files can enter private drafts without location or public reuse clearance", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /downloadUrl,\s*license/);
  assert.doesNotMatch(core, /!locationMatches/);
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.doesNotMatch(workspace, /source\.verified === true/);
  assert.match(workspace, /source\.downloadUrl/);
  assert.doesNotMatch(workspace, /source\.downloadUrl[\s\S]{0,250}CC0\|CC BY/);
  const assets = await read("../src/studios/ProjectAssets.js");
  assert.match(assets, /sourceTitle/);
  assert.match(assets, /draftUseOnly:/);
  assert.match(assets, /publicationReuseStatus:/);
  assert.match(assets, /privateDraftNotice:/);
  assert.match(assets, /isRecognisedVideo/);
  assert.match(assets, /playable video file/);
});


test("Film prompt headings become title cards and Kenya narration rises to controlled defiance", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /"title"/);
  assert.match(workspace, /"subtitle"/);
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /isKenyaFilm && \/sad\|sorrow\|grief\|emotional/);
});

test("NYX research searches general evidence alongside footage and preserves non-video sources", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /Research this subject broadly, not footage-only/);
  assert.match(core, /official government and parliamentary records/);
  assert.match(core, /human-rights reports, NGO publications, academic papers/);
  assert.match(core, /county-specific reporting and records across all 47 counties/);
  assert.match(core, /if \(\(publicVideoSearch \|\| soundVideoSearch \|\| videoOnlySearch\) && !directFile/);
  assert.match(core, /resourceType: ResearchSource\["resourceType"\]/);
  assert.match(core, /Resource type: \$\{source\.resourceType/);
});


test("NYX bounds heavy archive research so long film-production requests stay within Edge Function limits", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /const candidates = \[\.\.\.uniqueDocs\.values\(\)\]\.slice\(0, isKenyaWide \? 8 : 6\)/);
  assert.match(core, /AbortSignal\.timeout\(4500\)/);
  assert.match(core, /gsrlimit: "12"/);
  assert.match(core, /max_results: targetedMediaSearch \|\| forceAdvanced \? 12 : 8/);
  assert.match(core, /WORKER_RESOURCE_LIMIT/);
});


test("Film Studio isolates retrieval and editor render failures so chat and project work remain accessible", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /class FilmWorkspaceErrorBoundary extends React\.Component/);
  assert.match(workspace, /getDerivedStateFromError/);
  assert.match(workspace, /Your saved project files and timeline have not been cleared/);
  assert.match(workspace, /label="Footage retrieval"[\s\S]*?<VideoRetrievalEngine/);
  assert.match(workspace, /label="Timeline editor"[\s\S]*?<FilmTimelineEditor/);
  assert.match(workspace, /Try this section again/);
});


test("Film production keeps one command alive across independent audio and footage stages", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(editor, /autoTimelineResetRef/);
  assert.match(editor, /autoAudioCommandRef/);
  assert.match(editor, /Reset once per task/);
  assert.match(editor, /A later import updates assets and resumes this exact task/);
  assert.match(editor, /licensed audio track\(s\) saved to Project Files and added to the timeline/);
  assert.match(editor, /The film task remains open and will continue when matching footage arrives/);
  assert.match(workspace, /onImported=\{async \(\) => \{[\s\S]*?await handleStudioProjectAssetSaved\(importedAsset\)/);
    assert.match(workspace, /listProjectAssets\(\{ projectId: getExecutionProjectId\(\) \}\)/);
});

test("Film scene analysis does not consume an empty first attempt before footage arrives", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /if \(!analysableSourceVideos\.length\) \{[\s\S]*?setAutoShotAnalysisCommandId\(autoCommand\.id\);\s*return;/);
  assert.match(editor, /shotAnalysisStartedRef\.current = autoCommand\.id/);
  assert.match(editor, /shotAnalysisCompletedRef\.current = true/);
  assert.match(editor, /hasEligibleVideoForAnalysis && !shotAnalysisCompletedRef\.current/);
  assert.match(editor, /setAutoShotAnalysisCommandId\("+"\)/);
});

test("Film soundtrack search is not hidden behind the Kenya no-footage stop", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const noVisuals = editor.indexOf("const shouldCreateDirectedScenes = requiresCharacterAnimation || !visualAssets.length || needsDirectedSceneCoverage;");
  const audioSearch = editor.indexOf("const wantsAudio =", noVisuals);
  const waiting = editor.indexOf("Do not consume a full-film command", noVisuals);
  assert.ok(noVisuals >= 0 && audioSearch > noVisuals && waiting > audioSearch);
  const waitingEnd = editor.indexOf("    lastAutoCommandRef.current = autoCommand.id;\n    const fastPaced", waiting);
  assert.ok(waitingEnd > waiting);
  assert.doesNotMatch(editor.slice(waiting, waitingEnd), /lastAutoCommandRef\.current = autoCommand\.id/);
});


test("Film research is authorized by NYX CORE and shared with the active Film workspace", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(workspace, /const coreFilmResponse = await runStudioRequest\(/);
  assert.match(workspace, /executionPlan\?\.researchRequired && asksForRealMedia/);
  assert.doesNotMatch(workspace, /action: "film_research"|isFullFilmBrief|requiresRealFootage/);
  assert.match(core, /async function handleFilmResearchRequest/);
  assert.match(core, /createResearchResult\(true, context, client, true\)/);
  assert.match(core, /body\.action === "film_research"/);
});

test("direct publisher video imports use planner evidence and do not require filming-location metadata", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(workspace, /isDirectPublisherFile = source\.resourceType === "video" && Boolean\(source\.downloadUrl\) && !playerOnlySource/);
  assert.ok(workspace.includes("const playerOnlySource = /"));
  assert.match(workspace, /!playerOnlySource/);
  assert.doesNotMatch(workspace, /source\.verified === true|requiresKenyaLocationEvidence/);
  assert.match(workspace, /NYX CORE already evaluated subject and named-place relevance/);
  assert.match(core, /Search-result metadata suggests a Kenya protest\/public-unrest connection/);
  assert.match(core, /filmingLocationStatus: kenyaRequest \? \(publisherLocation \? "verified" : "unverified"\)/);
});


test("StudioWorkspace render failures are isolated above the workspace component", async () => {
  const app = await read("../src/App.jsx");
  assert.match(app, /class StudioWorkspaceErrorBoundary extends React\.Component/);
  assert.match(app, /This studio section could not render/);
  assert.match(app, /<StudioWorkspaceErrorBoundary onBack=/);
  assert.match(app, /<StudioWorkspace[\s\S]*?onResearch=\{\(\) => \{\}\}/);
});


test("pending Film production commands survive refreshes within their project", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /nyx-film-edit-command-v1:/);
  assert.match(workspace, /setFilmEditCommandStorageKey\(storageKey\)/);
  assert.match(workspace, /localStorage\.getItem\(storageKey\)/);
  assert.match(workspace, /localStorage\.setItem\(storageKey, JSON\.stringify\(filmEditCommand\)\)/);
  assert.match(workspace, /localStorage\.removeItem\(storageKey\)/);
  assert.match(workspace, /typeof saved\.prompt === "string"/);
  assert.match(workspace, /Number\.isFinite\(commandAge\)/);
  assert.match(workspace, /commandAge <= 3 \* 60 \* 1000/);
  assert.match(workspace, /createdAt: Date\.now\(\)/);
});


test("nationwide Kenya footage diversity is selected in NYX CORE, not the browser", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /const isKenyaWide =/);
  assert.match(core, /buildKenyaCountySearchBatches\(\)/);
  assert.match(core, /const seenLocations = new Set<string>\(\)/);
  assert.match(core, /selected\.length >= 5/);
  assert.doesNotMatch(workspace, /requestsNationwideCoverage|seenRecordingLocations/);
});


test("broad Kenya film research keeps publisher leads and prioritizes the actual event", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.ok(core.includes('return ["Kenya", "Finance Bill 2024", "Kenya protests 2024"'));
  assert.ok(core.includes('"Kenya Finance Bill 2024 protest footage video recordings across Kenya during 2024'));
  assert.ok(core.includes('tiktok|instagram|youtube|facebook|vimeo|pinterest|threads|x\\.com|twitter'));
  assert.ok(core.includes("Search-result metadata suggests a Kenya protest/public-unrest connection"));
  assert.ok(core.includes("Broad film research must retain broadcaster/news pages as reference leads"));
});

test("automatic soundtrack discovery uses structured creator intent and licensed sources before fallback", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /plannedAudioRequests/);
  assert.match(editor, /audioSearchBrief/);
  assert.match(editor, /license_type: "commercial,modification"/);
  assert.match(editor, /preserveExact/);
  assert.match(editor, /composeOriginalFallback/);
  assert.match(editor, /page_size: "20"/);
  assert.match(editor, /importOpenverseAudio\(candidate, task\.type, task\.startAt \|\| 0/);
  assert.match(editor, /outPoint: Number\(requestedDuration\) > 0/);
  assert.match(editor, /task\.durationSeconds\);/);
  assert.match(editor, /const dialogueDuration = voiceCaptions\.reduce/);
  assert.doesNotMatch(editor, /const moodTerms = \[/);
});


test("matching Kenya footage is not rejected or deleted because filming location is unknown", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.ok(core.includes("return /finance\\s*bill|anti.?finance|tax.?hike|tax.?bill|finance.?bill.?2024|proposed.?tax/i.test(searchable);"));
  assert.match(core, /verified: Boolean\(contentEvidence && kenyaRelevant && actionMatches\)/);
  assert.match(workspace, /NYX CORE already evaluated subject and named-place relevance/);
  const eligibilityStart = workspace.indexOf("const researchSources = allResearchSources.filter");
  const eligibilityEnd = workspace.indexOf("// Player-only previews remain reference leads", eligibilityStart);
  const eligibility = workspace.slice(eligibilityStart, eligibilityEnd);
  assert.ok(eligibilityStart >= 0 && eligibilityEnd > eligibilityStart);
  assert.doesNotMatch(eligibility, /locationEvidence/);
  assert.doesNotMatch(workspace, /invalidPreviouslyImported/);
  assert.match(workspace, /Filming location unverified/);
  assert.match(editor, /Subject and event-date evidence matter; filming location is optional/);
  assert.doesNotMatch(editor, /return identifiesKenya && identifiesFinanceBillProtests && identifies2024/);
});


test("NYX studio collaboration receives live research and project-library context", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /LIVE RESEARCH \(preserve source URLs and uncertainty\)/);
  assert.match(core, /PROJECT LIBRARY INVENTORY/);
  assert.match(core, /from\("nyx_project_assets"\)/);
  assert.match(core, /research\.sources\.slice\(0, 18\)/);
  assert.match(core, /The executionPlan is the authoritative machine-readable work order/);
  assert.match(core, /Each operation must be executable by its named studio/);
});

test("NYX collaboration status distinguishes persisted work from ephemeral execution", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /persisted: false/);
  assert.match(core, /"execution_plan_ready"/);
  assert.match(core, /No studio production work or media render is claimed/);
  assert.match(core, /orchestration\.executionStatus = completedTasks === taskPlan\.length/);
});

test("AI provider content accepts text-block arrays as well as plain strings", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /const rawContent = message\.content/);
  assert.match(core, /Array\.isArray\(rawContent\)/);
  assert.match(core, /typeof part\.text === "string"/);
});

test("NYX specialist handoffs avoid parallel provider bursts and reject unexecuted tool calls", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /for \(const task of supportingTasks\)/);
  assert.match(core, /maxInputChars: 3_200, maxTokens: 900/);
  assert.match(core, /tool_choice: "none"/);
  assert.match(core, /unexecuted tool call\(s\)/);
  assert.match(core, /finish reason:/);
});

test("Film auto-director creates narration and timed captions while waiting for source footage", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /Narration and its timed captions are useful standalone deliverables/);
  assert.match(editor, /if \(wantsNarration && onGenerateNarration && onSaveAudio && autoVoiceCommandRef\.current !== autoCommand\.id\)/);
  assert.match(editor, /createNarrationTrack\(suppliedScript \|\| String\(autoCommand\.prompt \|\| ""\), voice, direction, wantsDialogue, Boolean\(suppliedScript\)\)/);
  assert.match(editor, /autoVoiceCommandRef\.current !== autoCommand\.id/);
  assert.match(editor, /voices cannot be silenced/);
});


test("Voice narration segment budget supports the full 3,000-character script limit", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /script\.length > 3000/);
  assert.match(core, /splitNarrationText\(script, 150\)/);
  assert.match(core, /chunks\.length > 22/);
  assert.match(core, /speechUnits\.length > 30/);
  assert.match(core, /input\.length > 200/);
});

test("Film dialogue is generated from scene cues and audio/captions retain scene timecodes", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(core, /Array\.isArray\(body\.dialogueCues\)/);
  assert.match(core, /startSeconds: Math\.max\(0, Math\.min\(86400/);
  assert.match(core, /startSeconds: unit\.startSeconds/);
  assert.match(core, /dialogueVoiceByCharacter/);
  assert.match(core, /dialogueVoiceByCharacter\.set\(characterKey, explicit\)/);
  assert.match(core, /resolveDialogueVoice\(cue\)/);
  assert.match(core, /cue\.characterId \|\| cue\.characterName/);
  assert.doesNotMatch(core, /index % 2 === 0 \? "hannah" : "daniel"/);
  assert.match(core, /director-supplied character dialogue cues/);
  assert.doesNotMatch(core, /Why don't you support the existing government/);
  assert.match(editor, /dialogueCues = \[\]/);
  assert.match(editor, /dialogueCues \}\);/);
  assert.match(editor, /const requested = Number\(chunk\.startSeconds\)/);
  assert.match(editor, /start: cueStart/);
  assert.match(editor, /startAt: 0/);
});

test("Groq voice rate limits preserve the written script and completed speech segments", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.ok(core.includes("let speechWarning: string | null = null"));
  assert.ok(core.includes("Preserve completed speech"));
  assert.ok(core.includes("completedSegments: audioChunks.length, totalSegments: speechUnits.length"));
  assert.ok(editor.includes("if (result.chunks.length === 0)"));
  assert.match(editor, /timed script captions added; voice audio is still pending/);
  assert.match(editor, /Partial voice generation:/);
});


test("Film Video Retrieval uses authenticated live research and classifies stock-library video pages", async () => {
  const retrieval = await read("../src/studios/VideoRetrievalEngine.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(retrieval, /supabase\.functions\.invoke\("nyx-core"/);
  assert.match(retrieval, /action: "film_research"/);
  assert.match(retrieval, /source\?\.resourceType === "video"/);
  assert.match(retrieval, /Live research returned/);
  assert.match(core, /createResearchResult\(true, context, client, true\)/);
  assert.match(core, /mediaOnlySearch = false/);
  assert.ok(core.includes("mediaOnlySearch") && core.includes("downloadable stock video footage clips"));
  assert.match(core, /mediaDiscoverySearch && videoLibraryPage/);
  assert.match(retrieval, /downloadUrl: verifiedDirectFile \? file\.toString\(\) : ""/);
  assert.match(retrieval, /license: verifiedDirectFile \? \(source\.license/);
  assert.match(retrieval, /reuseStatus: "reference-only"/);
  assert.match(retrieval, /Live web search returned/);
  assert.doesNotMatch(retrieval, /setItems\(combinedLive\)/);
});


test("Account connection checks perform a real read-only Tavily search", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const handlerStart = core.indexOf("async function handleEngineStatusRequest");
  const handler = core.slice(handlerStart, handlerStart + 5000);
  assert.match(handler, /https:\/\/api\.tavily\.com\/search/);
  assert.match(handler, /max_results: 1/);
  assert.match(handler, /const response = await fetch\("https:\/\/api\.tavily\.com\/search"/);
  assert.match(handler, /status: "connected", httpStatus: response\.status/);
  assert.match(handler, /response\.status === 429 \? "rate_limited" : "provider_error"/);
  assert.match(handler, /Tavily read-only check timed out after 7 seconds/);
});


test("Film continuity bible tracks real cast consent and precise scene performance direction", async () => {
  const continuity = await read("../src/studios/FilmContinuityManager.jsx");
  const engine = await read("../src/studios/StudioEngine.js");
  assert.match(continuity, /castAndPerformance/);
  assert.match(continuity, /likeness\/voice-use consent/);
  assert.match(continuity, /stunt\/intimacy\/safety constraints/);
  assert.match(continuity, /completedSections}\/10 sections/);
  assert.match(engine, /PERFORMANCE DIRECTION/);
  assert.match(engine, /REAL-ACTOR PRODUCTION/);
  assert.match(engine, /CONSENT AND LIKENESS/);
});


test("Film real-footage research starts the staged editor even when no video file imports", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(workspace, /executionPlan\?\.researchRequired && asksForRealMedia/);
  assert.match(workspace, /const filmOperations =/);
  assert.match(workspace, /setFilmEditCommand\(\{/);
  assert.match(editor, /Do not consume a full-film command because footage has not arrived yet/);
  assert.match(editor, /licensed audio track\(s\) saved to Project Files and added to the timeline/);
  assert.match(editor, /The film task remains open and will continue when matching footage arrives/);
});

test("Film fallback retrieval does not require location metadata and can import inspected publisher direct files", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const fallbackStart = workspace.indexOf("const candidates = output.research.sources.filter");
  const fallbackEnd = workspace.indexOf("for (const source of candidates)", fallbackStart);
  const fallback = workspace.slice(fallbackStart, fallbackEnd);
  assert.ok(fallbackStart >= 0 && fallbackEnd > fallbackStart);
  assert.match(fallback, /isDirectPublisherFile = source\.resourceType === "video"/);
  assert.doesNotMatch(fallback, /source\.verified === true/);
  assert.match(fallback, /Boolean\(source\.contentEvidence\)/);
  assert.doesNotMatch(fallback, /source\.locationEvidence/);
  assert.match(fallback, /playerOnlySource/);
});


test("Wildlife retrieval keeps every named subject in subject-first searches", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const start = core.indexOf("const subjectGroups");
  const end = core.indexOf("// Preserve the existing focused Finance Bill retrieval behaviour", start);
  const searchGroups = core.slice(start, end);
  assert.match(searchGroups, /giraffe/);
  assert.match(searchGroups, /zebra/);
  assert.match(searchGroups, /flamingo/);
  assert.match(searchGroups, /matchedSubjectGroups\.map\(group => group\.terms\[0\]\)/);
});

test("Automatic edits recover from AI limits but exclude videos that fail playback analysis", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const director = await read("../src/studios/FilmAutoDirector.js");
  assert.match(editor, /allowDeterministicFallback: true/);
  assert.match(director, /options\.allowDeterministicFallback && sourceFramesReady/);
  assert.match(editor, /skippedSources\.length/);
  assert.match(editor, /verifiedVideoDurations\[asset\.id\]/);
  const assets = await read("../src/studios/ProjectAssets.js");
  assert.match(assets, /verifyPlayableVideoBlob/);
  assert.match(assets, /playbackVerification: "browser-decoded-and-seeked"/);
});

test("Film assistant knows the built-in editor, Openverse audio import and real-actor limits", async () => {
  const engine = await read("../src/studios/StudioEngine.js");
  assert.match(engine, /built-in browser editor/);
  assert.ok(engine.includes("Openverse audio search/import is connected"));
  assert.match(engine, /No connected service currently contacts, casts, books, schedules, films or pays real actors/);
});


test("Film can source soundtrack and natural ambience while footage is pending", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /const wantsNaturalSound =/);
  assert.match(editor, /plannedAudioRequests/);
  assert.match(editor, /importOpenverseAudio\(candidate, task\.type, task\.startAt \|\| 0/);
  assert.match(editor, /The film task remains open and will continue when matching footage arrives/);
});


test("Universal Film retrieval recognises riots, scenarios, attractions, hotels and scenic destinations", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const start = core.indexOf("const subjectGroups", core.indexOf("function buildBroadMediaSearchTerms"));
  const end = core.indexOf("// Preserve the existing focused Finance Bill retrieval behaviour", start);
  const categories = core.slice(start, end);
  for (const term of ["riots", "protests", "historical footage", "scenario reference video", "tourist attractions", "hotel and resort tours", "beautiful places", "architecture footage", "city and street scenes", "sports footage"]) {
    assert.ok(categories.includes(term), "Missing retrieval category: " + term);
  }
  assert.match(categories, /matchedSubjectGroups\.map\(group => group\.terms\[0\]\)/);
  assert.doesNotMatch(categories, /return \[.*African wildlife/);
});


test("Research discovery includes subject-focused memes, GIFs and playable media previews", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const research = await read("../src/studios/ResearchProductionWorkspace.jsx");
  assert.match(core, /const memeSearch =/);
  assert.match(core, /const imageOnlySearch =/);
  assert.match(core, /const commonsImageSources = mediaDiscoverySearch && !videoOnlySearch && \(!memeSearch \|\| mixedMediaRequest\)/);
  assert.match(core, /Find relevant actual photographs, images and visual references/);
  assert.match(core, /Find actual memes, reaction images and reaction GIFs/);
  assert.match(core, /isMeme: memeSearch/);
  assert.match(core, /memes: "Find actual memes/);
  assert.match(core, /all: "Research this subject across credible independent sources/);
  assert.match(core, /Compare independent sources, capture publication dates and authors/);
  assert.ok(research.includes("getNYXResearchAdapter(effectiveRequestingStudioId)"));
  assert.ok(research.includes("NYX Research Intelligence"));
  assert.ok(!research.includes("Research material"));
  assert.ok(research.includes("<MediaSourceCard source={source}"));
  assert.ok(research.includes("research.summary"));
});

test("Chat research source cards show discovered memes, images, audio and documents", async () => {
  const card = await read("../src/studios/MediaSourceCard.jsx");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const research = await read("../src/studios/ResearchProductionWorkspace.jsx");
  assert.ok(card.includes("source?.isMeme ? \"Meme / GIF\" : kind"));
  assert.ok(card.includes("<img src={preview || download || original}"));
  assert.ok(card.includes("<video controls playsInline"));
  assert.ok(card.includes("youtube-nocookie.com/embed"));
  assert.ok(card.includes("<audio controls"));
  assert.ok(card.includes("PDF preview"));
  assert.ok(card.includes("archive.org/embed/"));
  assert.ok(card.includes("giphy.com/embed/"));
  assert.ok(card.includes("tenor.com/embed/"));
  assert.ok(card.includes("importAllowed"));
  assert.ok(research.includes("function canImportResearchSource"));
  assert.ok(research.includes("<MediaSourceCard source={source}"));
  assert.ok(workspace.includes("MediaSourceCard"));
  assert.ok(research.includes("importResearchMedia"));
  assert.ok(research.includes("verifyResearchMediaPlayback"));
});

test("Universal studio research retrieves multimodal results and shares them with every studio", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const hub = await read("../src/ResearchHub.jsx");
  assert.match(core, /async function handleStudioResearchRequest/);
  assert.match(core, /body\.action === "studio_research"/);
  assert.match(core, /const mediaDiscoverySearch = mediaOnlySearch/);
  assert.match(core, /include_images: true/);
  assert.match(core, /const tavilyImages: ResearchSource\[\]/);
  assert.match(core, /searchCommonsVideos\(context\.message\)/);
  assert.match(core, /searchInternetArchiveVideos\(context\.message\)/);
  assert.match(hub, /action: "studio_research"/);
  assert.match(hub, /resourceType: source\.resourceType/);
  assert.match(hub, /source\.resourceType === "image"/);
  assert.match(hub, /reuseStatus: source\.reuseStatus/);
});


test("Research media can be imported into the selected shared project and made available to studio chat", async () => {
  const app = await read("../src/App.jsx");
  const hub = await read("../src/ResearchHub.jsx");
  assert.match(app, /import \{ saveProjectAsset, importDirectVideoUrl \}/);
  assert.match(app, /Video imported to Project Files/);
  assert.match(app, /Image imported to Project Files/);
  assert.match(app, /Research document imported to Project Files/);
  assert.match(app, /documentMimeTypes/);
  assert.match(app, /isResearchDocument/);
  assert.match(app, /nyx-universal-research/);
  assert.match(hub, /<MediaSourceCard source=\{source\}/);
  assert.match(hub, /downloadUrl: source\.downloadUrl/);
  assert.match(hub, /Object\.assign\(match, source/);
  assert.match(app, /NYX should use these source links and any imported Project Files/);
  assert.match(hub, /const result = await onAttach\(references\)/);
  assert.match(app, /<StudioWorkspace[\s\S]*?studioId=\{workspaceStudioId\}/);
  assert.match(hub, /projectId: projectId \|\| undefined/);
});


test("Universal research preserves direct downloads and has multimodal archive fallback", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const hub = await read("../src/ResearchHub.jsx");
  assert.match(core, /const directResearchFile =/);
  assert.match(core, /downloadUrl: directFile \? directDownloadUrl : directResearchFile/);
  assert.match(core, /async function searchCommonsImages/);
  assert.match(core, /async function searchInternetArchiveMedia\(message: string, mediaType: "texts" \| "audio"\)/);
  assert.match(core, /searchInternetArchiveMedia\(context\.message, "texts"\)/);
  assert.match(core, /searchInternetArchiveMedia\(context\.message, "audio"\)/);
  assert.match(core, /downloadUrl: imageUrl\.toString\(\)/);
  assert.match(hub, /Object\.assign\(match, source/);
});

test("Research Hub exposes Google-style result modes and requests advanced universal search", async () => {
  const hub = await read("../src/ResearchHub.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  for (const mode of ["All", "Images", "Videos", "Memes & GIFs", "News", "Documents", "Audio"]) assert.ok(hub.includes('label: "' + mode + '"'));
  assert.match(hub, /searchType: searchMode/);
  assert.match(hub, /filterResearchSources\(item\.sources, item\.searchType/);
  assert.ok(hub.includes("<MediaSourceCard source={source}"));
  assert.match(hub, /async function importResearchSource/);
  assert.match(hub, /verifyResearchMediaPlayback/);
  assert.match(core, /searchDirectives: Record<string, string>/);
  assert.match(core, /createResearchResult\(true, context, client, false, true\)/);
  assert.match(core, /forceAdvanced \? "advanced"/);
});


test("Film chat commands control soundtrack speed, camera reframing and meme overlays", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  for (const key of ["musicPlaybackRate", "autoReframe", "overlayRequested", "overlayText", "preserveTimeline"]) assert.ok(workspace.includes('"'+key+'"') || workspace.includes(key+':'));
  assert.match(editor, /playbackRate: type === "music" \? clamp\(autoCommand\.musicPlaybackRate \?\? 1, 0\.5, 4\) : 1/);
  assert.match(editor, /const nextAudioTracks = autoCommand\.preserveTimeline/);
  assert.match(editor, /\.\.\.audioTracks\.map\(track =>/);
  assert.match(editor, /track\.type === "music" && Number\.isFinite\(autoCommand\.musicPlaybackRate\)/);
  assert.match(editor, /const memeRequested =/);
  assert.match(editor, /nextClips\.length > 0/);
  assert.match(editor, /memeCard: true/);
  assert.match(editor, /quotedMeme/);
});

test("Edit-only commands never assemble unrelated project media when no timeline exists", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /const editOnlyWithoutTimeline = Boolean\(autoCommand\.preserveTimeline && !autoCommand\.autoDirector && !clips\.length\)/);
  assert.match(editor, /const musicTracks = audioTracks\.filter\(track => track\.type === "music"\)/);
  assert.match(editor, /There is no music track in the current project to change/);
  assert.match(editor, /Add a video or image to the timeline before applying this visual edit/);
  assert.match(editor, /const forceAudioOnly = editOnlyWithoutTimeline/);
  assert.match(editor, /const visualAssets = forceAudioOnly \? \[\] : mainVisualAssets\.length/);
  assert.doesNotMatch(editor, /studioShowcase === true \? \[\]/);
});

test("Research source metadata survives citation merging and supported documents can be imported", async () => {
  const hub = await read("../src/ResearchHub.jsx");
  const app = await read("../src/App.jsx");
  assert.match(hub, /Object\.assign\(match, source/);
  assert.match(hub, /downloadUrl: source\.downloadUrl/);
  assert.match(app, /const isResearchDocument = \["document", "dataset"\]/);
  assert.match(app, /documentMimeTypes/);
  assert.match(app, /assetType: isResearchDocument \? "document"/);
});

test("Named-place Film searches retain location evidence without making it an import gate", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /function extractRequestedRecordingPlace/);
  assert.match(core, /findRequestedPlaceRecordingLocationEvidence/);
  assert.doesNotMatch(core, /!locationMatches/);
  assert.match(core, /filmingLocationStatus: requestedPlace \|\| isKenyaRequest/);
  assert.match(core, /actionMatches/);
  const retrieval = await read("../src/studios/VideoRetrievalEngine.jsx");
  assert.match(retrieval, /through\|throughout/);
  assert.doesNotMatch(retrieval, /item\.filmingLocationStatus === "unverified"/);
  assert.doesNotMatch(retrieval, /item\.reuseStatus !== "reuse-cleared"/);
  assert.match(retrieval, /Import direct file to private Project Files/);
});

test("Video import verifies browser decoding while timeline duration uses metadata only", async () => {
  const assets = await read("../src/studios/ProjectAssets.js");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(assets, /verifyPlayableVideoBlob/);
  assert.match(assets, /playbackVerification: "browser-decoded-and-seeked"/);
  assert.ok(editor.includes("function readVideoDuration(url)"));
  assert.ok(editor.includes("function verifyRenderedVideoBlob(blob, expectedDuration)"));
  assert.ok(editor.includes("video.videoWidth > 0 && video.videoHeight > 0"));
  assert.ok(editor.includes("verifiedVideoDurations[asset.id] ?? asset.metadata"));
});

test("Auto Director matches requested subject and action while treating location as descriptive", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /function extractFilmRequestedPlace/);
  assert.match(editor, /function hasVerifiedRequestedPlaceEvidence/);
  assert.match(editor, /function hasRequestedSubjectEvidence/);
  assert.match(editor, /function hasRequestedActionEvidence/);
  assert.doesNotMatch(editor, /const isWrongRequestedPlace/);
  assert.match(editor, /subjectActionMatchedVideoCount/);
  const sourceVideos = editor.slice(editor.indexOf("const sourceVideos = assets.filter"), editor.indexOf("const sourceVideosStillCheckingDuration"));
  assert.doesNotMatch(sourceVideos, /hasVerifiedRequestedPlaceEvidence/);
});

test("Amboseli visual imports allow relevant direct images when location or reuse rights are unverified", async () => {
  const visual = await read("../src/studios/FilmVisualResearch.js");
  const card = await read("../src/studios/MediaSourceCard.jsx");
  assert.match(visual, /requestedPlaceFromMessage/);
  assert.match(visual, /locationMatches/);
  assert.match(visual, /requestedSubjectFromMessage/);
  assert.match(visual, /contentMatchStatus: actionMatches && subjectMatches/);
  assert.match(visual, /canImportFilmImageReference/);
  assert.doesNotMatch(visual, /source\?\.locationRequired && source\?\.filmingLocationStatus !== "verified"/);
  assert.doesNotMatch(card, /const locationAllowed/);
  assert.ok(card.includes("const contentAllowed = source?.contentMatchStatus !== false"));
  assert.ok(card.includes("importAllowed = contentAllowed"));
  assert.ok(card.includes("Direct file found"));
});

test("Wikimedia and Internet Archive video search match walking with real word boundaries", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.equal((core.match(/!\s*\/\\\\bwalk/g) || []).length, 0);
  assert.match(core, /actionMatches = !\/\\bwalk/);
  assert.match(core, /actionMatches = !\/\\bwalk/);
});

test("Film research rate limits do not cancel local editing commands", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /executionPlan\?\.mode === "edit" && !asksForRealMedia/);
  assert.match(workspace, /executionPlan\?\.researchRequired && asksForRealMedia/);
  assert.match(workspace, /const coreFilmResponse = await runStudioRequest\(/);
  assert.match(workspace, /filmOperations\.length > 0/);
});

test("Video retrieval does not import files whose descriptions omit the requested action", async () => {
  const retrieval = await read("../src/studios/VideoRetrievalEngine.jsx");
  assert.match(retrieval, /function requestedVideoActionMatches/);
  assert.match(retrieval, /function requestedVideoSubjectMatches/);
  assert.match(retrieval, /contentMatchStatus: requestedVideoActionMatches/);
  assert.match(retrieval, /item\.contentMatchStatus === false/);
  assert.match(retrieval, /Import disabled — requested subject\/action not established/);
});

test("Film audio imports preserve the requested recording and support slowed track playback", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /const slowedSound = task\.type === "sfx"/);
  assert.match(editor, /preserveExact/);
  assert.match(editor, /playbackRate: clamp\(playbackRate, 0\.5, 4\)/);
  assert.match(editor, /source\.playbackRate\.value = playbackRate/);
  assert.match(editor, /Speed<select value=\{track\.playbackRate \?\? 1\}/);
});


test("Film editor continues with chronological cuts when verified source video cannot be sampled for AI scene analysis", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /Visual scene analysis was unavailable\. NYX will use chronological cuts from the verified source footage instead/);
  assert.match(editor, /shotAnalysisCompletedRef\.current = true/);
  assert.match(editor, /setAutoShotWindows\(\{\}\)/);
  assert.match(editor, /Rendering still performs its own media decode checks/);
});


test("Original AI-video intent survives short follow-ups and explicit no-AI instructions win", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(workspace, /operation\.operation === "generate_video"/);
  assert.match(workspace, /executionPlan\?\.mode === "create"/);
  assert.match(core, /generate_video/);
  assert.match(workspace, /buildOriginalVideoPrompt\(projectHistoryMessages, creatorMessage\)/);
});

test("Original AI-video requests bypass external footage research and go straight to the credit estimate", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const generationBranch = workspace.indexOf("if (executionPlan?.mode === \"create\" && isVideoCreationRequest)");
  const researchBranch = workspace.indexOf("else if (executionPlan?.researchRequired && asksForRealMedia && !directMediaSearch)");
  assert.ok(generationBranch >= 0 && researchBranch > generationBranch);
  const generationCode = workspace.slice(generationBranch, workspace.indexOf("} else if (isRunwayConnectionQuestion)", generationBranch));
  assert.match(generationCode, /provider: "NYX Film Generator"/);
  assert.match(generationCode, /videoPrompt: videoPromptWithShotPlan/);
  assert.match(generationCode, /Review the generation estimate/);
  assert.match(workspace, /setFilmVideoRequest\([\s\S]*?mode: "ai-generation"/);
});

test("Original AI-video prompt preserves one substantive creator scene brief", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /export function buildOriginalVideoPrompt/);
  assert.match(workspace, /value.length >= 80/);
  assert.ok(workspace.includes("seen.has(key)"));
  assert.ok(workspace.includes("unique.at(-1)"));
  assert.ok(workspace.includes("latestBrief.slice(0, 1000)"));
  assert.ok(workspace.includes("videoPrompt: videoPromptWithShotPlan"));
});


test("Short follow-ups to an established AI-video brief do not need to repeat the word video", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(workspace, /operation\.operation === "generate_video"/);
  assert.match(workspace, /executionPlan\?\.mode === "create"/);
  assert.doesNotMatch(workspace, /isOriginalAIVideoRequest\(studioId, creatorMessage, previousMessages\)/);
  assert.match(core, /The executionPlan is the authoritative machine-readable work order/);
});

test("Original AI-video generation sends one deduplicated brief within Kling's 1,000-character limit", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const generator = await read("../src/studios/FilmChatVideoGenerator.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(workspace, /export function buildOriginalVideoPrompt/);
  assert.match(workspace, /buildOriginalVideoPrompt\(projectHistoryMessages, creatorMessage\)/);
  assert.match(workspace, /latestBrief\.slice\(0, 1000\)/);
  assert.doesNotMatch(workspace, /\.join\("\\n\\n"\)\.slice\(-16000\)/);
  assert.match(generator, /promptText: scene\.prompt/);
  assert.match(generator, /promptText: scene\.prompt/);
  assert.match(core, /Kling accepts up to 1,000/);
});

test("Every auto-directed film starts music and scene-audio discovery by default", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const generator = await read("../src/studios/FilmChatVideoGenerator.jsx");
  assert.match(editor, /wantsAutomaticSoundtrack = Boolean\(autoCommand\.autoDirector \|\| autoCommand\.autoAudioOnly \|\| autoCommand\.autoAudioWithEdit\)/);
  assert.match(editor, /audioSearchBrief/);
  assert.match(editor, /scene-matched sound effects and field recordings/);
  assert.match(editor, /composeOriginalFallback/);
  assert.match(generator, /onSaveVideo\(data\.asset \|\| null, duration, generatedPrompt \|\| prompt, \{/);
  assert.match(workspace, /autoAudioWithEdit: true/);
  assert.match(workspace, /Assemble the complete approved AI-generated moving-video shots/);
});

test("Saved AI video is scoped into its own edit while audio preparation continues into assembly", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const generator = await read("../src/studios/FilmChatVideoGenerator.jsx");
  assert.match(editor, /requestedSourceOrder = Array\.isArray\(autoCommand\.sourceAssetIds\)/);
  assert.match(editor, /if \(!autoCommand\.autoAudioWithEdit && !autoCommand\.autoDirector\) return/);
  assert.match(editor, /!autoCommand\.autoAudioWithEdit/);
  assert.match(workspace, /autoAudioWithEdit: true/);
  assert.match(workspace, /sourceAssetIds/);
  assert.match(generator, /onSaveVideo\(data\.asset \|\| null, duration, generatedPrompt \|\| prompt, \{/);
});

test("Film export refuses a silent or missing soundtrack when automatic sound design is required", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /soundtrackRequired = Boolean\(autoCommand\?\.autoDirector \|\| autoCommand\?\.autoAudioWithEdit \|\| autoCommand\?\.autoAudioOnly\)/);
  assert.match(editor, /if \(soundtrackRequired && \(!hasActiveSavedAudioTrack \|\| missingRequiredSoundDesignTypes\.length\)\)/);
  assert.match(editor, /NYX stopped export because this production requires usable soundtrack audio/);
  assert.match(editor, /selected audio track because its saved project file is missing or unavailable/);
});

test("AI-video follow-on sound design selects the exact saved source before archive relevance filters", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const sourceSelection = editor.indexOf("const requestedSourceOrder = Array.isArray(autoCommand.sourceAssetIds)");
  const visualSelection = editor.indexOf("const allVisualAssets = assets", sourceSelection);
  const laterScope = editor.indexOf("const scopedDurationReadyAssets", visualSelection);
  assert.ok(sourceSelection >= 0 && visualSelection > sourceSelection && laterScope > visualSelection);
  assert.match(editor.slice(visualSelection, laterScope), /requestedSourceAssetIds\.has\(asset\.id\)/);
  assert.match(editor, /wantsAutomaticSoundtrack = Boolean\(autoCommand\.autoDirector \|\| autoCommand\.autoAudioOnly \|\| autoCommand\.autoAudioWithEdit\)/);
});

test("Audio selection is driven by structured planner requests rather than hardcoded mood-word lists", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const planner = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(editor, /plannedAudioRequests/);
  assert.match(editor, /request\.query/);
  assert.match(planner, /audioRequests array in prepare_audio parameters/);
  assert.doesNotMatch(editor, /const moodTerms = \[/);
});

test("NYX provider call options enforce specialist token and input budgets", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /type NYXProviderCallOptions = \{/);
  assert.match(core, /options\.maxInputChars/);
  assert.match(core, /options\.maxTokens/);
  assert.match(core, /compactProviderMessages\(messages, options\.maxInputChars\)/);
  assert.match(core, /const systemIndex = messages\.findIndex\(message => message\.role === "system"\)/);
  assert.match(core, /const systemBudget = Math\.min\(2_500, Math\.max\(1_400, Math\.floor\(maxChars \* 0\.5\)\)\)/);
  assert.match(core, /callNYXProviderWithDiagnostics\("groq", messages, boundedOptions\)/);
  assert.match(core, /maxInputChars: options\.maxInputChars \?\? 7_000/);
  assert.match(core, /maxTokens: options\.maxTokens \?\? 500/);
  assert.match(core, /maxInputChars: 3_200, maxTokens: 900/);
  assert.match(core, /maxInputChars: 7_000, maxTokens: 500/);
  assert.ok(core.includes("{ maxInputChars: 14_000, maxTokens: 4_096, jsonMode: true }"));
  assert.match(core, /max_completion_tokens: Math\.max\(150, Math\.min\(4096,/);
  assert.match(core, /include_reasoning: false/);
  assert.match(core, /reasoning_effort: "low"/);
  assert.match(core, /provider === "groq"/);
  assert.match(core, /max_tokens: Math\.max\(150, Math\.min\(4096,/);
  assert.match(core, /response_format: \{ type: "json_object" \}/);
  assert.match(core, /const integrationUser = \[/);
  assert.match(core, /successfulContributions\.map\(item =>/);
  assert.match(core, /COMPLETED SPECIALIST CONTRIBUTIONS:/);
  assert.match(core, /Return a complete, useful studio artifact in no more than 700 tokens/);
});

test("Film visual analysis recovers JSON fences and marks missing sampled frames unassessed", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /function parseFilmSceneAnalysis\(raw: string, expectedFrames/);
  assert.match(core, /const extracted = extractJSONContent\(raw\)/);
  assert.match(core, /assessmentStatus: "unassessed"/);
  assert.match(core, /relevance: 0/);
  assert.match(core, /unassessedFrameIds/);
  assert.match(core, /No frame was approved/);
});

test("Film visual analysis retries incomplete model output through the free multimodal fallback", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /\(!analysis \|\| !analysis\.complete\).*OPENROUTER_API_KEY/);
  assert.match(core, /requestOpenRouterVision/);
  assert.match(core, /fallbackAnalysis\.unassessedFrameIds\.length < analysis\.unassessedFrameIds\.length/);
});

test("Film continuity and scene-shot managers are visible, saved to Project Files, and passed into production context", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /import FilmSceneShotManager from "\.\/FilmSceneShotManager"/);
  assert.match(workspace, /<FilmContinuityManager/);
  assert.match(workspace, /open=\{showFilmContinuity\}/);
  assert.match(workspace, /setShowFilmContinuity\(event\.currentTarget\.open\)/);
  assert.match(workspace, /<FilmSceneShotManager/);
  assert.match(workspace, /onSavePlan=\{async \(file, metadata\) =>/);
  assert.match(workspace, /nyx-film-scene-shot-plan\.json/);
  assert.match(workspace, /SAVED FILM SCENE AND SHOT PLAN/);
  assert.match(workspace, /sceneShotPlanContext/);
  assert.match(workspace, /sceneShotPlanPrompt/);
  assert.match(workspace, /\.filter\(shot => \["READY", "COMPLETED"\]\.includes/);
  assert.match(workspace, /Shot direction:/);
});

test("NYX marks stale text handoffs failed without expiring paid video-generation tasks", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /async function markStaleStudioContributions/);
  assert.match(core, /Date\.now\(\) - 30 \* 60 \* 1000/);
  assert.match(core, /\.in\("task_type", \["lead_studio_work", "studio_handoff"\]\)/);
  assert.match(core, /\.in\("status", \["planned", "queued", "running"\]\)/);
  assert.match(core, /if \(context\.projectId\) await markStaleStudioContributions\(client, context\)/);
  assert.doesNotMatch(core.slice(core.indexOf("async function markStaleStudioContributions"), core.indexOf("async function persistStudioTaskPlan")), /runway_video_generation/);
});

test("Multi-studio lead integration receives all completed contributions in its own bounded user prompt", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const lead = core.slice(core.indexOf("const integrationSystem ="), core.indexOf("const integratedOutput"));
  assert.match(lead, /const integrationUser = \[/);
  assert.match(lead, /COMPLETED SPECIALIST CONTRIBUTIONS:/);
  assert.match(lead, /successfulContributions\.map\(item =>/);
  assert.match(lead, /role: "user", content: integrationUser/);
  assert.doesNotMatch(lead, /baseMessages\[0\]\.content \+=/);
});

test("Automatic full-film export requires music and only requires separate sound effects when requested", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /requiredSoundDesignTypes = autoCommand\?\.autoDirector \|\| autoCommand\?\.autoAudioWithEdit/);
  assert.match(editor, /\? \["music", \.\.\.\(wantsSoundEffects \? \["sfx"\] : \[\]\)\]/);
  assert.match(editor, /missingRequiredSoundDesignTypes = requiredSoundDesignTypes\.filter/);
  assert.match(editor, /track\.type === type && track\.autoCommandId === autoCommand\?\.id && hasUsableAudioTrack\(track\)/);
  assert.match(editor, /Missing required track type\(s\):/);
});

test("Automatic sound tracks are tied to the current production command and import through NYX CORE", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /async function importOpenverseAudio\(item, requestedType = "music", startAt = 0, playbackRate = 1, autoCommandId = "", requestedDuration = null\)/);
  assert.match(editor, /onImportAudio\(item\)/);
  assert.match(editor, /autoCommandId: autoCommandId \|\| null/);
  assert.match(editor, /importOpenverseAudio\(candidate, task\.type, task\.startAt \|\| 0/);
  assert.match(editor, /track\.autoCommandId === autoCommand\?\.id/);
  assert.match(editor, /track\.type === type && track\.autoCommandId === autoCommand\?\.id/);
});

test("Film chat production can render original music and scene soundscapes into saved WAV project tracks", async () => {
  const composer = await read("../src/studios/FilmAudioComposer.js");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(composer, /export async function createFilmAudioFile/);
  assert.match(composer, /OfflineAudioContext/);
  assert.match(composer, /function writeWav/);
  assert.match(composer, /function composeMusic/);
  assert.match(composer, /function composeSoundscape/);
  assert.match(editor, /procedural-original-score/);
  assert.match(editor, /import \{ createFilmAudioFile \} from "\.\/FilmAudioComposer"/);
  assert.match(editor, /createdBy: "nyx-offline-film-audio-composer"/);
  assert.match(editor, /generatedLocally: true/);
  assert.match(editor, /autoCommandId: autoCommand\.id/);
  assert.match(editor, /original cue\(s\) were composed and rendered locally as WAV/);
});


test("Film export samples decoded video frames and blocks frozen footage when action is required", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const motion = await read("../src/studios/FilmMotionQuality.js");
  assert.match(editor, /import \{ analyzeMotionSequence \} from "\.\/FilmMotionQuality"/);
  assert.match(editor, /expectsSubjectMotion/);
  assert.match(editor, /video\.currentTime = sampleTime/);
  assert.match(editor, /Motion check failed/);
  assert.match(motion, /export function analyzeMotionSequence/);
  assert.match(motion, /const frozen = averageDifference <= freezeDifference && changedPixelRatio <= freezeChangedRatio/);
});


test("motion quality detector distinguishes frozen frames from visible movement", () => {
  const frozen = Array.from({ length: 5 }, () => new Uint8ClampedArray(96 * 54 * 4).fill(80));
  const moving = frozen.map((frame, frameIndex) => {
    const next = new Uint8ClampedArray(frame);
    for (let pixel = frameIndex * 1200; pixel < frameIndex * 1200 + 1200; pixel += 1) {
      const offset = pixel * 4;
      if (offset + 2 < next.length) { next[offset] = 240; next[offset + 1] = 30; next[offset + 2] = 30; }
    }
    return next;
  });
  assert.equal(analyzeMotionSequence(frozen).frozen, true);
  assert.equal(analyzeMotionSequence(moving).frozen, false);
  assert.equal(analyzeMotionSequence(moving).lowMotion, false);
});


test("Film export verifies the final decoded render and refuses a missing required audio stream", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /async function verifyRenderedVideoBlob/);
  assert.match(editor, /renderCheck\.playableFrame/);
  assert.match(editor, /rendered video is shorter than its timeline/i);
  assert.match(editor, /requiredAudioOutput && \(!stream\.getAudioTracks/);
  assert.match(editor, /stream\.getAudioTracks\(\)\.length === 0/);
});


test("Preserving existing clips routes a Film speed edit to the editor, not research", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(workspace, /executionPlan\?\.mode === "edit" && !asksForRealMedia/);
  assert.match(workspace, /executionPlan\?\.preserveExistingAssets !== false/);
  assert.match(workspace, /filmOperations\.length > 0/);
  assert.ok(workspace.indexOf("executionPlan?.mode === \"edit\" && !asksForRealMedia") < workspace.indexOf("executionPlan?.researchRequired && asksForRealMedia"));
  assert.match(workspace, /"musicPlaybackRate"/);
  assert.match(editor, /Number\.isFinite\(autoCommand\.musicPlaybackRate\)/);
  assert.match(editor, /track\.type === "music"/);
});

test("Direct Film timeline commands pass through the shared NYX CORE chat controller before editor execution", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const coreCall = workspace.indexOf("const coreFilmResponse = await runStudioRequest(");
  const planRead = workspace.indexOf("let executionPlan = coreFilmResponse?.executionPlan", coreCall);
  const command = workspace.indexOf("setFilmEditCommand(nextFilmEditCommand)", planRead);
  assert.ok(coreCall >= 0 && planRead > coreCall && command > planRead);
  assert.match(workspace.slice(coreCall, planRead), /history: projectHistoryMessages/);
  assert.match(workspace.slice(coreCall, planRead), /projectId: projectForRequest \|\| null/);
  assert.match(workspace, /controllerAssignments:/);
});

test("Character Creation and all registered studios share the same NYX CORE request service", async () => {
  const engine = await read("../src/studios/StudioEngine.js");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const registry = await read("../src/studios/StudioRegistry.js");
  assert.match(engine, /export async function runStudioRequest/);
  assert.match(engine, /studioContext: \[/);
  assert.match(engine, /conversationIntent && \["approve", "continue", "revise", "clarify", "cancel", "question", "new_request", "unclear"\]/);
  assert.match(workspace, /const coreFilmResponse = await runStudioRequest\(/);
  assert.match(registry, /id: "characters"/);
  assert.match(registry, /id: "research"/);
});

test("Film character creation generates and stores a reusable visual identity through Character Studio", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const characterEngine = await read("../src/studios/CharacterCreationEngine.js");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const planner = await read("../src/studios/StudioEngine.js");
  assert.match(workspace, /operation\?\.operation === "generate_character"/);
  assert.match(workspace, /generateCharacterReference\(/);
  assert.match(workspace, /identityReference/);
  assert.match(workspace, /const verifiedIdentity = imageMode !== "creative"/);
  assert.match(workspace, /generatedCharacter\.metadata\?\.qualityStatus === "verified"/);
  assert.match(workspace, /generatedCharacter\.metadata\?\.imageDecoded === true/);
  assert.match(workspace, /asset\.metadata\?\.imageDecoded === true/);
  assert.match(characterEngine, /action: "character_generate_image"/);
  assert.match(core, /async function handleCharacterImageGenerationRequest/);
  assert.match(core, /verifyProjectOwnership\(client, user\.id, projectId\)/);
  assert.match(core, /form\.append\("input_image_" \+ attachedReferences/);
  assert.match(core, /Use the attached approved character identity images as strict visual references/);
  assert.match(core, /form\.append\("prompt", finalPrompt\)/);
  assert.ok(core.indexOf("form.append(\"prompt\", finalPrompt)") > core.indexOf("attachedReferences++"));
  assert.match(core, /CLOUDFLARE_ACCOUNT_ID/);
  assert.match(core, /CLOUDFLARE_API_TOKEN/);
  assert.match(core, /flux-2-klein-4b/);
  assert.match(core, /storage\.from\("nyx-project-assets"\)\.upload\(storagePath, bytes/);
  assert.match(core, /createdBy: imageMode \? "nyx-film-scene-image-engine" : "nyx-character-generation-engine"/);
  assert.match(core, /qualityStatus: "needs_review",\s*handoffReady: false/);
  assert.match(core, /operation generate_character and parameters characterName, visualPrompt and characterBible/);
});

test("a direct caption edit changes only one overlay on the existing timeline", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const directEdit = editor.slice(
    editor.indexOf("// Direct edits to an existing timeline are applied in-place."),
    editor.indexOf("const editOnlyWithoutTimeline", editor.indexOf("// Direct edits to an existing timeline are applied in-place."))
  );
  assert.match(directEdit, /autoCommand\.preserveTimeline/);
  assert.match(directEdit, /autoCommand\.overlayRequested/);
  assert.match(directEdit, /setOverlayLayers\(current =>/);
  assert.match(directEdit, /fontWeight: "900"/);
  assert.match(directEdit, /lastAutoCommandRef\.current = autoCommand\.id/);
  assert.match(directEdit, /setAutoExportId\(autoCommand\.id\)/);
  assert.doesNotMatch(directEdit, /onAutoResult\?\.\(\{ id: autoCommand\.id, success: true/);
  assert.ok(editor.includes("setClips([])") && editor.includes("setAudioTracks([])"));
});

test("Film metadata duration does not depend on a seeked decoded frame, and quoted overlay text is executable", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const durationReader = editor.slice(editor.indexOf("function readVideoDuration(url)"), editor.indexOf("\n}", editor.indexOf("function readVideoDuration(url)")) + 2);
  assert.match(durationReader, /preload = "metadata"/);
  assert.match(durationReader, /onloadedmetadata/);
  assert.doesNotMatch(durationReader, /currentTime\s*=|onseeked|onloadeddata|frameReady/);
  assert.match(editor, /Boolean\(autoCommand\.overlayRequested\) && Boolean\(quotedMeme\)/);
  assert.ok(editor.includes('match(/["“]'), "quoted text is extracted independently of wording");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /result\.id !== filmEditCommand\.id/);
});

test("chat commands do not trigger unrequested research or unrelated studio fan-out", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const detection = core.slice(core.indexOf("function detectResearchRequest("), core.indexOf("/* -------------------------\n   2. RESEARCH REQUIREMENTS"));
  assert.match(detection, /explicitlyForbidsResearch/);
  assert.match(detection, /if \(explicitlyForbidsResearch\) return false/);
  assert.match(detection, /Research is opt-in/);
  assert.doesNotMatch(detection, /RESEARCH_KEYWORDS|explicitResearch|isExplicitMediaDiscovery/);
  assert.match(detection, /return false/);
  const orchestration = core.slice(core.indexOf("function detectSupportingStudios("), core.indexOf("/* -------------------------\n   11. BUILD ORCHESTRATION"));
  assert.doesNotMatch(orchestration, /return \["research", "characters", "voice", "music", "audio", "animation"\]/);
  assert.doesNotMatch(orchestration, /Every substantive studio request must have at least one specialist/);
  assert.match(orchestration, /Never invent a collaborator/);
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /executionPlan\?\.researchRequired && asksForRealMedia/);
  assert.doesNotMatch(workspace, /isFilmEditRequest|isDirectTimelineEdit|musicSpeedMatch|splitAtMatch/);
});

test("NYX CORE returns a validated execution plan bound to the selected studios", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const engine = await read("../src/studios/StudioEngine.js");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(core, /type NYXExecutionPlan =/);
  assert.match(core, /executionPlan: \{/);
  assert.match(core, /researchRequired: research\.requested/);
  assert.match(core, /orchestration\.selectedStudios\.includes\(operation\.studioId\)/);
  assert.match(engine, /executionPlan: result\.executionPlan/);
  assert.match(workspace, /let executionPlan = coreFilmResponse\?\.executionPlan/);
  assert.match(workspace, /executionPlan\?\.mode === "edit"/);
  assert.match(workspace, /executionPlan\?\.researchRequired && asksForRealMedia/);
});

test("Film production follows the shared planner and does not launch keyword-triggered duplicate research", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /const coreFilmResponse = await runStudioRequest\(/);
  assert.match(workspace, /executionPlan\?\.researchRequired && asksForRealMedia/);
  assert.doesNotMatch(workspace, /explicitFilmProductionRequest|requiresRealFootage|isFullFilmBrief|action: "film_research"/);
  assert.match(workspace, /await importResearchMedia\(/);
  assert.match(workspace, /await verifyResearchMediaPlayback\(/);
});


test("NYX interprets one authoritative execution plan before Research or studio handoffs", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const handler = core.slice(core.indexOf("async function handleNYXRequest("));
  const planning = handler.indexOf("const planningResult = await generateNYXStructuredResponse(");
  const research = handler.indexOf("research = await createResearchResult(true, context, client, false, true)");
  assert.ok(planning >= 0 && research > planning);
  assert.doesNotMatch(handler, /await persistStudioTaskPlan\(client, context, orchestration\)/);
  assert.doesNotMatch(handler, /await executeStudioCollaboration\(/);
  assert.match(handler.slice(planning, research), /plannedExecution\.operations\.some\(operation => operation\.studioId === "research"\)/);
  assert.match(core, /function buildOrchestrationFromExecutionPlan\(/);
  assert.match(core, /plan\.operations[\s\S]*\.map\(operation => operation\.studioId\)/);
  const initialRouting = core.slice(core.indexOf("function buildOrchestration("), core.indexOf("function buildOrchestrationFromExecutionPlan("));
  assert.match(initialRouting, /const recommendations: string\[\] = \[\]/);
  assert.doesNotMatch(initialRouting, /detectSupportingStudios\(/);
});

test("A supporting studio cannot be handed work without an executable operation in the approved plan", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const routing = core.slice(core.indexOf("function buildOrchestrationFromExecutionPlan("), core.indexOf("/* -------------------------\n   12. FORMAT SHARED PROJECT"));
  assert.match(routing, /operationStudioIds/);
  assert.match(routing, /plan\.supportingStudios/);
  assert.match(routing, /operationStudioIds\.has\(studioId\)/);
  assert.match(routing, /hasResearchOperation/);
  assert.match(routing, /plan\.researchRequired === true && hasResearchOperation/);
  const instructions = core.slice(core.indexOf("function buildStructuredOutputInstructions("), core.indexOf("/* -------------------------\\n   15. NORMALIZE DELIVERABLES"));
  assert.match(instructions, /Interpret the creator's intended action and outcome, not isolated words/);
  assert.match(instructions, /Treat prohibitions, exclusions, and preservation constraints as hard limits/);
});


test("A requested overlay defaults to the beginning and supports explicit timing without changing the existing timeline", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.ok(editor.includes("const requestedStart = Number.isFinite(autoCommand.overlayStartSeconds) ? autoCommand.overlayStartSeconds : 0"));
  assert.ok(editor.includes("const requestedDuration = Number.isFinite(autoCommand.overlayDurationSeconds) ? autoCommand.overlayDurationSeconds : 4"));
  assert.ok(workspace.includes('"overlayStartSeconds", "overlayDurationSeconds"'));
  assert.ok(core.includes("If the creator says beginning or start, set overlayStartSeconds to 0"));
});

test("Film chat does not start a second planner request while an edit is rendering and clears the pending command on completion", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.ok(workspace.includes("NYX is still rendering your current edit"));
  assert.ok(workspace.includes("setFilmEditCommand(current => current?.id === result.id ? null : current)"));
});

test("full Film production plans dispatch through Auto Director when script, storyboard or audio stages are present", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /"prepare_audio",[\s\S]*?"create_storyboard",[\s\S]*?"develop_script"/);
  assert.match(workspace, /const asksForLocalEdit = \(executionPlan\?\.mode === "create" && filmOperations\.length > 0\) \|\|/);
  assert.match(workspace, /autoDirector: executionPlan\?\.mode === "create"/);
  assert.match(workspace, /narrationScript/);
});

test("Film create plans always start Auto Director even if the model omits a redundant timeline verb", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /const asksForLocalEdit = \(executionPlan\?\.mode === "create" && filmOperations\.length > 0\) \|\|/);
});

test("end-to-end Film production planning requires executable Film operations instead of a studio roster", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /For an end-to-end Film & Video production request[\s\S]*?issue an executable Film lead operation/);
  assert.match(core, /Never answer an execution request with a JSON roster/);
});

test("full productions save script and storyboard deliverables even when footage research is also requested", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /studioId === "film" && !activeDocumentOperation && Array\.isArray\(output\.deliverables\)/);
  assert.match(workspace, /const shouldSaveStudioDocuments = Boolean\(projectForRequest\) && studioDocumentDeliverables\.length > 0/);
  assert.match(workspace, /ownershipPattern = \/storyboard\|shot/);
  assert.match(workspace, /plannedOperations\.length > 1\) return item\.studioId === "film" && filmOperationIds\.includes\(item\.operation\)/);
  assert.match(workspace, /createdBy: "nyx-studio-deliverable", studioId/);
});

test("Film export reports unsupported browser and empty-timeline failures to the chat controller", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.ok(editor.includes("if (autoCommand?.id) onAutoResult?.({ id: autoCommand.id, success: false, message }"));
  assert.ok(editor.includes("if (autoCommand?.id) onAutoResult?.({ id: autoCommand.id, success: false, message: failureMessage })"));
  assert.ok(editor.includes("if (autoCommand?.id) onAutoResult?.({ id: autoCommand.id, success: false, message });"));
});

test("Film export refreshes expiring private-storage URLs for every existing media track before rendering", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /createSignedUrl\(asset\.storage_path, 60 \* 10\)/);
  assert.match(editor, /const getFreshRenderUrl = async asset =>/);
  assert.match(editor, /img\.src = await getFreshRenderUrl\(asset\)/);
  assert.match(editor, /video\.src = await getFreshRenderUrl\(asset\)/);
  assert.match(editor, /image\.src = await getFreshRenderUrl\(asset\)/);
  assert.match(editor, /video\.src = await getFreshRenderUrl\(asset\); video\.load\(\)/);
  assert.match(editor, /const freshAudioUrl = await getFreshRenderUrl\(asset\)/);
  assert.match(editor, /\.from\(asset\.storage_bucket \|\| "nyx-project-assets"\)/);
  assert.match(editor, /saved storage path is missing/);
});


test("A full Film create builds a fresh timeline without deleting existing project media", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(workspace, /preserveTimeline: executionPlan\?\.mode !== "create" && executionPlan\?\.preserveExistingAssets !== false/);
  assert.match(workspace, /autoDirector: executionPlan\?\.mode === "create"/);
  assert.match(editor, /if \(!autoCommand\.preserveTimeline\) \{/);
  assert.ok(editor.includes("setClips([])") && editor.includes("setAudioTracks([])"));
  assert.match(workspace, /listProjectAssets\(\{ projectId: projectForRequest \}\)/);
});


test("Film production follows the shared planner without client-side keyword fallback", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const engine = await read("../src/studios/StudioEngine.js");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(workspace, /const coreFilmResponse = await runStudioRequest\(/);
  assert.match(workspace, /let executionPlan = coreFilmResponse\?\.executionPlan/);
  assert.doesNotMatch(workspace, /explicitFilmProductionRequest|previousFullFilmBrief|isProductionContinuation|filmProductionMessage|requiresRealFootage|hasMissingFilmOperation/);
  assert.match(engine, /FILM & VIDEO PRODUCTION DIRECTIVE/);
  assert.match(engine, /automatic, command-led filmmaker/);
  assert.match(core, /render_video/);
  assert.match(core, /create_storyboard/);
});test("Film create generates full-length original music and soundscape for long-form edits", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const composer = await read("../src/studios/FilmAudioComposer.js");
  assert.match(editor, /Math\.min\(300, Number\(autoCommand\.targetDuration/);
  assert.match(composer, /clamp\(durationSeconds, 0\.5, 300\)/);
});

test("Film follow-ups reuse conversation history and never launch a duplicate client research request", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(workspace, /history: projectHistoryMessages/);
  assert.match(workspace, /workspaceContext/);
  assert.doesNotMatch(workspace, /isProductionContinuation|action: "film_research"/);
  assert.match(core, /async function handleFilmResearchRequest/);
  assert.match(core, /body\.action === "film_research"/);
});test("Film research exposes verified Wikimedia and Internet Archive video files as downloadable media", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.ok(core.includes('platform: "Wikimedia Commons"') && core.includes('platform: "Internet Archive"'));
  assert.ok(core.includes('resourceType: "video"'));
  assert.ok(core.includes("fileSizeBytes: size"));
});

test("Film retrieval only imports inspected direct video files and preserves player-only pages as references", async () => {
  const retrieval = await read("../src/studios/VideoRetrievalEngine.jsx");
  assert.ok(retrieval.includes('source?.resourceType === "video"'));
  assert.ok(retrieval.includes("source.verified === true && supportedPage && supportedFile"));
  assert.ok(retrieval.includes('downloadUrl: verifiedDirectFile ? file.toString() : ""'));
  assert.ok(retrieval.includes("Open / download video file"));
});

test("Research video imports are browser-decoded and seek-verified before Film editor handoff", async () => {
  const assets = await read("../src/studios/ProjectAssets.js");
  const retrieval = await read("../src/studios/VideoRetrievalEngine.jsx");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.ok(assets.includes("export async function verifyResearchMediaPlayback"));
  assert.ok(assets.includes('playbackVerification: "stored-file-browser-decoded-and-seeked"'));
  assert.ok(assets.includes("durationSeconds"));
  assert.ok(retrieval.includes("await verifyResearchMediaPlayback(saved)"));
  assert.ok(workspace.includes("await verifyResearchMediaPlayback(savedAsset)"));
});

test("Film imports only planner-returned direct footage and verifies playback before editing", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(workspace, /executionPlan\?\.researchRequired && asksForRealMedia/);
  assert.match(workspace, /const researchSources = allResearchSources\.filter/);
  assert.match(workspace, /source\.contentEvidence/);
  assert.match(workspace, /researchSources\.slice\(0, 5\)/);
  assert.match(workspace, /await importResearchMedia\(/);
  assert.match(workspace, /await verifyResearchMediaPlayback\(savedAsset\)/);
  assert.match(core, /async function handleFilmResearchRequest/);
});test("Research import duplicate lookup tolerates repeated prior rows and exposes database errors", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /\.order\("created_at", \{ ascending: false \}\)/);
  assert.match(core, /\.limit\(100\)/);
  assert.match(core, /priorAssets \|\| \[\]/);
  assert.match(core, /could not check existing project files: " \+ safeString\(existingError\.message, 240\)/);
});

test("Nairobi and street-life relevance are handled by shared research, not client phrase filters", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.doesNotMatch(workspace, /asksForNairobi|asksForStreetLife|cityVerified|streetLifeVerified/);
  assert.match(core, /extractRequestedRecordingPlace/);
  assert.doesNotMatch(core, /requestedPlace && !locationEvidence/);
});

test("Film auto-director scene analysis is time-bounded and cannot hold production open indefinitely", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const analysis = editor.slice(
    editor.indexOf("const analysisSources = analysableSourceVideos.slice(0, 4)"),
    editor.indexOf("if (!entries.length)", editor.indexOf("const analysisSources = analysableSourceVideos.slice(0, 4)"))
  );
  assert.match(analysis, /Promise\.race\(/);
  assert.match(analysis, /setTimeout\([\s\S]*?8000/);
  assert.match(analysis, /clearTimeout\(analysisTimeout\)/);
  assert.match(analysis, /chronological cuts/);
  assert.match(analysis, /analysableSourceVideos\.slice\(0, 4\)/);
});

test("abandoned Film commands from an earlier page session cannot keep the chat locked", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /Browser-side rendering cannot continue after a page reload/);
  assert.match(workspace, /commandAge <= 3 \* 60 \* 1000/);
  assert.match(workspace, /if \(saved && !validCommand\)/);
  assert.match(workspace, /localStorage\.removeItem\(storageKey\)/);
});


test("Film Auto Director respects the creator's requested runtime", async () => {
  const director = await read("../src/studios/FilmAutoDirector.js");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(director, /const requestedDuration = Number\(options\.targetDuration\)/);
  assert.match(director, /inferTargetRuntime\(prompt, availableSeconds\)/);
  assert.match(editor, /Number\.isFinite\(Number\(directorPlan\.plannedSeconds\)\)/);
});test("Auto Director sanitises invalid durations and always reports a numeric planned duration", async () => {
  const director = await read("../src/studios/FilmAutoDirector.js");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(director, /Number\.isFinite\(rawDuration\)/);
  assert.match(director, /plannedSeconds: 0, complete: false/);
  assert.match(editor, /Number\.isFinite\(Number\(directorPlan\.plannedSeconds\)\)/);
});

test("research import exposes the actual Edge Function response body instead of hiding it behind a generic non-2xx error", async () => {
  const assets = await read("../src/studios/ProjectAssets.js");
  assert.match(assets, /response\.clone\(\)\.text\(\)/);
  assert.match(assets, /body\?\.error \|\| body\?\.message/);
});

test("Named-place footage relevance is checked by shared research, not a client city patch", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /extractRequestedRecordingPlace/);
  assert.doesNotMatch(core, /requestedPlace && !locationEvidence/);
  assert.doesNotMatch(workspace, /asksForNairobi|cityVerified|cityMatches/);
  assert.match(workspace, /source\.contentEvidence/);
});test("general Kenya city footage searches are not replaced by Kenya protest-event searches", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /const isKenyaEventRequest =/);
  assert.match(core, /const eventTerms = isKenyaEventRequest \? KENYA_EVENT_SEARCH_TERMS : topicTerms/);
  assert.match(core, /terms\.slice\(0, 8\)\.map\(term => term \+ " filetype:video"\)/);
  assert.match(core, /const isKenyaEventRequest =/);
  assert.match(core, /const eventTerms = isKenyaEventRequest \? KENYA_EVENT_SEARCH_TERMS : topicTerms/);
});

test("Film imports retry valid Internet Archive files through the item's verified storage mirrors", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /archive\.org\/metadata\//);
  assert.match(core, /fileNameFromUrl/);
  assert.match(core, /exactFile/);
  assert.match(core, /item\?\.d1, item\?\.d2/);
  assert.match(core, /downloadAttempts/);
  assert.match(core, /available source routes/);
});

test("Film render confirmations retain the original brief and requested runtime", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /const requestsFreshFilmTimeline = filmOperations\.some\(operation =>/);
  assert.match(workspace, /\["create_timeline", "render_video"\]\.includes\(operation\.operation\)/);
  assert.match(workspace, /buildOriginalVideoPrompt\(projectHistoryMessages, creatorMessage\)/);
  assert.match(workspace, /filmPlanParameters\.targetDuration \?\? filmPlanParameters\.durationSeconds/);
  assert.match(workspace, /targetDuration: Math\.min\(86400, Math\.max\(0\.25, requestedFilmDuration\)\)/);
  assert.match(workspace, /preserveTimeline: executionPlan\?\.mode !== "create" && executionPlan\?\.preserveExistingAssets !== false && !requestsFreshFilmTimeline/);
  assert.match(workspace, /autoDirector: executionPlan\?\.mode === "create" \|\| requestsFreshFilmTimeline/);
});

test("Film creation preserves requested runtime and rejects invalid source durations safely", async () => {
  const director = await read("../src/studios/FilmAutoDirector.js");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(director, /Number\.isFinite\(rawDuration\) && rawDuration > 0/);
  assert.match(director, /Number\.isFinite\(requestedDuration\) && requestedDuration > 0/);
  assert.match(editor, /Number\.isFinite\(Number\(directorPlan\.plannedSeconds\)\)/);
});test("Archive footage search honours a named city even when phrased as a subject", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /const knownPlaces = \[\.\.\.new Set\(/);
  assert.match(core, /const explicitPlace = knownPlaces\.find/);
  assert.match(core, /findRequestedPlaceRecordingLocationEvidence\(\[\.\.\.recordingLocationFields, title, description, subjects\]/);
  assert.doesNotMatch(core, /requestedPlace && !locationEvidence/);
});

test("Film audio discovery imports verified reusable audio through NYX CORE into Project Files", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const assets = await read("../src/studios/ProjectAssets.js");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(workspace, /onImportAudio=\{async item =>/);
  assert.match(workspace, /mediaType: "audio"/);
  assert.match(editor, /onImportAudio\(item\)/);
  assert.match(editor, /Secure audio import is not connected to NYX CORE/);
  assert.match(assets, /action: "research_import_media"/);
  assert.match(core, /!\["image", "video", "audio", "document"\]\.includes\(mediaType\)/);
  assert.match(core, /mediaType === "audio"/);
  assert.match(core, /audioSignature/);
  assert.match(core, /adaptation and commercial use/);
  assert.match(core, /freesound\.org/);
});

test("Film audio searches creator-directed requests before composing a local fallback", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const planner = await read("../supabase/functions/nyx-core/index.ts");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(planner, /audioRequests array in prepare_audio parameters/);
  assert.match(planner, /preserveExact true/);
  assert.match(workspace, /"audioRequests", "audioSearchBrief"/);
  assert.match(editor, /plannedAudioRequests/);
  assert.match(editor, /request\.query/);
  assert.match(editor, /task\.preserveExact/);
  assert.match(editor, /composeOriginalFallback/);
  assert.ok(editor.indexOf("const params = new URLSearchParams({ q: audioQuery") < editor.indexOf("await composeOriginalFallback(task)"), "search must run before a generated substitute");
  assert.match(editor, /no legally reusable downloadable recording was verified; no substitute was added/);
});

test("Film meme work orders reach the overlay layer without prompt keyword patches", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const planner = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(workspace, /"memeOverlayRequested", "memeSearchBrief"/);
  assert.match(planner, /memeOverlayRequested true/);
  assert.match(editor, /Boolean\(autoCommand\.memeOverlayRequested\)/);
  assert.match(editor, /autoCommand\.memeSearchBrief/);
});

test("Film footage relevance does not hardcode Nairobi or street-life phrase filters in the client", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.doesNotMatch(workspace, /asksForNairobi|asksForStreetLife|cityVerified|streetLifeVerified|requiresKenyaLocationEvidence/);
  assert.match(workspace, /Boolean\(source\.contentEvidence\)/);
  assert.match(workspace, /Boolean\(source\.downloadUrl\)/);
  assert.match(core, /extractRequestedRecordingPlace/);
});test("Film audio preparation does not stop the Auto Director before visual timeline assembly", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /if \(!autoCommand\.autoAudioWithEdit && !autoCommand\.autoDirector\) return/);
  assert.match(editor, /setAutoAudioPending\(true\)/);
  assert.match(editor, /if \(!autoExportId \|\| autoAudioPending/);
});

test("Film meme image research imports licensed assets and connects them to overlay layers", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const assets = await read("../src/studios/ProjectAssets.js");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(workspace, /searchFilmVisualReferences\(memeBrief\)/);
  assert.match(workspace, /canImportFilmImageReference\(source\) && source\.reuseStatus === "reuse-cleared"/);
  assert.match(workspace, /source: \{ \.\.\.source, memeOverlay: true \}/);
  assert.match(assets, /memeOverlay: source\.memeOverlay === true/);
  assert.match(core, /memeOverlay: body\.memeOverlay === true/);
  assert.match(editor, /asset\.metadata\?\.memeOverlay === true/);
});


test("Film editor shares source-video metadata reads across refreshed asset arrays", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /const videoDurationReadCache = new Map\(\)/);
  assert.match(editor, /function readVideoDurationOnce\(asset\)/);
  assert.match(editor, /videoDurationReadCache\.has\(key\)/);
  assert.match(editor, /videoDurationReadCache\.set\(key, pending\)/);
  assert.match(editor, /readVideoDurationOnce\(asset\)\.then\(duration =>/);
  assert.match(editor, /const known = Number\(asset\?\.metadata\?\.durationSeconds\)/);
});


test("Research playback verification uses bounded browser range reads, never full video blobs", async () => {
  const assets = await read("../src/studios/ProjectAssets.js");
  const verify = assets.slice(assets.indexOf("export async function verifyResearchMediaPlayback"), assets.indexOf("export async function deleteProjectAsset"));
  assert.match(verify, /verifyPlayableVideoUrl\(signed\.signedUrl\)/);
  assert.match(verify, /video\.preload = "metadata"/);
  assert.doesNotMatch(verify, /fetch\(signed\.signedUrl/);
  assert.doesNotMatch(verify, /response\.blob\(\)/);
  assert.doesNotMatch(verify, /verifyPlayableVideoBlob/);
});


test("all twelve studios use one shared planner and Character Studio executes its own image work order", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const registry = await read("../src/studios/StudioRegistry.js");
  assert.match(workspace, /const coreFilmResponse = await runStudioRequest\(\{/);
  assert.doesNotMatch(workspace, /studioId === "film" \? await runStudioRequest/);
  assert.match(workspace, /requestsCharacterRender/);
  assert.match(workspace, /for \(const \[operationIndex, characterJob\] of plannedOperations\.entries\(\)/);
  assert.match(workspace, /const characterPrompt = String\(parameters\.visualPrompt[\s\S]*?\|\| ""\)\.slice\(0, 6500\)/);
  assert.match(workspace, /characterJob\?\.operation !== "generate_character"/);
  assert.doesNotMatch(workspace, /if \(\["characters", "film"\]\.includes\(studioId\) && characterJob/);
  assert.match(workspace, /output = output \|\| coreFilmResponse/);
  assert.match(registry, /id: "characters"/);
  assert.match(registry, /id: "film"/);
});


test("Every studio saves structured written deliverables into its own Project Files", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const documentWorkspace = await read("../src/studios/StudioDocumentWorkspace.jsx");
  assert.match(workspace, /<StudioDocumentWorkspace/);
  assert.match(workspace, /studioId === "film" && !activeDocumentOperation/);
  assert.match(documentWorkspace, /saveProjectAsset/);
  assert.match(documentWorkspace, /studioId,/);
  assert.match(documentWorkspace, /deliverableType: "studio-document"/);
  assert.match(documentWorkspace, /studioExecutionId: execution\.id/);
  assert.match(documentWorkspace, /confirmStudioAssetHandoff\(onProjectSaved, asset, execution\.id\)/);
  assert.match(workspace, /handleStudioProjectAssetSaved\(asset, sourceExecutionId/);
});


test("All studios preserve requested genres and support mature themes with age and consent safeguards", async () => {
  const engine = await read("../src/studios/StudioEngine.js");
  assert.match(engine, /GENRE-AGNOSTIC CREATIVE SCOPE — ALL STUDIOS/);
  assert.match(engine, /adult romance and sexual themes/);
  assert.match(engine, /every depicted or described participant must be unambiguously an adult/);
  assert.match(engine, /non-consensual sexual imagery/);
  assert.match(engine, /Keep genre and rating metadata with each project and export/);
});


test("project continuity shares labelled context only inside the exact project and keeps chats separate", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const engine = await read("../src/studios/StudioEngine.js");
  const projectContext = await read("../src/studios/StudioProjectContext.js");
  assert.match(workspace, /const projectHistoryMessages = previousMessages/);
  assert.match(workspace, /listProjectConversations\(\{ projectId: projectForRequest \}\)/);
  assert.match(workspace, /selectProjectMemoryThreads\(projectThreads, projectForRequest, threadId, 8\)/);
  assert.match(workspace, /formatProjectMemoryThread\(item, await listStudioMessages\(item\.id\)\)/);
  assert.match(workspace, /SAME-PROJECT MEMORY/);
  assert.match(workspace, /history: projectHistoryMessages/);
  assert.match(engine, /\.eq\("project_id", projectId\)/);
  assert.match(projectContext, /item\.project_id === projectId/);
  assert.match(projectContext, /item\.id !== currentConversationId/);
});

test("Structured work orders nested in response text are recovered and missing written assets are repaired", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /function parseNestedResponsePayload/);
  assert.match(core, /const nestedHasWorkOrder/);
  assert.match(core, /nestedPayload\?\.deliverables/);
  assert.match(core, /PRODUCTION DELIVERABLE REPAIR/);
  assert.match(core, /repairedHasScript/);
  assert.match(core, /Studios will execute independently; only stages that truly require a missing handoff will be held/);
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /planning roster instead of an executable work order/);
  assert.doesNotMatch(workspace, /filmDocumentDeliverables/);
  assert.match(workspace, /plannedNarrationScript = isUsableNarrationScript\(suppliedFilmNarrationScript\)/);
  assert.match(workspace, /isUsableNarrationScript\(item\.content\)/);
});

test("Film render uses only this production's saved animation and exact specialist audio assets", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const animation = await read("../src/studios/AnimationProductionWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(workspace, /productionRunId: queue\.id/);
  assert.match(workspace, /sourceAssetIds: generatedVisualAssets\.map/);
  assert.match(workspace, /audioAssetIds/);
  assert.match(animation, /productionRunId:execution\.productionRunId/);
  assert.match(editor, /isCurrentProductionVisual/);
  assert.match(editor, /const requestedAudioIds = requestedStudioAudio\.length/);
  assert.match(editor, /autoCommandId: autoCommand\.id/);
  assert.match(editor, /const mimeType = "video\/mp4"/);
  assert.match(editor, /const fileExtension = "mp4"/);
  assert.match(editor, /This browser does not provide WebCodecs video encoding/);
  assert.match(editor, /const hasStudioMusic = requestedStudioAudio\.some/);
  assert.match(editor, /const hasStudioSfx = requestedStudioAudio\.some/);
  assert.match(editor, /requestsLibraryAudio = \(wantsSoundEffects && !hasStudioSfx\)/);
  const audiobook = await read("../src/studios/AudiobookProductionWorkspace.jsx");
  assert.match(workspace, /parameters\.chapterAudioAssetIds = voiceChapterIds/);
  assert.match(audiobook, /params\.chapterAudioAssetIds/);
});

test("Research completes its handoff with an honest saved report even when no sources match", async () => {
  const research = await read("../src/studios/ResearchProductionWorkspace.jsx");
  assert.match(research, /No matching sources were returned/);
  assert.match(research, /if\(handledReport\.current!==execution\.id\)/);
});

test("Studio deliverables are filtered by their responsible workspace", async () => {
  const books = await read("../src/studios/BookProductionWorkspace.jsx");
  const marketing = await read("../src/studios/MarketingProductionWorkspace.jsx");
  const comedy = await read("../src/studios/ComedyProductionWorkspace.jsx");
  const audiobook = await read("../src/studios/AudiobookProductionWorkspace.jsx");
  const game = await read("../src/studios/GameProductionWorkspace.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(books, /!\/audiobook\|outline\|cover\.\?brief\/i.test/);
  assert.match(books, /book\|chapter\|manuscript\|novel\|short\.\?story/i);
  assert.match(books, /String\(item\.content\)\.trim\(\)\.length > 0/);
  assert.match(books, /!\/screenplay\|film\.\?script\|voice\.\?over\|audiobook/i);
  assert.match(core, /const needsBook = operations\.some/);
  assert.match(core, /format_ebook/);
  assert.match(core, /repairedHasBook/);
  assert.match(core, /Do not impose an arbitrary word-count minimum/);
  assert.match(core, /Never use one studio's script as another studio's manuscript/);
  assert.match(marketing, /marketing\|ad\.\?copy\|campaign/i);
  assert.match(comedy, /comedy\|sketch\|stand\.\?up/i);
  assert.match(audiobook, /audiobookTextDeliverables/);
  assert.match(game, /"create_document","create_game"/);
  assert.match(game, /deliverableType:"game-concept"/);
});


test("Film delivery defaults to MP4 and only selects WebM when the creator explicitly asks for it", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.ok(workspace.includes(String.raw`explicitlyRequestsWebm = /\bwebm\b/i.test(creatorBrief)`));
  assert.match(workspace, /parameters\.outputFormat = explicitlyRequestsWebm \? "webm" : "mp4"/);
});


test("Film Studio creates reusable native visual assets and preserves exact short runtimes", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const sceneImages = await read("../src/studios/FilmSceneImageGenerator.js");
  const visuals = await read("../src/studios/FilmProceduralVisuals.js");
  const audio = await read("../src/studios/FilmAudioComposer.js");
  assert.match(editor, /generateFilmCharacterReference, generateFilmSceneImage/);
  assert.match(editor, /const usedCharacterIds = new Set\(scenePlan\.scenes\.flatMap/);
  assert.match(editor, /character\.identityReferenceId/);
  assert.match(editor, /canCreateNativeVisual = autoCommand\.studioShowcase !== true && !forceAudioOnly && !requiresRealFootage/);
  assert.match(editor, /requiresCharacterAnimation \|\| autoCommand\.autoDirector \|\| autoCommand\.createVisuals === true/);
  assert.match(editor, /onSaveVisual\(generatedScene\.file/);
  assert.match(editor, /setClips\(\[\.\.\.existingClips, \.\.\.directedClips\]\)/);
  assert.match(editor, /setAutoExportId\(autoCommand\.id\)/);
  assert.match(editor, /imageProvider: generatedScene\.provider/);
  assert.match(editor, /providerAssetId: generatedScene\.providerAssetId/);
  assert.match(editor, /directorMotion: \{/);
  assert.match(editor, /const motion = clip\.directorMotion/);
  assert.match(editor, /const motionProgress = clamp\(Number\(clipTime \|\| 0\) \/ motionDuration, 0, 1\)/);
  assert.match(editor, /cameraPanX = motion \? motionValue/);
  assert.match(editor, /cameraRotation = motion \? motionValue/);
  assert.match(workspace, /onSaveVisual=\{async \(file, metadata\) =>/);
  assert.match(workspace, /assetType: "image"/);
  assert.match(workspace, /if \(metadata\?\.providerAssetId\)/);
  assert.match(workspace, /providerAsset\.studio_id !== "film"/);
  assert.match(workspace, /will not create a duplicate/);
  assert.match(sceneImages, /buildFilmSceneImagePrompt/);
  assert.match(sceneImages, /imageMode: "character-reference"/);
  assert.match(sceneImages, /imageMode: "creative"/);
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /studio_id: imageMode \? "film" : "characters"/);
  assert.match(core, /ownerStudioId: imageMode \? "film" : "characters"/);
  assert.match(core, /sceneDirection: \{/);
  assert.match(core, /shotId: safeString\(sceneMetadata\.shotId, 80\)/);
  assert.match(core, /characterIds: sceneCharacterIds/);
  assert.match(sceneImages, /referenceAssetIds/);
  assert.match(sceneImages, /sceneMetadata: \{/);
  assert.match(sceneImages, /!data\?\.success \|\| !data\?\.saved/);
  assert.match(sceneImages, /if \(!response\.ok\)/);
  assert.match(sceneImages, /await decodedImage\.decode\(\)/);
  assert.match(sceneImages, /URL\.revokeObjectURL\(previewUrl\)/);
  assert.ok(sceneImages.includes("/^image\\/(png|jpeg|webp|gif)$/i"));
  assert.doesNotMatch(editor, /createProceduralFilmVisual/);
  assert.match(sceneImages, /productionBible/);
  assert.doesNotMatch(sceneImages, /A young woman discovers mysterious letters/);
  const characterRenderer = visuals.slice(visuals.indexOf("function drawDirectedCharacters"), visuals.indexOf("function drawProceduralScene"));
  assert.ok(characterRenderer.indexOf("const conflict =") < characterRenderer.indexOf("const raised ="), "character conflict state must be initialized before raised-arm direction reads it");
  assert.match(visuals, /sceneType: \/rooftop\|garden\|city skyline\|urban garden\|magical seed\|planting/);
  assert.match(visuals, /const matureTree = \/tree\|canopy\|leaves\|growth\|grown\|erupts\|towering/);
  assert.match(visuals, /const sprout = \/sprout\|shoot\|seed\|plant\|soil\|dig/);
  assert.equal(resolveFilmVisualDuration({ targetDuration: 5 }, 10), 5);
  assert.equal(resolveFilmVisualDuration({ targetDuration: 42 }, 10), 42);
  assert.equal(resolveFilmVisualDuration({}, 7), 7);
  assert.match(audio, /const duration = clamp\(durationSeconds, 0\.5, 300\)/);
  assert.match(editor, /natural sound|tone/);
  assert.match(audio, /addTone\(context, 110, 0, duration, 0\.012, "sine"\)/);
  assert.doesNotMatch(editor, /Math\.max\(15, Math\.min\(300, Number\(autoCommand\.targetDuration/);
});


test("Film director camera language drives visible movement in preview and final export", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.ok(editor.includes("const push = /push|dolly.?in|move.?in|creep.?in|approach/.test(camera)"));
  assert.ok(editor.includes("const pull = /pull|dolly.?out|move.?back|retreat/.test(camera)"));
  assert.ok(editor.includes("const panLeft = /pan.?left|track.?left|lateral.?left/.test(camera)"));
  assert.match(editor, /directorMotion: \{/);
  assert.match(editor, /zoomFrom: zoomFrom \/ zoomBase/);
  assert.match(editor, /panXFrom: panLeft \? 4/);
  assert.match(editor, /const motionProgress = clamp\(Number\(clipTime/);
  assert.match(editor, /const cameraPanX = motion \? motionValue/);
  assert.match(editor, /const shotProgress = clamp\(Math\.max\(0, playhead/);
  assert.match(editor, /ctx\.scale\(shotZoom, shotZoom\)/);
  assert.match(editor, /directorShot: \{ shotType: scene\.shotType, cameraMovement: scene\.cameraMovement/);
});

test("original Film video-generation operations stay on the real video provider and never downgrade to stills", () => {
  const operation = { studioId: "film", operation: "generate_video", parameters: { durationSeconds: 5, title: "NYX MP4 TEST" } };
  assert.equal(routeFilmVideoOperationToLocal(operation), operation);
  assert.equal(routeFilmVideoOperationToLocal({ studioId: "film", operation: "search_videos", parameters: {} }).operation, "search_videos");
  assert.equal(routeFilmVideoOperationToLocal({ studioId: "audio", operation: "generate_video", parameters: {} }).operation, "generate_video");
  const fallback = createFilmVideoGenerationFallbackOperation("Create a 60-second vertical video titled NYX test");
  assert.equal(fallback.operation, "generate_video");
  assert.equal(fallback.parameters.requestedDurationSeconds, 60);
  assert.equal(fallback.parameters.durationSeconds, 30);
  assert.equal(fallback.parameters.aspectRatio, "9:16");
  assert.equal(createFilmVideoGenerationFallbackOperation(""), null);
});


test("Multi-studio requests do not mark text-only handoff documents as completed production", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const handler = core.slice(core.indexOf("async function handleNYXRequest("));
  assert.match(core, /async function persistStudioContributionArtifact/);
  assert.doesNotMatch(handler, /await executeStudioCollaboration\(/);
  assert.doesNotMatch(handler, /await persistStudioTaskPlan\(client, context, orchestration\)/);
  assert.match(handler, /generated = planningResult;/);
  assert.match(core, /status: generated\.parsed\.executionPlan\.operations\.length > 0\s*\? "execution_plan_ready"/);
  assert.match(core, /Each workspace must execute its engine, save its real output and confirm completion/);
});


test("Studio dependencies receive saved upstream asset IDs and the lead records the complete handoff graph", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /const dependencyStudioIds = STUDIO_DEPENDENCIES\[studio\.id\] \?\? \[\]/);
  assert.match(core, /const upstreamContributions = specialistResults\.filter/);
  assert.match(core, /Saved Project File asset ID: /);
  assert.match(core, /UPSTREAM STUDIO HANDOFFS/);
  assert.match(core, /upstreamAssetIds: upstreamContributions\.map\(item => item\.assetId\)/);
  assert.match(core, /upstreamStudioIds: upstreamContributions\.map\(item => item\.studioId\)/);
  assert.match(core, /Saved asset ID: /);
  assert.match(core, /upstreamAssetIds: successfulContributions\.map\(item => item\.assetId\)/);
  assert.match(core, /upstreamStudioIds: successfulContributions\.map\(item => item\.studioId\)/);
});



test("studio handoffs run in production order and cannot complete without a saved project artifact", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /const STUDIO_EXECUTION_ORDER = \[/);
  assert.match(core, /"research", "characters", "books", "voice", "music", "audio"/);
  assert.match(core, /"animation", "comedy", "film", "games", "audiobooks", "marketing"/);
  assert.match(core, /\.sort\(\(a, b\) => \{/);
  assert.match(core, /if \(!context\.projectId\) throw new Error\("A saved NYX project is required/);
  assert.match(core, /Promise<PersistedStudioArtifact>/);
  assert.doesNotMatch(core, /Promise<PersistedStudioArtifact \| null>/);
});


test("all-studio Film requests use the semantic AI planner and never fabricate a Film work order", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const helper = await read("../supabase/functions/_shared/nyx-planner-provider-failover.js");
 const planner = core.slice(core.indexOf("async function generateNYXStructuredResponse"), core.indexOf("function buildNYXResponseData("));
 assert.match(core, /type AIProvider = "groq" \| "openrouter" \| "cloudflare" \| "local"/);
 assert.match(core, /CLOUDFLARE_AI_MODEL/);
 assert.match(core, /api\.cloudflare\.com\/client\/v4\/accounts/);
 assert.match(core, /runStructuredPlannerProviderFailover\(/);
 assert.match(helper, /callProvider\("cloudflare", recoveryOptions\)/);
 assert.match(helper, /callProvider\("openrouter", recoveryOptions\)/);
 assert.match(planner, /runNYXIntelligence\(/);
 assert.match(planner, /parseNYXOutput\(result\.content\)/);
 assert.match(helper, /No studio operations were started/);
 assert.doesNotMatch(planner, /buildDeterministicAllStudioFallback/);
 assert.doesNotMatch(core, /function buildDeterministicAllStudioFallback/);
});

test("Character Studio falls back to a saved local PNG when Cloudflare image authentication fails", async () => {
  const engine = await read("../src/studios/CharacterCreationEngine.js");
  assert.match(engine, /localCharacterReference/);
  assert.match(engine, /canvas\.toBlob/);
  assert.match(engine, /deliverableType: "character-reference-png"/);
  assert.match(engine, /identityReference: false/);
  assert.match(engine, /conceptReference: true/);
  assert.match(engine, /qualityStatus: "reference_only"/);
  assert.match(engine, /handoffReady: false/);
  assert.match(engine, /const isCharacterReference = imageMode !== "creative"/);
  assert.match(engine, /verifySavedImageAsset\(data\.asset, \{ requireIdentity: isCharacterReference \}\)/);
  assert.match(engine, /if \(isCharacterReference && \(/);
  assert.doesNotMatch(engine, /requireIdentity: !imageMode/);
  assert.match(engine, /renderer: "NYX Local Procedural Character Illustrator"/);
  assert.match(engine, /HTTP\\s\+401/);
});

test("fresh Film runs exclude stale project footage and size the animation handoff to the requested film runtime", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(workspace, /parameters\.durationSeconds = Math\.min\(86400, Math\.max\(0\.25, requestedDuration\)\)/);
  assert.match(workspace, /createVisuals: generatedVisualAssets\.length === 0/);
  assert.match(editor, /A fresh chat production may consume only assets created by that run/);
  assert.match(editor, /asset\.metadata\?\.productionRunId === autoCommand\.productionRunId/);
  assert.match(editor, /asset\.metadata\?\.handoffReady !== false/);
  assert.match(editor, /\["image", "video"\]\.includes\(asset\.asset_type\)/);
});


test("each fresh Film production gets an isolated saved timeline that stays active after command completion", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /nyx-film-active-run-v1-/);
  assert.match(editor, /nyx-film-timeline-v3-/);
  assert.match(editor, /requestedFreshRunId = autoCommand\?\.autoDirector && !autoCommand\?\.preserveTimeline/);
  assert.match(editor, /effectiveProductionRunId = requestedFreshRunId \|\| activeProductionRunId/);
  assert.match(editor, /setActiveProductionRunId\(requestedFreshRunId\)/);
  assert.match(editor, /nyx-film-timeline-v2-/);
});

test("fresh Film productions do not analyse unrelated videos from older project tests", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /!autoCommand\.productionRunId \|\| autoCommand\.preserveTimeline \|\|\s*asset\.metadata\?\.productionRunId === autoCommand\.productionRunId/);
  assert.match(editor, /A fresh chat production may consume only assets created by that run/);
  assert.match(editor, /asset\.metadata\?\.productionRunId === autoCommand\.productionRunId/);
});

test("fresh Film runs never restore legacy project-wide editor snapshots", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /effectiveProductionRunId \|\| loadedStorageKey/);
  assert.match(editor, /nyx-film-edit-project-" \+ effectiveProductionRunId/);
  assert.match(editor, /productionRunId: effectiveProductionRunId \|\| null/);
  assert.match(editor, /cloudRestoreStartedRef.current = false/);
  assert.match(editor, /historyRef.current = \[\]/);
});

test("Research passes inspected publisher text but never labels page inspection as factual verification", async () => {
  const research = await read("../src/studios/ResearchProductionWorkspace.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(research, /function inspectedPublisherSources/);
  assert.match(research, /source\?\.pageInspected===true/);
  assert.match(research, /pageText.length>=240/);
  assert.match(research, /verifiedSourceCount:0/);
  assert.match(research, /inspectedSourceCount:inspectedCount/);
  assert.match(research, /Facts and claims still require independent corroboration/);
  assert.match(research, /const mediaCandidates=operation\.parameters\?\.importMedia===true\?candidates\.filter\(source=>source\.downloadUrl&&source\.url&&mediaKind\(source\)\)/);
  assert.match(core, /publisherPageText: pageInspected \? pageText : undefined/);
});

test("Books outputs are matched to the active execution and fallback files stay review-only", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const books = await read("../src/studios/BookProductionWorkspace.jsx");
  assert.match(books, /studioExecutionId: execution.id/);
  assert.match(books, /studioOperation: operation.operation/);
  assert.match(workspace, /fallback_saved_after_operation_failure/);
  assert.match(workspace, /handoffReady: false/);
  assert.match(workspace, /asset.metadata\?\.studioExecutionId !== activeOperation.executionId/);
  assert.match(workspace, /executionId: active.executionId/);
});


test("studio operations are durably recorded with explicit dispatch, completion, failure and handoff states", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const migration = await read("../supabase/migrations/20261211163636_nyx_studio_execution_ledger.sql");
  assert.match(workspace, /persistStudioLedger/);
  assert.match(workspace, /status: "planned"/);
  assert.match(workspace, /status: "dispatched"/);
  assert.match(workspace, /status: "succeeded"/);
  assert.match(workspace, /status: "failed"/);
  assert.match(workspace, /status: "skipped"/);
  assert.match(workspace, /from\("nyx_studio_execution_ledger"\)/);
  assert.match(workspace, /no_verified_saved_artifact/);
  assert.match(workspace, /asset\.metadata\?\.artifactValidation\?\.valid !== false/);
  assert.match(workspace, /studioShowcaseScenePlan/);
  assert.match(workspace, /film_export_failed/);
  assert.match(workspace, /film_mp4_not_saved/);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /auth\.uid\(\)/);
  assert.match(migration, /unique \(project_id, execution_id\)/);
});

test("all-studio production intent is described to the semantic planner without inventing a default story", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const start = core.indexOf("function buildCompactStudioExecutorContract");
  const end = core.indexOf("function buildDeterministicAudioFallback", start);
  const contract = core.slice(start, end);
  assert.match(contract, /explicitly asks all 12 studios to collaborate/);
  assert.match(contract, /assign concrete work to all 12/);
  assert.match(contract, /otherwise choose only relevant studios/);
  assert.doesNotMatch(core, /NYX — Twelve Studios at Work/);
  assert.doesNotMatch(core, /function buildDeterministicAllStudioFallback/);
});

test("optional studio handoffs are awaited and shared with Film without blocking its render on failure", async () => {
  const pipeline = await read("../src/studios/StudioExecutionPipeline.js");
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(pipeline, /operation\?\.optionalDependsOn/);
  assert.match(pipeline, /optionalDependsOn/);
  assert.match(editor, /requestedSourceAssetIds\.has\(asset\.id\)/);
  assert.match(editor, /asset\.metadata\?\.handoffReady !== false/);
  assert.match(editor, /specialist studios did not provide a verified image or video output/);
  assert.doesNotMatch(editor, /studio-showcase-panel/);
  assert.doesNotMatch(editor, /setClips\(showcaseClips\)/);
});

test("Film showcase uses only real specialist handoffs and keeps incomplete outputs out of release", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.doesNotMatch(core, /function buildDeterministicAllStudioFallback/);
  assert.match(workspace, /studioShowcaseScenePlan/);
  assert.match(workspace, /queue\.failedOperations = \[\.\.\.\(queue\.failedOperations \|\| \[\]\), \{/);
  assert.match(workspace, /requireAllStudioOutputs/);
  assert.match(workspace, /failedSpecialistHandoffs/);
});

test("Film plan parameter validation preserves the showcase scene manifest from the approved work order", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /"studioShowcase", "studioShowcaseSegments"/);
  assert.match(workspace, /const specialistOutputAssets =/);
 assert.match(workspace, /asset\.studio_id === "animation" \|\| \(queue\.filmCommand\?\.sourceAssetIds \|\| \[\]\)\.includes\(asset\.id\)/);
 assert.match(workspace, /asset\.studio_id === "animation" \|\| \(queue\.filmCommand\?\.sourceAssetIds \|\| \[\]\)\.includes\(asset\.id\)/);
  assert.match(workspace, /characterAssetIds:/);
  assert.match(workspace, /productionRunId: existingMetadata\.productionRunId \|\| \(active \? queue\?\.id : null\)/);
});

test("plain-language all-studio requests are interpreted by the semantic planner, not keyword fallback", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /SEMANTIC UNDERSTANDING AND ROUTING PROTOCOL/);
  assert.match(core, /Do not use the presence or absence of particular words as a gate/);
  assert.match(core, /If the creator explicitly asks all 12 studios to collaborate/);
  assert.doesNotMatch(core, /function buildDeterministicAllStudioFallback/);
});

test("all-studio Film export requires all twelve real specialist contributions before release", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /requireAllStudioOutputs: new Set\(ledgerOperations\.map\(operation => operation\.studioId\)\)\.size === 12/);
  assert.match(workspace, /failedSpecialistHandoffs/);
  assert.match(workspace, /studioShowcaseScenePlan/);
  assert.match(workspace, /queue\.failedOperations = \[\.\.\.\(queue\.failedOperations \|\| \[\]\), \{/);
});

test("Animation keeps required character continuity while Research remains an optional handoff", async () => {
  const operations = normalizeStudioOperationDependencies([
    { studioId: "animation", operation: "create_animation", parameters: { useCharacterReference: true, referenceAssetIds: ["approved-character"] }, dependsOn: ["characters", "research"] }
  ]);
  assert.deepEqual(operations[0].dependsOn, ["characters"]);
  assert.deepEqual(operations[0].optionalDependsOn, ["research"]);
});

test("Film MP4 export verifies a later seeked frame and actual playback before success", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const verifier = editor.slice(editor.indexOf("async function verifyRenderedVideoBlob"), editor.indexOf("function readVideoDuration"));
  assert.match(verifier, /loadedmetadata/);
  assert.match(verifier, /seeked/);
  assert.match(verifier, /video\.play\(\)/);
  assert.match(verifier, /playbackAdvanced: true/);
  assert.match(verifier, /seekVerified: true/);
  assert.match(editor, /await output\.finalize\(\)/);
  assert.match(editor, /verifyRenderedVideoBlob\(blob, total\)/);
  assert.match(editor, /renderCheck\.playableFrame/);
});


test("audio mixing waits for same-run sound-effect generation even when the planner lists the mixer first", async () => {
  const operations = [
    { studioId: "audio", operation: "mix_audio", dependsOn: ["music", "voice", "audio"] },
    { studioId: "audio", operation: "create_sound_effect", dependsOn: [] },
    { studioId: "music", operation: "create_beat", dependsOn: [] },
    { studioId: "voice", operation: "generate_voice", dependsOn: [] }
  ];
  const normalized = operations.map(item => {
    if (item.studioId !== "audio" || item.operation !== "mix_audio") return item;
    const hasGeneratedEffects = operations.some(candidate =>
      candidate.studioId === "audio" && candidate.operation === "create_sound_effect"
    );
    if (!hasGeneratedEffects) return item;
    return {
      ...item,
      dependsOn: [...new Set([
        ...item.dependsOn.filter(dependency => dependency !== "audio"),
        "audio:create_sound_effect"
      ])]
    };
  });
  const ordered = orderStudioOperations(normalized);
  assert.ok(
    ordered.findIndex(item => item.operation === "create_sound_effect") <
    ordered.findIndex(item => item.operation === "mix_audio")
  );
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /audio:create_sound_effect/);
});


test("Film scene direction covers the requested runtime and assigns character actions", () => {
  const plan = buildDirectedFilmScenePlan({
    targetDuration: 60,
    prompt: "A historical drama",
    characterBible: [
      { id: "mara", name: "Mara", appearance: "dark cloak", wardrobeColor: "#334455" },
      { id: "messenger", name: "Messenger", appearance: "worn tunic", wardrobeColor: "#665544" }
    ]
  });
  const result = validateDirectedFilmScenePlan(plan);
  assert.equal(result.valid, true, result.errors.join("; "));
  assert.equal(result.durationSeconds, 60);
  assert.ok(plan.scenes.length >= 5);
  for (const scene of plan.scenes) {
    assert.ok(scene.shotType);
    assert.ok(scene.cameraMovement);
    assert.ok(scene.characters.length >= 2);
    assert.ok(scene.characters.every(character => character.name && character.action && character.emotion));
  }
  assert.equal(plan.scenes[0].characters[0].wardrobeColor, "#334455");
});

test("Film respects a supplied scene-by-scene character performance and camera plan", () => {
  const plan = buildDirectedFilmScenePlan({
    targetDuration: 20,
    characterBible: [{ id: "mara", name: "Mara", wardrobeColor: "#334455" }],
    scenePlan: [
      { id: "arrival", title: "Arrival", durationSeconds: 8, shotType: "wide", cameraMovement: "tracking", characters: [{ name: "Mara", action: "walk forward through the gate", emotion: "determined", blocking: "foreground left" }] },
      { id: "warning", title: "Warning", durationSeconds: 12, shotType: "medium close-up", cameraMovement: "slow push-in", characters: [{ name: "Mara", action: "raise a hand to warn the others", emotion: "urgent", blocking: "centre" }] }
    ]
  });
  const result = validateDirectedFilmScenePlan(plan);
  assert.equal(result.valid, true, result.errors.join("; "));
  assert.deepEqual(plan.scenes.map(scene => scene.durationSeconds), [8, 12]);
  assert.equal(plan.scenes[1].characters[0].action, "raise a hand to warn the others");
  assert.equal(plan.scenes[1].characters[0].wardrobeColor, "#334455");
});

test("Film editor renders separate directed scenes instead of holding one generated still for the whole runtime", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /buildDirectedFilmScenePlan\(\{ \.\.\.autoCommand, requireStorySpecificPlan: requiresCharacterAnimation || \(autoCommand\.autoDirector === true && autoCommand\.createVisuals === true\), targetDuration: remainingDuration/);
  assert.match(editor, /for \(const scene of scenePlan\.scenes\)/);
  assert.match(editor, /characterPerformances: scene\.characters/);
  assert.match(editor, /scene\.durationSeconds/);
  assert.match(editor, /nyx-directed-scene-/);
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /"scenePlan", "sceneDirections", "storyboard", "characterBible", "characters", "characterDirections", "shotList", "directorNotes"/);
});


test("Film generates a default directed lead even when no character bible is returned", () => {
  const plan = buildDirectedFilmScenePlan({ targetDuration: 30, prompt: "A short historical drama" });
  assert.equal(validateDirectedFilmScenePlan(plan).valid, true);
  assert.ok(plan.scenes.every(scene => scene.characters.length > 0));
  assert.ok(plan.scenes.some(scene => /walk|confront|raise|survey|stand/i.test(scene.characters[0].action)));
});

test("Film treats character identity references as canon rather than picture-track footage", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /asset\.metadata\?\.identityReference !== true/);
  assert.match(editor, /asset\.metadata\?\.deliverableType !== "character-reference-png"/);
  assert.match(editor, /needsDirectedSceneCoverage/);
  assert.match(editor, /remainingDuration/);
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /characterBibleHandoff/);
  assert.match(workspace, /referenceAssetId: asset\.id/);
});


test("Research, Books and Audiobook handoffs cannot block independent studios, while real import dependencies remain required", () => {
  const operations = normalizeStudioOperationDependencies([
    { studioId: "voice", operation: "generate_voice", dependsOn: ["books", "characters", "audiobooks"] },
    { studioId: "film", operation: "create_storyboard", dependsOn: ["books", "research"] },
    { studioId: "film", operation: "import_media", dependsOn: ["research"] },
    { studioId: "books", operation: "write_book", dependsOn: ["research"] },
    { studioId: "music", operation: "create_beat", dependsOn: ["research"] },
    { studioId: "audiobooks", operation: "create_document", dependsOn: ["books", "voice"] },
    { studioId: "marketing", operation: "create_campaign", dependsOn: ["develop_script", "books", "research"] }
  ]);
  const voice = operations.find(item => item.studioId === "voice");
  const film = operations.find(item => item.studioId === "film" && item.operation === "create_storyboard");
  const filmImport = operations.find(item => item.studioId === "film" && item.operation === "import_media");
  const books = operations.find(item => item.studioId === "books");
  const music = operations.find(item => item.studioId === "music");
  const audiobook = operations.find(item => item.studioId === "audiobooks");
  const marketing = operations.find(item => item.studioId === "marketing");
  assert.deepEqual(voice.dependsOn, ["characters"]);
  assert.deepEqual(voice.optionalDependsOn, ["books", "audiobooks"]);
  assert.deepEqual(film.dependsOn, []);
  assert.deepEqual(film.optionalDependsOn, ["books", "research"]);
  assert.deepEqual(filmImport.dependsOn, ["research"]);
  assert.deepEqual(books.dependsOn, []);
  assert.deepEqual(books.optionalDependsOn, ["research"]);
  assert.deepEqual(music.dependsOn, []);
  assert.deepEqual(music.optionalDependsOn, ["research"]);
  assert.ok(audiobook.dependsOn.includes("books"));
  assert.ok(marketing.optionalDependsOn.includes("books"));
  assert.ok(marketing.optionalDependsOn.includes("research"));
  assert.ok(!marketing.dependsOn.includes("develop_script"));
});

test("optional studio dependencies never delay independent execution order", () => {
  const operations = normalizeStudioOperationDependencies([
    { studioId: "books", operation: "write_book", dependsOn: ["research"] },
    { studioId: "research", operation: "research_web", dependsOn: [] },
    { studioId: "film", operation: "import_media", dependsOn: ["research"] }
  ]);
  const ordered = orderStudioOperations(operations, ["books", "research", "film"]);
  assert.deepEqual(ordered.map(item => item.studioId), ["books", "research", "film"]);
});

test("Books preflight requires the same minimum chapter length as the Books workspace", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.ok(core.includes("hasContentDeliverable(/book|chapter|manuscript|novel|short.?story/i, 1)"));
  assert.match(core, /maxTokens: 1_800/);
});


test("local Film fallback preserves an explicit minute-based runtime", () => {
  const operation = createLocalFilmVideoFallbackOperation("Create a 1-minute cinematic video", 30);
  assert.equal(operation.parameters.targetDuration, 60);
});


test("planner recovery never invents a story or Film scenes absent from the creator request", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("function completeExplicitAllStudioExecutionPlan");
 const end = core.indexOf("async function generateNYXStructuredResponse", start);
 const planner = core.slice(start, end);
 assert.match(planner, /return parsed/);
 assert.doesNotMatch(planner, /scenePlan|narrationScript|create_timeline|Lead Character/);
});

test("partial studio plans remain as planned until semantic repair supplies real work", async () => {
 const core = await read("../supabase/functions/nyx-core/index.ts");
 const start = core.indexOf("function completeExplicitAllStudioExecutionPlan");
 const end = core.indexOf("async function generateNYXStructuredResponse", start);
 const completion = core.slice(start, end);
 assert.match(completion, /return parsed/);
 assert.doesNotMatch(completion, /fallbackDeliverables|missingDeliverables|create_timeline/);
});

test("Film handoffs keep written studio documents out of the picture track", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const start = workspace.indexOf("const specialistOutputAssets =");
  const end = workspace.indexOf("const mixedAudioAsset =", start);
  const handoff = workspace.slice(start, end);
  assert.match(handoff, /\["image", "video"\]\.includes\(asset\.asset_type\)/);
  assert.match(workspace, /const allSpecialistAudioAssets =/);
  assert.doesNotMatch(handoff, /createSpecialistDocumentPreview/);
  assert.doesNotMatch(handoff, /asset_type === "document"/);
});


test("Natural-language video searches bypass the planner and return only matching video sources", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(workspace, /const directVideoSearch =/);
  assert.match(workspace, /const directMemeSearch =/);
  assert.match(workspace, /const directImageSearch =/);
  assert.match(workspace, /const directMediaSearch = directVideoSearch \|\| directMemeSearch \|\| directImageSearch/);
  const recoveryNotice = workspace.slice(
    workspace.indexOf("Saved production runs are never dispatched"),
    workspace.indexOf("Keep a pending production command across refreshes")
  );
  assert.doesNotMatch(recoveryNotice, /dispatchNextStudioOperation/);
  assert.match(workspace, /action: "studio_research".*searchType: directMediaSearchType/);
  assert.match(workspace, /source\?\.resourceType === "video"/);
  assert.match(workspace, /Found " \+ mediaSources\.length \+ " relevant " \+ mediaLabel/);
  assert.match(workspace, /executionPlan\?\.researchRequired && asksForRealMedia && !directMediaSearch/);
  assert.match(workspace, /studioExecutionQueueRef\.current && !activeStudioOperationRef\.current && !directMediaSearch/);
  assert.match(core, /const videoOnlySearch =/);
  assert.match(core, /targetedMediaSearch && !videoOnlySearch/);
  assert.match(core, /Exclude unrelated topics, articles, images, generic publisher pages and tutorials/);
  assert.match(core, /const targetedMediaSearch = soundVideoSearch \|\| publicVideoSearch \|\| mediaDiscoverySearch \|\| videoOnlySearch \|\| memeSearch/);
  assert.match(core, /filter\(source => !videoOnlySearch \|\| source\.resourceType === "video"\)/);
  assert.match(core, /videoOnlySearch \? requestedVideoCount : 40/);
});

test("Film production understands spoken and typed durations without requiring technical syntax", () => {
  assert.equal(parseRequestedFilmDuration("Make a suspenseful 60-second animated short film"), 60);
  assert.equal(parseRequestedFilmDuration("Create a 1 minute cinematic trailer"), 60);
  assert.equal(parseRequestedFilmDuration("Make a 2.5 minutes film"), 150);
  assert.equal(parseRequestedFilmDuration("Create a short suspense film"), null);
  assert.equal(parseRequestedFilmDuration("Make a 9000-second film"), 3600);
});

test("Film soundscape recognises ordinary words for a low drone or hum", async () => {
  const composer = await read("../src/studios/FilmAudioComposer.js");
  assert.ok(composer.includes("/\\b(tone|hum|drone|low background)\\b/i"));
  assert.ok(!composer.includes("/\\\\b(tone|hum|drone|low background)"));
});


test("Film director emits a shared production bible, shot continuity and timed cue sheets", () => {
  const plan = buildDirectedFilmScenePlan({
    title: "The Letters",
    prompt: "A suspenseful animated short about a woman finding letters outside her door.",
    targetDuration: 60,
    aspectRatio: "9:16",
    visualStyle: "cinematic hand-painted animation",
    characterBible: [{
      id: "mara",
      name: "Mara",
      appearance: "young woman with a short black bob, amber eyes and a small scar on her left cheek",
      wardrobe: "dark green cardigan and cream shirt",
      wardrobeColor: "#334455",
      voiceDescription: "quiet, restrained alto"
    }],
    locationBible: [{ id: "apartment-hall", name: "Apartment hallway", description: "narrow old hallway with a brass door" }],
    propBible: [{ id: "letter", name: "Folded letter", description: "cream paper sealed with dark red wax" }],
    scenePlan: [
      { id: "door", title: "The first letter", durationSeconds: 20, location: "Apartment hallway", shotType: "wide", cameraMovement: "slow push-in", cameraLens: "35mm", framing: "door centred, Mara in foreground", lighting: "cold corridor practicals", props: ["Folded letter"], characters: [{ name: "Mara", action: "notices the letter and freezes", emotion: "uneasy", dialogue: "Not again." }], soundCues: ["distant elevator bell", "paper sliding across floor"] },
      { id: "reveal", title: "The handwriting", durationSeconds: 40, location: "Apartment hallway", shotType: "close-up", cameraMovement: "restrained push-in", cameraLens: "85mm", framing: "letter fills foreground, Mara soft behind it", lighting: "cold side light", props: ["Folded letter"], characters: [{ name: "Mara", action: "opens the letter with trembling fingers", emotion: "fearful" }] }
    ]
  });
  const result = validateDirectedFilmScenePlan(plan);
  assert.equal(result.valid, true, result.errors.join("; "));
  assert.equal(plan.version, 2);
  assert.equal(plan.productionBible.characterBible[0].wardrobeColor, "#334455");
  assert.equal(plan.scenes[1].characters[0].wardrobeColor, "#334455");
  assert.equal(plan.scenes[0].shotId, "S01-A");
  assert.equal(plan.scenes[1].startSeconds, 20);
  assert.equal(plan.scenes[1].endSeconds, 60);
  assert.equal(plan.scenes[0].cameraLens, "35mm");
  assert.equal(plan.scenes[0].props[0], "Folded letter");
  assert.equal(plan.scenes[0].soundCues.length, 2);
  assert.equal(plan.dialogueCueSheet[0].characterName, "Mara");
  assert.equal(plan.soundCueSheet.length, 2);
  assert.ok(plan.productionBible.continuityRules.length >= 4);
});

test("Film director rejects discontinuous scene timecodes and missing continuity direction", () => {
  const plan = buildDirectedFilmScenePlan({ targetDuration: 20, prompt: "A short mystery" });
  plan.scenes[1].startSeconds = 0;
  const result = validateDirectedFilmScenePlan(plan);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => /timecodes must be continuous/.test(error)));
});

test("Film scene assets persist the full director manifest for later animation and edit stages", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  for (const field of ["storyPurpose: scene.storyPurpose", "shotId: scene.shotId", "cameraLens: scene.cameraLens", "framing: scene.framing", "screenDirection: scene.screenDirection", "soundCues: scene.soundCues", "transitionIn: scene.transitionIn", "transitionOut: scene.transitionOut", "productionBible: scenePlan.productionBible", "directorManifestVersion: scenePlan.version"]) {
    assert.ok(editor.includes(field), "missing persisted director field: " + field);
  }
});


test("Film director includes scene-only characters and string-based set and prop references in canon", () => {
  const plan = buildDirectedFilmScenePlan({
    targetDuration: 12,
    location: "Apartment hallway",
    props: ["sealed cream envelope"],
    scenePlan: [{
      id: "hallway",
      title: "A visitor",
      durationSeconds: 12,
      characters: [
        { name: "Mara", action: "open the door", emotion: "wary" },
        { name: "Unknown visitor", action: "remain outside the light", emotion: "menacing" }
      ],
      props: ["sealed cream envelope"]
    }]
  });
  assert.equal(validateDirectedFilmScenePlan(plan).valid, true);
  assert.ok(plan.productionBible.characterBible.some(character => character.name === "Unknown visitor"));
  assert.ok(plan.productionBible.locationBible.some(location => location.name === "Apartment hallway"));
  assert.ok(plan.productionBible.propBible.some(prop => prop.name === "sealed cream envelope"));
});


test("Film director preserves authored long scene durations instead of squeezing them into a short target", () => {
  const plan = buildDirectedFilmScenePlan({
    targetDuration: 60,
    scenePlan: [
      { id: "opening", title: "A long quiet opening", durationSeconds: 245, characters: [] },
      { id: "reveal", title: "The reveal", durationSeconds: 95, characters: [] }
    ]
  });
  assert.equal(plan.scenes[0].durationSeconds, 245);
  assert.equal(plan.scenes[1].durationSeconds, 95);
  assert.equal(plan.scenes[1].startSeconds, 245);
  assert.equal(plan.targetDuration, 340);
  assert.equal(validateDirectedFilmScenePlan(plan).valid, true);
});

test("Film director never stretches fully authored scene timings to fill a nominal runtime", () => {
  const plan = buildDirectedFilmScenePlan({
    targetDuration: 300,
    scenePlan: [
      { id: "quiet", durationSeconds: 18, characters: [] },
      { id: "turn", durationSeconds: 27, characters: [] }
    ]
  });
  assert.deepEqual(plan.scenes.map(scene => scene.durationSeconds), [18, 27]);
  assert.equal(plan.targetDuration, 45);
  assert.equal(plan.requestedTargetDuration, 300);
  assert.equal(validateDirectedFilmScenePlan(plan).valid, true);
});

test("Film director allocates only untimed scenes from the remaining requested runtime", () => {
  const plan = buildDirectedFilmScenePlan({
    targetDuration: 180,
    scenePlan: [
      { id: "opening", durationSeconds: 75, characters: [] },
      { id: "middle", characters: [] },
      { id: "ending", durationSeconds: 45, characters: [] }
    ]
  });
  assert.equal(plan.scenes[0].durationSeconds, 75);
  assert.equal(plan.scenes[1].durationSeconds, 60);
  assert.equal(plan.scenes[2].durationSeconds, 45);
  assert.equal(plan.targetDuration, 180);
  assert.equal(validateDirectedFilmScenePlan(plan).valid, true);
});

test("Film-to-Animation handoff preserves long scene durations and records WebM in bounded chunks", async () => {
  const animation = await read("../src/studios/AnimationProductionWorkspace.jsx");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(animation, /Math\.max\(1,Math\.min\(3600,Number\(requestedDuration\)\|\|5\)\)/);
  assert.match(animation, /const requestedDuration=Number\(p\.durationSeconds\|\|p\.duration\)\|\|5;if\(requestedDuration>3600\)/);
  assert.match(animation, /recorder\.start\(1000\)/);
  assert.match(animation, /Render up to 60 minutes of WebM per scene/);
  assert.match(animation, /durationSeconds:renderedDurationRef\.current/);
  assert.match(workspace, /parameters\.durationSeconds = Math\.min\(86400, Math\.max\(0\.25, requestedDuration\)\)/);
  assert.match(workspace, /parameters\.title = parameters\.title \|\| parameters\.sceneTitle \|\| parameters\.projectTitle \|\| "NYX Animation"/);
  assert.doesNotMatch(workspace, /parameters\.title = parameters\.title \|\| "A Small Beginning"/);
  assert.match(workspace, /const defaultTitle = studioId === "film" \? "New film project" : "New creative project"/);
  assert.doesNotMatch(workspace, /Kenya 2024 — The Cost of the Riots/);
  assert.match(animation, /requestedDuration>3600/);
  assert.match(animation, /divide a longer scene into separate directed shots/);
});

test("Film soundtrack carries music across long timelines without repeating dialogue or one-shot effects", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /track\.loop === true/);
  assert.match(editor, /track\.type !== "dialogue" && track\.isFullMix !== true/);
  assert.match(editor, /track\.type === "music" && loopWindowDuration \/ playbackRate < remainingTimeline - 0\.1/);
  assert.match(editor, /source\.loop = true/);
  assert.match(editor, /source\.loopStart = offset/);
  assert.match(editor, /source\.loopEnd = offset \+ loopWindowDuration/);
  assert.match(editor, /source\.stop\(startTime \+ clipPlaybackDuration\)/);
  assert.match(editor, /source\.start\(startTime, offset, clipBufferDuration\)/);
});

test("Film animation can render a character-canon 3D rig with directed action poses", async () => {
  const engine = await read("../src/studios/Animation3DEngine.js");
  const animation = await read("../src/studios/AnimationProductionWorkspace.jsx");
  assert.match(engine, /create3DAnimationRenderer\(canvas,\{colour="#b68ae8",character=\{\},pose="walk"\}/);
  assert.match(engine, /wardrobeColor=resolveCharacterColor/);
  assert.match(engine, /skinColor=resolveCharacterColor/);
  assert.match(engine, /hairColor=resolveCharacterColor/);
  assert.match(engine, /reach:\{/);
  assert.match(engine, /crouch:\{/);
  assert.match(engine, /startled:\{/);
  assert.match(engine, /rotation:clone\(posePresets\[pose\]\?\.\[b\.name\]\|\|\[0,0,0\]\)/);
  assert.match(engine, /pose==="idle"&&bone\.name==="spine"/);
  assert.match(engine, /pose==="wave"&&bone\.name==="rightForearm"/);
  assert.match(engine, /pose==="reach"&&\(bone\.name==="rightUpperArm"\|\|bone\.name==="rightForearm"\)/);
  assert.match(engine, /pose==="startled"/);
  assert.match(animation, /create3DAnimationRenderer\(canvas,\{colour,character:characterDesign,pose:characterPose\}\)/);
  assert.match(animation, /if\(requestedDimension==="3d"\)\{autoSaveAfterRender\.current=true/);
  assert.match(animation, /characterDesign:dimension==="3d"\?characterDesign:null/);
  assert.doesNotMatch(animation, /This 3D renderer creates a procedural rig; it cannot yet reproduce/);
});

test("Film Foley and real-world sound effects require licensed recordings rather than synthetic noise substitutes", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /const exactMedia = request\.type === "sfx" \|\| request\.preserveExact/);
  assert.match(editor, /request\.type === "music" \? \[/);
  assert.match(editor, /durationSeconds: Math\.max\(0\.25, Number\(cue\.durationSeconds\) \|\| 1\)/);
  assert.match(editor, /task\.durationSeconds\);/);
  assert.match(editor, /outPoint: Number\(requestedDuration\) > 0/);
  assert.match(editor, /\] : \[request\.query\]/);
  assert.match(editor, /if \(task\.type !== "music"\)/);
  assert.match(editor, /will not replace a real-world sound effect or Foley recording with generic synthesized noise/);
  assert.match(editor, /no legally reusable downloadable recording was verified; no substitute was added/);
});

test("Film audio production consumes director sound cues at their scene timecodes", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  const director = await read("../src/studios/FilmSceneDirector.js");
  assert.match(editor, /const directorAudioPlan = buildDirectedFilmScenePlan/);
  assert.match(editor, /directorAudioPlan\.soundCueSheet/);
  assert.match(editor, /startAt: Math\.max\(0, Number\(cue\.startSeconds\) \|\| 0\)/);
  assert.match(editor, /directorAudioPlan\.editorial\?\.musicDirection/);
  assert.match(director, /const soundCueSheet = scenes\.flatMap/);
  assert.match(editor, /preserveExact: true/);
});

test("Film MP4 export chooses memory-safe profiles and retries when on-disk streaming fails", async () => {
  const editor = await read("../src/studios/FilmTimelineEditor.jsx");
  assert.match(editor, /supportsOnDiskStreaming = typeof navigator\.storage\?\.getDirectory/);
  assert.match(editor, /memorySafeProfiles = supportsOnDiskStreaming \? profiles : profiles\.filter/);
  assert.match(editor, /64 \* 1024 \* 1024/);
  assert.match(editor, /fallbackProfiles = profiles\.filter/);
  assert.match(editor, /On-disk storage was unavailable\. NYX switched to a lower-memory export profile/);
  assert.match(editor, /new StreamTarget\(writable, \{ chunked: true, chunkSize: 1024 \* 1024 \}\)/);
  assert.match(editor, /new BufferTarget\(\)/);
});


test("Film director normalizes natural-language whitespace and estimates spoken dialogue duration by words", () => {
  const firstDialogue = "One two three four five six seven eight nine ten";
  const plan = buildDirectedFilmScenePlan({
    targetDuration: 12,
    characterBible: [
      { id: "mara", name: "Mara", visualDescription: "A woman with short dark hair and a teal sweater." },
      { id: "eli", name: "Eli", visualDescription: "A man with close-cropped hair and a charcoal coat." }
    ],
    scenePlan: [{
      id: "whitespace-regression",
      title: "A quiet exchange",
      description: "Mara   hears   a   sound   outside.",
      durationSeconds: 12,
      characters: [
        { id: "mara", name: "Mara", action: "turns toward the door", emotion: "uneasy", dialogue: firstDialogue },
        { id: "eli", name: "Eli", action: "waits by the window", emotion: "concerned", dialogue: "Did you hear that?" }
      ]
    }]
  });
  assert.equal(plan.scenes[0].description, "Mara hears a sound outside.");
  assert.ok(Math.abs(plan.dialogueCueSheet[1].startSeconds - (firstDialogue.split(/\s+/).length / 2.6 + 0.22)) < 0.001);
});


test("Film chat approvals are classified from conversational context, not exact phrases", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const generator = await read("../src/studios/FilmChatVideoGenerator.jsx");
  assert.doesNotMatch(workspace, /action:\s*["']classify_conversation_intent["']/);
  assert.match(workspace, /resolveDeterministicConversationContinuation\(/);
  assert.match(workspace, /conversationIntent:\s*conversationalIntent/);
  assert.match(workspace, /conversationalIntent\?\.intent === "approve"/);
  assert.match(workspace, /approvalRequest=\{filmVideoApprovalRequest\}/);
  assert.match(core, /async function handleConversationIntentRequest/);
  assert.match(core, /Use conversational meaning, recent dialogue and active workflow state, not fixed keywords or phrase lists/);
  assert.match(core, /Never infer spending approval from politeness or vague acknowledgement/);
  assert.match(generator, /approvalRequest\.requestId !== request\?\.id/);
  assert.match(generator, /void approveAndGenerate\(\)/);
  assert.match(generator, /await startScene\(0\)/);
  assert.doesNotMatch(workspace, /explicitFilmApproval|shortContinuationAcknowledgement|affirmativeContinuation/);
});

test("Film continuation is recovered only when semantic context identifies the existing run", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /conversationalIntent\?\.intent === "continue"/);
  assert.match(workspace, /conversationalIntent\.confidence >= 0\.8/);
  assert.match(workspace, /if \(explicitResumeRequest\)/);
  assert.doesNotMatch(workspace, /shortContinuationAcknowledgement|affirmativeContinuation/);
});


test("Film planning responses cannot claim a video is export-ready before the editor saves a playable MP4", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /const safePlannerResponse = studioId === "film"/);
  assert.match(workspace, /ready\\s\+for\\s\+export/);
  assert.match(workspace, /No rendered video has been verified or saved yet/);
  assert.match(workspace, /content: safePlannerResponse/);
});


test("project asset ownership checks retry transient visibility failures and preserve access diagnostics", async () => {
  const assets = await read("../src/studios/ProjectAssets.js");
  assert.match(assets, /for \(let attempt = 0; attempt < 3; attempt \+= 1\)/);
  assert.match(assets, /\.select\("id, user_id"\)/);
  assert.match(assets, /data\?\.id === normalizedProjectId && data\?\.user_id === userId/);
  assert.match(assets, /Database check:/);
  assert.match(assets, /No file was uploaded/);
});


test("saved project asset handoff retries transient signed-URL failures before failing the stage", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const refresh = workspace.slice(workspace.indexOf("let signedUrl = contractAsset.signedUrl"), workspace.indexOf("refreshedAssetRecord = { ...contractAsset, signedUrl }"));
  assert.match(refresh, /for \(let attempt = 0; attempt < 3 && !signedUrl; attempt \+= 1\)/);
  assert.match(refresh, /createSignedUrl\(contractAsset\.storage_path, 60 \* 10\)/);
  assert.match(refresh, /abort\|network\|fetch\|timeout\|connection/);
  assert.match(refresh, /setTimeout\(resolve, 250 \* \(attempt \+ 1\)\)/);
  assert.match(refresh, /lastSignError/);
});

test("Film receives only stored, verified, handoff-ready specialist media", async () => {
 const workspace = await read("../src/studios/StudioWorkspace.jsx");
 assert.match(workspace, /const specialistOutputAssets =/);
 assert.match(workspace, /asset\.metadata\?\.handoffReady === true/);
 assert.match(workspace, /asset\.metadata\?\.qualityStatus === "verified"/);
 assert.match(workspace, /const mixedAudioAsset = queue\.savedAssets\.find/);
 assert.match(workspace, /deliverableType === "multitrack-stereo-mix-wav"[\s\S]*?qualityStatus === "verified"/);
});
