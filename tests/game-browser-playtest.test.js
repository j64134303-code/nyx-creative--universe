import test from "node:test";
import assert from "node:assert/strict";
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* Installed by the dedicated browser-test workflow. */ }
import { createGameHtml } from "../src/studios/GameStudioEngine.js";

test("NYX-generated 2D platformer runs in Chromium, accepts input, collects coins, restores and restarts", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const pageErrors = [];
    const progressEvents = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.setContent(createGameHtml({
      title: "NYX Level 1 Browser Playtest",
      mode: "platformer",
      instructions: "Move, jump, collect every coin and reach the finish."
    }));
    await page.evaluate(() => {
      window.__nyxProgress = [];
      window.addEventListener("message", event => {
        if (event.data?.type === "NYX_GAME_PROGRESS") window.__nyxProgress.push(event.data.payload);
      });
    });

    assert.equal(await page.locator("#coinCount").textContent(), "Coins: 0 / 7");
    assert.equal(await page.locator("#goalState").textContent(), "Finish: LOCKED");
    await page.keyboard.down("d");
    await page.waitForTimeout(450);
    await page.keyboard.up("d");
    await page.waitForFunction(() => document.querySelector("#coinCount")?.textContent !== "Coins: 0 / 7", { timeout: 3000 });
    assert.equal(await page.locator("#coinCount").textContent(), "Coins: 1 / 7");
    assert.equal(await page.locator("[data-hold='left']").isVisible(), true);
    assert.equal(await page.locator("[data-hold='right']").isVisible(), true);
    assert.equal(await page.locator("[data-jump]").isVisible(), true);

    await page.evaluate(() => window.postMessage({
      type: "NYX_GAME_RESTORE_PROGRESS",
      payload: {
        version: 1,
        dimension: "2d",
        score: 1,
        health: 2,
        frame: 120,
        player: { x: 200, y: 300 },
        coins: [{ x: 80, y: 465, taken: true }]
      }
    }, "*"));
    await page.waitForFunction(() => document.querySelector("#lives")?.textContent === "Lives: 2");
    assert.equal(await page.locator("#coinCount").textContent(), "Coins: 1 / 7");
    assert.match(await page.locator("#status").textContent(), /progress restored/i);

    await page.locator("#restart").click();
    assert.equal(await page.locator("#coinCount").textContent(), "Coins: 0 / 7");
    assert.equal(await page.locator("#lives").textContent(), "Lives: 3");
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser.close();
  }
});


test("NYX 2D platformer can be completed through real keyboard gameplay", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.setContent(createGameHtml({
      title: "NYX Level 1 Full Playthrough",
      mode: "platformer",
      instructions: "Collect every coin, avoid hazards and reach the finish."
    }));
    await page.evaluate(() => { window.__nyxProgress = []; window.addEventListener("message", event => { if (event.data?.type === "NYX_GAME_PROGRESS") window.__nyxProgress.push(event.data.payload); }); });
    const hold = async (keys, milliseconds) => {
      for (const key of keys) await page.keyboard.down(key);
      await page.waitForTimeout(milliseconds);
      for (const key of [...keys].reverse()) await page.keyboard.up(key);
    };
    const holdFrames = async (key, frames) => {
      await page.keyboard.down(key);
      await page.evaluate(count => new Promise(resolve => { let remaining = count; const step = () => { remaining -= 1; if (remaining <= 0) resolve(); else requestAnimationFrame(step); }; requestAnimationFrame(step); }), frames);
      await page.keyboard.up(key);
    };
    const waitForCoins = async count => {
      try { await page.waitForFunction(value => document.querySelector("#coinCount")?.textContent === "Coins: " + value + " / 7", count, { timeout: 3000 }); }
      catch (error) { const state = await page.evaluate(() => ({ hud: document.querySelector("#coinCount")?.textContent, status: document.querySelector("#status")?.textContent, progress: window.__nyxProgress.at(-1) || null })); throw new Error(error.message + " · gameplay state: " + JSON.stringify(state)); }
    };

    await hold(["d"], 100);
    await waitForCoins(1);
    await hold(["w", "d"], 400);
    await page.waitForTimeout(250);
    await waitForCoins(2);
    await hold(["d"], 170);
    await waitForCoins(3);

    await hold(["w", "d"], 350);
    await page.waitForTimeout(250);
    await hold(["d"], 150);
    await waitForCoins(4);

    await hold(["w", "d"], 400);
    await page.waitForTimeout(500);
    await hold(["ArrowLeft"], 50);
    await waitForCoins(5);

    await hold(["w", "d"], 500);
    await page.waitForTimeout(150);
    await waitForCoins(6);

    await hold(["w", "d"], 600);
    await page.waitForTimeout(150);
    await hold(["d"], 250);
    await waitForCoins(7);
    await page.locator("#game").click({ position: { x: 900, y: 400 } });
    await hold(["d"], 250);
    await page.waitForTimeout(800);
    try { await page.waitForFunction(() => /LEVEL COMPLETE/i.test(document.querySelector("#status")?.textContent || ""), undefined, { timeout: 5000 }); }
    catch (error) { const state = await page.evaluate(() => ({ hud: document.querySelector("#coinCount")?.textContent, status: document.querySelector("#status")?.textContent, player: window.__nyxProgress.at(-1)?.player || null, progress: window.__nyxProgress.at(-1) || null })); throw new Error(error.message + " · finish state: " + JSON.stringify(state)); }
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser.close();
  }
});


test("NYX 2D platformer touch controls respond in mobile Chromium emulation", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.setContent(createGameHtml({
      title: "NYX Android Touch Test",
      mode: "platformer",
      instructions: "Use the touch arrows and jump button."
    }));
    const canvas = page.locator("#game");
    await canvas.waitFor({ state: "visible" });
    const before = await canvas.screenshot();
    const cdp = await context.newCDPSession(page);
    const touchHold = async locator => {
      const box = await locator.boundingBox();
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1, radiusX: 3, radiusY: 3, force: 1 };
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
      await page.waitForTimeout(180);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await touchHold(page.locator('[data-hold="right"]'));
    const afterMove = await canvas.screenshot();
    assert.notDeepEqual(afterMove, before, "right touch control should change the player position");
    await touchHold(page.locator("[data-jump]"));
    await page.waitForTimeout(120);
    const afterJump = await canvas.screenshot();
    assert.notDeepEqual(afterJump, afterMove, "jump touch control should change the player position");
    assert.equal(await page.locator('[data-hold="left"]').count(), 1);
    assert.deepEqual(pageErrors, []);
    await context.close();
  } finally {
    await browser.close();
  }
});
