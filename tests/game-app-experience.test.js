import test from "node:test";
import assert from "node:assert/strict";
import { createGameAppIdentity, buildPortableGameAppHtml } from "../src/studios/GameAppExperience.js";
import { onRequestGet } from "../functions/game-manifest/[assetId].webmanifest.js";
import { onRequestGet as getGameIcon } from "../functions/game-icon/[assetId].svg.js";

test("saved games receive their own app identity and genre-aware contents", () => {
  const racing = createGameAppIdentity({ file_name: "Neon-Rush.html", metadata: { genres: ["racing"] } });
  assert.equal(racing.title, "Neon Rush");
  assert.equal(racing.routes.includes("Garage"), true);
  const puzzle = createGameAppIdentity({ file_name: "The-Quiet-Code.html", metadata: { genres: ["puzzle"] } });
  assert.equal(puzzle.routes.includes("Chapters"), true);
  assert.notEqual(racing.accent, puzzle.accent);
});

test("portable app keeps title menu separate from the live game and embeds the exact saved build", () => {
  const html = "<!doctype html><html><body><main id='game-world'>Exact NYX game</main></body></html>";
  const identity = createGameAppIdentity({ file_name: "Signal-in-the-Fog.html", metadata: { genres: ["adventure"] } });
  const packaged = buildPortableGameAppHtml(html, identity);
  assert.match(packaged, /Signal in the Fog/);
  assert.match(packaged, /id="home"/);
  assert.match(packaged, /id="playArea"/);
  assert.match(packaged, /id="settings"/);
  assert.match(packaged, /srcdoc="/);
  assert.match(packaged, /Exact NYX game/);
  assert.match(packaged, /NYX_GAME_PROGRESS/);
  assert.match(packaged, /NYX_GAME_RESTORE_PROGRESS/);
  assert.match(packaged, /NYX_GAME_EXIT_TO_LIBRARY/);
  assert.match(packaged, /document.getElementById\('play'\)\.onclick=\(\)=>\{resetGame\(\);startGame\(\)\}/);
  assert.match(packaged, /document.getElementById\('continue'\)\.onclick=startGame/);
  assert.match(packaged, /NYX_GAME_RESET_PROGRESS/);
  assert.match(packaged, /if\(pendingRestore\)/);
  assert.match(packaged, /NYX_GAME_PAUSE/);
  assert.match(packaged, /NYX_GAME_RESUME/);
  assert.match(packaged, /NYX_GAME_RESTART/);
});

test("portable app refuses to package missing or non-HTML game output", () => {
  assert.throws(() => buildPortableGameAppHtml("", { title: "Broken" }), /valid saved HTML game/);
  assert.throws(() => buildPortableGameAppHtml("not a game", { title: "Broken" }), /valid saved HTML game/);
});

test("per-game install manifest opens the exact saved game as a standalone app", async () => {
  const request = new Request("https://nyx.example/game-manifest/asset-123.webmanifest?title=Signal%20in%20the%20Fog&initials=SF&accent=%23a78bfa");
  const response = await onRequestGet({ params: { assetId: "asset-123" }, request });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /application\/manifest\+json/);
  const manifest = await response.json();
  assert.equal(manifest.name, "Signal in the Fog");
  assert.equal(manifest.start_url, "/?game=asset-123");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.icons[0].sizes, "192x192");
  assert.match(manifest.icons[0].src, /^\/game-icon\/asset-123\.svg/);
  const iconResponse = await getGameIcon({ params: { assetId: "asset-123" }, request: new Request("https://nyx.example/game-icon/asset-123.svg?initials=SF&accent=%23a78bfa") });
  assert.equal(iconResponse.status, 200);
  assert.match(iconResponse.headers.get("content-type"), /image\/svg\+xml/);
  assert.match(await iconResponse.text(), /SF/);
});

test("per-game install manifest rejects an invalid game identifier", async () => {
  const response = await onRequestGet({ params: { assetId: "" }, request: new Request("https://nyx.example/game-manifest/.webmanifest") });
  assert.equal(response.status, 400);
});
