import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { createGameHtml, GAME_MODES } from "../src/studios/GameStudioEngine.js";
import { createInstructionDrivenGameHtml } from "../src/studios/GameInstructionRuntime.js";
import { createSubwayEscapeGameHtml } from "../src/studios/SubwayEscapeGame.js";
import { createGame3DHtml } from "../src/studios/Game3DEngine.js";

const cases = [
  ...GAME_MODES.filter(({ id }) => id !== "custom").map(({ id }) => [`built-in mode: ${id}`, () => createGameHtml({ title: `Smoke: ${id}`, mode: id })]),
  ["creator-directed brief", () => createInstructionDrivenGameHtml({
    title: "Smoke: Creator Directed",
    brief: "Explore a ruined station, collect the access key, avoid the guard and reach the exit.",
    genres: ["horror"],
    gameDesign: { world: "Ruined station", entities: [
      { id: "guard", name: "Guard", kind: "enemy", x: 600, y: 240 },
      { id: "key", name: "Access key", kind: "item", x: 250, y: 250 },
      { id: "exit", name: "Exit", kind: "goal", x: 850, y: 440 }
    ], objectives: ["Collect the access key", "Reach the exit"] }
  })],
  ["Subway Escape Level 1", () => createSubwayEscapeGameHtml()]
];

test("custom mode refuses to generate without an explicit genre engine", () => {
  assert.throws(() => createGameHtml({ title: "Smoke: Missing Genre", mode: "custom" }), /dedicated genre engine/);
});

test("generated 2D games execute in Chromium at desktop and mobile sizes", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [name, build] of cases) {
      const html = build();
      for (const viewport of [{ width: 390, height: 844, isMobile: true, hasTouch: true }, { width: 1280, height: 800, isMobile: false, hasTouch: false }]) {
      const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height }, isMobile: viewport.isMobile, hasTouch: viewport.hasTouch });
      const pageErrors = [];
      page.on("pageerror", error => pageErrors.push(error.stack || error.message));
      await page.setContent(html, { waitUntil: "load" });
      await page.waitForTimeout(120);
      const result = await page.evaluate(() => {
        const canvas = document.querySelector("canvas");
        if (!canvas) return { hasCanvas: false, hasMain: Boolean(document.querySelector("main")), hasInteractiveContent: Boolean(document.querySelector("button, input, [role=button]")) };
        const context = canvas.getContext("2d");
        if (!context) return { hasCanvas: true, hasContext: false };
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let visible = 0;
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) visible++;
        return { hasCanvas: true, hasContext: true, visiblePixels: visible, width: canvas.width, height: canvas.height };
      });
      if (result.hasCanvas) {
        assert.equal(result.hasContext, true, name + ": 2D context unavailable");
        assert.ok(result.visiblePixels > 0, name + ": canvas did not render a frame");
      } else {
        assert.equal(result.hasMain, true, name + ": game interface missing");
        assert.equal(result.hasInteractiveContent, true, name + ": no interactive game interface rendered");
      }
      assert.deepEqual(pageErrors, [], name + ": browser runtime threw an exception");
      const controls = await page.locator("button").count();
      assert.ok(controls > 0, name + ": no usable controls rendered");
      await page.close();
      }
    }
  } finally {
    await browser.close();
  }
});

test("3D Subway Escape keeps the guard dormant until the brass key is collected", () => {
  const html = createGame3DHtml({
    title: "Subway Escape: Night Shift",
    instructions: "Escape the abandoned subway station and find the brass key.",
    scene: { objects: [{
      id: "subway-guard",
      name: "Human Guard",
      type: "model",
      assetId: "nyx-guard-human.glb",
      x: 12, y: 0, z: 2,
      scaleX: 1, scaleY: 1.8, scaleZ: 1,
      color: "#8b3038",
      solid: false,
      interactive: false
    }] }
  });
  const start = html.indexOf("<script>") + 8;
  const end = html.indexOf("</script>", start);
  const script = html.slice(start, end);
  assert.match(script, /if\(subwayKey\.collected&&gd<subwayGuard\.alertRadius\)/,
    "the guard must not hunt the player before the key pickup triggers the alarm");
  assert.match(script, /if\(subwayKey\.collected&&gd<1\.35&&frame-subwayGuard\.lastAttack>48\)/,
    "the guard must not damage the player before the alarm, and attacks must have a readable cooldown");
  assert.match(script, /Math\.min\(\.09,Math\.max\(0,gd-\.85\)\*\.05\)/,
    "guard pursuit speed must leave the player a fair chance to evade");
});

