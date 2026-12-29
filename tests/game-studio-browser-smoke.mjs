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

test("Subway Escape boots as a hybrid 3D WebGL horror game on Android-sized screens", async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on("pageerror", error => errors.push(error.stack || error.message));
    await page.setContent(createSubwayEscapeGameHtml(), { waitUntil: "load" });
    await page.waitForFunction(() => window.__NYX_GAME_RUNTIME_READY === true, null, { timeout: 10000 });
    await page.waitForFunction(() => window.__NYX_GAME_PLAYER_MODEL_FALLBACK === true, null, { timeout: 5000 });
    const state = await page.evaluate(() => ({
      subway: window.__NYX_GAME_SUBWAY_MODE,
      playerFallback: window.__NYX_GAME_PLAYER_MODEL_FALLBACK,
      canvas: Boolean(document.querySelector("#world")),
      webgl: Boolean(document.querySelector("#world")?.getContext("webgl")),
      overlay: Boolean(document.querySelector("#nyx-horror-overlay")),
      controls: [...document.querySelectorAll("[data-key]")].map(button => button.dataset.key)
    }));
    assert.equal(state.subway, true, "the generated runtime must activate its dedicated subway systems");
    assert.equal(state.playerFallback, true, "a visible human player must render without a separately imported rig");
    assert.equal(state.canvas, true);
    assert.equal(state.webgl, true, "the world must render through WebGL");
    assert.equal(state.overlay, true, "2D cinematic horror overlays must be layered over the 3D scene");
    for (const key of ["TouchUp", "TouchLeft", "TouchDown", "TouchRight", "f", "e"]) {
      assert.ok(state.controls.includes(key), "missing touch/gameplay input: " + key);
    }
    assert.deepEqual(errors, [], "the hybrid subway runtime must not throw browser errors");
    const before = await page.evaluate(() => window.__NYX_GAME_SUBWAY_DIAGNOSTICS?.player || null);
    await page.keyboard.down("w");
    await page.waitForTimeout(450);
    await page.keyboard.up("w");
    const after = await page.evaluate(() => window.__NYX_GAME_SUBWAY_DIAGNOSTICS?.player || null);
    assert.ok(before && after && (Math.abs(after.x-before.x)>.05 || Math.abs(after.z-before.z)>.05), "WASD input must move the human survivor in the 3D station");
    await page.close();
  } finally {
    await browser.close();
  }
});

