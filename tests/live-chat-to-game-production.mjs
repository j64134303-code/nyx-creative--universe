import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const appUrl = process.env.NYX_E2E_APP_URL || "https://nyx-creative--universe.pages.dev";
const brief = [
  "I want to make a little adventure game called Signal in the Fog. You play as a person who gets stranded on a misty island.",
  "I want to walk around, find three pieces of a broken radio signal, solve a puzzle in the island environment, and open the lighthouse gate.",
  "Please make it into a real game I can play on my phone or computer. Give me simple controls, tell me what to do, let me restart, and save my progress.",
  "Please build the game now rather than just giving me ideas or a design document."
].join(" ");

const waitForAssistant = async (page, previousCount, timeout = 9 * 60 * 1000) => {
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

const verifyStageTwoPlayableBuild = async (page, brief, expectedMarkers) => {
  const mounted = await waitForWorkspaceMount(page, 4 * 60 * 1000);
  assert.equal(mounted.mounted, true, brief.genre + ": the real Game Production workspace did not mount. " + (mounted.error || ""));
  const iframe = page.locator(".nyx-game-workspace iframe.nyx-game-preview");
  const html = await iframe.getAttribute("srcdoc");
  assert.ok(html && html.length > 1000, brief.genre + ": no substantive playable HTML was loaded.");
  assert.ok(html.includes(brief.title), brief.genre + ": creator title was lost in the generated game.");
  for (const marker of expectedMarkers) assert.ok(html.toLowerCase().includes(marker.toLowerCase()), brief.genre + ": generated game is missing its engine marker: " + marker);
  const frame = page.frameLocator(".nyx-game-workspace iframe.nyx-game-preview");
  await frame.locator("body").waitFor({ state: "visible", timeout: 20000 });
  const controls = await frame.locator("button,canvas,[role=button]").count();
  assert.ok(controls > 0, brief.genre + ": generated output has no playable surface or controls.");
  const resumable = (html.includes("NYX_GAME_STORAGE_SAVE") && html.includes("NYX_GAME_STORAGE_LOAD")) || (html.includes("NYX_GAME_PROGRESS") && html.includes("NYX_GAME_RESTORE_PROGRESS"));
  assert.equal(resumable, true, brief.genre + ": generated game has no save-and-restore protocol.");
  assert.equal(await page.locator('[aria-label="Manual playtest confirmation"]').count(), 1, brief.genre + ": manual playtest gate is missing.");
  await frame.locator("button").first().click();
  await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("nyx.game.save.") || key.startsWith("nyx.game.progress.")), null, { timeout: 12000 });
  const savedKeys = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("nyx.game.save.") || key.startsWith("nyx.game.progress.")));
  assert.ok(savedKeys.length > 0, brief.genre + ": gameplay progress was not saved in the project scope.");
  await iframe.evaluate(element => element.contentWindow.location.reload());
  await frame.locator("body").waitFor({ state: "visible", timeout: 20000 });
  const reopenedHtml = await iframe.getAttribute("srcdoc");
  assert.ok(reopenedHtml && reopenedHtml.includes(brief.title), brief.genre + ": saved game did not reopen with its creator title.");
  for (const marker of expectedMarkers) assert.ok(reopenedHtml.toLowerCase().includes(marker.toLowerCase()), brief.genre + ": reopened game lost engine marker: " + marker);
  return { mounted: true, htmlLength: html.length, controls, resumable, savedKeys: savedKeys.length, reopened: true, markers: expectedMarkers };
};

