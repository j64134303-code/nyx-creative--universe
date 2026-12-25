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

    // This title selects NYX's dedicated Subway Escape runtime, not the generic
    // instruction-runtime JSON design. Verify its actual world and mechanics.
    assert.match(gameText, /Subway Escape: Night Shift/i, "NYX substituted the requested title.");
    assert.match(gameText, /abandoned underground subway station/i, "NYX substituted the requested setting.");
    assert.match(gameText, /Find the brass key/i, "The brass-key objective is missing.");
    assert.match(gameText, /guard/i, "The hostile station guard is missing.");
    assert.match(gameText, /Find the brass key to escape/i, "The brass-key escape objective is missing.");
    assert.ok(await frame.locator("#stick").isVisible(), "The mobile movement joystick is missing.");
    assert.equal(await frame.locator("[data-move]").count(), 0, "The game must not use obsolete directional arrow controls.");
    assert.ok(await frame.locator("#interact").isVisible(), "The interaction control is missing.");
    assert.ok(await frame.locator("#restart").isVisible(), "The restart control is missing.");
    assert.ok(await frame.locator("#attack").isVisible(), "The combat control is missing.");

    const source = await page.locator(".nyx-game-preview").evaluate(iframe => iframe.srcdoc);
    assert.match(source, /SERVICE BATON/, "The dedicated game world must contain a service-baton pickup.");
    assert.match(source, /BRASS KEY/, "The dedicated game world must contain a brass-key pickup.");
    assert.match(source, /EMERGENCY EXIT/, "The dedicated game world must contain the locked emergency exit.");
    assert.match(source, /GUARD · HUNTING/, "The dedicated game must expose the hostile guard state.");
    assert.match(source, /function interact\(\)/, "The dedicated game must implement item interaction.");
    assert.match(source, /function attack\(\)/, "The dedicated game must implement baton combat.");
    assert.match(source, /localStorage\.setItem\(K,value\)/, "The dedicated game must persist its own save.");

    // The baton is a world pickup, not starting inventory. Walk to it and
    // interact, then assert the real runtime state and persisted save.
    await frame.locator("body").click({ position: { x: 10, y: 10 } });
    await page.keyboard.down("ArrowUp");
    await page.waitForTimeout(560);
    await page.keyboard.up("ArrowUp");
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(240);
    await page.keyboard.up("ArrowRight");
    await frame.locator("#interact").click();
    await frame.locator("#inventory").filter({ hasText: "Baton" }).waitFor({ timeout: 5000 });
    await page.waitForFunction(() => {
      const key = Object.keys(localStorage).find(item =>
        item.startsWith("nyx.game.save.") &&
        item.includes("nyx.subway-escape-night-shift.level1.v1")
      );
      if (!key) return false;
      try { return JSON.parse(localStorage.getItem(key) || "null")?.hasBaton === true; }
      catch { return false; }
    }, null, { timeout: 5000 });
    const gameSave = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(item =>
        item.startsWith("nyx.game.save.") &&
        item.includes("nyx.subway-escape-night-shift.level1.v1")
      );
      return key ? JSON.parse(localStorage.getItem(key) || "null") : null;
    });
    assert.equal(gameSave?.hasBaton, true, "The player must collect the service baton through real gameplay.");
    assert.equal(gameSave?.baton?.taken, true, "The service-baton pickup must be removed from the world after collection.");
    assert.equal(gameSave?.hasKey, false, "The brass key must remain a separate uncollected objective at this point.");
    assert.equal(gameSave?.open, false, "The emergency exit must remain locked before the brass key is collected.");
    assert.ok(Number.isFinite(gameSave?.p?.x) && Number.isFinite(gameSave?.p?.y), "The playable game did not persist the player's position.");
    assert.equal(gameSave?.hp, 3, "The fresh game must start with full health.");

    // Reload the actual sandboxed Game Production iframe. Its opaque origin
    // cannot use localStorage directly, so the parent workspace bridge must
    // restore the saved state and acknowledge it before this is a pass.
    await page.locator(".nyx-game-preview").evaluate(iframe => {
      const currentDocument = iframe.srcdoc;
      iframe.srcdoc = currentDocument;
    });
    await frame.locator("#toast").filter({ hasText: "Saved game restored" }).waitFor({ timeout: 10000 });
    await frame.locator("#inventory").filter({ hasText: "Baton" }).waitFor({ timeout: 5000 });
    const restoredGame = await frame.locator("body").evaluate(element => ({
      inventory: element.querySelector("#inventory")?.innerText || "",
      objective: element.querySelector("#objective")?.innerText || "",
      toast: element.querySelector("#toast")?.innerText || ""
    }));
    assert.match(restoredGame.inventory, /Baton/i, "The collected baton must survive a real Game Production iframe reload.");
    assert.match(restoredGame.toast, /Saved game restored/i, "The parent storage bridge must confirm restoration after iframe reload.");
    assert.deepEqual(browserErrors.filter(error => /uncaught|typeerror|referenceerror/i.test(error)), [], "The live game emitted runtime errors.");

    console.log(JSON.stringify({
      result: "CHAT_TO_GAME_IDENTITY_AND_PLAYABLE_HANDOFF_VERIFIED",
      appUrl,
      requestedTitle: "Subway Escape: Night Shift",
      generatedTitle: await frame.locator("h1").innerText(),
      world: await frame.locator("#world").innerText(),
      objectives: await frame.locator("#objective").innerText(),
      inventory: await frame.locator("#inventory").innerText(),
      savedPlayer: gameSave.p,
      controls: ["mobile movement", "interact", "attack", "restart"],
      initialSaveVerified: true,
      iframeReloadRestoreVerified: true,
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
