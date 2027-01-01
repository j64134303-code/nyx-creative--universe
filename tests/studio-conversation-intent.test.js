import test from "node:test";
import assert from "node:assert/strict";
import { resolveDeterministicConversationContinuation, buildConversationIntentHistory, buildDeterministicGameCreationOperation, isSubstantiveNewCreationRequest } from "../src/studios/StudioConversationIntent.js";

const brief = "Create Subway Escape: Night Shift as a fully playable 2D horror game. Build Level 1 in an abandoned underground subway with dark tunnels, flickering lights, a brass key, a hostile guard, a service baton and a locked emergency exit. Include mobile controls, health, combat, objectives and save/resume.";

test("short acknowledgement resumes the existing creator brief", () => {
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "Planning has started for Subway Escape: Night Shift Level 1." }
  ];
  for (const message of ["Ok", "Complete it", "Continue", "Go ahead"]) {
    const result = resolveDeterministicConversationContinuation({ message, history });
    assert.equal(result?.intent, "continue", message);
    assert.ok(result.confidence >= 0.8);
  }
});

test("the exact NYX creation acknowledgement keeps the complete game brief active for Ok", () => {
  const history = [
    { role: "user", content: "Create Subway Escape: Night Shift as a complete, fully playable 2D horror survival game for Android and desktop browsers. Include an abandoned subway station, brass key, aggressive guard, service baton, health, combat, locked exit, objectives and saved progress." },
    { role: "assistant", content: "Starting the creation of Subway Escape: Night Shift as a fully playable 2D horror survival game for Android and desktop browsers." }
  ];
  const result = resolveDeterministicConversationContinuation({ message: "Ok", history });
  assert.equal(result?.intent, "continue");
  assert.ok(result.confidence >= 0.8);
});

test("continuation does not override a pending paid approval", () => {
  const videoBrief = "Create a 30-second short film video with a complete render and export.";
  const history = [
    { role: "user", content: videoBrief },
    { role: "assistant", content: "Planning has started." }
  ];
  assert.equal(resolveDeterministicConversationContinuation({
    message: "Ok", history, activeWorkflow: { hasPendingPaidApproval: true }
  }), null);
});

test("a fresh substantive creator brief is not classified as a continuation", () => {
  assert.equal(resolveDeterministicConversationContinuation({
    message: brief,
    history: [{ role: "assistant", content: "Hello. What would you like to create?" }]
  }), null);
});

test("a short acknowledgement without an earlier substantive brief is not a continuation", () => {
  assert.equal(resolveDeterministicConversationContinuation({
    message: "Ok",
    history: [{ role: "assistant", content: "What would you like to create?" }]
  }), null);
});

test("an unanswered creator brief is not treated as an already-started continuation", () => {
  assert.equal(resolveDeterministicConversationContinuation({
    message: "Ok",
    history: [{ role: "user", content: brief }]
  }), null);
});


test("a stale Film approval does not block continuation of a game brief", () => {
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "Planning has started for Subway Escape: Night Shift Level 1." }
  ];
  const result = resolveDeterministicConversationContinuation({
    message: "Ok",
    history,
    activeWorkflow: { hasPendingPaidApproval: true, hasPendingVideoEstimate: true }
  });
  assert.equal(result?.intent, "continue");
});


test("natural acknowledgements continue without restarting the project", () => {
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "I'm working on the requested game." }
  ];
  for (const message of ["Ok", "Yes please", "Do that", "Keep working", "Let's do it"]) {
    assert.equal(resolveDeterministicConversationContinuation({ message, history })?.intent, "continue", message);
  }
});

test("progress questions remain read-only and do not start a new project", () => {
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "I'm working on Level 1." }
  ];
  for (const message of ["Are you working on it?", "Any updates?", "What's happening?", "Is it done?"]) {
    assert.equal(resolveDeterministicConversationContinuation({ message, history })?.intent, "question", message);
  }
});

