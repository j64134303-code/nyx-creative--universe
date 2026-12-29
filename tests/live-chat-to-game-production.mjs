import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";
import { GAME_ENGINE_CONTRACT_VERSION, PRODUCTION_CONTRACT_VERSION } from "../supabase/functions/_shared/nyx-production-contract.js";


const SUPABASE_URL = "https://wjlhqrzaihtsuhuyqcau.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable__cbyLAN0G1m0JbC_uGg5tw_zabom7HQ";

async function listTestUserProjects(client, userId) {
  const { data, error } = await client.from("nyx_projects").select("id").eq("user_id", userId);
  if (error) throw new Error("Could not list isolated test projects: " + error.message);
  return data || [];
}

async function cleanIsolatedTestProjects(client, userId, originalProjectIds) {
  const original = new Set(originalProjectIds);
  const current = await listTestUserProjects(client, userId);
  const createdIds = current.map(project => project.id).filter(id => !original.has(id));
  if (createdIds.length === 0) return { projectsRemoved: 0, storageObjectsRemoved: 0 };

  const { data: assets, error: assetsError } = await client
    .from("nyx_project_assets")
    .select("storage_bucket, storage_path")
    .eq("user_id", userId)
    .in("project_id", createdIds);
  if (assetsError) throw new Error("Could not list test project files: " + assetsError.message);

  const bucketPaths = new Map();
  for (const asset of assets || []) {
    if (!asset.storage_bucket || !asset.storage_path) continue;
    if (!bucketPaths.has(asset.storage_bucket)) bucketPaths.set(asset.storage_bucket, new Set());
    bucketPaths.get(asset.storage_bucket).add(asset.storage_path);
  }

  let storageObjectsRemoved = 0;
  for (const [bucket, paths] of bucketPaths) {
    const uniquePaths = [...paths];
    const { error } = await client.storage.from(bucket).remove(uniquePaths);
    if (error) throw new Error("Storage cleanup failed for isolated test bucket " + bucket + ": " + error.message);
    storageObjectsRemoved += uniquePaths.length;
  }

  const { error: deleteError } = await client.from("nyx_projects")
    .delete().eq("user_id", userId).in("id", createdIds);
  if (deleteError) throw new Error("Could not delete isolated test projects: " + deleteError.message);

  const remaining = await listTestUserProjects(client, userId);
  if (remaining.some(project => createdIds.includes(project.id))) {
    throw new Error("Cleanup verification failed: test-created project records remain.");
  }
  return { projectsRemoved: createdIds.length, storageObjectsRemoved };
}

const appUrl = process.env.NYX_E2E_APP_URL || "https://nyx-creative--universe.pages.dev";
const brief = [
  "Create Subway Escape: Night Shift as a third-person 3D horror survival game for Android and desktop browsers. The camera must follow a visible human survivor through a fully modeled subway station.",
  "Level 1 must be an abandoned underground subway station with dark tunnels, flickering fluorescent lights, platforms and railway tracks.",
  "I am a stranded night-shift worker trying to escape before the station guard catches me. I must find a hidden brass key, collect and use a service baton, survive an aggressive guard ordered to protect the emergency exit, and unlock that exit.",
  "Include a real game world, lively character animation, atmospheric subway sound effects, health and damage, collision, enemy pursuit and attacks, clear objectives, responsive touch and keyboard controls, restart, and save/resume progress.",
  "Build the playable game now. Do not substitute another title, genre, setting, generic adventure, puzzle-only demo, plan, or design document."
].join(" ");