const waitForManualPlaytest = async (page, timeout = 6 * 60 * 1000) => {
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

test("real NYX chat builds and plays through Signal in the Fog", { timeout: 24 * 60 * 1000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const coreCalls = [];
  const coreRequests = [];
  const browserErrors = [];
  const progressSamples = [];
  const requestStarts = new Map();
  let progressTimer = null;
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
    const testSupabase = createClient(
      "https://wjlhqrzaihtsuhuyqcau.supabase.co",
      "sb_publishable__cbyLAN0G1m0JbC_uGg5tw_zabom7HQ"
    );
    const { data: authData, error: authError } = await testSupabase.auth.signInAnonymously();
    assert.equal(Boolean(authData?.session?.access_token), true,
      "Isolated anonymous test sign-in failed. Enable Supabase Anonymous Sign-Ins or provision a dedicated test account. " + (authError?.message || ""));
    const auth = { ok: true, userId: authData.user.id };
    const authStorageKey = "sb-wjlhqrzaihtsuhuyqcau-auth-token";
    await page.addInitScript(({ key, session }) => {
      // The NYX game preview is intentionally sandboxed without same-origin.
      // Seed authentication only in the top-level application frame.
      if (window.top === window) {
        try { localStorage.setItem(key, JSON.stringify(session)); } catch {}
      }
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
    progressTimer = setInterval(() => { void captureProgress("waiting-for-initial-reply"); }, 1000);
    const nyxReply = await waitForAssistant(page, assistantBefore, 9 * 60 * 1000);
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
    const workspaceWait = await waitForWorkspaceMount(page, initialResponseSeconds >= 90 ? 30000 : 90000);
    if (workspaceWait.error) throw new Error("NYX Core error before Game Production mounted: " + workspaceWait.error);
    if (!workspaceWait.mounted) {
      const followUpComposer = page.locator(".nyx-chat-composer textarea").first();
      await followUpComposer.waitFor({ state: "visible", timeout: 30000 });
      await page.waitForFunction(() => {
        const input = document.querySelector(".nyx-chat-composer textarea");
        return input && !input.disabled && !document.querySelector(".nyx-chat-typing");
      }, null, { timeout: 30000 });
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
      progressTimer = setInterval(() => { void captureProgress("waiting-for-follow-up-reply"); }, 1000);
      followUpReply = await waitForAssistant(page, followUpBefore, 4 * 60 * 1000);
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
    const assistantTranscript = (await page.locator(".nyx-chat-message.assistant").allInnerTexts()).join("\\n");
    const deterministicGameWorkOrderVisible = /NYX has created an executable Games Studio work order/i.test(assistantTranscript);
    assert.ok(
      plannerOperations.some(operation => operation?.studioId === "games" && operation?.operation === "create_game") || deterministicGameWorkOrderVisible,
      "A complete creator brief must become an executable Games Studio work order even if the AI planner asks an unnecessary platform question."
    );

    await waitForManualPlaytest(page, 6 * 60 * 1000);
    const chatOnlyWasActive = await page.locator(".nyx-studio-workspace").evaluate(element => element.classList.contains("nyx-chat-only"));
    const gameResultVisible = await page.locator(".nyx-game-chat-result").isVisible();
    const chatOnlyStillActive = await page.locator(".nyx-studio-workspace").evaluate(element => element.classList.contains("nyx-chat-only"));
    assert.ok(chatOnlyWasActive && chatOnlyStillActive, "The live creator flow should remain in chat-first mode while showing the result.");
    assert.ok(gameResultVisible, "The playable game result should be visible without leaving chat-only mode.");
    const gameWorkspace = await page.locator(".nyx-game-workspace").innerText();
    assert.ok(gameWorkspace.includes("Manual playtest"), "NYX did not open the saved build for its required playtest.");
    const gameFrame = page.frameLocator(".nyx-game-workspace iframe.nyx-game-preview");
    await gameFrame.locator("canvas#game").waitFor({ state: "visible", timeout: 30000 });
    await gameFrame.locator(".how-to-play summary").click();
    const gameBody = await gameFrame.locator("body").innerText();
    assert.match(gameBody, /Signal in the Fog/i, "The generated game preview did not retain the creator's title.");
    assert.match(gameBody, /How to Play/i, "The saved game should present player guidance in a compact How to Play panel.");
    assert.doesNotMatch(gameBody, /World: Misty island/i, "Internal world labels must not appear as production metadata above the game.");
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
        await control.dispatchEvent("pointerdown");
        await page.waitForTimeout(100);
        await control.dispatchEvent("pointerup");
        await page.waitForTimeout(80);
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
      deterministicGameWorkOrderVisible,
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
    await context.close();
    await browser.close();
  }
});


test("real NYX chat builds Subway Escape: Night Shift from the creator brief", { timeout: 18 * 60 * 1000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const coreCalls = [];
  const coreRequests = [];
  const browserErrors = [];
  const progressSamples = [];
  const subwayBrief = [
    "Create Subway Escape: Night Shift as a fully playable 2D horror survival game for Android and desktop browsers.",
    "Level 1 is an abandoned subway station with dark tunnels, flickering fluorescent lights and abandoned platforms.",
    "The protagonist is Mara, an overnight subway maintenance technician. She returned to the sealed station after receiving a broken distress call from her younger brother Eli, a trainee electrician on the missing night crew. She knows the station's service systems and feels responsible because she ignored his earlier warning about strange activity below Platform 4.",
    "Mara's purpose is to find Eli, discover what happened to the missing crew, stop the station's failing emergency systems from trapping more people underground, and escape with evidence of the incident. This is not a story about a random victim who only runs and screams.",
    "Give the player meaningful survival work: investigate crew logs and environmental clues, restore power in the correct sequence, reroute electricity to unlock sealed areas, locate a fuse and access card, manage scarce batteries and first-aid supplies, create distractions, use cover and vents, decide when to risk rescuing Eli, and use the service baton only as a dangerous last resort.",
    "The station guard is a former night-shift security officer changed by the incident. It hears noise, searches hiding places, remembers last-known player locations, patrols connected areas, cuts off escape routes and becomes more aggressive as the player restores power. The player must learn its patterns and outsmart it, not simply defeat it in one fight.",
    "The player must find a brass key, collect and use a service baton, survive the intelligent station guard and unlock the emergency exit. The key and baton are parts of a larger survival investigation, not the entire game objective.",
    "Build a multi-stage story with consequences: rescuing Eli costs time and resources but reveals critical evidence; restoring power improves visibility but also activates the guard's tracking systems; taking a shortcut may leave supplies or evidence behind. Provide a meaningful ending based on the player's actions.",
    "Include health, damage, collisions, combat, clear objectives and progress tracking, atmospheric horror lighting and sound, win and lose states, restart, and save/resume.",
    "Build a complete connected underground station, not one screen or a simple route. Include the entrance concourse, multiple platforms, at least two connected tunnel sections, ticket hall, staff-only rooms, maintenance workshop, control room, power room, service corridors and emergency exit corridors. The player must physically navigate between these areas with doors, locked access, shortcuts, hiding places and backtracking; the world must feel like a real abandoned subway station.",
    "Create a multi-stage survival campaign with distinct objectives and escalating threats: restore emergency lighting or power, find tools and access cards, investigate what happened to the night crew, manage limited batteries and health, avoid noise-sensitive patrols, use hiding places, evade and outsmart an intelligent guard that searches, hears and tracks the player, and make a difficult escape. The baton is a last-resort defensive tool, not a way to easily defeat the threat.",
    "Each station area must have its own creator-authored environment, layout, lighting and colour theme, and transition as the player explores. Do not reuse a single room or simple route as the whole subway. Do not use purple as the game theme.",
    "Use visible labelled movement buttons reading UP, LEFT, DOWN and RIGHT on phones, not arrow-symbol buttons. Keep keyboard WASD support on computers. Build the actual playable game now, not a plan, mockup or design document."
  ].join(" ");

  const sampleProgress = async label => {
    try {
      progressSamples.push({
        at: new Date().toISOString(),
        label,
        url: page.url(),
        assistantCount: await page.locator(".nyx-chat-message.assistant").count(),
        userCount: await page.locator(".nyx-chat-message.user").count(),
        composerDisabled: await page.locator(".nyx-chat-composer textarea").first().isDisabled().catch(() => null),
        typingVisible: await page.locator(".nyx-chat-typing").isVisible().catch(() => false),
        bodyTail: (await page.locator("body").innerText().catch(() => "")).slice(-1200)
      });
    } catch (error) {
      progressSamples.push({ at: new Date().toISOString(), label, sampleError: String(error) });
    }
  };
  page.on("pageerror", error => browserErrors.push(error.message));
  page.on("console", message => { if (message.type() === "error") browserErrors.push(message.text()); });
  page.on("request", request => {
    if (request.url().includes("/functions/v1/nyx-core") || request.url().includes("/rest/v1/nyx_")) {
      coreRequests.push({ event: "started", at: new Date().toISOString(), method: request.method(), url: request.url().split("?")[0] });
    }
  });
  page.on("requestfinished", request => {
    if (request.url().includes("/functions/v1/nyx-core") || request.url().includes("/rest/v1/nyx_")) {
      coreRequests.push({ event: "finished", at: new Date().toISOString(), method: request.method(), url: request.url().split("?")[0] });
    }
  });
  page.on("requestfailed", request => {
    if (request.url().includes("/functions/v1/nyx-core") || request.url().includes("/rest/v1/nyx_")) {
      coreRequests.push({ event: "failed", at: new Date().toISOString(), method: request.method(), url: request.url().split("?")[0], failure: request.failure()?.errorText || "unknown" });
    }
  });
  page.on("response", async response => {
    if (response.url().includes("/functions/v1/nyx-core")) {
      let body = null;
      try { body = await response.json(); } catch {}
      coreCalls.push({ status: response.status(), body });
    }
  });

  try {
    const testSupabase = createClient(
      "https://wjlhqrzaihtsuhuyqcau.supabase.co",
      "sb_publishable__cbyLAN0G1m0JbC_uGg5tw_zabom7HQ"
    );
    const { data: authData, error: authError } = await testSupabase.auth.signInAnonymously();
    assert.equal(Boolean(authData?.session?.access_token), true,
      "Isolated anonymous test sign-in failed. " + (authError?.message || ""));
    await page.addInitScript(({ key, session }) => {
      // Do not access localStorage inside the opaque-origin game iframe.
      if (window.top === window) {
        try { localStorage.setItem(key, JSON.stringify(session)); } catch {}
      }
    }, { key: "sb-wjlhqrzaihtsuhuyqcau-auth-token", session: authData.session });

    await page.goto(appUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
    const studiosNavigation = page.locator(".nyx-bottom-nav button").filter({ hasText: /^Studios$/i });
    await studiosNavigation.waitFor({ state: "visible", timeout: 30000 });
    await studiosNavigation.click();
    await page.getByRole("heading", { name: "Creative Studios" }).waitFor({ state: "visible", timeout: 30000 });
    await page.locator(".nyx-studio-grid .nyx-studio-card").filter({ hasText: "Game Creation" }).click({ timeout: 30000 });

    const composer = page.locator(".nyx-chat-composer textarea").first();
    await composer.waitFor({ state: "visible", timeout: 30000 });
    await composer.fill(subwayBrief);
    const assistantBefore = await page.locator(".nyx-chat-message.assistant").count();
    await page.locator(".nyx-chat-composer button[type='submit']").click();
    await sampleProgress("after-send-click");
    const progressTimer = setInterval(() => { void sampleProgress("waiting-for-nyx-reply"); }, 15000);
    let nyxReply;
    try {
      nyxReply = await waitForAssistant(page, assistantBefore, 9 * 60 * 1000);
    } finally {
      clearInterval(progressTimer);
      await sampleProgress("assistant-wait-finished");
    }
    assert.doesNotMatch(nyxReply, /NYX CORE request failed:|no connected studio executor/i);
    assert.doesNotMatch(nyxReply, /which game engine|choose (?:a |the )?engine|Unity or Godot/i,
      "NYX should apply the cross-platform HTML5 default rather than ask the creator to choose an optional engine.");

    let workspaceWait = await waitForWorkspaceMount(page, 90000);
    if (!workspaceWait.mounted) {
      const followUpComposer = page.locator(".nyx-chat-composer textarea").first();
      await page.waitForFunction(() => {
        const input = document.querySelector(".nyx-chat-composer textarea");
        return input && !input.disabled && !document.querySelector(".nyx-chat-typing");
      }, null, { timeout: 30000 });
      const followUpBefore = await page.locator(".nyx-chat-message.assistant").count();
      await followUpComposer.fill(
        "Continue the existing Subway Escape: Night Shift build from the original brief. Do not restart or replace work. Finish the playable game and open the actual game preview."
      );
      await page.locator(".nyx-chat-composer button[type='submit']").click();
      const followUpReply = await waitForAssistant(page, followUpBefore, 4 * 60 * 1000);
      assert.doesNotMatch(followUpReply, /NYX CORE request failed:|no connected studio executor/i);
      workspaceWait = await waitForWorkspaceMount(page, 90000);
    }
    assert.equal(workspaceWait.mounted, true,
      "NYX did not mount a playable Game Production workspace from the Subway Escape creator brief.");

    await waitForManualPlaytest(page, 6 * 60 * 1000);
    assert.ok(coreRequests.some(event => event.event === "started" && ["POST", "PATCH", "PUT"].includes(event.method) && event.url.includes("/nyx_project_assets")),
      "NYX did not persist a game asset for the Subway Escape project.");
    const payload = [...coreCalls].reverse().map(call => call.body?.data || call.body).find(data => data?.executionPlan);
    assert.ok(payload?.executionPlan, "NYX's actual chat response did not include an execution plan.");
    assert.ok(coreCalls.length > 0 && coreCalls.every(call => call.status >= 200 && call.status < 300),
      "NYX Core returned an unsuccessful response: " + JSON.stringify(coreCalls.map(call => call.status)));
    const operations = Array.isArray(payload.executionPlan.operations) ? payload.executionPlan.operations : [];
    assert.ok(operations.some(operation => operation?.studioId === "games" && operation?.operation === "create_game"),
      "NYX did not turn the Subway Escape brief into a Games Studio create_game operation.");

    const workspace = page.locator(".nyx-game-workspace");
    const gameFrame = page.frameLocator(".nyx-game-workspace iframe.nyx-game-preview");
    await gameFrame.locator("canvas#game").waitFor({ state: "visible", timeout: 30000 });
    const gameBody = await gameFrame.locator("body").innerText();
    const gameSource = await page.locator(".nyx-game-preview").evaluate(iframe => iframe.srcdoc);
    assert.match(gameBody, /Subway Escape: Night Shift/i, "The playable result lost the creator's game title.");
    for (const feature of [
      "PLATFORM 1", "PLATFORM 4", "MARA", "ELI", "CREW LOG", "POWER ROOM", "CONTROL ROOM", "MAINTENANCE WORKSHOP", "TICKET HALL", "SERVICE TUNNEL", "HIDING",
      "SERVICE BATON", "BRASS KEY", "EMERGENCY EXIT", "LOCKED · KEY REQUIRED", "GUARD · HUNTING", "BATON / ATTACK",
      "INTERACT", "RESTART", "YOU ESCAPED", "nyx.subway-escape-night-shift.level1.v1",
      "localStorage", "data-move"
    ]) {
      assert.ok(gameSource.includes(feature), "NYX's generated Subway Escape game is missing: " + feature);
    }
    assert.doesNotMatch(gameSource, /<title>My NYX Game<\/title>|World: City/i,
      "NYX must not replace the creator's named subway game with a generic placeholder.");
    for (const direction of ["UP", "LEFT", "DOWN", "RIGHT"]) {
      assert.ok(await gameFrame.locator("[data-move]").filter({ hasText: new RegExp("^" + direction + "$", "i") }).isVisible(),
        "Subway Escape is missing its labelled " + direction + " movement button.");
    }
    assert.doesNotMatch(gameSource, /[▲▼◀▶↑↓←→]/, "Movement controls must use labelled buttons, not arrow symbols.");
    assert.doesNotMatch(gameSource, /#(?:2b203b|28192c|514056|302d40)/i, "Subway Escape must not use the previous purple palette.");
    assert.ok(await gameFrame.locator("#interact").isVisible(), "Subway Escape is missing its interact control.");
    assert.ok(await gameFrame.locator("#attack").isVisible(), "Subway Escape is missing its baton combat control.");
    assert.ok(await gameFrame.locator("#restart").isVisible(), "Subway Escape is missing its restart control.");
    await gameFrame.locator("#interact").click();
    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("nyx.game.save.")), null, { timeout: 12000 });
    const savedGameKeys = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("nyx.game.save.")));
    assert.ok(savedGameKeys.length > 0, "Subway Escape gameplay progress was not saved under its project-specific key.");
    await page.locator(".nyx-game-preview").evaluate(iframe => iframe.contentWindow.location.reload());
    await gameFrame.locator("canvas#game").waitFor({ state: "visible", timeout: 30000 });
    const reopenedBody = await gameFrame.locator("body").innerText();
    const reopenedSource = await page.locator(".nyx-game-preview").evaluate(iframe => iframe.srcdoc);
    assert.match(reopenedBody, /Subway Escape: Night Shift/i, "Subway Escape did not reopen after saving.");
    assert.ok(reopenedSource.includes("PLATFORM 4") && reopenedSource.includes("NYX_GAME_STORAGE_LOAD"), "Reopened Subway Escape lost its world or save/restore support.");
    assert.ok(await workspace.locator('[aria-label="Manual playtest confirmation"]').isVisible(),
      "The creator playtest confirmation must remain visible; automated preview checks must not falsely mark the game manually verified.");
    assert.deepEqual(browserErrors, [], "The NYX-created Subway Escape preview threw browser errors.");
    console.log(JSON.stringify({
      result: "NYX_SUBWAY_ESCAPE_CREATOR_HANDOFF_AND_PREVIEW_VERIFIED",
      testUserId: authData.user.id,
      appUrl,
      nyxReply,
      operationCount: operations.length,
      operations: operations.map(operation => ({ studioId: operation.studioId, operation: operation.operation })),
      title: "Subway Escape: Night Shift",
      verifiedFeatures: ["subway identity", "brass key", "service baton", "hostile guard", "locked emergency exit", "touch controls", "interaction", "combat", "restart", "save/resume namespace"],
      manualPlaytestStillAwaitingCreatorConfirmation: true,
      browserErrors
    }, null, 2));
  } catch (error) {
    try {
      await sampleProgress("test-failed");
      await page.screenshot({ path: "/tmp/nyx-live-chat-failure.png", fullPage: true });
      const fs = await import("node:fs/promises");
      await fs.writeFile("/tmp/nyx-live-chat-failure.html", await page.content(), "utf8");
      await fs.writeFile("/tmp/nyx-live-chat-failure.json", JSON.stringify({
        test: "Subway Escape creator intake",
        error: String(error?.stack || error),
        url: page.url(),
        title: await page.title().catch(() => ""),
        coreRequests,
        coreCalls,
        browserErrors,
        progressSamples,
        bodyText: await page.locator("body").innerText().catch(() => "")
      }, null, 2), "utf8");
    } catch (diagnosticError) {
      console.error("Could not capture Subway Escape diagnostics:", diagnosticError);
    }
    throw error;
  } finally {
    await context.close();
    await browser.close();
  }
});


test("Subway Escape intake boundary: horror, adventure and puzzle briefs reach the planner", { timeout: 12 * 60 * 1000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const coreCalls = [];
  const requestEvents = [];
  const browserErrors = [];
  page.on("pageerror", error => browserErrors.push(error.message));
  page.on("request", request => {
    if (request.url().includes("/functions/v1/nyx-core")) requestEvents.push({ event: "started", at: new Date().toISOString() });
  });
  page.on("requestfailed", request => {
    if (request.url().includes("/functions/v1/nyx-core")) requestEvents.push({ event: "failed", at: new Date().toISOString(), reason: request.failure()?.errorText || "unknown" });
  });
  page.on("response", async response => {
    if (response.url().includes("/functions/v1/nyx-core")) {
      let body = null;
      try { body = await response.json(); } catch {}
      coreCalls.push({ status: response.status(), body });
      requestEvents.push({ event: "response", status: response.status(), at: new Date().toISOString() });
    }
  });

  try {
    const testSupabase = createClient(
      "https://wjlhqrzaihtsuhuyqcau.supabase.co",
      "sb_publishable__cbyLAN0G1m0JbC_uGg5tw_zabom7HQ"
    );
    const { data: authData, error: authError } = await testSupabase.auth.signInAnonymously();
    assert.equal(Boolean(authData?.session?.access_token), true, "Anonymous test sign-in failed: " + (authError?.message || ""));
    await page.addInitScript(({ key, session }) => {
      if (window.top === window) {
        try { localStorage.setItem(key, JSON.stringify(session)); } catch {}
      }
    }, { key: "sb-wjlhqrzaihtsuhuyqcau-auth-token", session: authData.session });

    const genreBriefs = [
      { genre: "horror survival", text: "Create a horror survival game called Subway Escape: Night Shift. I am a maintenance worker trapped in an abandoned underground station. Build the request as a playable horror game with a hostile guard, connected station areas, clues, hiding and an escape objective. Start the actual game creation now." },
      { genre: "adventure exploration", text: "Create an adventure exploration game called The Sunken Archive. I am an apprentice cartographer searching a flooded ancient city for my missing mentor. Build a playable world with connected districts, traversal, environmental puzzles, discoveries and a meaningful rescue objective. Start the actual game creation now." },
      { genre: "puzzle strategy", text: "Create a puzzle strategy game called Clockwork Harbor. I am the new keeper of a failing mechanical port. Build a playable game where I route power, schedule ships, manage limited parts and solve interconnected machine puzzles to prevent the harbor from collapsing. Start the actual game creation now." }
    ];

    const results = [];
    for (let genreIndex = 0; genreIndex < genreBriefs.length; genreIndex++) {
      const brief = genreBriefs[genreIndex];
      // Groq's current on-demand tier is limited to 10 requests per minute.
      // The live planner may make a repair call for one brief, so space real
      // creator submissions to avoid turning a provider RPM limit into a
      // false genre-differentiation failure.
      if (genreIndex > 0) await new Promise(resolve => setTimeout(resolve, 20_000));
      await page.goto(appUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
      await page.locator(".nyx-bottom-nav button").filter({ hasText: /^Studios$/i }).waitFor({ state: "visible", timeout: 30000 });
      await page.locator(".nyx-bottom-nav button").filter({ hasText: /^Studios$/i }).click();
      await page.getByRole("heading", { name: "Creative Studios" }).waitFor({ state: "visible", timeout: 30000 });
      await page.locator(".nyx-studio-grid .nyx-studio-card").filter({ hasText: "Game Creation" }).click({ timeout: 30000 });
      const composer = page.locator(".nyx-chat-composer textarea").first();
      await composer.waitFor({ state: "visible", timeout: 30000 });
      await composer.fill(brief.text);
      const before = await page.locator(".nyx-chat-message.assistant").count();
      const callsBefore = coreCalls.length;
      await page.locator(".nyx-chat-composer button[type='submit']").click();
      const reply = await waitForAssistant(page, before, 90000);
      const newCalls = coreCalls.slice(callsBefore);
      const payload = [...newCalls].reverse().map(call => call.body?.data || call.body).find(data => data?.executionPlan);
      assert.ok(newCalls.length > 0, brief.genre + ": no NYX CORE response was observed.");
      assert.ok(newCalls.every(call => call.status >= 200 && call.status < 300), brief.genre + ": NYX CORE returned " + newCalls.map(call => call.status).join(", "));
      assert.ok(payload?.executionPlan, brief.genre + ": planner response did not include an execution plan. Reply: " + reply.slice(0, 500));
      const operations = Array.isArray(payload.executionPlan.operations) ? payload.executionPlan.operations : [];
      assert.ok(operations.some(operation => operation?.studioId === "games" && ["create_game", "create_level", "implement_mechanics"].includes(operation.operation)),
        brief.genre + ": planner did not route the creation brief to Games Studio. Operations: " + JSON.stringify(operations.map(operation => ({ studioId: operation.studioId, operation: operation.operation }))));
      results.push({ genre: brief.genre, coreStatus: newCalls.map(call => call.status), plannerMode: payload.executionPlan.mode, operations: operations.map(operation => ({ studioId: operation.studioId, operation: operation.operation })) });
    }

    assert.deepEqual(browserErrors, [], "Browser errors occurred during genre intake: " + browserErrors.join("\\n"));
    console.log(JSON.stringify({ result: "THREE_GENRES_REACHED_NYX_CORE_AND_GAMES_PLANNER", results, requestEvents }, null, 2));
  } catch (error) {
    try {
      await page.screenshot({ path: "/tmp/nyx-live-chat-failure.png", fullPage: true });
      const fs = await import("node:fs/promises");
      await fs.writeFile("/tmp/nyx-live-chat-failure.html", await page.content(), "utf8");
      await fs.writeFile("/tmp/nyx-live-chat-failure.json", JSON.stringify({
        test: "multi-genre planner intake",
        error: String(error?.stack || error),
        url: page.url(),
        requestEvents,
        coreCalls,
        browserErrors,
        bodyText: await page.locator("body").innerText().catch(() => "")
      }, null, 2), "utf8");
    } catch (diagnosticError) {
      console.error("Could not capture multi-genre diagnostics:", diagnosticError);
    }
    throw error;
  } finally {
    await context.close();
    await browser.close();
  }
});


test("NYX Stage 2 genre differentiation: racing, RPG, rhythm, city simulation, platformer, survival, rescue, thriller, mystery, stealth and puzzle", { timeout: 50 * 60 * 1000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const coreCalls = [];
  const browserErrors = [];
  const projectAssetWrites = [];
  page.on("request", request => { if (request.url().includes("/rest/v1/nyx_project_assets") && ["POST", "PATCH", "PUT"].includes(request.method())) projectAssetWrites.push({ method: request.method(), url: request.url() }); });
  page.on("pageerror", error => browserErrors.push(error.message));
  page.on("response", async response => {
    if (response.url().includes("/functions/v1/nyx-core")) {
      let body = null;
      try { body = await response.json(); } catch {}
      coreCalls.push({ status: response.status(), body });
    }
  });
  const genreBriefs = [
    { genre: "racing", title: "Coastal Velocity", text: "Create a racing game called Coastal Velocity. I am a rookie driver competing in a coastal championship. Make it a real arcade racing game with timed laps, drifting, rival drivers, boost management, pit-stop repairs and championship progression. Build it now.", mechanics: ["lap", "drift", "rival", "boost", "pit"] },
    { genre: "role-playing", title: "Ashes of the Crown", text: "Create a fantasy role-playing game called Ashes of the Crown. I am an exiled healer trying to unite rival kingdoms. Make it a real RPG with branching dialogue, quests, inventory, character progression, party companions and consequential choices. Build it now.", mechanics: ["quest", "dialogue", "inventory", "character", "companion"] },
    { genre: "rhythm", title: "Neon Pulse", text: "Create a rhythm game called Neon Pulse. I am a street performer entering a citywide music tournament. Make it playable with timed note hits, beat patterns, combo scoring, song difficulty, accuracy feedback and unlockable tracks. Build it now.", mechanics: ["beat", "note", "combo", "song", "accuracy"] },
    { genre: "city-building simulation", title: "Harbor City", text: "Create a city-building simulation called Harbor City. I am the mayor rebuilding a storm-damaged coastal town. Make it playable with zoning, housing, roads, power and water utilities, a budget, citizen needs and long-term city growth. Build it now.", mechanics: ["zoning", "housing", "road", "utilities", "budget", "citizen"] },
    { genre: "platformer", title: "Skybound Relics", text: "Create a platformer called Skybound Relics. I am an explorer crossing floating ruins to recover an ancient compass. Make it playable with jumping, moving platforms, hazards, checkpoints, collectible relics and a final traversal challenge. Build it now.", mechanics: ["jump", "platform", "hazard", "checkpoint", "relic"] },
    { genre: "wilderness survival", title: "Last Light: North Range", text: "Create a wilderness survival game called Last Light: North Range. I am a stranded field researcher after an aircraft emergency in a frozen mountain wilderness. Build a playable survival experience with gathering resources, crafting tools, hunger and thirst management, shelter building, changing weather and dangerous wildlife. I must survive long enough to repair a radio and signal for rescue. Build it now.", mechanics: ["survival", "craft", "hunger", "thirst", "shelter", "weather"] },
    { genre: "disaster rescue", title: "After the Flood", text: "Create a disaster rescue game called After the Flood. I am an emergency response team leader in a flooded town. Build a playable rescue operation with locating survivors, triage, evacuation routes, limited rescue equipment, rising water, time pressure and extraction to safe zones. Prioritize who to reach and manage team resources. Build it now.", mechanics: ["rescue", "survivor", "triage", "evacuation", "extraction", "flood"] },
    { genre: "thriller", title: "The Last Witness", text: "Create a suspense thriller game called The Last Witness. I am an investigative journalist carrying evidence against a powerful criminal network. Build a playable tense thriller with surveillance, suspicion, evidence collection, timed decisions, pursuit sequences, safe-house choices and branching consequences. I must expose the truth and survive. Build it now.", mechanics: ["thriller", "surveillance", "suspicion", "evidence", "pursuit", "branching"] },
    { genre: "detective mystery", title: "Murder at Blackwater Pier", text: "Create a detective mystery game called Murder at Blackwater Pier. I am a detective investigating a locked-room murder in a coastal town. Build a playable investigation with crime-scene clues, suspect interviews, alibis, deduction, evidence board connections and a final accusation based on what I discover. Build it now.", mechanics: ["detective", "clue", "suspect", "alibi", "deduction", "interview"] },
    { genre: "stealth infiltration", title: "Silent Protocol", text: "Create a stealth infiltration game called Silent Protocol. I am an operative entering a secure research facility to retrieve stolen data without raising an alarm. Build a playable stealth game with patrol patterns, line of sight, sound detection, concealment, security systems, alternate routes and extraction. Avoid turning it into a direct-combat action game. Build it now.", mechanics: ["stealth", "patrol", "noise", "concealment", "security", "infiltration"] },
    { genre: "puzzle", title: "Clockwork Harbor", text: "Create a puzzle adventure called Clockwork Harbor. I am an apprentice engineer restoring an ancient harbor clock. Make a playable logic puzzle with linked mechanisms, rotating gears, sequence clues, move validation, hints and progressively harder rooms. Build it now.", mechanics: ["puzzle", "logic", "gear", "sequence", "hint"] }
  ];
  const summarizeOperation = operation => {
    const params = operation?.parameters && typeof operation.parameters === "object" ? operation.parameters : {};
    const semanticEntries = Object.entries(params).filter(([key]) => !/^(?:brief|originalBrief|creatorRequest|prompt|instructions|description|userText|requestText)$/i.test(key));
    const semanticText = semanticEntries.map(([key, value]) => key + " " + (typeof value === "string" ? value : JSON.stringify(value))).join(" ").toLowerCase();
    return { studioId: operation?.studioId, operation: operation?.operation, parameterKeys: Object.keys(params), semanticText: semanticText.slice(0, 6000) };
  };
  try {
    const testSupabase = createClient("https://wjlhqrzaihtsuhuyqcau.supabase.co", "sb_publishable__cbyLAN0G1m0JbC_uGg5tw_zabom7HQ");
    const { data: authData, error: authError } = await testSupabase.auth.signInAnonymously();
    assert.equal(Boolean(authData?.session?.access_token), true, "Anonymous test sign-in failed: " + (authError?.message || ""));
    await page.addInitScript(({ key, session }) => {
      if (window.top === window) { try { localStorage.setItem(key, JSON.stringify(session)); } catch {} }
    }, { key: "sb-wjlhqrzaihtsuhuyqcau-auth-token", session: authData.session });
    const results = [];
    for (let genreIndex = 0; genreIndex < genreBriefs.length; genreIndex++) {
      const brief = genreBriefs[genreIndex];
      // Space live requests below the provider RPM limit; a single planner
      // submission can trigger a structured-output repair request.
      if (genreIndex > 0) await new Promise(resolve => setTimeout(resolve, 20_000));
      await page.goto(appUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
      const studios = page.locator(".nyx-bottom-nav button").filter({ hasText: /^Studios$/i });
      await studios.waitFor({ state: "visible", timeout: 30000 });
      await studios.click();
      await page.getByRole("heading", { name: "Creative Studios" }).waitFor({ state: "visible", timeout: 30000 });
      await page.locator(".nyx-studio-grid .nyx-studio-card").filter({ hasText: "Game Creation" }).click({ timeout: 30000 });
      const composer = page.locator(".nyx-chat-composer textarea").first();
      await composer.waitFor({ state: "visible", timeout: 30000 });
      await composer.fill(brief.text);
      const before = await page.locator(".nyx-chat-message.assistant").count();
      const callsBefore = coreCalls.length;
      await page.locator(".nyx-chat-composer button[type='submit']").click();
      const reply = await waitForAssistant(page, before, 120000);
      const calls = coreCalls.slice(callsBefore);
      assert.ok(calls.length > 0, brief.genre + ": no NYX CORE response was observed.");
      assert.ok(calls.every(call => call.status >= 200 && call.status < 300), brief.genre + ": NYX CORE returned HTTP " + calls.map(call => call.status).join(", "));
      const payload = [...calls].reverse().map(call => call.body?.data || call.body).find(data => data?.executionPlan);
      assert.ok(payload?.executionPlan, brief.genre + ": no execution plan. Reply: " + reply.slice(0, 500));
      const plan = payload.executionPlan;
      const operations = Array.isArray(plan.operations) ? plan.operations : [];
      const gameOperation = operations.find(operation => operation?.studioId === "games" && operation?.operation === "create_game");
      assert.ok(gameOperation, brief.genre + ": no Games Studio create_game operation. Operations: " + JSON.stringify(operations.map(op => ({ studioId: op.studioId, operation: op.operation }))));
      const summary = summarizeOperation(gameOperation);
      const missing = brief.mechanics.filter(term => !summary.semanticText.includes(term));
      assert.deepEqual(missing, [], brief.genre + ": planner did not encode genre-specific mechanics in structured operation parameters. Parameter keys: " + summary.parameterKeys.join(", ") + "; semantic payload: " + summary.semanticText.slice(0, 1400));
      const expectedMarkers = {
        racing: ['"mode":"racing"', "lap"],
        "role-playing": ["THE ASHEN WOOD", "Use potion"],
        rhythm: ['"mode":"rhythm"', "combo"],
        "city-building simulation": ["HARBOR CITY", "Place "],
        platformer: ["platform", "jump"],
        "wilderness survival": ["NORTH RANGE", "Hunger"],
        "disaster rescue": ["EVAC POINT", "Rescued"],
        thriller: ["SAFEHOUSE", "pursuer"],
        "detective mystery": ["Question suspect", "Evidence"],
        "stealth infiltration": ['"mode":"stealth"', "Detection"],
        puzzle: ['"mode":"puzzle"', "Puzzle"]
      }[brief.genre];
      const assetWritesBefore = projectAssetWrites.length;
      const playable = await verifyStageTwoPlayableBuild(page, brief, expectedMarkers);
      assert.ok(projectAssetWrites.length > assetWritesBefore, brief.genre + ": NYX did not persist a project asset for the generated game.");
      results.push({ genre: brief.genre, title: brief.title, coreStatus: calls.map(call => call.status), plannerMode: plan.mode, leadStudio: plan.leadStudio, operation: summary, missingGenreSignals: missing, playable });
    }
    const fingerprints = results.map(result => JSON.stringify(result.operation));
    assert.equal(new Set(fingerprints).size, genreBriefs.length, "Different genres produced identical Games Studio operation parameters.");
    assert.deepEqual(browserErrors, [], "Browser errors during genre differentiation: " + browserErrors.join("\\n"));
    console.log(JSON.stringify({ result: "ELEVEN_STAGE_TWO_GENRES_PLAYABLE_AND_DIFFERENTIATED", results }, null, 2));
  } catch (error) {
    try {
      const fs = await import("node:fs/promises");
      await page.screenshot({ path: "/tmp/nyx-live-chat-failure.png", fullPage: true });
      await fs.writeFile("/tmp/nyx-live-chat-failure.html", await page.content(), "utf8");
      await fs.writeFile("/tmp/nyx-live-chat-failure.json", JSON.stringify({ test: "genre differentiation", error: String(error?.stack || error), url: page.url(), coreCalls, browserErrors, bodyText: await page.locator("body").innerText().catch(() => "") }, null, 2), "utf8");
    } catch (diagnosticError) { console.error("Could not capture genre diagnostics:", diagnosticError); }
    throw error;
  } finally {
    await context.close();
    await browser.close();
  }
});