test("a shorter but substantive creator brief can still be continued", () => {
  const shortBrief = "Build a mobile horror game with a guard and a locked exit.";
  const history = [
    { role: "user", content: shortBrief },
    { role: "assistant", content: "Planning has started for that game. I'm building the first level." }
  ];
  assert.equal(resolveDeterministicConversationContinuation({ message: "Ok", history })?.intent, "continue");
});


test("bare acknowledgement does not bypass a question when the brief is genuinely incomplete", () => {
  const incompleteBrief = "I want to make a game.";
  const history = [
    { role: "user", content: incompleteBrief },
    { role: "assistant", content: "Which gameplay style and control scheme would you like?" }
  ];
  for (const message of ["Ok", "Yeah", "Sure", "Okay, thanks"]) {
    assert.equal(resolveDeterministicConversationContinuation({ message, history }), null, message);
  }
});

test("a distinct new task is not mistaken for continuation of the old task", () => {
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "I'm continuing the Subway Escape build." }
  ];
  const newTask = "Write a 10-page fantasy story about a lost kingdom and a young queen.";
  assert.equal(resolveDeterministicConversationContinuation({ message: newTask, history }), null);
});

test("acknowledgement after a progress update continues only the active task", () => {
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "The game plan is ready. I'm continuing the existing Level 1 build." }
  ];
  assert.equal(resolveDeterministicConversationContinuation({ message: "Ok", history })?.intent, "continue");
});


test("the exact Subway Escape planning response is treated as active work", () => {
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "Planning the creation of Level 1 for Subway Escape: Night Shift as described." }
  ];
  assert.equal(resolveDeterministicConversationContinuation({ message: "Ok", history })?.intent, "continue");
});

test("a complete game brief is not sent back through generic concept intake", () => {
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "I need a bit more information. Could you share the core idea or theme for the game, including genre, setting, key mechanics or source inspiration?" }
  ];
  assert.equal(resolveDeterministicConversationContinuation({ message: "Ok", history })?.intent, "continue");
});

test("a complete game brief continues after NYX says planning has started", () => {
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "Planning has started for Subway Escape: Night Shift Level 1." }
  ];
  assert.equal(resolveDeterministicConversationContinuation({ message: "Ok", history })?.intent, "continue");
});


test("the full live Subway Escape transcript keeps Ok attached to the existing game", () => {
  const exactBrief = "Create Subway Escape: Night Shift as a fully playable 2D horror game. Build Level 1 with an abandoned underground subway station, dark tunnels, flickering lights, a brass key, a hostile guard ordered to defend the emergency exit, a service baton, and a locked emergency exit. Make the guard aggressive and challenging. Include mobile controls, health, combat, objective tracking, and save/resume. Follow this exact description rather than substituting a preset game.";
  const planning = "Planning the creation of Level 1 for Subway Escape: Night Shift as described.";
  const genericIntake = "I need a bit more information to get started. Could you share the core idea or theme for the game you’d like to create (e.g., genre, setting, key mechanics, or source inspiration) so we can start shaping the project brief?";
  const historyAfterPlanning = [
    { role: "user", content: exactBrief },
    { role: "assistant", content: planning }
  ];
  assert.equal(resolveDeterministicConversationContinuation({ message: "Ok", history: historyAfterPlanning })?.intent, "continue");

  const historyAfterIntake = [
    ...historyAfterPlanning,
    { role: "user", content: "Ok" },
    { role: "assistant", content: genericIntake }
  ];
  assert.equal(resolveDeterministicConversationContinuation({ message: "Ok", history: historyAfterIntake })?.intent, "continue");

  const historyAfterStarted = [
    ...historyAfterIntake,
    { role: "user", content: exactBrief },
    { role: "assistant", content: "Planning has started for Subway Escape: Night Shift Level 1." }
  ];
  assert.equal(resolveDeterministicConversationContinuation({ message: "Ok", history: historyAfterStarted })?.intent, "continue");

  const historyAfterGenericClose = [
    ...historyAfterStarted,
    { role: "user", content: "Ok" },
    { role: "assistant", content: "Got it. Let me know what you’d like to create or discuss next." }
  ];
  assert.equal(resolveDeterministicConversationContinuation({ message: "Ok", history: historyAfterGenericClose })?.intent, "continue");
});


