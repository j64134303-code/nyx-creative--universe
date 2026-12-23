import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/studios/PlayStation.jsx", import.meta.url), "utf8");
const appShell = readFileSync(new URL("../src/studios/GameAppExperience.js", import.meta.url), "utf8");

test("every launched game gets an independent viewport-sized immersive player", () => {
  assert.match(source, /id="nyx-game-player"/);
  assert.match(source, /position:fixed;inset:0/);
  assert.match(source, /height:100dvh/);
  assert.match(source, /position:absolute;inset:0;display:block;width:100%;height:100%/);
  assert.match(source, /buildPortableGameAppHtml/);
  assert.match(appShell, /requestFullscreen/);
  assert.match(appShell, /id="home"/);
  assert.match(appShell, /id="playArea"/);
});

test("the game player keeps the screen clear and offers a return to the library", () => {
  assert.match(source, /document\.body\.style\.overflow = "hidden"/);
  assert.match(source, /NYX_GAME_EXIT_TO_LIBRARY/);
  assert.match(appShell, /EXIT TO NYX/);
  assert.match(source, /void closeGame\(\)/);
});

test("Play Station never installs a hardcoded sample build as a creator-made game", () => {
  assert.doesNotMatch(source, /installCoinQuestBuild|Install complete Coin Quest build|fetch\("\/games\/coin-quest\.html"/);
});
