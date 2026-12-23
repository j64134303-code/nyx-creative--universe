import test from "node:test";
import assert from "node:assert/strict";
import { createGameAppIdentity, buildPortableGameAppHtml } from "../src/studios/GameAppExperience.js";

test("saved games receive their own app identity and genre-aware contents", () => {
  const racing = createGameAppIdentity({ file_name: "Neon-Rush.html", metadata: { genres: ["racing"] } });
  assert.equal(racing.title, "Neon-Rush");
  assert.equal(racing.routes.includes("Garage"), true);
  const puzzle = createGameAppIdentity({ file_name: "The-Quiet-Code.html", metadata: { genres: ["puzzle"] } });
  assert.equal(puzzle.routes.includes("Chapters"), true);
  assert.notEqual(racing.accent, puzzle.accent);
});

test("portable app keeps title menu separate from the live game and embeds the exact saved build", () => {
  const html = "<!doctype html><html><body><main id='game-world'>Exact NYX game</main></body></html>";
  const identity = createGameAppIdentity({ file_name: "Signal-in-the-Fog.html", metadata: { genres: ["adventure"] } });
  const packaged = buildPortableGameAppHtml(html, identity);
  assert.match(packaged, /Signal-in-the-Fog/);
  assert.match(packaged, /id="home"/);
  assert.match(packaged, /id="playArea"/);
  assert.match(packaged, /id="settings"/);
  assert.match(packaged, /srcdoc="/);
  assert.match(packaged, /Exact NYX game/);
  assert.match(packaged, /NYX_GAME_PROGRESS/);
  assert.match(packaged, /NYX_GAME_RESTORE_PROGRESS/);
  assert.match(packaged, /NYX_GAME_EXIT_TO_LIBRARY/);
});

test("portable app refuses to package missing or non-HTML game output", () => {
  assert.throws(() => buildPortableGameAppHtml("", { title: "Broken" }), /valid saved HTML game/);
  assert.throws(() => buildPortableGameAppHtml("not a game", { title: "Broken" }), /valid saved HTML game/);
});