test("complete Subway Escape brief overrides model meta-questions that call Ok non-actionable", () => {
  const exactBrief = "Create Subway Escape: Night Shift as a fully playable 2D horror game. Build Level 1 with an abandoned underground subway station, dark tunnels, flickering lights, a brass key, a hostile guard ordered to defend the emergency exit, a service baton, and a locked emergency exit. Make the guard aggressive and challenging. Include mobile controls, health, combat, objective tracking, and save/resume. Follow this exact description rather than substituting a preset game.";
  const mistakenPlannerReply = "The creator's request is simply \"Ok\" without any actionable details or specifications for a game creation task. No concrete operation can be derived. Could you specify what you would like the Game Creation studio to produce (e.g., game concept, genre, core mechanics, story outline, prototype, etc.)?";
  const result = resolveDeterministicConversationContinuation({
    message: "Ok",
    history: [
      { role: "user", content: exactBrief },
      { role: "assistant", content: mistakenPlannerReply }
    ]
  });
  assert.equal(result?.intent, "continue");
  assert.equal(result?.confidence, 0.99);
});

test("Ok after NYX says it is proceeding with a test continues that test", () => {
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "Proceeding with the test as requested." }
  ];
  assert.equal(resolveDeterministicConversationContinuation({ message: "Ok", history })?.intent, "continue");
});


test("the complete Subway Escape brief is not sent back through generic game intake", () => {
  const exactBrief = "Create Subway Escape: Night Shift as a fully playable 2D horror game. Build Level 1 with an abandoned underground subway station, dark tunnels, flickering lights, a brass key, a hostile guard ordered to defend the emergency exit, a service baton, and a locked emergency exit. Make the guard aggressive and challenging. Include mobile controls, health, combat, objective tracking, and save/resume. Follow this exact description rather than substituting a preset game.";
  const intakeReplies = [
    "I need a bit more information to get started. Could you share the core idea or theme for the game you'd like to create (e.g., genre, setting, key mechanics, or source inspiration)?",
    "Could you share the core idea, genre, or any key features you'd like the game to have?",
    "Sure, to get started I need a brief description or concept for the game you'd like to create (e.g., source material, genre, key mechanics, target platform).",
    "Got it. Let me know what you'd like to create or discuss next."
  ];
  for (const reply of intakeReplies) {
    const result = resolveDeterministicConversationContinuation({
      message: "Ok",
      history: [{ role: "user", content: exactBrief }, { role: "assistant", content: reply }]
    });
    assert.equal(result?.intent, "continue", reply);
  }
});


test("explicit Subway Escape recovery wording continues the existing saved run", () => {
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "The original prototype is saved and needs recovery." }
  ];
  const result = resolveDeterministicConversationContinuation({
    message: "Proceed with the earlier Subway Escape recovery. Continue the existing production run, upgrade the saved prototype, and complete the original game requirements. Do not create a duplicate production run.",
    history
  });
  assert.equal(result?.intent, "continue");
  assert.equal(result?.confidence, 0.99);
});

test("named Subway Escape recovery can locate its saved brief outside the loaded chat history", () => {
  const history = [
    { role: "assistant", content: "Continuing the Subway Escape recovery: upgrading the saved prototype within the existing production run." }
  ];
  const recovery = "Proceed with the earlier Subway Escape recovery. Continue the existing production run, upgrade the saved prototype, and complete the original game requirements. Do not create a duplicate production run.";
  assert.equal(resolveDeterministicConversationContinuation({ message: recovery, history })?.intent, "continue");
  assert.equal(resolveDeterministicConversationContinuation({ message: "Have you made the game", history })?.intent, "question");
});

test("explicit Subway Escape recovery is recognized even with an empty chat history", () => {
  const recovery = "Proceed with the earlier Subway Escape recovery. Continue the existing production run, upgrade the saved prototype, and complete the original game requirements. Do not create a duplicate production run.";
  assert.equal(resolveDeterministicConversationContinuation({ message: recovery, history: [] })?.intent, "continue");
  assert.equal(resolveDeterministicConversationContinuation({ message: recovery + " " + recovery, history: [] })?.intent, "continue");
});

