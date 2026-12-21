import test from "node:test";
import assert from "node:assert/strict";
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* Installed by the dedicated browser-test workflow. */ }
import { createGameHtml } from "../src/studios/GameStudioEngine.js";

test("NYX management game saves a real action and restores its economy state in Chromium", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const html = createGameHtml({ title: "NYX Management Save Restore", mode: "management" });
  const url = "data:text/html;charset=utf-8," + encodeURIComponent(html);
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => {
      window.__nyxSavedProgress = null;
      window.addEventListener("message", event => {
        if (event.data?.type === "NYX_GAME_PROGRESS") window.__nyxSavedProgress = event.data.payload;
      });
    });
    await page.goto(url);
    await page.getByRole("button", { name: "Plant crop" }).click();
    await page.waitForFunction(() => document.querySelector("#status")?.textContent.includes("Coins: 10"));
    await page.waitForFunction(() => window.__nyxSavedProgress?.specialistState?.player?.crops === 1);

    const saved = await page.evaluate(() => window.__nyxSavedProgress);
    assert.equal(saved.dimension, "2d");
    assert.equal(saved.specialistState.mode, "management");
    assert.equal(saved.specialistState.player.coins, 10);
    assert.equal(saved.specialistState.player.energy, 7);
    assert.equal(saved.specialistState.player.crops, 1);

    await page.reload();
    await page.evaluate(payload => window.postMessage({ type: "NYX_GAME_RESTORE_PROGRESS", payload }, "*"), saved);
    await page.waitForFunction(() => {
      const status = document.querySelector("#status")?.textContent || "";
      return status.includes("Coins: 10") && status.includes("Energy: 7") && status.includes("Crops: 1");
    });
    assert.deepEqual(errors, [], "save and restore must not produce browser runtime errors");
  } finally {
    await browser.close();
  }
});
