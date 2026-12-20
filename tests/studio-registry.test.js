import test from "node:test";
import assert from "node:assert/strict";
import { STUDIO_REGISTRY, getStudio, getStudioCollaborators } from "../src/studios/StudioRegistry.js";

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
