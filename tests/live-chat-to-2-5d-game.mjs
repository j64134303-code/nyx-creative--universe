import { test } from "node:test";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const appUrl = process.env.NYX_E2E_APP_URL || "https://nyx-creative--universe.pages.dev";
const brief = [
  "Create a real playable 2.5D isometric adventure called Signal in the Fog.",
  "The player is a stranded human explorer on a misty island. Build a layered world with visible background, far, world and foreground depth planes, perspective/isometric depth, atmospheric fog, a lighthouse, shoreline, rocks, trees and a radio beacon.",
  "The player must move left and right and move nearer and deeper on the Z axis, with responsive keyboard and touch controls. Include a working interact action, a clear objective tracker, and a meaningful objective to reach and activate the radio beacon.",
  "This must use NYX's actual 2.5D scene blueprint and standalone 2.5D runtime, not a flat 2D canvas, a 3D placeholder, a design document, or a generic template. Build and save the playable game now for Android phone and desktop browser. Include pause, resume, restart and saved progress."
].join(" ");

const waitForAssistant = async (page, previousCount, timeout = 9 * 60 * 1000) => {
  await page.waitForFunction(count => {
    const nodes = [...document.querySelectorAll(".nyx-chat-message.assistant")];
    const body = document.body?.innerText || "";
    const visibleError = [...document.querySelectorAll(".nyx-chat-error")]
      .some(node => node.offsetParent !== null && node.innerText.trim());
    return (nodes.length > count && !document.querySelector(".nyx-chat-typing")) ||
      visibleError ||
      /NYX CORE request failed:|no connected studio executor/i.test(body);
  }, previousCount, { timeout });
  const visibleError = page.locator(".nyx-chat-error:visible").last();
  if (await visibleError.count()) {
    const message = (await visibleError.innerText()).trim();
    if (message) throw new Error("NYX surfaced a chat submission error: " + message);
  }
  const count = await page.locator(".nyx-chat-message.assistant").count();
  if (count > previousCount) return page.locator(".nyx-chat-message.assistant").last().innerText();
  return (await page.locator("body").innerText()).slice(-2000);
};

