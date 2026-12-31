import test from "node:test";
import assert from "node:assert/strict";
import { STUDIO_REGISTRY, getStudio, getStudioCollaborators } from "../src/studios/StudioRegistry.js";
import { normalizeRegisteredStudioId, normalizeRegisteredStudioOperation, normalizePlannerDependencies } from "../supabase/functions/nyx-core/studio-operation-registry.js";

const expectedIds = [
  "film", "music", "books", "voice", "games", "marketing",
  "characters", "audio", "animation", "comedy", "audiobooks", "research"
];

test("NYX exposes exactly twelve unique studios", () => {
  const ids = STUDIO_REGISTRY.map(studio => studio.id);
  assert.equal(STUDIO_REGISTRY.length, 12);
  assert.equal(new Set(ids).size, 12, "studio IDs must be unique");
  assert.deepEqual([...ids].sort(), [...expectedIds].sort());
});

test("Books and Voice registry labels match the official NYX studio names", () => {
  assert.equal(getStudio("books")?.name, "Books & Writing");
  assert.equal(getStudio("voice")?.name, "Storytelling & Voice");
});

test("every studio has a usable identity and capabilities", () => {
  for (const studio of STUDIO_REGISTRY) {
    assert.ok(studio.name?.trim(), studio.id + " needs a name");
    assert.ok(studio.purpose?.trim(), studio.id + " needs a purpose");
    assert.ok(Array.isArray(studio.capabilities) && studio.capabilities.length > 0,
      studio.id + " needs capabilities");
    assert.ok(Array.isArray(studio.collaborators), studio.id + " needs collaborator list");
  }
});

test("every studio collaborator points to a registered studio", () => {
  const ids = new Set(STUDIO_REGISTRY.map(studio => studio.id));
  for (const studio of STUDIO_REGISTRY) {
    for (const collaboratorId of studio.collaborators) {
      assert.ok(ids.has(collaboratorId),
        studio.id + " references missing collaborator " + collaboratorId);
    }
  }
});

test("studio lookup and collaboration lookup are safe", () => {
  assert.equal(getStudio("unknown-studio"), null);
  assert.deepEqual(getStudioCollaborators("unknown-studio"), []);
  for (const id of expectedIds) {
    assert.equal(getStudio(id)?.id, id);
    assert.ok(Array.isArray(getStudioCollaborators(id)));
  }
});


test("all studio label variants normalize to the canonical IDs across Core, dependencies and browser routing", () => {
  const cases = [
    ["Film & Video Studio", "film"],
    ["Music Production Studio", "music"],
    ["Books & Writing Studio", "books"],
    ["Storytelling & Voice Studio", "voice"],
    ["game_creation_studio", "games"],
    ["Game Creation Studio", "games"],
    ["Game Development Studio", "games"],
    ["game development", "games"],
    ["Video Game Development Studio", "games"],
    ["Game Production Studio", "games"],
    ["Marketing Studio", "marketing"],
    ["Character Creation Studio", "characters"],
    ["Audio Production Studio", "audio"],
    ["Animation Studio", "animation"],
    ["Comedy & Entertainment Studio", "comedy"],
    ["Audiobook Production Studio", "audiobooks"],
    ["Research & Discovery Studio", "research"]
  ];
  for (const [label, expected] of cases) {
    assert.equal(normalizeRegisteredStudioId(label), expected, label);
  }
  assert.equal(normalizeRegisteredStudioOperation("game_creation_studio", "continue_development"), "create_game");
  assert.equal(normalizeRegisteredStudioOperation("game development studio", "create_game"), "create_game");
  assert.equal(normalizeRegisteredStudioOperation("games", "initialize_unity_project"), "create_game");
  assert.equal(normalizeRegisteredStudioOperation("games", "initialise_unity_project"), "create_game");
  assert.equal(normalizeRegisteredStudioOperation("games", "initiate_game_project"), "create_game");
  assert.equal(normalizeRegisteredStudioOperation("games", "initiate_project"), "create_game");
  assert.deepEqual(
    normalizePlannerDependencies([{ studioId: "game_creation_studio", operation: "continue_development" }]),
    ["games:create_game"]
  );
  assert.deepEqual(
    normalizePlannerDependencies([{ studioId: "game development studio", operation: "create_game" }]),
    ["games:create_game"]
  );
});
