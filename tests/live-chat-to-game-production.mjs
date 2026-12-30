import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const appUrl = process.env.NYX_E2E_APP_URL || "https://nyx-creative--universe.pages.dev";
const supabaseUrl = process.env.NYX_E2E_SUPABASE_URL;
const supabaseAnonKey = process.env.NYX_E2E_SUPABASE_ANON_KEY;
const brief = [
  "I want to make a little adventure game called Signal in the Fog. You play as a person who gets stranded on a misty island.",
  "I want to walk around, find three pieces of a broken radio signal, solve a puzzle in the island environment, and open the lighthouse gate.",
  "Please make it into a real game I can play on my phone or computer. Give me simple controls, tell me what to do, let me restart, and save my progress.",
  "Please build the game now rather than just giving me ideas or a design document."
].join(" ");

const waitForAssistant = async (page, previousCount, timeout = 4 * 60 * 1000) => {
  await page.waitForFunction((count) => {
    const nodes = [...document.querySelectorAll(".nyx-chat-message.assistant")];
    const body = document.body?.innerText || "";
    const coreFailure = /NYX CORE request failed:|no connected studio executor/i.test(body);
    return (nodes.length > count && !document.querySelector(".nyx-chat-typing")) || coreFailure;
  }, previousCount, { timeout });
  const assistantCount = await page.locator(".nyx-chat-message.assistant").count();
  if (assistantCount > previousCount) return page.locator(".nyx-chat-message.assistant").last().innerText();
  const body = await page.locator("body").innerText();
  return body.match(/NYX CORE request failed:[^\n]*/i)?.[0] || body.slice(-1500);
};

const waitForWorkspaceMount = async (page, timeout) => {
  try {
    await page.waitForFunction(() => {
      const workspace = document.querySelector(".nyx-game-workspace");
      const iframe = workspace?.querySelector("iframe.nyx-game-preview");
      const manualTest = workspace?.querySelector('[aria-label="Manual playtest confirmation"]');
      const mounted = Boolean(workspace && iframe && iframe.srcdoc.length > 500 && manualTest);
      const body = document.body?.innerText || "";
      return mounted || /NYX CORE request failed:|no connected studio executor/i.test(body);
    }, null, { timeout });
  } catch {}
  return page.evaluate(() => {
    const workspace = document.querySelector(".nyx-game-workspace");
    const iframe = workspace?.querySelector("iframe.nyx-game-preview");
    const manualTest = workspace?.querySelector('[aria-label="Manual playtest confirmation"]');
    const body = document.body?.innerText || "";
    return {
      mounted: Boolean(workspace && iframe && iframe.srcdoc.length > 500 && manualTest),
      error: body.match(/NYX CORE request failed:[^\n]*/i)?.[0] || null
    };
  });
};

const waitForManualPlaytest = async (page, timeout = 3 * 60 * 1000) => {
  await page.waitForFunction(() => {
    const workspace = document.querySelector(".nyx-game-workspace");
    const iframe = workspace?.querySelector("iframe.nyx-game-preview");
    const manualTest = workspace?.querySelector('[aria-label="Manual playtest confirmation"]');
    const body = document.body?.innerText || "";
    return Boolean(workspace && iframe && iframe.srcdoc.length > 500 && manualTest) ||
      /NYX CORE request failed:|no connected studio executor/i.test(body);
  }, null, { timeout });
  const body = await page.locator("body").innerText();
  const error = body.match(/NYX CORE request failed:[^\n]*/i)?.[0];
  if (error) throw new Error(error);
};