test("the earlier subway game reference resumes the saved production without another intake", () => {
  const history = [
    { role: "user", content: "Proceed with the earlier Subway Escape recovery." },
    { role: "assistant", content: "I need a bit more detail to start building the new subway game." }
  ];
  assert.equal(resolveDeterministicConversationContinuation({
    message: "The earlier subway game", history
  })?.intent, "continue");
});

test("accepting a game-creation offer after a Subway Escape recovery does not request a new brief", () => {
  const history = [
    { role: "user", content: "Proceed with the earlier Subway Escape recovery." },
    { role: "assistant", content: "I haven’t built a game yet, but I can start creating one for you if you’d like." }
  ];
  assert.equal(resolveDeterministicConversationContinuation({ message: "Then create it", history })?.intent, "continue");
});

test("explicit requests to proceed with the earlier Subway Escape test continue the same brief", () => {
  const exactBrief = "Create Subway Escape: Night Shift as a fully playable 2D horror game. Build Level 1 with an abandoned underground subway station, dark tunnels, flickering lights, a brass key, a hostile guard ordered to defend the emergency exit, a service baton, and a locked emergency exit. Make the guard aggressive and challenging. Include mobile controls, health, combat, objective tracking, and save/resume. Follow this exact description rather than substituting a preset game.";
  const history = [
    { role: "user", content: exactBrief },
    { role: "assistant", content: "Planning has started for Subway Escape: Night Shift." },
    { role: "user", content: "Ok" },
    { role: "assistant", content: "Could you share the core idea or theme for the game?" },
    { role: "user", content: exactBrief },
    { role: "assistant", content: "Planning the creation of Level 1 for Subway Escape: Night Shift as described." }
  ];
  for (const message of [
    "Proceed with the test",
    "Ok proceed with the test",
    "Ok the earlier subway escape test",
    "Continue with the earlier Subway Escape: Night Shift test",
    "Retry the same test"
  ]) {
    const result = resolveDeterministicConversationContinuation({ message, history });
    assert.equal(result?.intent, "continue", message);
    assert.equal(result?.confidence, 0.99);
  }
});

test("explicit test continuation does not start a run without a prior creator brief", () => {
  assert.equal(resolveDeterministicConversationContinuation({
    message: "Proceed with the test",
    history: [{ role: "assistant", content: "What would you like to create?" }]
  }), null);
});


test("NYX CORE has a deterministic guard against repeated intake after a complete game brief", async () => {
  const { readFile } = await import("node:fs/promises");
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.match(core, /const latestSubstantiveUser = \[\.\.\.history\]\.reverse\(\)/);
  assert.match(core, /const completeGameBrief =/);
  assert.match(core, /const shortContinuation =/);
  assert.match(core, /const broadIntakeReply =/);
  assert.match(core, /The creator already supplied a complete game brief; continue that same task instead of repeating generic intake/);
  assert.match(core, /provider: "deterministic"/);
});


test("server intent context keeps the original brief even after many short replies", () => {
  const exactBrief = "Create Subway Escape: Night Shift as a fully playable 2D horror game. Build Level 1 with an abandoned underground subway station, dark tunnels, flickering lights, a brass key, a hostile guard ordered to defend the emergency exit, a service baton, and a locked emergency exit. Make the guard aggressive and challenging. Include mobile controls, health, combat, objective tracking, and save/resume.";
  const history = [
    { role: "user", content: exactBrief },
    { role: "assistant", content: "Planning has started for Subway Escape." },
    ...Array.from({ length: 14 }, (_, index) => [
      { role: "user", content: index % 2 ? "Ok" : "Proceed with the test" },
      { role: "assistant", content: index % 2 ? "Could you share the core idea or theme?" : "Planning is continuing." }
    ]).flat()
  ];
  const selected = buildConversationIntentHistory(history);
  assert.ok(selected.length <= 10);
  assert.ok(selected.some(item => item.role === "user" && item.content === exactBrief));
  assert.ok(selected.some(item => item.role === "assistant" && item.content === "Could you share the core idea or theme?"));
});

