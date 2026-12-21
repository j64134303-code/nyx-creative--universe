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