test("generated 3D game script parses before it can be shipped", () => {
  const html = createGame3DHtml({ title: "3D Preflight" });
  const start = html.indexOf("<script>") + 8;
  const end = html.indexOf("</script>", start);
  assert.ok(start >= 8 && end > start, "3D HTML must include its runtime script");
  assert.doesNotThrow(() => new Function(html.slice(start, end)), "3D runtime script must parse");
});

test("Subway Escape lets a player collect the baton and restore the saved inventory", async () => {
  const html = createSubwayEscapeGameHtml();
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(html);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on("pageerror", error => errors.push(error.stack || error.message));
    await page.goto(`http://127.0.0.1:${address.port}/`, { waitUntil: "load" });
    await page.keyboard.down("ArrowUp");
    await page.waitForTimeout(560);
    await page.keyboard.up("ArrowUp");
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(240);
    await page.keyboard.up("ArrowRight");
    await page.getByRole("button", { name: "INTERACT" }).click();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("nyx.subway-escape-night-shift.level1.v1") || "null"));
    assert.equal(saved?.hasBaton, true, "player should be able to collect the service baton");
    await page.reload();
    await page.waitForTimeout(80);
    await page.locator("#inventory").filter({ hasText: "Baton" }).waitFor();
    assert.deepEqual(errors, [], "Subway Escape must not throw browser errors during movement, interaction or resume");
    await page.close();
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test("Subway Escape uses a thumbstick and labeled play buttons instead of arrow controls", async () => {
  const html = createSubwayEscapeGameHtml();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.setContent(html, { waitUntil: "load" });
    assert.equal(await page.locator("#stick").count(), 1, "mobile movement thumbstick must exist");
    assert.equal(await page.locator("[data-move]").count(), 0, "directional arrow buttons must not be used");
    assert.match(await page.locator("#help").textContent(), /joystick/i, "help must explain the joystick controls");
    for (const id of ["sprint", "sound", "attack", "interact", "pause", "restart"]) {
      assert.ok(await page.locator("#" + id).isVisible(), "missing labeled game control: " + id);
    }
    await page.close();
  } finally {
    await browser.close();
  }
});

test("Subway Escape animates its characters and plays a pickup sound in Chromium", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.setContent(createSubwayEscapeGameHtml(), { waitUntil: "load" });
    await page.evaluate(() => {
      window.__nyxAudioStarts = 0;
      const NativeScheduledSource = window.AudioScheduledSourceNode;
      if (NativeScheduledSource?.prototype) {
        const start = NativeScheduledSource.prototype.start;
        NativeScheduledSource.prototype.start = function (...args) {
          window.__nyxAudioStarts++;
          return start.apply(this, args);
        };
      }
    });
    const sample = () => page.evaluate(() => {
      const context = document.querySelector("#game").getContext("2d");
      return [...context.getImageData(65, 435, 60, 60).data];
    });
    const firstFrame = await sample();
    await page.waitForTimeout(190);
    const secondFrame = await sample();
    assert.notDeepEqual(secondFrame, firstFrame, "player character must visibly animate between frames");

    await page.keyboard.down("ArrowUp");
    await page.waitForTimeout(510);
    await page.keyboard.up("ArrowUp");
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(220);
    await page.keyboard.up("ArrowRight");
    await page.getByRole("button", { name: "INTERACT" }).click();
    await page.locator("#inventory").filter({ hasText: "Baton" }).waitFor();
    const audioStarts = await page.evaluate(() => window.__nyxAudioStarts);
    assert.ok(audioStarts > 0, "collecting the service baton must trigger a real browser audio cue");
    await browser.close();
  } finally {
    await browser.close();
  }
});