test("Subway Escape keeps the 3D guard, porcelain doll, mimic, crawler and moving train in its scene", () => {
  const html = createSubwayEscapeGameHtml();
  for (const name of ["Night Shift Guard", "Porcelain Doll", "Ambusher Mimic", "Track Crawler", "Abandoned Subway Train"]) {
    assert.ok(html.includes(name), "missing horror actor or environmental object: " + name);
  }
  assert.match(html, /subwayThreats=\[/);
  assert.match(html, /trainCycle/);
  assert.match(html, /dollSceneObject/);
});

test("GPU-skinned imported character renders in WebGL on desktop and Android-sized screens", async () => {
  const encode = values => Buffer.from(new Float32Array(values).buffer).toString("base64");
  const vertices = encode([-.5,0,0, .5,0,0, 0,1,0]);
  const normals = encode([0,0,1, 0,0,1, 0,0,1]);
  const palette = encode(Array.from({ length: 32 * 16 }, (_, index) => index % 5 === 0 ? 1 : 0));
  const reachPaletteValues = Array.from({ length: 32 * 16 }, (_, index) => index % 5 === 0 ? 1 : 0);
  for (let bone = 0; bone < 32; bone++) reachPaletteValues[bone * 16 + 12] = 0.1;
  const reachPalette = encode(reachPaletteValues);
  const weights = encode([1,0,0,0, 1,0,0,0, 1,0,0,0]);
  const indices = encode([31,0,0,0, 31,0,0,0, 31,0,0,0]);
  const boneNames = Array.from({ length: 32 }, (_, index) => index === 0 ? "Root" : "Joint" + index);
  const bones = boneNames.map((name, index) => ({ id: name.toLowerCase(), name, parentIndex: index - 1, bindPosition: { x: index * 0.02, y: 0, z: 0 } }));
  const largeBoneNames = Array.from({ length: 80 }, (_, index) => index === 0 ? "LargeRoot" : "LargeJoint" + index);
  const largeBones = largeBoneNames.map((name, index) => ({ id: name.toLowerCase(), name, parentIndex: index - 1, bindPosition: { x: index * 0.01, y: 0, z: 0 } }));
  const largePalette = encode(Array.from({ length: 80 * 16 }, (_, index) => index % 5 === 0 ? 1 : 0));
  const largeIndices = encode([79,0,0,0, 79,0,0,0, 79,0,0,0]);
  const html = createGame3DHtml({
    title: "GPU Skinning Browser Verification",
    playerModelAssetId: "human-player-model",
    scene: { objects: [{ id: "live-ik-character", type: "model", assetId: "human-player-model", x: 0, y: 0, z: 0, solid: false, animationLayers: [{ clipName: "idle", weight: 0.25 }, { clipName: "reach", weight: 0.75 }], ikTargets: [{ id: "track-player", chain: boneNames, targetPlayer: true, tolerance: 0.02, iterations: 8 }] }, { id: "large-rig-character", type: "model", assetId: "large-rig-model", x: 3, y: 0, z: -5 }] },
    runtimeAssets: { version: 1, ready: true, errors: [], estimatedBytes: 1024, assets: [{
      id: "human-player-model",
      meshes: [{
        vertexCount: 3,
        vertices,
        color: "#ffffff",
        skinning: { boneCount: 32, bones, vertices, normals, indices, weights, boneMatrices: palette },
        animations: [{ name: "idle", duration: 1, fps: 2, frames: [vertices, vertices], normalFrames: [normals, normals], boneFrames: [palette, palette] }, { name: "reach", duration: 1, fps: 2, frames: [vertices, vertices], normalFrames: [normals, normals], boneFrames: [reachPalette, reachPalette] }]
      }]
    }, {
      id: "large-rig-model",
      meshes: [{
        vertexCount: 3,
        vertices,
        color: "#ffffff",
        skinning: { boneCount: 80, bones: largeBones, vertices, normals, indices: largeIndices, weights, boneMatrices: largePalette },
        animations: [{ name: "idle", duration: 1, fps: 2, frames: [vertices, vertices], normalFrames: [normals, normals], boneFrames: [largePalette, largePalette] }]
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
      const initialState = await page.evaluate(() => ({ ikTarget: window.__NYX_GAME_SKINNING_DIAGNOSTICS?.runtimeIKLastTarget, worldTarget: window.__NYX_GAME_SKINNING_DIAGNOSTICS?.runtimeIKLastWorldTarget, playerPosition: window.__NYX_GAME_PLAYER_POSITION, inputDiagnostics: window.__NYX_GAME_INPUT_DIAGNOSTICS, blendSample: window.__NYX_GAME_SKINNING_DIAGNOSTICS?.animationBlendPaletteSample }));
      await page.evaluate(() => window.postMessage({ type: "NYX_GAME_SET_ANIMATION_BLEND", objectId: "live-ik-character", layers: [{ clipName: "idle", weight: 0.5 }, { clipName: "reach", weight: 0.5 }] }, "*"));
      await page.waitForTimeout(100);
      // Exercise the actual Android touch control on mobile and the focused game canvas keyboard path on desktop.
      if (viewport.hasTouch) {
        const moveRight = page.locator('[data-key="TouchRight"]');
        await moveRight.dispatchEvent("pointerdown", { pointerId: 1, pointerType: "touch", isPrimary: true, button: 0 });
        await page.waitForTimeout(450);
        await moveRight.dispatchEvent("pointerup", { pointerId: 1, pointerType: "touch", isPrimary: true, button: 0 });
      } else {
        await page.locator("#world").focus();
        await page.keyboard.down("ArrowRight");
        await page.waitForTimeout(450);
        await page.keyboard.up("ArrowRight");
      }
      await page.waitForTimeout(180);
      const result = await page.evaluate(() => ({
        readiness: window.__NYX_GAME_ASSET_READINESS,
        skinning: window.__NYX_GAME_SKINNING_DIAGNOSTICS,
        glError: document.querySelector("#world")?.getContext("webgl")?.getError(),
        status: document.querySelector("#status")?.textContent,
        modelDispatchTrace: window.__NYX_GAME_MODEL_DISPATCH_TRACE,
        render: window.__NYX_GAME_RENDER_DIAGNOSTICS,
        runtimeError: window.__NYX_GAME_RUNTIME_ERROR,
        playerPosition: window.__NYX_GAME_PLAYER_POSITION
      }));
      assert.equal(result.readiness?.ready, true, "skinned human asset must pass the runtime asset gate");
      assert.ok(result.skinning?.paletteCapacity >= 32, "the device palette must support this 32-bone test rig");
      assert.ok(result.skinning?.gpuMeshes > 0, "the renderer must execute GPU skinning draws for a rig above the former 24-bone ceiling; diagnostics: " + JSON.stringify({gpuMeshes:result.skinning?.gpuMeshes,bakedFallbackMeshes:result.skinning?.bakedFallbackMeshes,bonePaletteUploads:result.skinning?.bonePaletteUploads,paletteCapacity:result.skinning?.paletteCapacity,texturePaletteSupported:result.skinning?.texturePaletteSupported,texturePaletteCapacity:result.skinning?.texturePaletteCapacity,texturePaletteUploads:result.skinning?.texturePaletteUploads,texturePaletteMeshes:result.skinning?.texturePaletteMeshes,allocations:result.skinning?.texturePaletteAllocations,glErrors:result.skinning?.glErrors,modelRenderTrace:result.skinning?.modelRenderTrace,modelDispatchTrace:result.modelDispatchTrace,render:result.render,runtimeError:result.runtimeError}));
      assert.ok(result.skinning?.bonePaletteUploads > 0, "the renderer must upload animated bone matrices");
      if (result.skinning?.texturePaletteSupported && result.skinning?.texturePaletteCapacity >= 80) {
        assert.ok(result.skinning?.texturePaletteUploads > 0, "large rigs must upload their animated bone palette through a float texture when vertex texture sampling is supported; diagnostics: " + JSON.stringify({gpuMeshes:result.skinning?.gpuMeshes,bakedFallbackMeshes:result.skinning?.bakedFallbackMeshes,bonePaletteUploads:result.skinning?.bonePaletteUploads,paletteCapacity:result.skinning?.paletteCapacity,texturePaletteSupported:result.skinning?.texturePaletteSupported,texturePaletteCapacity:result.skinning?.texturePaletteCapacity,texturePaletteUploads:result.skinning?.texturePaletteUploads,texturePaletteMeshes:result.skinning?.texturePaletteMeshes,allocations:result.skinning?.texturePaletteAllocations,glErrors:result.skinning?.glErrors,modelRenderTrace:result.skinning?.modelRenderTrace,modelDispatchTrace:result.modelDispatchTrace,render:result.render,runtimeError:result.runtimeError}));
        assert.ok(result.skinning?.texturePaletteMeshes > 0, "the large imported rig must use the texture-backed palette path");
      } else {
        assert.ok(result.skinning?.bakedFallbackMeshes > 0, "devices without vertex float textures must retain the baked animation fallback for large rigs");
      }
      assert.ok(result.skinning?.runtimeIKSolves > 0, "the renderer must solve a live gameplay IK target every frame");
      assert.ok(result.skinning?.runtimeIKTargetSamples > 0, "the runtime must sample the moving gameplay target");
      assert.ok(Math.hypot((result.playerPosition?.x || 0) - (initialState.playerPosition?.x || 0), (result.playerPosition?.y || 0) - (initialState.playerPosition?.y || 0), (result.playerPosition?.z || 0) - (initialState.playerPosition?.z || 0)) > 0.01, "the player input must move the runtime character; diagnostics: " + JSON.stringify({initialState, playerPosition: result.playerPosition, inputDiagnostics: result.inputDiagnostics}));
      assert.ok(Math.hypot((result.skinning?.runtimeIKLastWorldTarget?.x || 0) - (initialState.worldTarget?.x || 0), (result.skinning?.runtimeIKLastWorldTarget?.y || 0) - (initialState.worldTarget?.y || 0), (result.skinning?.runtimeIKLastWorldTarget?.z || 0) - (initialState.worldTarget?.z || 0)) > 0.01, "the IK world target must follow the player after live movement; diagnostics: " + JSON.stringify({ initialState, worldTarget: result.skinning?.runtimeIKLastWorldTarget, localTarget: result.skinning?.runtimeIKLastTarget }));
      assert.ok(result.skinning?.animationBlendUploads > 0, "the renderer must blend multiple animation layers on live frames");
      assert.ok(result.skinning?.animationBlendMessageUpdates > 0, "the live animation blend control message must be accepted");
      assert.ok(Math.abs((initialState.blendSample || 0) - 0.075) < 0.01, "the initial 25/75 animation crossfade must blend the bone palette");
      assert.ok(Math.abs((result.skinning?.animationBlendPaletteSample || 0) - 0.05) < 0.01, "a live parent message must update animation crossfade weights without recompiling the game");
      assert.deepEqual(result.skinning?.animationBlendWeights?.map(layer => layer.weight), [0.5, 0.5]);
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


test("Subway Escape keeps key-gated exit, baton combat and damage in the 3D runtime", () => {
  const html = createSubwayEscapeGameHtml();
  assert.match(html, /if\(subwayKey\.collected\)/, "the emergency exit must require the brass key");
  assert.match(html, /subwayExit\.unlocked=true/, "the brass key must unlock the emergency exit");
  assert.match(html, /if\(attack&&subwayBaton\.collected/, "baton combat must require the collected baton");
  assert.match(html, /runtime\.damagePlayer\(8\)/, "the guard must be able to damage the player");
  assert.match(html, /threat\.object\.visible=true/, "the mimics must appear when the alarm activates");
  assert.match(html, /if\(threat\.health<=0\)threat\.object\.visible=false/, "defeated mimics must disappear");
});

test("Subway Escape mobile and desktop input share the same 3D player movement system", () => {
  const html = createSubwayEscapeGameHtml();
  for (const key of ["TouchUp", "TouchDown", "TouchLeft", "TouchRight"]) {
    assert.ok(html.includes('data-key="' + key + '"'), "missing touch direction: " + key);
  }
  assert.match(html, /keys\.has\('w'\)/);
  assert.match(html, /keys\.has\('ArrowUp'\)/);
  assert.match(html, /emitNetworkKey\(k,true,'touch'\)/);
  assert.match(html, /NYX_GAME_STORAGE_LOAD/);
  assert.match(html, /NYX_GAME_RESTORE_PROGRESS/);
});
