import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
const twoD = await readFile(new URL("../src/studios/GameStudioEngine.js", import.meta.url), "utf8");
const threeD = await readFile(new URL("../src/studios/Game3DEngine.js", import.meta.url), "utf8");
const lanTransport = await readFile(new URL("../src/studios/GameLanMultiplayer.js", import.meta.url), "utf8");

test("Game Studio exposes offline LAN offer/answer pairing without the online room server", () => {
  assert.match(workspace, /Create LAN host offer/);
  assert.match(workspace, /Create guest answer/);
  assert.match(workspace, /Accept guest answer/);
  assert.match(workspace, /createGameLanHost/);
  assert.match(workspace, /createGameLanGuest/);
  assert.match(lanTransport, /iceServers: \\[\\]/);
});

test("LAN remote input packets are understood by both standard 2D and 3D game runtimes", () => {
  assert.match(twoD, /NYX_GAME_REMOTE_INPUT/);
  assert.match(threeD, /NYX_GAME_REMOTE_INPUT/);
  assert.match(workspace, /NYX_GAME_REMOTE_INPUT/);
});