const waitForAssistant = async (page, previousCount, timeout = 90 * 1000, diagnostics = {}) => {
  try {
    await page.waitForFunction((count) => {
      const nodes = [...document.querySelectorAll(".nyx-chat-message.assistant")];
      const body = document.body?.innerText || "";
      const failed = /NYX CORE request failed:|no connected studio executor|NYX has not generated or saved a game because/i.test(body);
      return (nodes.length > count && !document.querySelector(".nyx-chat-typing")) || failed;
    }, previousCount, { timeout });
  } catch (error) {
    const ui = await page.evaluate(() => ({
      assistantCount: document.querySelectorAll(".nyx-chat-message.assistant").length,
      typingVisible: Boolean(document.querySelector(".nyx-chat-typing")),
      composerDisabled: Boolean(document.querySelector(".nyx-chat-composer button[type='submit']")?.disabled),
      gameWorkspaceCount: document.querySelectorAll(".nyx-game-workspace").length,
      bodyTail: (document.body?.innerText || "").slice(-2200),
      url: location.href,
      readyState: document.readyState,
      serviceWorkerController: Boolean(navigator.serviceWorker?.controller)
    })).catch(() => ({ evaluationFailed: true }));
    const pending = [...(diagnostics.pendingRequests || new Map()).entries()].map(([request, startedAt]) => ({
      method: request.method(),
      url: request.url(),
      pendingForMs: Date.now() - startedAt
    })).slice(-20);
    throw new Error(error.message + "; UI diagnostics: " + JSON.stringify(ui) +
      "; pending requests: " + JSON.stringify(pending) +
      "; recent network events: " + JSON.stringify((diagnostics.recentNetworkEvents || []).slice(-30)));
  }
  const count = await page.locator(".nyx-chat-message.assistant").count();
  if (count > previousCount) return page.locator(".nyx-chat-message.assistant").last().innerText();
  return (await page.locator("body").innerText()).slice(-1500);
};

const waitForWorkspace = async (page, timeout = 6 * 60 * 1000) => {
  await page.waitForFunction(() => {
    const workspace = document.querySelector(".nyx-game-workspace");
    const frame = workspace?.querySelector("iframe.nyx-game-preview");
    const manual = workspace?.querySelector('[aria-label="Manual playtest confirmation"]');
    const body = document.body?.innerText || "";
    const errorText = document.querySelector(".nyx-chat-error")?.textContent || "";
    const productionGate = /NYX has not generated or saved a game because/i;
    return Boolean(workspace && frame && frame.srcdoc.length > 500 && manual) ||
      /NYX CORE request failed:|no connected studio executor/i.test(body) ||
      productionGate.test(body) || productionGate.test(errorText);
  }, null, { timeout });
  const body = await page.locator("body").innerText();
  const error = body.match(/NYX CORE request failed:[^\n]*/i)?.[0];
  if (error) throw new Error(error);
  const gateText = (await page.locator(".nyx-chat-error").allTextContents()).join(" ");
  const gate = gateText.match(/NYX has not generated or saved a game because[^\n]*/i)?.[0] ||
    body.match(/NYX has not generated or saved a game because[^\n]*/i)?.[0];
  if (gate) throw new Error("Game Production stopped at its fail-closed engine readiness gate: " + gate);
  const persistedBlocker = (await page.locator(".nyx-chat-message.assistant").allTextContents())
    .find(message => /Game Production stopped before creating or saving a game/i.test(message));
  if (persistedBlocker) throw new Error("NYX safely persisted the Game Production blocker, but no playable game exists yet: " + persistedBlocker);
  const mounted = await page.locator(".nyx-game-workspace iframe.nyx-game-preview").count();
  assert.ok(mounted > 0, "NYX replied but did not mount the actual Game Production preview.");
};

