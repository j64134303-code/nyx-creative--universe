import test from "node:test";
import assert from "node:assert/strict";
import { createGameAdaptationHtml } from "../src/studios/GameAdaptationEngine.js";
import { createGameProjectSpec, assessGameBuildRequirements } from "../src/studios/GameCreationArchitecture.js";
import { STUDIO_REGISTRY } from "../src/studios/StudioRegistry.js";

test("movie, series, song and documentary adaptation requests receive a playable browser story engine", () => {
  for (const brief of [
    "Turn this movie into a playable survival story",
    "Make a television series into a branching interactive adventure",
    "Turn this song into a playable world driven by its emotions",
    "Turn this documentary into an investigative exploration game"
  ]) {
    const spec = createGameProjectSpec({ brief, platforms: ["browser"] });
    const assessment = assessGameBuildRequirements(spec);
    assert.equal(assessment.browserAdaptationStarterAvailable, false);
    assert.equal(assessment.requiresEngineAdapter,true);
    assert.equal(assessment.professionalReady,false);
    assert.equal(assessment.templateFallbackAllowed,false);
    const html = createGameAdaptationHtml({
      title: "Adaptation Test",
      brief: spec.brief,
      sourceType: spec.adaptation.sourceType,
      adaptation: spec.adaptation
    });
    assert.match(html, /<!doctype html>/i);
    assert.match(html, /The crossroads/);
    assert.match(html, /Play another path/);
    assert.match(html, /addEventListener/);
    assert.match(html, /NYX_GAME_PROGRESS/);
    assert.match(html, /NYX_GAME_RESTORE_PROGRESS/);
    assert.match(html, /NYX_GAME_PAUSE/);
    assert.match(html, /NYX_GAME_RESUME/);
    assert.match(html, /NYX_GAME_RESTART/);
    const scriptStart = html.indexOf("<script>") + 8;
    const scriptEnd = html.indexOf("</script>", scriptStart);
    assert.doesNotThrow(() => new Function(html.slice(scriptStart, scriptEnd)));
  }
});

test("adaptation game contains player choices, objectives, inventory traits and multiple endings", () => {
  const html = createGameAdaptationHtml({
    title: "The World We Choose",
    brief: "A dream world where the player discovers its changing rules.",
    sourceType: "personal-imagination"
  });
  assert.match(html, /Explore the surroundings/);
  assert.match(html, /Find a clue that explains what is changing/);
  assert.match(html, /Story traits/);
  assert.match(html, /A future protected/);
  assert.match(html, /The truth changes everything/);
  assert.match(html, /A world rewritten/);
});

test("unlicensed protected-source adaptations show a rights warning while retaining original playable choices", () => {
  const spec = createGameProjectSpec({
    brief: "Turn a famous movie into a playable story",
    sourceTitle: "Protected Movie",
    platforms: ["browser"]
  });
  const html = createGameAdaptationHtml({
    title: "Original Inspired Adventure",
    brief: spec.brief,
    sourceTitle: spec.adaptation.sourceTitle,
    sourceType: spec.adaptation.sourceType,
    adaptation: spec.adaptation
  });
  assert.equal(spec.adaptation.rightsReviewRequired, true);
  assert.match(html, /Confirm adaptation rights before distributing/);
  assert.match(html, /Explore the surroundings/);
});

test("Game Studio planner brief explicitly covers all creative adaptation source families", () => {
  const games = STUDIO_REGISTRY.find(studio => studio.id === "games");
  assert.match(games.purpose, /movies.*songs.*documentaries.*dreams/i);
  assert.ok(games.capabilities.some(item => /Creative Adaptation & Imagination/.test(item)));
  assert.ok(games.capabilities.some(item => /multiple endings/.test(item)));
});

test("adaptation input sanitizer removes control characters, collapses whitespace and strips HTML delimiters", () => {
  const html = createGameAdaptationHtml({
    title: "Clean <script>alert(1)</script> Story",
    brief: "A\u0000 strange\u0001   world with   choices"
  });
  assert.match(html, /Clean script alert\(1\) \/script Story/);
  assert.match(html, /A strange world with choices/);
  assert.doesNotMatch(html, /\u0000|\u0001/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
});

test("adaptation engine uses planner-authored branching scenes instead of a fixed generic story", () => {
  const html = createGameAdaptationHtml({
    title: "The Last Lighthouse",
    brief: "A coastal mystery about a keeper who discovers a signal beneath the sea.",
    scenes: [
      { id: "shore", title: "The Storm Shore", body: "A strange light flashes beneath the waves.", objective: "Choose how to investigate.", choices: [
        { id: "dive", label: "Dive below the lighthouse", next: "depths", effect: "courage", result: "You descend into the dark water." },
        { id: "records", label: "Search the keeper's records", next: "archive", effect: "evidence", result: "You find a hidden map." }
      ] },
      { id: "depths", title: "The Sunken Chamber", body: "An ancient signal machine is still active.", ending: true },
      { id: "archive", title: "The Salt Archive", body: "The records reveal who built the machine.", ending: true }
    ],
    startSceneId: "shore"
  });
  assert.match(html, /The Storm Shore/);
  assert.match(html, /The Sunken Chamber/);
  assert.match(html, /The Salt Archive/);
  assert.match(html, /Dive below the lighthouse/);
  assert.match(html, /Search the keeper's records/);
  assert.match(html, /"startSceneId":"shore"/);
  assert.doesNotMatch(html, /Explore the surroundings/);
  const serialized = createGameAdaptationHtml({
    scenes: JSON.stringify([
      { id: "one", title: "Encoded Opening", choices: [{ id: "continue", label: "Continue", next: "two" }] },
      { id: "two", title: "Encoded Ending", ending: true }
    ])
  });
  assert.match(serialized, /Encoded Opening/);
  assert.match(serialized, /Encoded Ending/);
});