test("GPU-skinned imported character renders in WebGL on desktop and Android-sized screens", async () => {
  const encode = values => Buffer.from(new Float32Array(values).buffer).toString("base64");
  const vertices = encode([-.5,0,0, .5,0,0, 0,1,0]);
  const normals = encode([0,0,1, 0,0,1, 0,0,1]);
  const palette = encode(Array.from({ length: 32 * 16 }, (_, index) => index % 5 === 0 ? 1 : 0));
  const weights = encode([1,0,0,0, 1,0,0,0, 1,0,0,0]);
  const indices = encode([31,0,0,0, 31,0,0,0, 31,0,0,0]);
  const html = createGame3DHtml({
    title: "GPU Skinning Browser Verification",
    playerModelAssetId: "human-player-model",
    scene: { objects: [{ id: "live-ik-character", type: "model", assetId: "human-player-model", x: 0, y: 0, z: 0, ikTargets: [{ id: "track-player", chain: ["Root","Joint1","Joint2","Joint3","Joint4","Joint5","Joint6","Joint7","Joint8","Joint9","Joint10","Joint11","Joint12","Joint13","Joint14","Joint15","Joint16","Joint17","Joint18","Joint19","Joint20","Joint21","Joint22","Joint23","Joint24","Joint25","Joint26","Joint27","Joint28","Joint29","Joint30","Joint31"], targetPlayer: true, tolerance: 0.02, iterations: 8 }] }] },
    runtimeAssets: { version: 1, ready: true, errors: [], estimatedBytes: 512, assets: [{
      id: "human-player-model",
      meshes: [{
        vertexCount: 3,
        vertices,
        color: "#ffffff",
        skinning: { boneCount: 32, bones: [{"id":"root","name":"Root","parentIndex":-1,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint1","name":"Joint1","parentIndex":0,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint2","name":"Joint2","parentIndex":1,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint3","name":"Joint3","parentIndex":2,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint4","name":"Joint4","parentIndex":3,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint5","name":"Joint5","parentIndex":4,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint6","name":"Joint6","parentIndex":5,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint7","name":"Joint7","parentIndex":6,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint8","name":"Joint8","parentIndex":7,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint9","name":"Joint9","parentIndex":8,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint10","name":"Joint10","parentIndex":9,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint11","name":"Joint11","parentIndex":10,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint12","name":"Joint12","parentIndex":11,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint13","name":"Joint13","parentIndex":12,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint14","name":"Joint14","parentIndex":13,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint15","name":"Joint15","parentIndex":14,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint16","name":"Joint16","parentIndex":15,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint17","name":"Joint17","parentIndex":16,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint18","name":"Joint18","parentIndex":17,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint19","name":"Joint19","parentIndex":18,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint20","name":"Joint20","parentIndex":19,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint21","name":"Joint21","parentIndex":20,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint22","name":"Joint22","parentIndex":21,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint23","name":"Joint23","parentIndex":22,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint24","name":"Joint24","parentIndex":23,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint25","name":"Joint25","parentIndex":24,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint26","name":"Joint26","parentIndex":25,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint27","name":"Joint27","parentIndex":26,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint28","name":"Joint28","parentIndex":27,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint29","name":"Joint29","parentIndex":28,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint30","name":"Joint30","parentIndex":29,"bindPosition":{"x":0,"y":0,"z":0}},{"id":"joint31","name":"Joint31","parentIndex":30,"bindPosition":{"x":0,"y":0,"z":0}}], vertices, normals, indices, weights, boneMatrices: palette },
        animations: [{ name: "idle", duration: 1, fps: 2, frames: [vertices, vertices], normalFrames: [normals, normals], boneFrames: [palette, palette] }]
      }]
    }] }
  });
  const browser = await chromium.launch({ headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader"] });
  try {
    for (const viewport of [{ width: 390, height: 844, isMobile: true, hasTouch: true }, { width: 1280, height: 800, isMobile: false, hasTouch: false }]) {
      const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height }, isMobile: viewport.isMobile, hasTouch: viewport.hasTouch });
      const errors = [];
      page.on("pageerror", error => errors.push(error.stack || error.message));
      page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
      await page.setContent(html, { waitUntil: "load" });
      await page.waitForTimeout(250);
      const result = await page.evaluate(() => ({
        readiness: window.__NYX_GAME_ASSET_READINESS,
        skinning: window.__NYX_GAME_SKINNING_DIAGNOSTICS,
        glError: document.querySelector("#world")?.getContext("webgl")?.getError(),
        status: document.querySelector("#status")?.textContent
      }));
      assert.equal(result.readiness?.ready, true, "skinned human asset must pass the runtime asset gate");
      assert.ok(result.skinning?.paletteCapacity >= 32, "the device palette must support this 32-bone test rig");
      assert.ok(result.skinning?.gpuMeshes > 0, "the renderer must execute GPU skinning draws for a rig above the former 24-bone ceiling");
      assert.ok(result.skinning?.bonePaletteUploads > 0, "the renderer must upload animated bone matrices");
      assert.ok(result.skinning?.runtimeIKSolves > 0, "the renderer must solve a live gameplay IK target every frame");
      assert.equal(result.skinning?.runtimeIKFailures, 0, "the live IK target must converge in the browser fixture");
      assert.deepEqual(result.skinning?.glErrors || [], [], "GPU skinning WebGL errors by stage: " + JSON.stringify(result.skinning?.glErrors || []));
      assert.equal(result.glError, 0, "GPU skinning must not leave a WebGL error");
      assert.doesNotMatch(result.status || "", /unavailable|failed|error/i);
      assert.deepEqual(errors, [], "GPU skinning must not throw browser errors");
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test("3D game starts a WebGL scene in Chromium on desktop and Android-sized screens", async () => {
  const browser = await chromium.launch({ headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader"] });
  try {
    for (const viewport of [{ width: 390, height: 844, isMobile: true, hasTouch: true }, { width: 1280, height: 800, isMobile: false, hasTouch: false }]) {
      const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height }, isMobile: viewport.isMobile, hasTouch: viewport.hasTouch });
      const errors = [];
      page.on("pageerror", error => errors.push(error.stack || error.message));
      page.on("console", message => { if (message.type() === "error") errors.push("console: " + message.text()); });
      page.on("crash", () => errors.push("page crashed"));
      await page.addInitScript(() => { window.addEventListener("error", event => { const detail = event.error?.stack || `${event.message} at ${event.filename}:${event.lineno}:${event.colno}`; window.__nyxRuntimeErrors = [...(window.__nyxRuntimeErrors || []), detail]; }); window.addEventListener("unhandledrejection", event => { window.__nyxRuntimeErrors = [...(window.__nyxRuntimeErrors || []), event.reason?.stack || String(event.reason)]; }); });
      await page.setContent(createGame3DHtml({ title: "3D Browser Verification" }), { waitUntil: "load" });
      await page.waitForTimeout(180);
      const result = await page.evaluate(() => {
        const canvas = document.querySelector("#world");
        const gl = canvas?.getContext("webgl");
        if (!canvas || !gl) return { hasCanvas: Boolean(canvas), hasWebGL: Boolean(gl), status: document.querySelector("#status")?.textContent };
        const pixels = new Uint8Array(4);
        gl.readPixels(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return { hasCanvas: true, hasWebGL: true, status: document.querySelector("#status")?.textContent, pixels: [...pixels], controls: document.querySelectorAll("button").length, runtimeErrors: window.__nyxRuntimeErrors || [] };
      });
      assert.equal(result.hasCanvas, true, "3D canvas must exist");
      assert.equal(result.hasWebGL, true, "3D WebGL must initialize");
      assert.ok(result.controls >= 5, "3D movement, jump and restart controls must exist");
      assert.doesNotMatch(result.status || "", /WebGL is not available|error|failed/i, "3D runtime must not report an initialization failure");
      assert.deepEqual([...errors, ...(result.runtimeErrors || [])], [], "3D runtime must not throw browser exceptions; runtime diagnostics: " + JSON.stringify(result.runtimeErrors || []));
      await page.close();
    }
  } finally {
    await browser.close();
  }
});


test("Subway Escape enforces the brass-key exit lock and completes Level 1", async () => {
  const gameId = "exit-acceptance";
  const storageKey = "nyx.subway-escape-night-shift.level1.v1." + gameId;
  const html = createSubwayEscapeGameHtml({ gameInstanceId: gameId });
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(html);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on("pageerror", error => errors.push(error.stack || error.message));
    const state = {
      p: { x: 890, y: 520, r: 13, s: 2.7 },
      g: { x: 810, y: 100, r: 17, hp: 4, alert: false, stun: 0, patrol: 0 },
      key: { x: 365, y: 255, taken: false },
      baton: { x: 130, y: 390, taken: true },
      hasKey: false, hasBaton: true, hp: 3, open: false, seconds: 0
    };
    await page.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: storageKey, value: state });
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "load" });
    await page.getByRole("button", { name: "INTERACT" }).click();
    let saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
    assert.equal(saved.open, false, "emergency exit must remain locked without the brass key");
    assert.match(await page.locator("#toast").textContent(), /Exit locked/i);

    state.hasKey = true;
    state.key.taken = true;
    await page.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: storageKey, value: state });
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "load" });
    await page.getByRole("button", { name: "INTERACT" }).click();
    saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
    assert.equal(saved.open, true, "brass key must unlock the emergency exit");
    assert.match(await page.locator("#objective").textContent(), /LEVEL 1 COMPLETE/i);
    assert.deepEqual(errors, [], "exit locking and completion must not throw browser errors");
    await page.close();
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test("Subway Escape baton combat defeats the guard and guard contact reduces health", async () => {
  const gameId = "combat-acceptance";
  const storageKey = "nyx.subway-escape-night-shift.level1.v1." + gameId;
  const html = createSubwayEscapeGameHtml({ gameInstanceId: gameId });
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(html);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.stack || error.message));
    const state = {
      p: { x: 500, y: 300, r: 13, s: 2.7 },
      g: { x: 520, y: 300, r: 17, hp: 4, alert: true, stun: 0, patrol: 0 },
      key: { x: 365, y: 255, taken: false },
      baton: { x: 130, y: 390, taken: true },
      hasKey: false, hasBaton: true, hp: 3, open: false, seconds: 0
    };
    await page.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: storageKey, value: state });
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "load" });
    for (let hit = 0; hit < 4; hit++) {
      await page.locator("#attack").click();
      await page.waitForTimeout(620);
    }
    let saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
    assert.equal(saved.g.hp, 0, "four successful baton strikes must defeat the guard");
    assert.equal(saved.hasBaton, true, "combat must require and preserve the collected baton");

    state.g = { x: 510, y: 300, r: 17, hp: 4, alert: true, stun: 0, patrol: 0 };
    state.p = { x: 500, y: 300, r: 13, s: 2.7 };
    await page.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: storageKey, value: state });
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "load" });
    await page.waitForTimeout(1700);
    saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
    assert.ok(saved.hp < 3, "an alerted guard reaching the player must cause health damage");
    assert.deepEqual(errors, [], "guard combat and damage must not throw browser errors");
    await page.close();
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test("Subway Escape mobile movement controls move the player and save progress", async () => {
  const gameId = "mobile-acceptance";
  const storageKey = "nyx.subway-escape-night-shift.level1.v1." + gameId;
  const html = createSubwayEscapeGameHtml({ gameInstanceId: gameId });
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(html);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on("pageerror", error => errors.push(error.stack || error.message));
    const state = {
      p: { x: 400, y: 400, r: 13, s: 2.7 },
      g: { x: 810, y: 100, r: 17, hp: 4, alert: false, stun: 0, patrol: 0 },
      key: { x: 365, y: 255, taken: false },
      baton: { x: 130, y: 390, taken: false },
      hasKey: false, hasBaton: false, hp: 3, open: false, seconds: 0
    };
    await page.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: storageKey, value: state });
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "load" });
    const stick = page.locator("#stick");
    const bounds = await stick.boundingBox();
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width * .82, bounds.y + bounds.height / 2, { steps: 5 });
    await page.waitForTimeout(420);
    await page.mouse.up();
    await page.waitForTimeout(500);
    const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
    assert.ok(saved.p.x > 400, "mobile right control must move the player");
    assert.deepEqual(errors, [], "mobile controls must not throw browser errors");
    await page.close();
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