test("server intent context does not replace a recent new brief with an older task", () => {
  const oldBrief = "Create Subway Escape: Night Shift as a fully playable 2D horror game with a hostile guard and mobile controls.";
  const newBrief = "Write a fantasy story about a queen who discovers an ancient city and must protect her people.";
  const selected = buildConversationIntentHistory([
    { role: "user", content: oldBrief },
    { role: "assistant", content: "Planning the game." },
    { role: "user", content: newBrief },
    { role: "assistant", content: "I can help write that story." },
    { role: "user", content: "Continue" }
  ]);
  assert.ok(selected.includes(selected.find(item => item.content === newBrief)));
  assert.equal(selected.at(-1).content, "Continue");
});


test("Subway Escape recovery summaries preserve the original complete game brief", () => {
  const recoverySummary = "Proceed with the earlier Subway Escape recovery. Continue the existing production run, upgrade the saved prototype, and complete the original game requirements. Do not create a duplicate production run.";
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "Continuing the Subway Escape recovery: upgrading the saved prototype and completing the original game requirements within the existing production run." },
    { role: "user", content: recoverySummary },
    { role: "assistant", content: "I need a bit more detail to start building the new subway game. Could you describe the core vision?" }
  ];
  assert.equal(resolveDeterministicConversationContinuation({
    message: "The earlier subway game", history
  })?.intent, "continue");
});

test("accepting NYX's offer to create the already-described game resumes the original brief", () => {
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "I haven’t built a game yet, but I can start creating one for you if you’d like." }
  ];
  const result = resolveDeterministicConversationContinuation({ message: "Then create it", history });
  assert.equal(result?.intent, "continue");
  assert.equal(result?.confidence, 0.99);
});

test("asking whether the already-described game has been made remains a read-only question", () => {
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "I can start creating the game if you’d like." }
  ];
  assert.equal(resolveDeterministicConversationContinuation({
    message: "Have you made the game", history
  })?.intent, "question");
});

test("a later distinct substantive request prevents reuse of the earlier Subway Escape brief", () => {
  const newBrief = "Write a fantasy story about a queen who discovers an ancient city and must protect her people.";
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "I am working on Subway Escape." },
    { role: "user", content: newBrief },
    { role: "assistant", content: "What kind of story would you like?" }
  ];
  assert.equal(resolveDeterministicConversationContinuation({
    message: "Then create it", history
  }), null);
});

test("saved production recovery language is generic across studios and project names", () => {
  for (const message of [
    "Resume the earlier A Small Beginning production run and finish the saved film.",
    "Continue the existing Coin Quest game and complete its original requirements.",
    "Recover the saved audiobook project and continue the unfinished work.",
    "Pick up the previous marketing campaign test and finish it."
  ]) {
    const result = resolveDeterministicConversationContinuation({ message, history: [] });
    assert.equal(result?.intent, "continue", message);
    assert.equal(result?.confidence, 0.99);
  }
});


test("shared new-creation guard recognises the exact 2.5D brief despite saved-progress features", () => {
  const newGameBrief = "Create a real playable 2.5D isometric adventure called Signal in the Fog. The player is a stranded human explorer on a misty island. Build a layered world with visible background, far, world and foreground depth planes, perspective/isometric depth, atmospheric fog, a lighthouse, shoreline, rocks, trees and a radio beacon. The player must move left and right and move nearer and deeper on the Z axis, with responsive keyboard and touch controls. Include a working interact action, a clear objective tracker, and a meaningful objective to reach and activate the radio beacon. This must use NYX's actual 2.5D scene blueprint and standalone 2.5D runtime, not a flat 2D canvas, a 3D placeholder, a design document, or a generic template. Build and save the playable game now for Android phone and desktop browser. Include pause, resume, restart and saved progress.";
  assert.equal(isSubstantiveNewCreationRequest(newGameBrief), true);
  assert.equal(isSubstantiveNewCreationRequest("Resume the existing Signal in the Fog game production and finish the saved run."), false);
  assert.equal(isSubstantiveNewCreationRequest("Ok"), false);
});

