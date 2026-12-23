import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createInstructionDrivenGameHtml } from "../src/studios/GameInstructionRuntime.js";
import { createGameHtml } from "../src/studios/GameStudioEngine.js";

const subwayBrief = "Create Subway Escape: Night Shift as a complete fully playable 2D horror survival game for Android and desktop browsers. Level 1 is an abandoned underground subway station with dark tunnels, flickering fluorescent lights, a brass key, a service baton, an aggressive guard and a locked emergency exit.";

test("creator-directed subway brief selects its named game engine, not the generic city template", () => {
  const html = createGameHtml({ title: "My NYX Game", mode: "custom", brief: subwayBrief, creatorDirected: true, gameInstanceId: "subway-regression" });
  assert.match(html, /<title>Subway Escape: Night Shift<\\/title>/);
  assert.match(html, /PLATFORM 1/);
  assert.match(html, /SERVICE BATON/);
  assert.match(html, /BRASS KEY/);
  assert.match(html, /EMERGENCY EXIT/);
  assert.doesNotMatch(html, /Squad Follow|World: City|My NYX Game/);
});

test("a hostile guard alone never exposes squad commands in the shared instruction runtime", () => {
  const html = createInstructionDrivenGameHtml({ title: "Night Watch", brief: subwayBrief });
  assert.match(html, /data-command="follow" hidden/);
  assert.match(html, /data-command="hold" hidden/);
  assert.match(html, /data-command="defend" hidden/);
  assert.match(html, /data-command="attack" hidden/);
  assert.match(html, /Abandoned (?:underground )?subway station/);
});

test("generic planner titles cannot override a concrete creator title extracted from the brief", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /briefTitle&&\\(!p\\.title[\\s\\S]{0,250}my nyx game/i);
});