test("real NYX chat creates, opens and runs a saved 2.5D game", { timeout: 24 * 60 * 1000 }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const page = await context.newPage();
  const supabaseUrl = process.env.NYX_E2E_SUPABASE_URL;
  const anonKey = process.env.NYX_E2E_SUPABASE_ANON_KEY;
  assert.ok(supabaseUrl && anonKey, "Requires isolated E2E Supabase URL and anon key; production credentials are not accepted.");
  const isolatedHost = new URL(supabaseUrl).hostname;
  // The deployed frontend's Supabase URL is intentionally hard-coded to the
  // production project. Redirect that browser traffic to the isolated E2E
  // project and replace the publishable key; never let this test touch prod.
  const appProjectRef = "wjlhqrzaihtsuhuyqcau";
  const appSupabaseHost = appProjectRef + ".supabase.co";
  const networkFailures = [];
  const routedSupabaseRequests = [];
  const appOrigin = new URL(appUrl).origin;
  // Serve the exact checked-out Vite build while keeping a Cloudflare Pages
  // origin. NYX Core intentionally rejects localhost origins in production.
  await context.route(url => url.origin === appOrigin, async route => {
    const requestUrl = new URL(route.request().url());
    const localUrl = "http://127.0.0.1:4173" + requestUrl.pathname + requestUrl.search;
    const response = await route.fetch({ url: localUrl });
    return route.fulfill({ response });
  });
  await context.route(/^https:\/\/[^/]+\.supabase\.co\//, route => {
    const requestUrl = route.request().url();
    const host = new URL(requestUrl).hostname;
    routedSupabaseRequests.push({ host, path: new URL(requestUrl).pathname });
    if (host === appSupabaseHost) {
      const headers = { ...route.request().headers(), apikey: anonKey };
      const redirectedUrl = requestUrl.replace(appSupabaseHost, isolatedHost);
      return route.continue({ url: redirectedUrl, headers });
    }
    if (host === isolatedHost) return route.continue();
    return route.abort("blockedbyclient");
  });
  const coreCalls = [];
  const browserErrors = [];
  page.on("requestfailed", request => networkFailures.push({
    url: request.url(), error: request.failure()?.errorText || "unknown"
  }));
  page.on("pageerror", error => browserErrors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") browserErrors.push("console: " + message.text());
  });
  page.on("response", async response => {
    if (!response.url().includes("/functions/v1/nyx-core")) return;
    let body = null;
    try { body = await response.json(); } catch {}
    coreCalls.push({ status: response.status(), body });
  });
  try {
    const client = createClient(supabaseUrl, anonKey);
    const { data, error } = await client.auth.signInAnonymously();
    assert.equal(Boolean(data?.session?.access_token), true, "Isolated anonymous E2E authentication failed: " + (error?.message || ""));
    // supabase-js derives its browser storage key from the frontend's
    // configured (production) project ref even though requests are redirected.
    const storageKey = "sb-" + appProjectRef + "-auth-token";
    await page.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: storageKey, session: data.session });
    await page.goto(appUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.locator(".nyx-bottom-nav button").filter({ hasText: /^Studios$/i }).click();
    await page.getByRole("heading", { name: "Creative Studios" }).waitFor({ state: "visible", timeout: 30000 });
    await page.locator(".nyx-studio-grid .nyx-studio-card").filter({ hasText: "Game Creation" }).click();
    const composer = page.locator(".nyx-chat-composer textarea").first();
    await composer.waitFor({ state: "visible", timeout: 30000 });
    const before = await page.locator(".nyx-chat-message.assistant").count();
    await composer.fill(brief);
    await page.locator(".nyx-chat-composer button[type='submit']").click();
    let reply;
    try {
      reply = await waitForAssistant(page, before);
    } catch (waitError) {
      const visibleState = (await page.locator("body").innerText().catch(() => "")).slice(-5000);
      throw new Error("NYX chat did not answer. Exact diagnostics: " + JSON.stringify({
        waitError: waitError.message,
        coreCalls: coreCalls.map(call => ({ status: call.status, error: call.body?.error, message: call.body?.message })),
        browserErrors: browserErrors.slice(-30),
        networkFailures: networkFailures.slice(-30),
        routedSupabaseRequests: routedSupabaseRequests.slice(-30),
        visibleState
      }));
    }
    assert.doesNotMatch(reply, /NYX CORE request failed:|no connected studio executor/i, "NYX rejected the creator's 2.5D request: " + reply);
    assert.ok(coreCalls.length && coreCalls.every(call => call.status >= 200 && call.status < 300),
      "The real NYX Core request did not succeed: " + JSON.stringify(coreCalls.map(call => ({ status: call.status, error: call.body?.error }))));
    const plan = [...coreCalls].reverse().map(call => call.body?.data || call.body).find(body => body?.executionPlan);
    assert.ok(plan?.executionPlan, "NYX chat did not return an executable studio plan.");
    const operations = plan.executionPlan.operations || [];
    const gameOperation = operations.find(item => item?.studioId === "games" && item?.operation === "create_game");
    assert.ok(gameOperation, "NYX did not return the required Games create_game operation.");
    const gameParameters = gameOperation.parameters || {};
    const plannedBlueprint = gameParameters.sceneBlueprint || gameParameters.scene_blueprint || gameParameters.gameDesign?.sceneBlueprint;
    assert.ok(plannedBlueprint && plannedBlueprint.version === 1 && plannedBlueprint.dimension === "2.5d", "NYX planner did not author the required versioned 2.5D scene blueprint.");
    assert.ok(Array.isArray(plannedBlueprint.objects) && plannedBlueprint.objects.length >= 10, "NYX planner's scene blueprint is incomplete.");
    assert.ok(gameParameters.assetManifest && typeof gameParameters.assetManifest === "object", "NYX planner omitted its asset manifest.");
    assert.ok(Array.isArray(gameParameters.requiredWorldElements) && gameParameters.requiredWorldElements.length >= 4, "NYX planner omitted the creator-specific required world elements.");
    const plannedImages = gameParameters.assetManifest.assets || [];
    const plannedAudio = gameParameters.assetManifest.audioAssets || [];
    const characterJobs = operations.filter(item => item?.studioId === "characters" && item?.operation === "generate_character");
    const audioOperation = operations.find(item => item?.studioId === "audio" && item?.operation === "create_sound_effect");
    const audioRequests = audioOperation?.parameters?.assetRequests || [];
    assert.ok(plannedImages.length >= 5 || characterJobs.length >= 5, "NYX did not plan the required real player and environment artwork.");
    assert.ok(plannedAudio.length >= 2 || audioRequests.length >= 2, "NYX did not plan separate real ambience and footstep assets.");
    const plannedAudioRoles = new Set([...plannedAudio.flatMap(item => [item.role, ...(item.roles || [])]), ...audioRequests.map(item => item.assetRole)].map(value => String(value || "").toLowerCase()));
    assert.ok(plannedAudioRoles.has("ambience") && plannedAudioRoles.has("footstep"), "NYX did not define both ambience and footstep audio roles.");
    if (characterJobs.length) {
      assert.ok(characterJobs.every(item => item.parameters?.characterBible?.assetRole && item.parameters?.visualPrompt), "A Character Studio image job is missing its NYX-authored role or visual brief.");
      assert.ok((gameOperation.dependsOn || []).some(value => String(value).startsWith("characters")), "Games is not explicitly dependent on Character Studio.");
    }
    if (audioOperation) {
      assert.ok(audioRequests.some(item => item.assetRole === "ambience") && audioRequests.some(item => item.assetRole === "footstep"), "NYX did not plan both required audio roles.");
      assert.ok((gameOperation.dependsOn || []).some(value => String(value).startsWith("audio")), "Games is not explicitly dependent on Audio Production.");
    }
    const assistantText = (await page.locator(".nyx-chat-message.assistant").allInnerTexts()).join("\n");
    assert.ok(operations.some(item => item?.studioId === "games" && item?.operation === "create_game") ||
      /NYX has created an executable Games Studio work order/i.test(assistantText),
      "NYX did not turn the creator's brief into an executable Games Studio order.");

    try {
      await page.waitForFunction(() => {
        const workspace = document.querySelector(".nyx-game-workspace");
        const frame = workspace?.querySelector("iframe.nyx-game-preview");
        const error = workspace?.querySelector(".nyx-game-error")?.innerText?.trim() || document.querySelector(".nyx-chat-error")?.innerText?.trim();
        return Boolean(workspace && frame && frame.srcdoc.length > 1000 &&
          workspace.querySelector('[aria-label="Manual playtest confirmation"]')) || Boolean(error);
      }, null, { timeout: 12 * 60 * 1000 });
    } catch (waitError) {
      const visibleState = (await page.locator("body").innerText().catch(() => "")).slice(-7000);
      throw new Error("NYX did not reach a saved playable 2.5D preview: " + JSON.stringify({
        waitError: waitError?.message || String(waitError),
        coreCalls: coreCalls.map(call => ({ status: call.status, error: call.body?.error, message: call.body?.message })),
        browserErrors: browserErrors.slice(-30),
        networkFailures: networkFailures.slice(-30),
        visibleState
      }));
    }
    const workspace = page.locator(".nyx-game-workspace");
    const workspaceError = await workspace.locator(".nyx-game-error").allInnerTexts().catch(() => []);
    const chatErrors = await page.locator(".nyx-chat-error:visible").allInnerTexts().catch(() => []);
    if (workspaceError.length || chatErrors.length) {
      const visibleState = (await page.locator("body").innerText().catch(() => "")).slice(-5000);
      throw new Error("NYX Games production stopped before the playable preview: " + JSON.stringify({
        gameErrors: workspaceError,
        chatErrors,
        coreCalls: coreCalls.map(call => ({ status: call.status, error: call.body?.error, message: call.body?.message })),
        browserErrors: browserErrors.slice(-30),
        networkFailures: networkFailures.slice(-30),
        visibleState
      }));
    }
    const frameElement = page.locator("iframe.nyx-game-preview");
    const srcdoc = await frameElement.evaluate(frame => frame.srcdoc);
    assert.match(srcdoc, /createGame2_5DScene/, "The saved game did not embed the actual NYX 2.5D scene runtime.");
    assert.match(srcdoc, /createGame2_5DAssetManager/, "The saved game did not embed the 2.5D asset manager.");
    assert.match(srcdoc, /NYX_GAME_STORAGE_SAVE/, "The 2.5D runtime is missing the NYX save bridge.");
    assert.match(srcdoc, /NYX_GAME_STORAGE_LOAD/, "The 2.5D runtime is missing the NYX restore bridge.");
    assert.match(srcdoc, /"dimension":"2\.5d"/, "NYX did not preserve a versioned 2.5D scene blueprint in the saved build.");
    assert.match(srcdoc, /Signal in the Fog/i, "The saved 2.5D game lost the creator's title.");

    const configMatch = srcdoc.match(/const CONFIG=(\{[\s\S]*?\});\s*const canvas=/);
    assert.ok(configMatch, "The saved game did not embed its structured runtime configuration.");
    const config = JSON.parse(configMatch[1]);
    const blueprint = config.blueprint;
    const objects = blueprint.objects || [];
    const imageAssets = config.assetManifest?.assets || [];
    const audioAssets = config.assetManifest?.audioAssets || [];
    const assetIds = new Set(imageAssets.map(asset => String(asset.id)));
    const player = objects.find(object => object.id === blueprint.playerId);
    const objectives = blueprint.objectives || [];
    const objective = objectives.find(item => item.type === "interact");
    const target = objective && objects.find(object => object.id === objective.targetId);
    const environment = objects.map(object => [object.id, object.name, ...(object.tags || [])].join(" ").toLowerCase()).join(" ");
    assert.equal(config.productionQuality?.ok, true, "The actual saved game did not pass NYX's production quality gate.");
    assert.equal(blueprint.version, 1);
    assert.equal(blueprint.dimension, "2.5d");
    for (const layer of ["background", "far", "world", "foreground"]) {
      assert.ok((blueprint.layers || []).some(item => item.id === layer), "Missing required depth plane: " + layer);
    }
    assert.ok(objects.length >= 10, "The generated world is too sparse for production.");
    assert.ok(player?.body?.type === "dynamic" && player?.controller?.enabled !== false, "The human player is missing a working body/controller.");
    assert.ok(player?.payload?.visual?.assetId && assetIds.has(player.payload.visual.assetId), "The human player has no resolved sprite asset.");
    assert.ok(player?.animations?.idle && (player.animations.walk || player.animations.run), "The human player is missing idle/movement animation clips.");
    for (const term of ["lighthouse", "shore", "rock", "tree", "beacon"]) {
      assert.ok(environment.includes(term), "The actual generated world is missing " + term + ".");
    }
    assert.ok(imageAssets.length >= 5, "The world is missing authored image assets.");
    assert.ok(objects.filter(object => object.payload?.visual?.assetId && assetIds.has(object.payload.visual.assetId)).length >= 5, "Too few world objects use resolved authored artwork.");
    assert.ok(audioAssets.length >= 2, "The world is missing its real audio layers.");
    const audioRoles = audioAssets.map(asset => [asset.role, ...(Array.isArray(asset.roles) ? asset.roles : [])].join(" ").toLowerCase());
    assert.ok(audioRoles.some(role => /ambience|ambient|music|wind|rain|ocean/i.test(role)), "The world is missing its verified ambience/music role.");
    assert.ok(audioRoles.some(role => /footstep|step/i.test(role)), "The world is missing its verified footstep role.");
    assert.ok(blueprint.fog?.opacity > 0, "Atmospheric fog is not configured.");
    assert.ok(objects.some(object => object.light?.radius > 0), "The world has no authored radial light source.");
    assert.ok(target?.interactable === true, "The objective does not target a real interactable object.");
    assert.ok(imageAssets.every(asset => asset.id && asset.source), "An image asset has no resolved source.");
    await mkdir("artifacts", { recursive: true });


    const game = page.frameLocator("iframe.nyx-game-preview");
    await game.locator("canvas#world").waitFor({ state: "visible", timeout: 30000 });
    await game.locator("#objectives").waitFor({ state: "visible" });
    await game.locator('[data-action="right"]').waitFor({ state: "visible" });
    await game.locator('[data-action="up"]').waitFor({ state: "visible" });
    await game.locator('[data-action="down"]').waitFor({ state: "visible" });
    await game.locator('[data-action="interact"]').waitFor({ state: "visible" });
    await game.locator("#pause").waitFor({ state: "visible" });
    await game.locator("#restart").waitFor({ state: "visible" });
    await game.locator("#fullscreen").waitFor({ state: "visible" });
    const layout = await game.locator("canvas#world").evaluate(canvas => ({
      width: canvas.getBoundingClientRect().width,
      height: canvas.getBoundingClientRect().height,
      ratio: canvas.getBoundingClientRect().width / canvas.getBoundingClientRect().height
    }));
    assert.ok(layout.width <= 390 && layout.width > 250, "The 2.5D game canvas does not fit a phone viewport: " + JSON.stringify(layout));
    assert.ok(Math.abs(layout.ratio - 16 / 9) < 0.08, "The responsive 2.5D canvas aspect ratio is incorrect.");
    await game.locator("#status").waitFor({ state: "visible" });
    await page.waitForTimeout(1200);
    const initialStatus = await game.locator("#status").innerText();
    assert.doesNotMatch(initialStatus, /Render error/i, "The 2.5D renderer reported an error.");

    await game.locator("canvas#world").screenshot({ path: "artifacts/signal-in-the-fog.png" });
    await game.locator("#pause").click();
    await game.locator("#pause").click();
    await game.locator("#restart").click();

    const playerStart = { x: Number(player.x) || 0, z: Number(player.z) || 0 };
    const targetPosition = { x: Number(target.x) || 0, z: Number(target.z) || 0 };
    const horizontalDelta = targetPosition.x - playerStart.x;
    const depthDelta = targetPosition.z - playerStart.z;
    const holdControl = async (action, durationMs) => {
      if (durationMs < 80) return;
      const button = game.locator('[data-action="' + action + '"]');
      await button.dispatchEvent("pointerdown", { pointerType: "touch", isPrimary: true, pointerId: 1 });
      await page.waitForTimeout(Math.min(10000, durationMs));
      await button.dispatchEvent("pointerup", { pointerType: "touch", isPrimary: true, pointerId: 1 });
    };
    const horizontalSpeed = Math.max(80, Number(player.controller?.speed) || 260);
    const depthSpeed = Math.max(80, Number(player.controller?.depthSpeed) || horizontalSpeed);
    await holdControl(horizontalDelta >= 0 ? "right" : "left", Math.abs(horizontalDelta) / horizontalSpeed * 1000);
    await holdControl(depthDelta >= 0 ? "down" : "up", Math.abs(depthDelta) / depthSpeed * 1000);
    await game.locator('[data-action="interact"]').dispatchEvent("pointerdown", { pointerType: "touch", isPrimary: true, pointerId: 1 });
    await page.waitForTimeout(250);
    await game.locator('[data-action="interact"]').dispatchEvent("pointerup", { pointerType: "touch", isPrimary: true, pointerId: 1 });
    await game.locator(".objective.done").waitFor({ state: "visible", timeout: 10000 });

    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("nyx.game.save.")), null, { timeout: 20000 });
    const saved = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(item => item.startsWith("nyx.game.save."));
      const value = key ? JSON.parse(localStorage.getItem(key) || "null") : null;
      return { key, value };
    });
    assert.ok(saved.value?.scene?.scene?.objects?.length >= 2, "NYX did not persist a structured 2.5D scene save through its project storage bridge.");
    assert.ok(saved.value?.objectives && Array.isArray(saved.value.objectives), "NYX did not persist the 2.5D objective state.");
    assert.ok(saved.value.objectives.some(item => item.completed === true), "Completing the beacon objective did not persist its completed state.");
    await frameElement.evaluate((frame, html) => { frame.srcdoc = html; }, srcdoc);
    await game.locator(".objective.done").waitFor({ state: "visible", timeout: 15000 });
    assert.deepEqual(browserErrors, [], "The live 2.5D creator flow produced uncaught browser errors.");
    const confirmation = workspace.getByRole("button", { name: "I played it from start to finish and it passed" });
    assert.ok(await confirmation.isVisible(), "NYX did not expose the required manual-playtest gate for the exact saved 2.5D build.");
    const diagnostics = { title: "Signal in the Fog", runtime: "NYX Standalone 2.5D", coreCalls: coreCalls.map(call => ({ status: call.status })), layout, savedSceneObjects: saved.value.scene.scene.objects.length, objectives: saved.value.objectives.length, completedObjectives: saved.value.objectives.filter(item => item.completed).length, imageAssets: imageAssets.length, audioAssets: audioAssets.length, browserErrors };
    await page.evaluate(value => localStorage.setItem("nyx.e2e.2_5d.diagnostics", JSON.stringify(value)), diagnostics);
  } finally {
    await browser.close();
  }
});
