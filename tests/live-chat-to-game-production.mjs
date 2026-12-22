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

const waitForAssistant = async (page, previousCount, timeout = 240000) => {
  await page.waitForFunction((count) => {
    const nodes = [...document.querySelectorAll(".nyx-chat-message.assistant")];
    return nodes.length > count && !document.querySelector(".nyx-chat-typing");
  }, previousCount, { timeout });
  return page.locator(".nyx-chat-message.assistant").last().innerText();
};

test("real NYX chat intake reaches its own Game Production workspace", { timeout: 15 * 60 * 1000 }, async () => {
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
    progressTimer = setInterval(() => { void captureProgress("waiting-for-initial-reply"); }, 1000);
    const nyxReply = await waitForAssistant(page, assistantBefore);
    clearInterval(progressTimer);
    progressTimer = null;
    await saveProgress("initial-reply-received");
    const initialResponseSeconds = Math.round((Date.now() - initialRequestStartedAt) / 1000);
    let followUpReply = null;
    let followUpSent = false;
    // Do not interrupt an in-flight request: StudioWorkspace disables its
    // composer while loading. If the first response took 90s+, send a real
    // follow-up in the same creator conversation once the composer is ready.
    if (initialResponseSeconds >= 90) {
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
      await captureProgress("delayed-follow-up-submitted");
      progressTimer = setInterval(() => { void captureProgress("waiting-for-follow-up-reply"); }, 1000);
      followUpReply = await waitForAssistant(page, followUpBefore, 240000);
      clearInterval(progressTimer);
      progressTimer = null;
      await saveProgress("follow-up-reply-received");
    }
    assert.ok(coreCalls.length > 0, "The chat message did not reach the real nyx-core Edge Function.");
    assert.ok(coreCalls.some(call => call.status >= 200 && call.status < 300),
      "NYX CORE did not return a successful response: " + JSON.stringify(coreCalls.map(call => ({ status: call.status, error: call.body?.error }))));
    const payload = coreCalls.map(call => call.body?.data || call.body).find(data => data?.executionPlan);
    assert.ok(payload?.executionPlan, "NYX's actual response did not include an execution plan.");
    assert.ok(/signal in the fog/i.test(JSON.stringify(payload)) || /signal in the fog/i.test(nyxReply),
      "NYX's actual response/plan did not retain the creator's game title.");

    await page.waitForFunction(() => {
      const workspace = document.querySelector(".nyx-game-workspace");
      const iframe = workspace?.querySelector("iframe.nyx-game-preview");
      const manualTest = workspace?.querySelector('[aria-label="Manual playtest confirmation"]');
      return Boolean(workspace && iframe && iframe.srcdoc.length > 500 && manualTest);
    }, null, { timeout: 8 * 60 * 1000 });
    const gameWorkspace = await page.locator(".nyx-game-workspace").innerText();
    assert.ok(gameWorkspace.includes("Manual playtest"), "NYX did not open the saved build for its required playtest.");
    const gameFrame = page.frameLocator(".nyx-game-preview");
    await gameFrame.locator("canvas#game").waitFor({ state: "visible", timeout: 30000 });
    const gameBody = await gameFrame.locator("body").innerText();
    assert.match(gameBody, /Signal in the Fog/i, "The generated game preview did not retain the creator's title.");
    assert.ok(await gameFrame.locator("#restart").count(), "The generated game is missing its restart control.");
    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("nyx.game.save.")), null, { timeout: 20000 });
    const progressKey = await page.evaluate(() => Object.keys(localStorage).find(key => key.startsWith("nyx.game.save.")));
    const initialProgress = await page.evaluate(key => JSON.parse(localStorage.getItem(key) || "null"), progressKey);
    assert.ok(initialProgress?.player && Number.isFinite(initialProgress.player.x), "The game did not persist an initial player save through NYX's sandbox-safe storage bridge.");
    await gameFrame.locator('button[data-key="right"]').dispatchEvent("pointerdown");
    await page.waitForTimeout(650);
    await gameFrame.locator('button[data-key="right"]').dispatchEvent("pointerup");
    await page.waitForFunction(({ key, initialX }) => {
      const progress = JSON.parse(localStorage.getItem(key) || "null");
      return Number(progress?.player?.x) > initialX;
    }, { key: progressKey, initialX: initialProgress.player.x }, { timeout: 12000 });
    assert.ok(!browserErrors.some(error => /uncaught|typeerror|referenceerror/i.test(error)),
      "Browser runtime errors occurred: " + browserErrors.join("\n"));

    console.log(JSON.stringify({
      result: "CHAT_INTAKE_AND_PLAYABLE_GAME_PREVIEW_REACHED",
      testUserId: auth.userId,
      appUrl,
      nyxReply,
      initialResponseSeconds,
      delayedFollowUpSent: followUpSent,
      followUpReply,
      executionPlan: payload.executionPlan,
      gameWorkspace: gameWorkspace.slice(0, 3000),
      gamePreview: { canvasVisible: true, restartControlVisible: true, initialProgressSaved: true, movementSaved: true, gameBody: gameBody.slice(0, 1200) },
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
