import { test } from "node:test";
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
    return (nodes.length > count && !document.querySelector(".nyx-chat-typing")) ||
      /NYX CORE request failed:|no connected studio executor/i.test(body);
  }, previousCount, { timeout });
  const count = await page.locator(".nyx-chat-message.assistant").count();
  if (count > previousCount) return page.locator(".nyx-chat-message.assistant").last().innerText();
  return (await page.locator("body").innerText()).slice(-2000);
};

test("real NYX chat creates, opens and runs a saved 2.5D game", { timeout: 24 * 60 * 1000 }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const supabaseUrl = process.env.NYX_E2E_SUPABASE_URL;
  const anonKey = process.env.NYX_E2E_SUPABASE_ANON_KEY;
  assert.ok(supabaseUrl && anonKey, "Requires isolated E2E Supabase URL and anon key; production credentials are not accepted.");
  const isolatedHost = new URL(supabaseUrl).hostname;
  await page.route(/^https:\/\/[^/]+\.supabase\.co\//, route => {
    const host = new URL(route.request().url()).hostname;
    return host === isolatedHost ? route.continue() : route.abort("blockedbyclient");
  });
  const coreCalls = [];
  const browserErrors = [];
  page.on("pageerror", error => browserErrors.push(error.message));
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
    const storageKey = "sb-" + isolatedHost.split(".")[0] + "-auth-token";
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
    const reply = await waitForAssistant(page, before);
    assert.doesNotMatch(reply, /NYX CORE request failed:|no connected studio executor/i, "NYX rejected the creator's 2.5D request: " + reply);
    assert.ok(coreCalls.length && coreCalls.every(call => call.status >= 200 && call.status < 300),
      "The real NYX Core request did not succeed: " + JSON.stringify(coreCalls.map(call => ({ status: call.status, error: call.body?.error }))));
    const plan = [...coreCalls].reverse().map(call => call.body?.data || call.body).find(body => body?.executionPlan);
    assert.ok(plan?.executionPlan, "NYX chat did not return an executable studio plan.");
    const operations = plan.executionPlan.operations || [];
    const assistantText = (await page.locator(".nyx-chat-message.assistant").allInnerTexts()).join("\n");
    assert.ok(operations.some(item => item?.studioId === "games" && item?.operation === "create_game") ||
      /NYX has created an executable Games Studio work order/i.test(assistantText),
      "NYX did not turn the creator's brief into an executable Games Studio order.");

    await page.waitForFunction(() => {
      const workspace = document.querySelector(".nyx-game-workspace");
      const frame = workspace?.querySelector("iframe.nyx-game-preview");
      return Boolean(workspace && frame && frame.srcdoc.length > 1000 &&
        workspace.querySelector('[aria-label="Manual playtest confirmation"]'));
    }, null, { timeout: 12 * 60 * 1000 });
    const workspace = page.locator(".nyx-game-workspace");
    const frameElement = page.locator("iframe.nyx-game-preview");
    const srcdoc = await frameElement.evaluate(frame => frame.srcdoc);
    assert.match(srcdoc, /createGame2_5DScene/, "The saved game did not embed the actual NYX 2.5D scene runtime.");
    assert.match(srcdoc, /createGame2_5DAssetManager/, "The saved game did not embed the 2.5D asset manager.");
    assert.match(srcdoc, /NYX_GAME_STORAGE_SAVE/, "The 2.5D runtime is missing the NYX save bridge.");
    assert.match(srcdoc, /NYX_GAME_STORAGE_LOAD/, "The 2.5D runtime is missing the NYX restore bridge.");
    assert.match(srcdoc, /"dimension":"2\.5d"/, "NYX did not preserve a versioned 2.5D scene blueprint in the saved build.");
    assert.match(srcdoc, /Signal in the Fog/i, "The saved 2.5D game lost the creator's title.");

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

    await game.locator('[data-action="right"]').dispatchEvent("pointerdown", { pointerType: "touch", isPrimary: true });
    await page.waitForTimeout(650);
    await game.locator('[data-action="right"]').dispatchEvent("pointerup", { pointerType: "touch", isPrimary: true });
    await game.locator('[data-action="up"]').dispatchEvent("pointerdown", { pointerType: "touch", isPrimary: true });
    await page.waitForTimeout(450);
    await game.locator('[data-action="up"]').dispatchEvent("pointerup", { pointerType: "touch", isPrimary: true });
    await game.locator("#pause").click();
    await page.waitForFunction(() => document.querySelector("iframe.nyx-game-preview")?.contentWindow);
    await game.locator("#pause").click();
    await game.locator("#restart").click();

    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("nyx.game.save.")), null, { timeout: 20000 });
    const saved = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(item => item.startsWith("nyx.game.save."));
      const value = key ? JSON.parse(localStorage.getItem(key) || "null") : null;
      return { key, value };
    });
    assert.ok(saved.value?.scene?.scene?.objects?.length >= 2, "NYX did not persist a structured 2.5D scene save through its project storage bridge.");
    assert.ok(saved.value?.objectives && Array.isArray(saved.value.objectives), "NYX did not persist the 2.5D objective state.");
    assert.deepEqual(browserErrors, [], "The live 2.5D creator flow produced uncaught browser errors.");
    const confirmation = workspace.getByRole("button", { name: "I played it from start to finish and it passed" });
    assert.ok(await confirmation.isVisible(), "NYX did not expose the required manual-playtest gate for the exact saved 2.5D build.");
    const diagnostics = { title: "Signal in the Fog", runtime: "NYX Standalone 2.5D", coreCalls: coreCalls.map(call => ({ status: call.status })), layout, savedSceneObjects: saved.value.scene.scene.objects.length, objectives: saved.value.objectives.length, browserErrors };
    await page.evaluate(value => localStorage.setItem("nyx.e2e.2_5d.diagnostics", JSON.stringify(value)), diagnostics);
  } finally {
    await browser.close();
  }
});