const waitForGameStatus = async (frame, page, pattern, timeout = 7000) => {
  const deadline = Date.now() + timeout;
  let latest = "";
  while (Date.now() < deadline) {
    latest = await frame.locator("#status").innerText();
    if (pattern.test(latest)) return latest;
    await page.waitForTimeout(100);
  }
  const diagnostics = await frame.locator("body").evaluate(body => ({
    status: body.querySelector("#status")?.textContent || "",
    readyState: document.readyState,
    scriptCount: document.scripts.length,
    runtimeStarted: window.__NYX_GAME_RUNTIME_STARTED === true,
    runtimeReady: window.__NYX_GAME_RUNTIME_READY === true,
    runtimeError: window.__NYX_GAME_RUNTIME_ERROR || null,
    subwayMode: window.__NYX_GAME_SUBWAY_MODE ?? null,
    guardModelFound: window.__NYX_GAME_GUARD_MODEL_FOUND ?? null,
    sceneCanvas: Boolean(document.querySelector("#world")), subway: window.__NYX_GAME_SUBWAY_DIAGNOSTICS || null
  }));
  throw new Error("Timed out waiting for game status " + pattern + ". Last status: " + latest + ". Runtime diagnostics: " + JSON.stringify(diagnostics));
};

test("real NYX chat preserves the exact requested Subway Escape horror game identity and playable handoff", { timeout: 24 * 60 * 1000 }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const coreResponses = [];
  const dispatchTrace = [];
  const browserErrors = [];
  const pendingRequests = new Map();
  const recentNetworkEvents = [];
  page.on("request", request => {
    pendingRequests.set(request, Date.now());
    recentNetworkEvents.push({ type: "request", method: request.method(), url: request.url(), navigation: request.isNavigationRequest(), frameUrl: request.isNavigationRequest() ? request.frame().url() : null, redirectedFrom: request.redirectedFrom()?.url() || null });
    if (recentNetworkEvents.length > 80) recentNetworkEvents.shift();
  });
  page.on("framenavigated", frame => { if (frame === page.mainFrame()) { recentNetworkEvents.push({ type: "main-frame-navigation", url: frame.url() }); if (recentNetworkEvents.length > 100) recentNetworkEvents.shift(); } });
  page.on("requestfinished", request => pendingRequests.delete(request));
  page.on("requestfailed", request => {
    pendingRequests.delete(request);
    recentNetworkEvents.push({ type: "requestfailed", method: request.method(), url: request.url(), error: request.failure()?.errorText || "unknown" });
    if (recentNetworkEvents.length > 80) recentNetworkEvents.shift();
  });
  page.on("response", response => {
    recentNetworkEvents.push({ type: "response", status: response.status(), url: response.url() });
    if (recentNetworkEvents.length > 80) recentNetworkEvents.shift();
  });
  let cleanupClient = null;
  let isolatedUserId = null;
  let originalProjectIds = [];
  page.on("pageerror", error => browserErrors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") browserErrors.push(message.text());
    if (message.text().includes("NYX_GAME_DISPATCH_TRACE")) {
      dispatchTrace.push(message.text().slice(0, 1200));
      if (dispatchTrace.length > 80) dispatchTrace.shift();
    }
  });
  page.on("response", async response => {
    if (!response.url().includes("/functions/v1/nyx-core")) return;
    let body = null;
    try { body = await response.json(); } catch {}
    coreResponses.push({ status: response.status(), body });
    console.log("NYX_LIVE_CORE_RESPONSE", JSON.stringify({
      status: response.status(),
      success: body?.success ?? null,
      error: body?.error ?? null,
      provider: body?.provider ?? null,
      model: body?.model ?? null,
      productionStatus: body?.productionStatus ?? null,
      operations: body?.executionPlan?.operations ?? body?.plan?.operations ?? null,
      responseBody: body
    }).slice(0, 12000));
  });

  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
    cleanupClient = supabase;
    const { data, error } = await supabase.auth.signInAnonymously();
    assert.ok(data?.session?.access_token, "Isolated anonymous test sign-in failed: " + (error?.message || "no session"));
    isolatedUserId = data.session.user.id;
    originalProjectIds = (await listTestUserProjects(supabase, isolatedUserId)).map(project => project.id);
    await page.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), {
      key: "sb-wjlhqrzaihtsuhuyqcau-auth-token",
      session: data.session
    });

    await page.goto(appUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
    const studiosNav = page.locator(".nyx-bottom-nav button").filter({ hasText: /^Studios$/i });
    try {
      await studiosNav.waitFor({ state: "visible", timeout: 30000 });
    } catch (error) {
      const diagnostics = await page.evaluate(() => ({
        url: location.href,
        title: document.title,
        readyState: document.readyState,
        bodyText: (document.body?.innerText || "").slice(0, 5000),
        navText: [...document.querySelectorAll("nav")].map(nav => nav.innerText),
        navCount: document.querySelectorAll(".nyx-bottom-nav").length,
        studiosButtonCount: [...document.querySelectorAll("button")].filter(button => /studios/i.test(button.innerText)).length
      })).catch(() => null);
      console.error("NYX live test could not locate the Studios navigation:", JSON.stringify({ diagnostics, browserErrors, recentNetworkEvents: recentNetworkEvents.slice(-30) }));
      throw error;
    }
    await studiosNav.click();
    await page.getByRole("heading", { name: "Creative Studios" }).waitFor({ state: "visible", timeout: 30000 });
    await page.locator(".nyx-studio-grid .nyx-studio-card").filter({ hasText: "Game Creation" }).click({ timeout: 30000 });

    const composer = page.locator(".nyx-chat-composer textarea").first();
    await composer.waitFor({ state: "visible", timeout: 30000 });
    await composer.fill(brief);
    const before = await page.locator(".nyx-chat-message.assistant").count();
    await page.locator(".nyx-chat-composer button[type='submit']").click();
    const reply = await waitForAssistant(page, before, 90 * 1000, { pendingRequests, recentNetworkEvents, browserErrors });
    assert.doesNotMatch(reply, /NYX CORE request failed:|no connected studio executor/i, "NYX Core rejected the creation request.");
    assert.ok(coreResponses.length > 0, "The request never reached the real NYX Core Edge Function.");
    assert.equal(coreResponses.length, 1, "A terminal Game Production readiness blocker must not trigger a duplicate semantic planner request.");
    assert.ok(coreResponses.every(item => item.status >= 200 && item.status < 300), "NYX Core returned a failed HTTP response.");
    const livePlan = coreResponses[0].body?.executionPlan;
    assert.equal(livePlan?.contractVersion, PRODUCTION_CONTRACT_VERSION, "The deployed NYX CORE is stale: its production contract does not match the source branch. Deploy the matching CORE and shared contract before running the Game Production handoff.");
    const liveGameOperation = (livePlan?.operations || []).find(operation => operation.studioId === "games");
    assert.equal(liveGameOperation?.parameters?.gameEngineContractVersion, GAME_ENGINE_CONTRACT_VERSION, "The deployed NYX CORE is routing a stale game-engine contract. Deploy the matching CORE and shared contract before Game Studio execution.");

    console.log("NYX_LIVE_CREATOR_REPLY_DIAGNOSTICS", JSON.stringify({
      reply: String(reply || "").slice(-3500),
      coreResponses: coreResponses.map(item => ({
        status: item.status,
        success: item.body?.success ?? null,
        error: item.body?.error ?? null,
        provider: item.body?.provider ?? null,
        model: item.body?.model ?? null,
        productionStatus: item.body?.productionStatus ?? null,
        operations: item.body?.executionPlan?.operations ?? item.body?.plan?.operations ?? null
      })),
      workspaceCount: await page.locator(".nyx-game-workspace").count(),
      gameResultCount: await page.locator(".nyx-game-chat-result").count(),
      assistantMessages: (await page.locator(".nyx-chat-message.assistant").allInnerTexts()).slice(-4),
      visiblePageTail: (await page.locator("body").innerText()).slice(-4500),
      browserErrors: browserErrors.slice(-15),
      dispatchTrace
    }));
    try {
      await waitForWorkspace(page);
    } catch (workspaceError) {
      console.error("NYX_LIVE_DISPATCH_TRACE_AT_WORKSPACE_TIMEOUT", JSON.stringify({
        dispatchTrace,
        browserErrors: browserErrors.slice(-25),
        pendingRequests: [...pendingRequests.entries()].map(([request, startedAt]) => ({
          method: request.method(), url: request.url(), elapsedMs: Date.now() - startedAt
        })).slice(-20),
        recentNetworkEvents: recentNetworkEvents.slice(-30)
      }));
      throw workspaceError;
    }
    // Capture the post-dispatch state only after the real game workspace is mounted.
    // The earlier creator-reply snapshot is intentionally pre-workspace and must not
    // be mistaken for a stalled ledger claim.
    const ledgerClaimFinished = dispatchTrace.find(entry => entry.includes("stage: ledger-claim-finished"));
    assert.ok(ledgerClaimFinished, "The game workspace mounted, but the browser trace never recorded ledger-claim-finished: " + JSON.stringify(dispatchTrace));
    assert.match(ledgerClaimFinished, /claimed: true/, "The game workspace mounted without a confirmed durable ledger claim: " + ledgerClaimFinished);
    console.log("NYX_LIVE_POST_WORKSPACE_DIAGNOSTICS", JSON.stringify({
      workspaceCount: await page.locator(".nyx-game-workspace").count(),
      gameResultCount: await page.locator(".nyx-game-chat-result").count(),
      ledgerClaimFinished,
      dispatchTrace
    }));
    const chatOnly = await page.locator(".nyx-studio-workspace").evaluate(element => element.classList.contains("nyx-chat-only"));
    assert.equal(chatOnly, true, "The game result should appear in the chat-first creator flow.");
    assert.equal(await page.locator(".nyx-game-chat-result").isVisible(), true, "The playable game result was not handed back into chat.");
    const workspaceText = await page.locator(".nyx-game-workspace").innerText();
    assert.match(workspaceText, /Manual playtest/i, "The saved game must be opened for the required playtest.");
    const frame = page.frameLocator(".nyx-game-preview");
    await frame.locator("canvas#world").waitFor({ state: "visible", timeout: 30000 });
    const runtimeAssetReadiness = await frame.locator("body").evaluate(() => window.__NYX_GAME_ASSET_READINESS || null);
    assert.equal(runtimeAssetReadiness?.ready, true, "The generated 3D scene did not load every required GLB model: " + JSON.stringify(runtimeAssetReadiness));
    assert.deepEqual(runtimeAssetReadiness?.missing || [], [], "The playable runtime is missing one or more generated 3D assets.");
    const gameText = await frame.locator("body").innerText();
    assert.match(gameText, /Subway Escape: Night Shift/i, "NYX substituted the requested title.");
    assert.match(gameText, /WASD|arrow keys/i, "Desktop movement guidance is missing.");
    assert.ok(await frame.locator("#restart").isVisible(), "The 3D game restart control is missing.");

    // Verify the actual 3D build path and the compiled generated assets embedded
    // into the playable document, not the older dedicated 2D Subway runtime.
    const source = await page.locator(".nyx-game-preview").getAttribute("srcdoc");
    assert.match(source, /canvas id="world"/, "NYX did not mount the WebGL 3D runtime.");
    assert.match(source, /getContext\('webgl'/, "The playable handoff is not using WebGL.");
    assert.match(source, /function drawRuntimeModel/, "The 3D runtime has no compiled mesh renderer.");
    assert.match(source, /function drawPlayerCharacter/, "The runtime has no visible human survivor renderer.");
    assert.match(source, /id="nyx-horror-overlay"/, "The production Subway build is missing its 2D cinematic horror layer.");
    assert.match(source, /"id":"north-platform"/, "The authored subway platform was lost before rendering.");
    assert.match(source, /"id":"track-bed"/, "The subway railway geometry was lost before rendering.");
    assert.match(source, /Guard/i, "The guard actor was not added to the scene.");
    assert.match(source, /Ambusher|Mimic/i, "The mimic actor was not added to the scene.");
    assert.match(source, /"animationClip":"walk"|animationClip:moving\?'walk':'idle'/, "The character animation path is missing.");
    assert.doesNotMatch(source, /nyx\.subway-escape-night-shift\.level1\.v1/, "The old 2D Subway runtime was selected instead of the requested 3D game.");
    assert.ok(browserErrors.every(message => !/Uncaught|ReferenceError|TypeError/i.test(message)), "The 3D handoff produced a browser runtime error: " + browserErrors.join(" | "));

    // Play the actual Subway runtime: collect the baton and brass key through
    // movement and interaction, then verify the progress message can restore
    // both pieces of state rather than relying on source-string assertions.
    await page.evaluate(() => {
      window.__nyxSubwayProgress = null;
      window.addEventListener("message", event => {
        if (event.data?.type === "NYX_GAME_PROGRESS" && event.data.payload?.subway) {
          window.__nyxSubwayProgress = event.data.payload;
        }
      });
    });
    // This live run uses an Android-sized touch browser. Drive the game's
    // real on-screen controls inside the iframe instead of page.keyboard,
    // which targets the top-level document and can leave the game window
    // without key events even when its canvas appears focused.
    const touchControl = key => frame.locator('button[data-key="' + key + '"]');
    const move = async (keys, duration) => {
      const controls = keys.map(key => key === "a" ? "TouchLeft" : key === "w" ? "TouchUp" : key === "d" ? "TouchRight" : "TouchDown");
      for (const key of controls) await touchControl(key).dispatchEvent("pointerdown", { pointerId: 1, pointerType: "touch", isPrimary: true });
      await page.waitForTimeout(duration);
      for (const key of controls) await touchControl(key).dispatchEvent("pointerup", { pointerId: 1, pointerType: "touch", isPrimary: true });
    };
    const interact = async () => {
      await touchControl("e").dispatchEvent("pointerdown", { pointerId: 2, pointerType: "touch", isPrimary: true });
      await page.waitForTimeout(120);
      await touchControl("e").dispatchEvent("pointerup", { pointerId: 2, pointerType: "touch", isPrimary: true });
      await page.waitForTimeout(120);
    };
    const approachAndInteract = async pattern => {
      let lastError;
      const targetName = /Baton/i.test(String(pattern)) ? "baton" : "key";
      for (let step = 0; step < 30; step++) {
        const direction = await frame.locator("body").evaluate((body, targetName) => {
          const state = window.__NYX_GAME_SUBWAY_DIAGNOSTICS;
          if (!state?.player || !state?.[targetName]) return [];
          const dx = state[targetName].x - state.player.x;
          const dz = state[targetName].z - state.player.z;
          const yaw = Number(state.cameraYaw) || 0;
          // Convert world-space target direction into the camera-relative
          // local movement axes consumed by readLocalInput().
          const localX = dx * Math.cos(yaw) + dz * Math.sin(yaw);
          const localZ = -dx * Math.sin(yaw) + dz * Math.cos(yaw);
          const keys = [];
          if (localX < -0.12) keys.push("a");
          else if (localX > 0.12) keys.push("d");
          if (localZ < -0.12) keys.push("w");
          else if (localZ > 0.12) keys.push("s");
          return keys;
        }, targetName);
        if (direction.length) await move(direction, 100);
        await interact();
        try { return await waitForGameStatus(frame, page, pattern, 350); }
        catch (error) { lastError = error; }
      }
      throw lastError || new Error("The player could not reach the requested Subway pickup: " + pattern);
    };
    await approachAndInteract(/Baton: ready/);
    try {
      await page.waitForFunction(() => Boolean(window.__nyxSubwayProgress?.subway?.batonCollected), null, { timeout: 12000 });
    } catch (error) {
      const parentProgress = await page.evaluate(() => window.__nyxSubwayProgress || null);
      const runtime = await frame.evaluate(() => ({
        lastProgress: window.__NYX_GAME_LAST_PROGRESS || null,
        subwayDiagnostics: window.__NYX_GAME_SUBWAY_DIAGNOSTICS || null,
        statusText: document.body.innerText.slice(0, 2500),
        controls: [...document.querySelectorAll("[data-key]")].map(button => ({
          key: button.dataset.key,
          label: button.innerText,
          disabled: button.disabled
        }))
      })).catch(frameError => ({ inspectionError: String(frameError?.message || frameError) }));
      throw new Error("Baton progress was not observed by the parent page. " +
        JSON.stringify({ parentProgress, runtime }) + " Original wait: " + String(error?.message || error));
    }
    const batonProgress = await page.evaluate(() => window.__nyxSubwayProgress);
    assert.equal(batonProgress.subway.batonCollected, true, "The service baton pickup was not persisted.");
    assert.ok(batonProgress.health > 0, "The player died before the brass-key objective.");
    assert.ok(batonProgress.subway.threats.every(threat => threat.activated === false),
      "Subway threats activated before the player could complete the initial equipment pickup.");

    await approachAndInteract(/Brass key: found/);
    try {
      await page.waitForFunction(() => Boolean(
        window.__nyxSubwayProgress?.subway?.batonCollected &&
        window.__nyxSubwayProgress?.subway?.keyCollected
      ), null, { timeout: 12000 });
    } catch (error) {
      const parentProgress = await page.evaluate(() => window.__nyxSubwayProgress || null);
      const runtime = await frame.evaluate(() => ({
        lastProgress: window.__NYX_GAME_LAST_PROGRESS || null,
        subwayDiagnostics: window.__NYX_GAME_SUBWAY_DIAGNOSTICS || null,
        statusText: document.body.innerText.slice(0, 2500),
        progressFrame: window.__NYX_GAME_LAST_PROGRESS?.frame ?? null
      })).catch(frameError => ({ inspectionError: String(frameError?.message || frameError) }));
      throw new Error("Brass key progress was not observed by the parent page. " +
        JSON.stringify({ parentProgress, runtime }) + " Original wait: " + String(error?.message || error));
    }
    const savedProgress = await page.evaluate(() => window.__nyxSubwayProgress);
    assert.equal(savedProgress.subway.batonCollected, true, "The service baton was not retained in saved progress.");
    assert.equal(savedProgress.subway.keyCollected, true, "The brass key was not retained in saved progress.");
    assert.ok(savedProgress.subway.guard && Number.isFinite(savedProgress.subway.guard.x), "Guard AI state is missing from saved progress.");

    await page.evaluate(() => { window.__nyxSubwayProgress = null; });
    await page.evaluate(payload => {
      document.querySelector(".nyx-game-preview").contentWindow.postMessage({ type: "NYX_GAME_RESTORE_PROGRESS", payload }, "*");
    }, savedProgress);
    await page.waitForFunction(() => Boolean(
      window.__nyxSubwayProgress?.subway?.batonCollected &&
      window.__nyxSubwayProgress?.subway?.keyCollected
    ), null, { timeout: 12000 });
    await waitForGameStatus(frame, page, /Baton: ready.*Brass key: found/);

    // Verify baton combat and the key-locked exit through the same live game
    // state machine, restoring a known nearby encounter without faking a win.
    const combatProgress = {
      ...savedProgress,
      ended: false,
      health: 100,
      player: { ...savedProgress.player, x: savedProgress.subway.guard.x - 2, z: savedProgress.subway.guard.z },
      subway: {
        ...savedProgress.subway,
        keyCollected: true,
        batonCollected: true,
        exitUnlocked: false,
        guard: { ...savedProgress.subway.guard, health: 100, stunUntil: 0, lastAttack: 0 }
      }
    };
    await page.evaluate(() => { window.__nyxSubwayProgress = null; });
    await page.evaluate(payload => {
      document.querySelector(".nyx-game-preview").contentWindow.postMessage({ type: "NYX_GAME_RESTORE_PROGRESS", payload }, "*");
    }, combatProgress);
    // Drive the same visible Attack control used by touch players. A keyboard
    // event sent to the parent page can miss the cross-origin game iframe even
    // when the canvas was focused, so exercise the iframe's real input handler.
    const attackButton = frame.locator('[data-key="f"]');
    await attackButton.evaluate(button => button.dispatchEvent(new PointerEvent("pointerdown", {
      bubbles: true, pointerId: 1, pointerType: "mouse", isPrimary: true
    })));
    // The 3D combat loop applies one baton hit every 12 frames; hold long
    // enough for the five hits required to defeat a full-health guard.
    await page.waitForTimeout(4000);
    await attackButton.evaluate(button => button.dispatchEvent(new PointerEvent("pointerup", {
      bubbles: true, pointerId: 1, pointerType: "mouse", isPrimary: true
    })));
    await waitForGameStatus(frame, page, /Guard: down/, 8000);

    assert.ok(savedProgress.subway.exit && Number.isFinite(savedProgress.subway.exit.x) && Number.isFinite(savedProgress.subway.exit.z), "The generated emergency-exit coordinates were not saved.");
    const lockedExitProgress = {
      ...combatProgress,
      ended: false,
      player: { ...combatProgress.player, x: savedProgress.subway.exit.x, z: savedProgress.subway.exit.z },
      runtimeState: {
        ...combatProgress.runtimeState,
        state: {
          ...combatProgress.runtimeState.state,
          player: { ...combatProgress.runtimeState.state.player, x: savedProgress.subway.exit.x, z: savedProgress.subway.exit.z }
        }
      },
      subway: {
        ...combatProgress.subway,
        keyCollected: false,
        exitUnlocked: false,
        guard: { ...combatProgress.subway.guard, health: 0 }
      }
    };
    await page.evaluate(payload => {
      document.querySelector(".nyx-game-preview").contentWindow.postMessage({ type: "NYX_GAME_RESTORE_PROGRESS", payload }, "*");
    }, lockedExitProgress);
    // Wait until the runtime has applied the restored inventory and status
    // before sending interaction; otherwise the keypress can race the restore.
    await waitForGameStatus(frame, page, /Brass key: missing.*Exit: locked/, 5000);
    await frame.locator("#world").evaluate(canvas => canvas.focus());
    await interact();
    await waitForGameStatus(frame, page, /Emergency exit locked/);

    const exitProgress = {
      ...combatProgress,
      ended: false,
      player: { ...combatProgress.player, x: savedProgress.subway.exit.x, z: savedProgress.subway.exit.z },
      runtimeState: {
        ...combatProgress.runtimeState,
        state: {
          ...combatProgress.runtimeState.state,
          player: { ...combatProgress.runtimeState.state.player, x: savedProgress.subway.exit.x, z: savedProgress.subway.exit.z }
        }
      },
      subway: {
        ...combatProgress.subway,
        keyCollected: true,
        exitUnlocked: false,
        guard: { ...combatProgress.subway.guard, health: 0 }
      }
    };
    await page.evaluate(payload => {
      document.querySelector(".nyx-game-preview").contentWindow.postMessage({ type: "NYX_GAME_RESTORE_PROGRESS", payload }, "*");
    }, exitProgress);
    // Confirm the key and locked exit state are active before unlocking.
    await waitForGameStatus(frame, page, /Brass key: found.*Exit: locked/, 5000);
    await frame.locator("#world").evaluate(canvas => canvas.focus());
    await interact();
    await waitForGameStatus(frame, page, /You escaped the abandoned station\./);



  } finally {
    try {
      if (cleanupClient && isolatedUserId) {
        const cleanup = await cleanIsolatedTestProjects(cleanupClient, isolatedUserId, originalProjectIds);
        console.log("NYX_LIVE_TEST_CLEANUP_VERIFIED", JSON.stringify(cleanup));
      }
    } finally {
      await context.close();
      await browser.close();
    }
  }
});