test("a new game brief mentioning pause, resume, restart and saved progress is not saved-run recovery", () => {
  const newGameBrief = "Create a real playable 2.5D isometric adventure called Signal in the Fog. The player is a stranded human explorer on a misty island. Build a layered world with visible background, far, world and foreground depth planes, perspective/isometric depth, atmospheric fog, a lighthouse, shoreline, rocks, trees and a radio beacon. The player must move left and right and move nearer and deeper on the Z axis, with responsive keyboard and touch controls. Include a working interact action, a clear objective tracker, and a meaningful objective to reach and activate the radio beacon. This must use NYX's actual 2.5D scene blueprint and standalone 2.5D runtime, not a flat 2D canvas, a 3D placeholder, a design document, or a generic template. Build and save the playable game now for Android phone and desktop browser. Include pause, resume, restart and saved progress.";
  assert.equal(resolveDeterministicConversationContinuation({ message: newGameBrief, history: [] }), null);
});


test("a long explicit new game creation brief is never misclassified as a continuation of stale chat history", () => {
  const newGameBrief = "Create a real playable 2.5D isometric adventure called Signal in the Fog. The player is a stranded human explorer on a misty island. Build a layered world with visible background, far, world and foreground depth planes, perspective/isometric depth, atmospheric fog, a lighthouse, shoreline, rocks, trees and a radio beacon. The player must move left and right and move nearer and deeper on the Z axis, with responsive keyboard and touch controls. Include a working interact action, a clear objective tracker, and a meaningful objective to reach and activate the radio beacon. This must use NYX's actual 2.5D scene blueprint and standalone 2.5D runtime, not a flat 2D canvas, a 3D placeholder, a design document, or a generic template. Build and save the playable game now for Android phone and desktop browser. Include pause, resume, restart and saved progress.";
  const staleHistory = [
    { role: "user", content: "Create a different game with levels and saved progress." },
    { role: "assistant", content: "I can continue the earlier game production if you want." }
  ];
  assert.equal(resolveDeterministicConversationContinuation({ message: newGameBrief, history: staleHistory })?.intent ?? null, null);
});

test("new project requests are not mistaken for saved-run recovery", () => {
  for (const message of [
    "Create a new game project called Coin Quest.",
    "Start a new test for the Music Studio.",
    "Make a new short film about Nairobi."
  ]) {
    assert.equal(resolveDeterministicConversationContinuation({ message, history: [] }), null, message);
  }
});

