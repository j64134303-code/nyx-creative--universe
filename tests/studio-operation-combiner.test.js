import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  combineBooksStudioOperations,
  combineGamesStudioOperations
} from "../supabase/functions/nyx-core/studio-operation-registry.js";
import { getStudioExecutionRoute, STUDIO_DOCUMENT_OPERATIONS } from "../src/studios/StudioExecutionPipeline.js";

test("Books keeps cover briefs and generic documents on their document executor", () => {
  const source = [
    { studioId: "books", operation: "write_book", parameters: { title: "A Book" } },
    { studioId: "books", operation: "create_cover_brief", parameters: { title: "A Book" } },
    { studioId: "books", operation: "create_document", parameters: { title: "Proposal" } }
  ];
  const result = combineBooksStudioOperations(source);
  assert.equal(result.length, 3);
  assert.ok(result.some(item => item.operation === "write_book"));
  assert.ok(result.some(item => item.operation === "create_cover_brief"));
  assert.ok(result.some(item => item.operation === "create_document"));
  assert.equal(getStudioExecutionRoute({ studioId: "books", operation: "create_cover_brief" }).component, "StudioDocumentWorkspace");
  assert.equal(getStudioExecutionRoute({ studioId: "books", operation: "create_document" }).component, "StudioDocumentWorkspace");
});

test("Books still combines multiple manuscript operations without swallowing document work", () => {
  const result = combineBooksStudioOperations([
    { studioId: "books", operation: "write_book", parameters: { title: "A Book" } },
    { studioId: "books", operation: "write_chapter", parameters: { chapterTitle: "Chapter One" } },
    { studioId: "books", operation: "create_cover_brief", parameters: { visualDirection: "woodcut" } }
  ]);
  assert.equal(result.filter(item => item.operation === "write_book").length, 1);
  assert.ok(result.some(item => item.operation === "create_cover_brief"));
  const combined = result.find(item => item.operation === "write_book");
  assert.deepEqual(combined.parameters.requestedOperations.map(item => item.operation), ["write_book", "write_chapter"]);
});

test("Games keeps written concept documents separate from playable game builds", () => {
  const result = combineGamesStudioOperations([
    { studioId: "games", operation: "create_document", parameters: { title: "Game Concept" } },
    { studioId: "games", operation: "create_game", parameters: { title: "Subway Escape" } },
    { studioId: "games", operation: "create_level", parameters: { levelName: "Night Shift" } },
    { studioId: "games", operation: "test_game", parameters: { existingGameAssetId: "saved-game-1" } }
  ]);
  assert.equal(result.length, 2);
  assert.ok(result.some(item => item.operation === "create_document"));
  const build = result.find(item => item.operation === "create_game");
  assert.ok(build);
  assert.deepEqual(build.parameters.requestedOperations.map(item => item.operation), ["create_game", "create_level", "test_game"]);
  assert.equal(getStudioExecutionRoute({ studioId: "games", operation: "create_document" }).component, "GameProductionWorkspace");
});

test("Games still combines level, mechanics and manual playtest with the playable build", () => {
  const result = combineGamesStudioOperations([
    { studioId: "games", operation: "create_game", parameters: { title: "Game" } },
    { studioId: "games", operation: "implement_mechanics", parameters: { mechanics: ["combat"] } },
    { studioId: "games", operation: "test_game", parameters: { existingGameAssetId: "game-1" } }
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].operation, "create_game");
  assert.deepEqual(result[0].parameters.requestedOperations.map(item => item.operation), ["create_game", "implement_mechanics", "test_game"]);
});

test("Film scripts, storyboards and documents use the shared document executor instead of auto-edit", async () => {
  const { STUDIO_DOCUMENT_OPERATIONS } = await import("../src/studios/StudioExecutionPipeline.js");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  for (const operation of ["develop_script", "create_storyboard", "create_document"]) {
    assert.ok(STUDIO_DOCUMENT_OPERATIONS.film.includes(operation));
    assert.equal(getStudioExecutionRoute({ studioId: "film", operation }).component, "StudioDocumentWorkspace");
  }
  assert.match(workspace, /if \(asksForLocalEdit && !isTextOnlyProductionRequest\)/);
  assert.match(workspace, /operation\.studioId !== "film" \|\| isStudioDocumentOperation\(operation\)/);
});

test("standalone Book outlines route to the shared document executor", () => {
 assert.ok(STUDIO_DOCUMENT_OPERATIONS.books.includes("create_outline"));
 assert.equal(getStudioExecutionRoute({ studioId:"books", operation:"create_outline" }).component, "StudioDocumentWorkspace");
});
