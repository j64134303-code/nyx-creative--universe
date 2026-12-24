import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const appUrl = process.env.NYX_E2E_APP_URL || "https://nyx-creative--universe.pages.dev";
const brief = [
  "Create Subway Escape: Night Shift as a complete, fully playable 2D horror survival game for Android and desktop browsers.",
  "Level 1 must be an abandoned underground subway station with dark tunnels, flickering fluorescent lights, platforms and railway tracks.",
  "I am a stranded night-shift worker trying to escape before the station guard catches me. I must find a hidden brass key, collect and use a service baton, survive an aggressive guard ordered to protect the emergency exit, and unlock that exit.",
  "Include a real game world, lively character animation, atmospheric subway sound effects, health and damage, collision, enemy pursuit and attacks, clear objectives, responsive touch and keyboard controls, restart, and save/resume progress.",
  "Build the playable game now. Do not substitute another title, genre, setting, generic adventure, puzzle-only demo, plan, or design document."
].join(" ");

const waitForAssistant = async (page, previousCount, timeout = 9 * 60 * 1000) => {
  await page.waitForFunction((count) => {
    const nodes = [...document.querySelectorAll(".nyx-chat-message.assistant")];
    const body = document.body?.innerText || "";
    const failed = /NYX CORE request failed:|no connected studio executor/i.test(body);
    return (nodes.length > count && !document.querySelector(".nyx-chat-typing")) || failed;
  }, previousCount, { timeout });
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
    return Boolean(workspace && frame && frame.srcdoc.length > 500 && manual) ||
      /NYX CORE request failed:|no connected studio executor/i.test(body);
  }, null, { timeout });
  const body = await page.locator("body").innerText();
  const error = body.match(/NYX CORE request failed:[^\n]*/i)?.[0];
  if (error) throw new Error(error);
  const mounted = await page.locator(".nyx-game-workspace iframe.nyx-game-preview").count();
  assert.ok(mounted > 0, "NYX replied but did not mount the actual Game Production preview.");
};