test("the workspace has one network intake and no secondary intent-classification request", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(workspace, /action:\s*["']classify_conversation_intent["']/);
  assert.match(workspace, /runStudioRequest\(/);
  assert.match(workspace, /conversationIntent:\s*conversationalIntent/);
});

test("a complete explicit game request receives a deterministic executable Games operation", () => {
  const brief = "Create Subway Escape: Night Shift as a complete, fully playable 2D horror survival game for Android and desktop browsers. Include a brass key, guard combat, health, objectives and save/resume.";
  const operation = buildDeterministicGameCreationOperation(brief, { studioId: "games" });
  assert.equal(operation?.studioId, "games");
  assert.equal(operation?.operation, "create_game");
  assert.equal(operation?.parameters?.title, "Subway Escape: Night Shift");
  assert.equal(operation?.parameters?.brief, brief);
  assert.equal(operation?.parameters?.prompt, brief);
});

test("deterministic game creation does not route unrelated messages or other studios", () => {
  assert.equal(buildDeterministicGameCreationOperation("Ok", { studioId: "games" }), null);
  assert.equal(buildDeterministicGameCreationOperation("What is a horror game?", { studioId: "games" }), null);
  assert.equal(buildDeterministicGameCreationOperation("Create a game", { studioId: "music" }), null);
  assert.equal(buildDeterministicGameCreationOperation("Do not create a game; explain the design instead.", { studioId: "games" }), null);
});

test("universal workspace can route an explicit game creation request to Games Studio", () => {
  const operation = buildDeterministicGameCreationOperation("Please create a 2D puzzle game for Android with three levels and saved progress.", { studioId: "universal", universalMode: true });
  assert.equal(operation?.studioId, "games");
  assert.equal(operation?.operation, "create_game");
});


test("unambiguous local continuations resolve without a second classifier request", () => {
  const history = [
    { role: "user", content: "Create a playable browser game with levels, enemies, save progress and mobile controls." },
    { role: "assistant", content: "I can build that game now. Shall I proceed?" }
  ];
  for (const message of ["Ok", "yes, go ahead", "please proceed", "do that"]) {
    const result = resolveDeterministicConversationContinuation({ message, history });
    assert.equal(result?.intent, "continue", message);
  }
});

test("a distinct substantive request is not swallowed as continuation of the previous task", () => {
  const history = [
    { role: "user", content: "Create a playable browser game with levels, enemies, save progress and mobile controls." },
    { role: "assistant", content: "I can build that game now. Shall I proceed?" }
  ];
  const result = resolveDeterministicConversationContinuation({
    message: "Create a new test: make a short comedy song about rainy Nairobi.",
    history
  });
  assert.equal(result, null);
});

test("status questions remain read-only and are not treated as new production", () => {
  const history = [
    { role: "user", content: "Create a playable browser game with levels, enemies, save progress and mobile controls." },
    { role: "assistant", content: "The game production run is underway." }
  ];
  const result = resolveDeterministicConversationContinuation({ message: "What's the status?", history });
  assert.equal(result?.intent, "question");
});

test("yes go ahead resolves a clear proceed question and a paid estimate only with approval context", () => {
  const proceedHistory = [
    { role: "user", content: "Create a playable browser game with levels, enemies, save progress and mobile controls." },
    { role: "assistant", content: "I can build that game now. Shall I proceed?" }
  ];
  assert.equal(resolveDeterministicConversationContinuation({ message: "yes, go ahead", history: proceedHistory })?.intent, "continue");

  const paidApprovalHistory = [
    { role: "user", content: "Create a short AI-generated film." },
    { role: "assistant", content: "The estimated cost is shown above. Please approve the paid video generation to start." }
  ];
  const approval = resolveDeterministicConversationContinuation({
    message: "yes, go ahead",
    history: paidApprovalHistory,
    activeWorkflow: { hasPendingPaidApproval: true }
  });
  assert.equal(approval?.intent, "approve");
  assert.equal(approval?.confidence, 0.99);

  const vague = resolveDeterministicConversationContinuation({
    message: "okay",
    history: paidApprovalHistory,
    activeWorkflow: { hasPendingPaidApproval: true }
  });
  assert.equal(vague, null, "a vague acknowledgement must not authorize paid generation");
});


test("a complete cross-device Signal in the Fog brief bypasses unnecessary platform clarification", () => {
  const brief = "I want to make a little adventure game called Signal in the Fog. You play as a person who gets stranded on a misty island. I want to walk around, find three pieces of a broken radio signal, solve a puzzle in the island environment, and open the lighthouse gate. Please make it into a real game I can play on my phone or computer. Give me simple controls, tell me what to do, let me restart, and save my progress. Please build the game now rather than just giving me ideas or a design document.";
  const operation = buildDeterministicGameCreationOperation(brief, { studioId: "games" });
  assert.equal(operation?.studioId, "games");
  assert.equal(operation?.operation, "create_game");
  assert.equal(operation?.parameters?.title, "Signal in the Fog");
  assert.deepEqual(operation?.parameters?.targetPlatforms, ["browser"]);
  assert.equal(operation?.parameters?.genre, "adventure");
  assert.match(operation?.parameters?.controls, /on-screen arrow buttons.*WASD/i);
  assert.match(operation?.parameters?.controls, /Tap Interact.*Space\/Enter/i);
  assert.equal(operation?.parameters?.controlScheme, "touch-and-keyboard");
  assert.equal(operation?.parameters?.creatorDirected, true);
  assert.equal(operation?.parameters?.originalBrief, brief);
});
