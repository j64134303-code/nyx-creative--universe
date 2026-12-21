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


test("NYX local board game restores the exact board and next player's turn in Chromium", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const html = createGameHtml({ title: "NYX Board Save Restore", mode: "board", localPlayers: 2 });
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
    const canvas = page.locator("#game");
    const box = await canvas.boundingBox();
    const clickCell = async (col, row) => {
      await page.mouse.click(box.x + (360 + col * 120) * box.width / 960, box.y + (150 + row * 120) * box.height / 540);
    };
    await clickCell(0, 0);
    await page.waitForFunction(() => document.querySelector("#status")?.textContent.includes("Player 2 turn: O"));
    await page.waitForFunction(() => window.__nyxSavedProgress?.specialistState?.objects?.[0] === "X");
    const saved = await page.evaluate(() => window.__nyxSavedProgress);
    assert.equal(saved.specialistState.mode, "board");
    assert.equal(saved.specialistState.activeMark, "O");
    assert.equal(saved.specialistState.objects[0], "X");

    await page.reload();
    await page.evaluate(payload => window.postMessage({ type: "NYX_GAME_RESTORE_PROGRESS", payload }, "*"), saved);
    await page.waitForFunction(() => document.querySelector("#status")?.textContent.includes("Player 2 turn: O"));
    const restored = await page.evaluate(() => window.__nyxSavedProgress);
    assert.equal(restored.specialistState.objects[0], "X");
    assert.equal(restored.specialistState.activeMark, "O");

    const restoredBox = await canvas.boundingBox();
    await page.mouse.click(restoredBox.x + 480 * restoredBox.width / 960, restoredBox.y + 150 * restoredBox.height / 540);
    await page.waitForFunction(() => window.__nyxSavedProgress?.specialistState?.objects?.[1] === "O");
    assert.deepEqual(errors, [], "board save and restore must not produce browser runtime errors");
  } finally {
    await browser.close();
  }
});


test("NYX fighting game restores rival damage and continues the duel in Chromium", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const html = createGameHtml({ title: "NYX Fighting Save Restore", mode: "fighting" });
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
    await page.getByRole("button", { name: "Attack" }).click();
    await page.waitForFunction(() => window.__nyxSavedProgress?.specialistState?.objects?.[0]?.hp === 86);
    const saved = await page.evaluate(() => window.__nyxSavedProgress);
    assert.equal(saved.specialistState.mode, "fighting");
    assert.equal(saved.specialistState.player.hp, 100);
    assert.equal(saved.specialistState.objects[0].hp, 86);

    await page.reload();
    await page.evaluate(payload => window.postMessage({ type: "NYX_GAME_RESTORE_PROGRESS", payload }, "*"), saved);
    await page.waitForFunction(() => document.querySelector("#status")?.textContent.includes("Rival health: 86"));
    await page.getByRole("button", { name: "Attack" }).click();
    await page.waitForFunction(() => window.__nyxSavedProgress?.specialistState?.objects?.[0]?.hp === 72);
    assert.deepEqual(errors, [], "fighting save and restore must not produce browser runtime errors");
  } finally {
    await browser.close();
  }
});


test("NYX tower defense restores placed towers and continues the defense in Chromium", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const html = createGameHtml({ title: "NYX Tower Defense Save Restore", mode: "tower-defense" });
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
    await page.getByRole("button", { name: "Place tower" }).click();
    await page.waitForFunction(() => window.__nyxSavedProgress?.specialistState?.placed?.length === 1);
    const saved = await page.evaluate(() => window.__nyxSavedProgress);
    assert.equal(saved.specialistState.mode, "tower-defense");
    assert.equal(saved.specialistState.placed.length, 1);
    assert.ok(Number.isFinite(saved.specialistState.placed[0].x));
    assert.ok(Number.isFinite(saved.specialistState.placed[0].y));

    await page.reload();
    await page.evaluate(payload => window.postMessage({ type: "NYX_GAME_RESTORE_PROGRESS", payload }, "*"), saved);
    await page.waitForFunction(() => window.__nyxSavedProgress?.specialistState?.placed?.length === 1);
    await page.getByRole("button", { name: "Place tower" }).click();
    await page.waitForFunction(() => window.__nyxSavedProgress?.specialistState?.placed?.length === 2);
    assert.deepEqual(errors, [], "tower defense save and restore must not produce browser runtime errors");
  } finally {
    await browser.close();
  }
});


test("NYX horror game restores flashlight, hiding, keys and enemy state in Chromium", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const html = createGameHtml({ title: "NYX Horror Save Restore", mode: "horror" });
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
    await page.getByRole("button", { name: "Hide / emerge" }).click();
    await page.waitForFunction(() => window.__nyxSavedProgress?.specialistState?.mode === "horror" && window.__nyxSavedProgress.specialistState.hidden === true);
    const saved = await page.evaluate(() => window.__nyxSavedProgress);
    assert.equal(saved.dimension, "2d");
    assert.equal(saved.specialistState.mode, "horror");
    assert.equal(saved.specialistState.hidden, true);
    assert.equal(saved.specialistState.items.length, 3);
    assert.equal(saved.specialistState.flashlight, true);
    await page.reload();
    await page.evaluate(payload => window.postMessage({ type: "NYX_GAME_RESTORE_PROGRESS", payload }, "*"), saved);
    await page.waitForFunction(() => window.__nyxSavedProgress?.specialistState?.hidden === true);
    assert.match(await page.locator("#status").textContent(), /Progress restored/i);
    await page.getByRole("button", { name: "Hide / emerge" }).click();
    await page.getByRole("button", { name: "Flashlight on/off" }).click();
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