test("real NYX chat builds and plays through Signal in the Fog", { timeout: 14 * 60 * 1000, skip: !supabaseUrl || !supabaseAnonKey }, async () => {
  assert.ok(supabaseUrl, "Missing NYX_E2E_SUPABASE_URL. Configure a dedicated preview Supabase project before running this live test.");
  assert.ok(supabaseAnonKey, "Missing NYX_E2E_SUPABASE_ANON_KEY. Configure the preview project publishable/anon key before running this live test.");
  const backendHost = new URL(supabaseUrl).hostname;
  assert.notEqual(backendHost, "wjlhqrzaihtsuhuyqcau.supabase.co", "Refusing to run a creator game-generation test against NYX production Supabase.");
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const coreCalls = [];
  const coreRequests = [];
  const browserErrors = [];
  const progressSamples = [];
  const requestStarts = new Map();
  let progressTimer = null;
  let testSupabase = null;
  let testAccessToken = null;
  let testUserId = null;
  const startedAt = Date.now();
  const captureProgress = async (label = "poll") => {
    try {
      const snapshot = await page.evaluate((label) => {
        const typing = document.querySelector(".nyx-chat-typing");
        const composer = document.querySelector(".nyx-chat-composer textarea");
        const messages = [...document.querySelectorAll(".nyx-chat-message")];
        const assistants = [...document.querySelectorAll(".nyx-chat-message.assistant")];
        const workspace = document.querySelector(".nyx-game-workspace");
        return {
          label,
          elapsedSeconds: Math.round(performance.now() / 1000),
          url: location.href,
          title: document.title,
          nyxThinkingVisible: Boolean(typing),
          thinkingText: typing?.innerText || null,
          composerVisible: Boolean(composer),
          composerDisabled: composer ? composer.disabled : null,
          messageCount: messages.length,
          assistantMessageCount: assistants.length,
          latestAssistantText: assistants.at(-1)?.innerText?.slice(0, 1200) || null,
          gameWorkspaceVisible: Boolean(workspace),
          gameWorkspaceText: workspace?.innerText?.slice(0, 1600) || null,
          gamePreviewVisible: Boolean(workspace?.querySelector("iframe.nyx-game-preview")),
          gamePreviewHtmlLength: workspace?.querySelector("iframe.nyx-game-preview")?.srcdoc?.length || 0,
          manualPlaytestVisible: Boolean(workspace?.querySelector('[aria-label="Manual playtest confirmation"]'))
        };
      }, label);
      progressSamples.push({ capturedAt: new Date().toISOString(), ...snapshot });
    } catch (error) {
      progressSamples.push({ capturedAt: new Date().toISOString(), label, captureError: String(error) });
    }
  };
  const saveProgress = async (reason) => {
    const fs = await import("node:fs/promises");
    await captureProgress(reason);
    await fs.writeFile("/tmp/nyx-live-chat-progress.json", JSON.stringify({
      reason, appUrl, startedAt: new Date(startedAt).toISOString(),
      elapsedSeconds: Math.round((Date.now() - startedAt) / 1000),
      progressSamples, coreRequests, coreCalls, browserErrors
    }, null, 2), "utf8");
  };
  // The node:test timeout alone does not reliably interrupt pending Playwright waits.
  // Close the page before the job deadline so pending waits reject, the finally block
  // runs, and the anonymous E2E account is still removed by the mandatory cleanup.
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(90000);
  const hardWatchdog = setTimeout(async () => {
    try {
      const fs = await import("node:fs/promises");
      await fs.writeFile("/tmp/nyx-live-chat-progress.json", JSON.stringify({
        reason: "hard-watchdog-closed-stalled-browser", appUrl,
        startedAt: new Date(startedAt).toISOString(),
        elapsedSeconds: Math.round((Date.now() - startedAt) / 1000),
        progressSamples, coreRequests, coreCalls, browserErrors,
        outstandingCoreRequests: [...requestStarts.values()].length
      }, null, 2), "utf8");
    } catch (error) {
      console.error("Could not write hard-timeout diagnostics:", String(error));
    }
    await page.close().catch(() => {});
  }, 11 * 60 * 1000);
  hardWatchdog.unref();
  page.on("request", request => {
    if (request.url().includes("/functions/v1/nyx-core")) {
      requestStarts.set(request, Date.now());
      coreRequests.push({ event: "started", at: new Date().toISOString(), method: request.method(), url: request.url() });
    }
  });
  page.on("requestfinished", request => {
    if (requestStarts.has(request)) {
      coreRequests.push({ event: "finished", durationMs: Date.now() - requestStarts.get(request), at: new Date().toISOString() });
      requestStarts.delete(request);
    }
  });
  page.on("requestfailed", request => {
    if (requestStarts.has(request)) {
      coreRequests.push({ event: "failed", durationMs: Date.now() - requestStarts.get(request), failure: request.failure()?.errorText || "unknown", at: new Date().toISOString() });
      requestStarts.delete(request);
    }
  });
  page.on("pageerror", error => browserErrors.push(error.message));
  page.on("console", message => { if (message.type() === "error") browserErrors.push(message.text()); });
  page.on("response", async response => {
    if (response.url().includes("/functions/v1/nyx-core")) {
      let body = null;
      try { body = await response.json(); } catch {}
      coreCalls.push({ status: response.status(), at: new Date().toISOString(), body });
    }
  });

  try {
    testSupabase = createClient(
      supabaseUrl,
      supabaseAnonKey,
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
    const { data: authData, error: authError } = await testSupabase.auth.signInAnonymously();
    assert.equal(Boolean(authData?.session?.access_token), true,
      "Isolated anonymous test sign-in failed. Enable Supabase Anonymous Sign-Ins or provision a dedicated test account. " + (authError?.message || ""));
    testAccessToken = authData.session.access_token;
    testUserId = authData.user.id;
    const auth = { ok: true, userId: authData.user.id };
    const projectRef = new URL(supabaseUrl).hostname.split(".")[0];
    const authStorageKey = `sb-${projectRef}-auth-token`;
    await page.addInitScript(({ key, session }) => {
      localStorage.setItem(key, JSON.stringify(session));
    }, { key: authStorageKey, session: authData.session });
    await page.goto(appUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
    // Follow the same visible navigation path a creator uses from Home.
    // "Game Creation" is a studio card, not a homepage button.
    const studiosNavigation = page.locator(".nyx-bottom-nav button").filter({ hasText: /^Studios$/i });
    await studiosNavigation.waitFor({ state: "visible", timeout: 30000 });
    await studiosNavigation.click();
    await page.getByRole("heading", { name: "Creative Studios" }).waitFor({ state: "visible", timeout: 30000 });
    await page.locator(".nyx-studio-grid .nyx-studio-card").filter({ hasText: "Game Creation" }).click({ timeout: 30000 });
    // Use the actual creator chat composer mounted by StudioWorkspace.
    const composer = page.locator(".nyx-chat-composer textarea").first();
    await composer.waitFor({ state: "visible", timeout: 30000 });
    await composer.fill(brief);
    const assistantBefore = await page.locator(".nyx-chat-message.assistant").count();
    const initialRequestStartedAt = Date.now();
    await page.locator(".nyx-chat-composer button[type='submit']").click();
    await captureProgress("initial-message-submitted");
    progressTimer = setInterval(() => { void saveProgress("heartbeat-waiting-for-initial-reply"); }, 15000);
    const nyxReply = await waitForAssistant(page, assistantBefore, 4 * 60 * 1000);
    clearInterval(progressTimer);
    progressTimer = null;
    const initialResponseSeconds = Math.round((Date.now() - initialRequestStartedAt) / 1000);
    await saveProgress("initial-reply-received");
    if (/NYX CORE request failed:|no connected studio executor/i.test(nyxReply)) {
      throw new Error("NYX Core rejected the creator request before studio execution: " + nyxReply);
    }
    await page.waitForTimeout(300);
    assert.ok(coreCalls.length > 0, "The chat message did not reach the real nyx-core Edge Function.");
    assert.ok(coreCalls.every(call => call.status >= 200 && call.status < 300),
      "NYX CORE returned a failed response: " + JSON.stringify(coreCalls.map(call => ({ status: call.status, error: call.body?.error }))));

    let followUpReply = null;
    let followUpSent = false;
    let followUpReason = null;
    const workspaceWait = await waitForWorkspaceMount(page, initialResponseSeconds >= 90 ? 20000 : 60000);
    if (workspaceWait.error) throw new Error("NYX Core error before Game Production mounted: " + workspaceWait.error);
    if (!workspaceWait.mounted) {
      const followUpComposer = page.locator(".nyx-chat-composer textarea").first();
      await followUpComposer.waitFor({ state: "visible", timeout: 30000 });
      await page.waitForFunction(() => {
        const input = document.querySelector(".nyx-chat-composer textarea");
        return input && !input.disabled && !document.querySelector(".nyx-chat-typing");
      }, null, { timeout: 20000 });
      const followUpBefore = await page.locator(".nyx-chat-message.assistant").count();
      await followUpComposer.fill(
        "Please continue building Signal in the Fog from where you are. Do not restart or replace work already completed. Finish the playable game and show me the actual result."
      );
      await page.locator(".nyx-chat-composer button[type='submit']").click();
      followUpSent = true;
      followUpReason = initialResponseSeconds >= 90
        ? "Initial response was delayed and Game Production had not mounted."
        : "Game Production had not mounted 90 seconds after the initial response.";
      await captureProgress("delayed-follow-up-submitted");
      progressTimer = setInterval(() => { void saveProgress("heartbeat-waiting-for-follow-up-reply"); }, 15000);
      followUpReply = await waitForAssistant(page, followUpBefore, 3 * 60 * 1000);
      clearInterval(progressTimer);
      progressTimer = null;
      await saveProgress("follow-up-reply-received");
      if (/NYX CORE request failed:|no connected studio executor/i.test(followUpReply)) {
        throw new Error("NYX Core rejected the Game Studio follow-up: " + followUpReply);
      }
    }

    assert.ok(coreCalls.length > 0, "The chat message did not reach the real nyx-core Edge Function.");
    assert.ok(coreCalls.every(call => call.status >= 200 && call.status < 300),
      "NYX CORE returned a failed response: " + JSON.stringify(coreCalls.map(call => ({ status: call.status, error: call.body?.error }))));
    const payload = [...coreCalls].reverse().map(call => call.body?.data || call.body).find(data => data?.executionPlan);
    assert.ok(payload?.executionPlan, "NYX's actual response did not include an execution plan.");
    const plannerOperations = Array.isArray(payload.executionPlan.operations) ? payload.executionPlan.operations : [];
    assert.ok(
      plannerOperations.some(operation => operation.studioId === "games" && operation.operation === "create_game"),
      "NYX's planner did not produce the canonical Games create_game operation. A downstream deterministic work order or preview cannot hide an empty planner contract. Plan: " + JSON.stringify(payload.executionPlan)
    );
    // A planner response alone is not proof of production. The durable
    // execution ledger and its linked Project Files asset are checked below.

    await waitForManualPlaytest(page, 3 * 60 * 1000);
    const chatOnlyWasActive = await page.locator(".nyx-studio-workspace").evaluate(element => element.classList.contains("nyx-chat-only"));
    const gameResultVisible = await page.locator(".nyx-game-chat-result").isVisible();
    const chatOnlyStillActive = await page.locator(".nyx-studio-workspace").evaluate(element => element.classList.contains("nyx-chat-only"));
    assert.ok(chatOnlyWasActive && chatOnlyStillActive, "The live creator flow should remain in chat-first mode while showing the result.");
    assert.ok(gameResultVisible, "The playable game result should be visible without leaving chat-only mode.");
    const gameWorkspace = await page.locator(".nyx-game-workspace").innerText();
    assert.ok(gameWorkspace.includes("Manual playtest"), "NYX did not open the saved build for its required playtest.");

    const { data: gameLedgerRows, error: ledgerReadError } = await testSupabase
      .from("nyx_studio_execution_ledger")
      .select("project_id,production_run_id,execution_id,studio_id,operation,status,asset_ids,details,created_at")
      .eq("studio_id", "games")
      .eq("operation", "create_game")
      .gte("created_at", new Date(startedAt).toISOString())
      .order("created_at", { ascending: false })
      .limit(10);
    assert.equal(ledgerReadError, null, "Could not verify the durable Games execution ledger: " + (ledgerReadError?.message || ""));
    const gameLedger = (gameLedgerRows || []).find(row => row.status === "dispatched");
    assert.ok(gameLedger, "The Games Studio never durably claimed create_game and saved it for the required creator playtest. A preview or assistant work-order message cannot substitute for executor execution. Ledger rows: " + JSON.stringify(gameLedgerRows || []));
    assert.ok(Array.isArray(gameLedger.asset_ids) && gameLedger.asset_ids.length > 0,
      "The Games executor did not attach a saved Project Files asset to its execution ledger.");
    assert.equal(
      gameLedger.details?.operationSnapshot?.operation,
      "create_game",
      "The saved execution record does not identify the actual create_game operation."
    );
    const { data: gameAssets, error: gameAssetError } = await testSupabase
      .from("nyx_project_assets")
      .select("id,project_id,studio_id,file_name,metadata")
      .in("id", gameLedger.asset_ids);
    assert.equal(gameAssetError, null, "Could not reopen the saved game asset records: " + (gameAssetError?.message || ""));
    const savedGameAsset = (gameAssets || []).find(asset =>
      asset.studio_id === "games" &&
      asset.metadata?.studioExecutionId === gameLedger.details?.operationSnapshot?.executionId
    );
    assert.ok(savedGameAsset, "The executor ledger does not point to a saved game asset owned by this exact execution.");
    assert.equal(savedGameAsset.metadata?.prototypeOnly, true,
      "This automated test must preserve the prototype status until a creator manually verifies the game.");
    assert.equal(savedGameAsset.metadata?.finishedGame, false,
      "NYX must not label a generated prototype as a finished game before creator playtest.");
    assert.equal(gameLedger.status, "dispatched",
      "A game requiring creator playtest must remain dispatched, not completed, until the creator explicitly verifies it.");
    const gameFrame = page.frameLocator(".nyx-game-preview");
    await gameFrame.locator("canvas#game").waitFor({ state: "visible", timeout: 30000 });
    const gameBody = await gameFrame.locator("body").innerText();
    assert.match(gameBody, /Signal in the Fog/i, "The generated game preview did not retain the creator's title.");
    assert.match(gameBody, /World: Misty island/i, "The generated game replaced its inferred island setting with a generic default world.");
    assert.match(gameBody, /(?:rounded on-screen movement controls|on-screen arrow buttons) or keyboard WASD\/arrow keys/i, "The generated game did not preserve the creator's touch and keyboard movement instructions.");
    assert.match(gameBody, /Tap Interact or press Space\/Enter/i, "The generated game did not provide clear interaction instructions.");
    assert.match(gameBody, /Use Restart to start over/i, "The generated game did not explain how to restart.");
    assert.doesNotMatch(gameBody, /^(?:touch, keyboard|simple walk)$/im, "Generic control labels are not actionable instructions.");
    assert.ok(await gameFrame.locator('[data-key="up"]').isVisible(), "The mobile movement control is not visible.");
    assert.ok(await gameFrame.locator(".movement-pad").isVisible(), "The rounded mobile movement pad is not visible.");
    const movementPadRadius = await gameFrame.locator(".movement-pad").evaluate(element => Number.parseFloat(getComputedStyle(element).borderRadius));
    assert.ok(movementPadRadius >= 18, "The touch movement pad should use rounded, polished controls.");
    assert.ok(await gameFrame.locator("#action").isVisible(), "The simple Interact control is not visible.");
    assert.ok(await gameFrame.locator("#restart").isVisible(), "The simple Restart control is not visible.");
    assert.ok(await gameFrame.locator("#attack").isHidden(), "A non-combat adventure should not show an irrelevant Attack control.");
    assert.ok(await gameFrame.locator('[data-command="follow"]').isHidden(), "A solo adventure should not show irrelevant squad controls.");
    assert.ok(await gameFrame.locator('[data-key="q"]').isHidden(), "A walking adventure should not show irrelevant vertical movement controls.");
    assert.ok(await gameFrame.locator("#glasses").isHidden(), "A simple adventure should not show irrelevant vision tools.");
    assert.ok(await gameFrame.locator("#binoculars").isHidden(), "A simple adventure should not show irrelevant binocular controls.");
    assert.ok(await gameFrame.locator("#nightvision").isHidden(), "A simple adventure should not show irrelevant night-vision controls.");
    assert.ok(await gameFrame.locator("#scan").isHidden(), "A simple adventure should not show irrelevant wall-scan controls.");
    const visibleControlLabels = (await gameFrame.locator(".controls button:visible").allInnerTexts()).map(label => label.trim()).filter(Boolean);
    assert.ok(!visibleControlLabels.some(label => /attack|squad|ascend|descend|hide|glasses|binoculars|night vision|wall scan/i.test(label)),
      "The adventure should expose only the controls its mechanics require. Visible controls: " + visibleControlLabels.join(", "));
    assert.ok(await gameFrame.locator("#action").count(), "The generated game is missing its interact control.");

    const gameSource = await page.locator(".nyx-game-preview").evaluate(iframe => iframe.srcdoc);
    const configMatch = gameSource.match(/const C=(\{[\s\S]*?\}),D=C\.design/);
    assert.ok(configMatch, "The generated game preview did not include its serialized gameplay design.");
    const gameConfig = JSON.parse(configMatch[1]);
    assert.equal(gameConfig.levelCampaign?.title, gameConfig.title, "The default campaign title must inherit the creator game title.");
    const fragments = gameConfig.design.entities
      .filter(entity => entity.kind === "item" && /radio signal fragment/i.test(entity.name))
      .sort((a, b) => a.name.localeCompare(b.name));
    const puzzle = gameConfig.design.entities.find(entity => entity.kind === "switch" && /lighthouse signal puzzle/i.test(entity.name));
    const gate = gameConfig.design.entities.find(entity => entity.kind === "door" && /lighthouse gate/i.test(entity.name));
    assert.equal(fragments.length, 3, "The game must contain all three radio signal fragments.");
    assert.ok(puzzle, "The game is missing its environmental lighthouse puzzle.");
    assert.ok(gate, "The game is missing its lighthouse gate.");
    assert.deepEqual(puzzle.requiresItems, fragments.map(entity => entity.name), "The puzzle must require all three fragments.");
    assert.equal(puzzle.grantsItem, "Lighthouse frequency code");
    assert.equal(gate.requiresItem, "Lighthouse frequency code", "The lighthouse gate must remain locked until the puzzle is solved.");
    assert.equal(gameConfig.design.objectives.length, 5, "The game must expose all five creator objectives.");
    assert.match(gameSource, /MISTY ISLAND/);

    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("nyx.game.save.")), null, { timeout: 20000 });
    const progressKey = await page.evaluate(() => Object.keys(localStorage).find(key => key.startsWith("nyx.game.save.")));
    const readProgress = async () => page.evaluate(key => JSON.parse(localStorage.getItem(key) || "null"), progressKey);
    const initialProgress = await readProgress();
    assert.ok(initialProgress?.player && Number.isFinite(initialProgress.player.x), "The game did not persist an initial player save through NYX's sandbox-safe storage bridge.");
    assert.equal(initialProgress.ended, false, "A newly-created production run must not inherit a completed game session.");
    assert.equal((initialProgress.inventory || []).length, 0, "A fresh game must start with an empty inventory, not stale progress from another run.");
    assert.equal((initialProgress.objectiveDone || []).length, 0, "A fresh game must start with its objectives uncompleted.");
    const startX = initialProgress.player.x;
    const startY = initialProgress.player.y;
    const moveAxis = async (direction, axis, target) => {
      const control = gameFrame.locator('[data-key="' + direction + '"]');
      for (let step = 0; step < 90; step++) {
        const progress = await readProgress();
        const difference = target - progress.player[axis];
        if (Math.abs(difference) < 22) return;
        const before = progress.player[axis];
        const directionSign = Math.sign(difference);
        await control.dispatchEvent("pointerdown");
        await page.waitForTimeout(45);
        await control.dispatchEvent("pointerup");
        await page.waitForFunction(({ key, axis: progressAxis, before: previous, direction }) => {
          try {
            const saved = JSON.parse(localStorage.getItem(key) || "null");
            const current = saved?.player?.[progressAxis];
            return Number.isFinite(current) && (direction > 0 ? current > previous + 1 : current < previous - 1);
          } catch { return false; }
        }, { key: progressKey, axis, before, direction: directionSign }, { timeout: 2500 });
      }
      throw new Error("Movement control " + direction + " could not reach " + axis + "=" + target + ". Latest save: " + JSON.stringify(await readProgress()));
    };
    const moveTo = async entity => {
      const targetX = entity.x + (entity.w || 32) / 2;
      const targetY = entity.y + (entity.h || 32) / 2;
      let progress = await readProgress();
      if (Math.abs(targetX - progress.player.x) > 22) await moveAxis(targetX > progress.player.x ? "right" : "left", "x", targetX);
      progress = await readProgress();
      if (Math.abs(targetY - progress.player.y) > 22) await moveAxis(targetY > progress.player.y ? "down" : "up", "y", targetY);
      progress = await readProgress();
      assert.ok(Math.hypot(targetX - progress.player.x, targetY - progress.player.y) < 45,
        "The player could not reach " + entity.name + " using the real movement controls. Latest save: " + JSON.stringify(progress));
    };
    const interactAndWait = async expectedInventoryItem => {
      await gameFrame.locator("#action").click();
      await page.waitForFunction(({ key, item }) => {
        const progress = JSON.parse(localStorage.getItem(key) || "null");
        return Array.isArray(progress?.inventory) && progress.inventory.includes(item);
      }, { key: progressKey, item: expectedInventoryItem }, { timeout: 15000 });
    };

    for (let index = 0; index < fragments.length; index++) {
      const fragment = fragments[index];
      await moveTo(fragment);
      await interactAndWait(fragment.name);
      const progressAfterFragment = await readProgress();
      assert.ok(progressAfterFragment.objectiveDone.includes(index),
        "Collecting " + fragment.name + " must complete only its matching numbered objective. Progress: " + JSON.stringify(progressAfterFragment));
      const expectedNextObjective = index < 2 ? "Find " + fragments[index + 1].name : "Solve the lighthouse signal puzzle";
      const objectiveText = await gameFrame.locator("#objective").innerText();
      assert.ok(objectiveText.toLowerCase().includes(expectedNextObjective.toLowerCase()),
        "The game must advance to the next creator objective after collecting " + fragment.name + ". Actual: " + objectiveText);
    }
    const savedWithFragments = await readProgress();
    assert.equal(savedWithFragments.inventory.filter(item => /radio signal fragment/i.test(item)).length, 3);
    assert.deepEqual([...savedWithFragments.objectiveDone].sort((a, b) => a - b), [0, 1, 2],
      "The three fragments must complete exactly the first three objectives.");

    await page.locator(".nyx-game-preview").evaluate(iframe => {
      const source = iframe.srcdoc;
      iframe.srcdoc = source;
    });
    await gameFrame.locator("#status").waitFor({ state: "visible", timeout: 30000 });
    let restoredStatus = "";
    for (let attempt = 0; attempt < 30; attempt++) {
      restoredStatus = await gameFrame.locator("#status").innerText();
      if (/Items\s*:?\s*3/.test(restoredStatus)) break;
      await page.waitForTimeout(250);
    }
    assert.match(restoredStatus, /Items\s*:?\s*3/, "Collected fragments did not restore after reloading the game.");
    const restoredObjective = await gameFrame.locator("#objective").innerText();
    assert.match(restoredObjective, /Solve the lighthouse signal puzzle/i, "The game did not restore the next objective.");

    await gameFrame.locator("#restart").click();
    await page.waitForFunction(({ key, x, y }) => {
      const progress = JSON.parse(localStorage.getItem(key) || "null");
      return progress && progress.inventory?.length === 0 && progress.objectiveDone?.length === 0 &&
        Math.abs(progress.player.x - x) < 5 && Math.abs(progress.player.y - y) < 5;
    }, { key: progressKey, x: startX, y: startY }, { timeout: 15000 });
    assert.match(await gameFrame.locator("#objective").innerText(), /Find radio signal fragment 1/i,
      "Restart did not reset the game's objectives.");

    for (const fragment of fragments) {
      await moveTo(fragment);
      await interactAndWait(fragment.name);
    }
    await moveTo(puzzle);
    await interactAndWait("Lighthouse frequency code");
    // The generated game may open the gate immediately when the final puzzle is solved.
    // Do not issue movement or interaction after its own completion state has fired.
    await page.waitForFunction(key => {
      const progress = JSON.parse(localStorage.getItem(key) || "null");
      return progress?.ended === true && progress.objectiveDone?.length === 5;
    }, progressKey, { timeout: 15000 });
    const completedProgress = await readProgress();
    assert.ok(completedProgress.inventory.includes("Lighthouse frequency code"));
    assert.equal(completedProgress.objectiveDone.length, 5);
    assert.equal(completedProgress.ended, true, "Opening the lighthouse gate must finish the adventure.");
    assert.ok(!browserErrors.some(error => /uncaught|typeerror|referenceerror/i.test(error)),
      "Browser runtime errors occurred: " + browserErrors.join("\n"));

    // Continue the same NYX-built game in a desktop-sized viewport and verify keyboard movement.
    await gameFrame.locator("#restart").click();
    await page.waitForFunction(({ key, x, y }) => {
      const progress = JSON.parse(localStorage.getItem(key) || "null");
      return progress && progress.inventory?.length === 0 && progress.objectiveDone?.length === 0 &&
        Math.abs(progress.player.x - x) < 5 && Math.abs(progress.player.y - y) < 5;
    }, { key: progressKey, x: startX, y: startY }, { timeout: 15000 });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(350);
    const desktopCanvas = gameFrame.locator("canvas#game");
    await desktopCanvas.click({ position: { x: 70, y: 270 } });
    await desktopCanvas.focus();
    const desktopStart = await readProgress();
    await desktopCanvas.press("d", { delay: 600 });
    await page.waitForTimeout(450);
    const desktopMoved = await readProgress();
    assert.ok(desktopMoved.player.x > desktopStart.player.x + 15,
      "The same saved game did not respond to desktop WASD movement after the mobile playthrough.");
    const desktopKeyboardMovementVerified = true;

    console.log(JSON.stringify({
      result: "CHAT_TO_PLAYABLE_GAME_FULL_PLAYTHROUGH_VERIFIED",
      testUserId: auth.userId,
      appUrl,
      nyxReply,
      initialResponseSeconds,
      delayedFollowUpSent: followUpSent,
      followUpReason,
      chatOnlyWasActive,
      chatOnlyStillActive,
      gameResultVisibleInChatOnlyMode: gameResultVisible,
      visibleControlLabels,
      followUpReply,
      executionPlan: payload.executionPlan,
      plannerMode: payload.executionPlan.mode,
      plannerOperationCount: plannerOperations.length,
      plannerCreateGameOperationVerified: plannerOperations.some(operation => operation.studioId === "games" && operation.operation === "create_game"),
      gameWorkspace: gameWorkspace.slice(0, 3000),
      gameplay: {
        title: gameConfig.title,
        fragmentsCollected: savedWithFragments.inventory.filter(item => /radio signal fragment/i.test(item)).length,
        progressRestoredAfterIframeReload: /Items\s*:?\s*3/.test(restoredStatus),
        restartResetVerified: true,
        puzzleSolved: completedProgress.inventory.includes("Lighthouse frequency code"),
        lighthouseGateOpened: completedProgress.ended && completedProgress.objectiveDone.length === 5,
        desktopKeyboardMovementVerified,
        manualPlaytestStillAwaitingCreatorConfirmation: true
      },
      coreResponses: coreCalls.map(call => ({ status: call.status, hasPlan: Boolean((call.body?.data || call.body)?.executionPlan) })),
      browserErrors,
      coreRequests,
      progressSamples
    }, null, 2));
    await saveProgress("test-passed");
  } catch (error) {
    if (progressTimer) clearInterval(progressTimer);
    try {
      await saveProgress("test-failed");
      await page.screenshot({ path: "/tmp/nyx-live-chat-failure.png", fullPage: true });
      const fs = await import("node:fs/promises");
      await fs.writeFile("/tmp/nyx-live-chat-failure.html", await page.content(), "utf8");
      await fs.writeFile("/tmp/nyx-live-chat-failure.json", JSON.stringify({
        error: String(error?.stack || error),
        url: page.url(),
        title: await page.title().catch(() => ""),
        bodyText: await page.locator("body").innerText().catch(() => ""),
        coreCalls,
        browserErrors
      }, null, 2), "utf8");
    } catch (diagnosticError) {
      console.error("Could not capture browser diagnostics:", diagnosticError);
    }
    throw error;
  } finally {
    // Stop the browser watchdog before cleanup starts. The previous ordering
    // left an 11-minute timer armed while cleanup/teardown was awaited; if either
    // step stalled, the watchdog closed only the page and could not unblock the
    // pending cleanup or browser-close promise.
    clearTimeout(hardWatchdog);
    if (progressTimer) clearInterval(progressTimer);

    let cleanupFailure = null;
    try {
      if (testAccessToken && testUserId) {
        console.log(JSON.stringify({ cleanup: "STARTED", testUserId }));
        const cleanupResponse = await fetch(`${supabaseUrl}/functions/v1/nyx-e2e-cleanup`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${testAccessToken}`,
            apikey: supabaseAnonKey,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ confirm: "DELETE_THIS_ANONYMOUS_TEST_ACCOUNT" }),
          signal: AbortSignal.timeout(12000)
        });
        const cleanupText = await cleanupResponse.text();
        let cleanupBody = {};
        try { cleanupBody = cleanupText ? JSON.parse(cleanupText) : {}; } catch {}
        if (!cleanupResponse.ok || cleanupBody.deleted !== true || cleanupBody.userId !== testUserId) {
          throw new Error("Mandatory E2E cleanup failed; test account may remain. HTTP " + cleanupResponse.status + ": " + JSON.stringify(cleanupBody));
        }
        console.log(JSON.stringify({ cleanup: "VERIFIED_TEST_ACCOUNT_DELETED", testUserId, removedByBucket: cleanupBody.removedByBucket }));
      }
    } catch (error) {
      cleanupFailure = error;
      console.error("Mandatory E2E cleanup did not complete:", String(error?.stack || error));
    }

    // Teardown is bounded independently. A stuck Playwright close must fail
    // clearly rather than keeping the GitHub Actions runner occupied forever.
    try {
      await Promise.race([
        context.close(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Playwright context close exceeded 10 seconds.")), 10000))
      ]);
    } catch (error) {
      console.error("Playwright context teardown warning:", String(error?.message || error));
    }
    try {
      await Promise.race([
        browser.close(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Playwright browser close exceeded 10 seconds.")), 10000))
      ]);
    } catch (error) {
      console.error("Playwright browser teardown warning:", String(error?.message || error));
    }
    if (cleanupFailure) throw cleanupFailure;
  }
});