test("real NYX chat preserves the exact requested Subway Escape horror game identity and playable handoff", { timeout: 24 * 60 * 1000 }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const coreResponses = [];
  const browserErrors = [];
  page.on("pageerror", error => browserErrors.push(error.message));
  page.on("console", message => { if (message.type() === "error") browserErrors.push(message.text()); });
  page.on("response", async response => {
    if (!response.url().includes("/functions/v1/nyx-core")) return;
    let body = null;
    try { body = await response.json(); } catch {}
    coreResponses.push({ status: response.status(), body });
  });

  try {
    const supabase = createClient(
      "https://wjlhqrzaihtsuhuyqcau.supabase.co",
      "sb_publishable__cbyLAN0G1m0JbC_uGg5tw_zabom7HQ"
    );
    const { data, error } = await supabase.auth.signInAnonymously();
    assert.ok(data?.session?.access_token, "Isolated anonymous test sign-in failed: " + (error?.message || "no session"));
    await page.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), {
      key: "sb-wjlhqrzaihtsuhuyqcau-auth-token",
      session: data.session
    });

    await page.goto(appUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.locator(".nyx-bottom-nav button").filter({ hasText: /^Studios$/i }).waitFor({ state: "visible", timeout: 30000 });
    await page.locator(".nyx-bottom-nav button").filter({ hasText: /^Studios$/i }).click();
    await page.getByRole("heading", { name: "Creative Studios" }).waitFor({ state: "visible", timeout: 30000 });
    await page.locator(".nyx-studio-grid .nyx-studio-card").filter({ hasText: "Game Creation" }).click({ timeout: 30000 });

    const composer = page.locator(".nyx-chat-composer textarea").first();
    await composer.waitFor({ state: "visible", timeout: 30000 });
    await composer.fill(brief);
    const before = await page.locator(".nyx-chat-message.assistant").count();
    await page.locator(".nyx-chat-composer button[type='submit']").click();
    const reply = await waitForAssistant(page, before);
    assert.doesNotMatch(reply, /NYX CORE request failed:|no connected studio executor/i, "NYX Core rejected the creation request.");
    assert.ok(coreResponses.length > 0, "The request never reached the real NYX Core Edge Function.");
    assert.ok(coreResponses.every(item => item.status >= 200 && item.status < 300), "NYX Core returned a failed HTTP response.");

    await waitForWorkspace(page);
    const chatOnly = await page.locator(".nyx-studio-workspace").evaluate(element => element.classList.contains("nyx-chat-only"));
    assert.equal(chatOnly, true, "The game result should appear in the chat-first creator flow.");
    assert.equal(await page.locator(".nyx-game-chat-result").isVisible(), true, "The playable game result was not handed back into chat.");
    const workspaceText = await page.locator(".nyx-game-workspace").innerText();
    assert.match(workspaceText, /Manual playtest/i, "The saved game must be opened for the required playtest.");
    const frame = page.frameLocator(".nyx-game-preview");
    await frame.locator("canvas#game").waitFor({ state: "visible", timeout: 30000 });
    const gameText = await frame.locator("body").innerText();

    // Identity is a hard gate: an unrelated but playable game must fail this test.
    assert.match(gameText, /Subway Escape: Night Shift/i, "NYX substituted the requested title.");
    assert.match(gameText, /abandoned underground subway station/i, "NYX substituted the requested setting.");
    assert.match(gameText, /BRASS KEY|Brass key/i, "The requested brass key is missing.");
    assert.match(gameText, /SERVICE BATON|Service baton/i, "The requested service baton is missing.");
    assert.match(gameText, /EMERGENCY EXIT|Emergency exit/i, "The requested locked emergency exit is missing.");
    assert.match(gameText, /guard/i, "The hostile station guard is missing.");
    assert.ok(await frame.locator('[data-key="up"]').isVisible(), "Mobile movement controls are missing.");
    assert.ok(await frame.locator(".movement-pad").isVisible(), "The touch movement pad is missing.");
    assert.ok(await frame.locator("#action").isVisible(), "The interaction control is missing.");
    assert.ok(await frame.locator("#restart").isVisible(), "The restart control is missing.");
    assert.ok(await frame.locator("#attack").isVisible(), "The combat control is missing.");

    const source = await page.locator(".nyx-game-preview").evaluate(iframe => iframe.srcdoc);
    const configMatch = source.match(/const C=(\{[\s\S]*?\}),D=C\.design/);
    assert.ok(configMatch, "The generated preview has no serialized game design.");
    const config = JSON.parse(configMatch[1]);
    assert.equal(config.title, "Subway Escape: Night Shift", "The persisted game config title must match the creator's exact title.");
    const entities = config.design?.entities || [];
    assert.ok(entities.some(entity => entity.kind === "item" && /brass key/i.test(entity.name)), "The game design lacks the brass-key entity.");
    assert.ok(entities.some(entity => entity.kind === "item" && /service baton/i.test(entity.name)), "The game design lacks the service-baton entity.");
    assert.ok(entities.some(entity => entity.kind === "enemy" && /guard/i.test(entity.name)), "The game design lacks the hostile guard entity.");
    assert.ok(entities.some(entity => entity.kind === "door" && /emergency exit/i.test(entity.name)), "The game design lacks the emergency-exit entity.");
    assert.ok((config.design?.objectives || []).length >= 4, "The game must have a multi-step survival objective chain.");

    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("nyx.game.save.")), null, { timeout: 20000 });
    const saveKey = await page.evaluate(() => Object.keys(localStorage).find(key => key.startsWith("nyx.game.save.")));
    const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key) || "null"), saveKey);
    assert.ok(saved?.player && Number.isFinite(saved.player.x), "The playable game did not persist a player save.");
    assert.equal(saved.ended, false, "A fresh production run must not inherit a completed session.");
    assert.deepEqual(saved.inventory || [], [], "A new game must not inherit inventory from another project.");
    assert.deepEqual(saved.objectiveDone || [], [], "A new game must start with its objectives incomplete.");
    assert.deepEqual(browserErrors.filter(error => /uncaught|typeerror|referenceerror/i.test(error)), [], "The live game emitted runtime errors.");

    console.log(JSON.stringify({
      result: "CHAT_TO_GAME_IDENTITY_AND_PLAYABLE_HANDOFF_VERIFIED",
      appUrl,
      requestedTitle: "Subway Escape: Night Shift",
      generatedTitle: config.title,
      world: config.design.world,
      entityNames: entities.map(entity => entity.name),
      objectives: config.design.objectives,
      controls: ["mobile movement", "interact", "attack", "restart"],
      initialSaveVerified: true,
      manualPlaytestVisible: true,
      coreStatuses: coreResponses.map(item => item.status),
      browserErrors
    }, null, 2));
  } catch (error) {
    const fs = await import("node:fs/promises");
    await fs.writeFile("/tmp/nyx-live-chat-identity-failure.json", JSON.stringify({
      error: String(error?.stack || error),
      url: page.url(),
      title: await page.title().catch(() => ""),
      bodyText: await page.locator("body").innerText().catch(() => ""),
      coreResponses,
      browserErrors
    }, null, 2), "utf8");
    throw error;
  } finally {
    await context.close();
    await browser.close();
  }
});
