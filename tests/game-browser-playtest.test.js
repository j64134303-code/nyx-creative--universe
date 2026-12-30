import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* Installed by the dedicated browser-test workflow. */ }
import { createGameHtml, GAME_MODES } from "../src/studios/GameStudioEngine.js";


test("NYX original 2D Level 1 plays through its own archive world, combat, objectives and recovery", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const { createInstructionDrivenGameHtml } = await import("../src/studios/GameInstructionRuntime.js");
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const campaign = {
      version: 1,
      title: "Lanterns Below",
      activeLevelId: "sunken-archive-01",
      levels: [{
        id: "sunken-archive-01",
        title: "The Sunken Archive",
        environment: "The flooded records vault beneath Mombasa",
        objectives: [
          "Find the brass key",
          "Collect the signal flare",
          "Defeat the archive warden",
          "Open the floodgate exit"
        ],
        entities: [
          { id: "brass-key", name: "Brass key", kind: "item", x: 88, y: 250, width: 40, height: 32, color: "#d6a84f" },
          { id: "signal-flare", name: "Signal flare", kind: "item", x: 170, y: 250, width: 36, height: 32, color: "#ff7043" },
          { id: "archive-warden", name: "Archive warden", kind: "enemy", x: 300, y: 250, width: 38, height: 38, health: 2, damage: 0, speed: 0.2, attackRange: 20, attackCooldown: 600, sightRange: 100, command: "guard" },
          { id: "floodgate-exit", name: "Floodgate exit", kind: "door", x: 850, y: 245, width: 48, height: 48, requiresItem: "Brass key" }
        ]
      }]
    };
    const html = createGameHtml({
      title: "Lanterns Below",
      mode: "custom",
      creatorDirected: true,
      gameInstanceId: "nyx-internal-level1-lanterns-below",
      brief: "A top-down 2D adventure through a flooded archive beneath Mombasa. Recover a brass key, collect a signal flare, defeat the archive warden and open the floodgate exit.",
      gameDesign: {
        world: "The Sunken Archive beneath Mombasa",
        description: "Water drips through the old records vault. A warden protects the floodgate.",
        camera: "top-down",
        objectives: ["Find the brass key", "Collect the signal flare", "Defeat the archive warden", "Open the floodgate exit"],
        entities: []
      },
      levelCampaign: campaign
    });
    await page.setContent(html);
    await page.evaluate(() => {
      window.__nyxSavedProgress = [];
      window.__nyxRestoreConfirmed = false;
      window.addEventListener("NYX_GAME_PROGRESS", event => window.__nyxSavedProgress.push(structuredClone(event.detail)));
      window.addEventListener("NYX_GAME_PROGRESS_RESTORED", () => { window.__nyxRestoreConfirmed = true; });
    });
    assert.equal(await page.locator("#world").textContent(), "World: The flooded records vault beneath Mombasa · The Sunken Archive (1/1)");
    assert.match(await page.locator("#objective").textContent(), /Level 1\/1 · 0\/4 · Find the brass key/);

    await page.locator("#action").click();
    await page.waitForFunction(() => /Collected Brass key/.test(document.querySelector("#status")?.textContent || ""));
    assert.match(await page.locator("#objective").textContent(), /1\/4 · Collect the signal flare/);

    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(350);
    await page.keyboard.up("ArrowRight");
    await page.locator("#action").click();
    await page.waitForFunction(() => /Collected Signal flare/.test(document.querySelector("#status")?.textContent || ""));
    assert.match(await page.locator("#objective").textContent(), /2\/4 · Defeat the archive warden/);

    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(500);
    await page.keyboard.up("ArrowRight");
    await page.locator("#attack").click();
    await page.waitForTimeout(400);
    await page.locator("#attack").click();
    await page.waitForFunction(() => /Archive warden defeated/.test(document.querySelector("#status")?.textContent || ""), { timeout: 4000 });
    assert.match(await page.locator("#objective").textContent(), /3\/4 · Open the floodgate exit/);

    const saved = await page.evaluate(() => window.__nyxSavedProgress.at(-1));
    assert.ok(saved, "game should emit durable progress after gameplay actions");
    assert.equal(saved.inventory.includes("Brass key"), true);
    assert.equal(saved.inventory.includes("Signal flare"), true);
    assert.ok(saved.completed.includes("archive-warden"));

    await page.locator("#restart").click();
    await page.evaluate(payload => window.dispatchEvent(new CustomEvent("NYX_GAME_RESTORE_PROGRESS", { detail: payload })), saved);
    await page.waitForFunction(() => window.__nyxRestoreConfirmed === true);
    assert.equal(await page.locator("#objective").textContent().then(value => /3\/4/.test(value)), true);
    assert.match(await page.locator("#objective").textContent(), /3\/4 · Open the floodgate exit/);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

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


test("NYX 2D platformer exposes responsive touch controls in mobile Chromium emulation", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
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
    const canvasBox = await canvas.boundingBox();
    assert.ok(canvasBox.width <= 390, "game canvas should fit the mobile viewport");
    for (const selector of ['[data-hold="left"]', '[data-hold="right"]', "[data-jump]"]) {
      const control = page.locator(selector);
      await control.waitFor({ state: "visible" });
      assert.ok(await control.isVisible());
    }
    assert.equal(await page.locator(".touch button").count(), 3);
    assert.deepEqual(pageErrors, []);
    await context.close();
  } finally {
    await browser.close();
  }
});



test("NYX 2D campaign runtime loads and resumes a distinct saved Level 2", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const campaign = {
      version: 1, title: "The Long Journey", activeLevelId: "level-001", editingLevelId: "level-002",
      levels: [
        { id: "level-001", title: "The Green Valley", objective: "Find the valley crystals.", difficulty: "easy", environment: "forest", unlocked: true, completed: true },
        { id: "level-002", title: "The Frozen Pass", objective: "Cross the frozen mountain and reach the beacon.", difficulty: "hard", environment: "snow", enemies: ["ice guardian"], mechanics: ["sliding"], unlocked: true, completed: false },
        { id: "level-003", title: "The Volcanic Gate", objective: "Escape the volcanic gate.", difficulty: "expert", environment: "volcanic", enemies: ["lava sentinel"], unlocked: false, completed: false }
      ]
    };
    await page.setContent(createGameHtml({ title: "The Long Journey", mode: "platformer", levelCampaign: campaign }));
    assert.equal(await page.locator("#levelLabel").textContent(), "Level 1 / 3");
    assert.match(await page.locator("#objective").textContent(), /valley crystals/i);
    const saved = {
      version: 1, dimension: "2d", score: 0, health: 3, frame: 30,
      campaignState: {
        activeLevelId: "level-002",
        completedLevelIds: ["level-001"],
        unlockedLevelIds: ["level-001", "level-002"],
        currentLevelIndex: 1,
        levelProgress: { "level-002": { coins: [], lives: 3, player: { x: 42, y: 462 } } }
      }
    };
    await page.evaluate(payload => window.postMessage({ type: "NYX_GAME_RESTORE_PROGRESS", payload }, "*"), saved);
    assert.equal(await page.locator("#levelLabel").textContent(), "Level 2 / 3");
    assert.equal(await page.locator("#gameTitle").textContent(), "The Long Journey · The Frozen Pass");
    assert.match(await page.locator("#objective").textContent(), /frozen mountain/i);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test("NYX investigation game saves, restores and completes a case", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    const loadCase = async () => page.setContent(createGameHtml({
      title: "NYX Investigation Save Test",
      mode: "investigation",
      instructions: "Collect evidence, interview suspects and solve the case."
    }));
    await loadCase();
    await page.evaluate(() => {
      window.__nyxProgress = [];
      // Capture the payload at the parent messaging boundary. In this
      // top-level harness, parent and game window are the same browsing context.
      const parentWindow = window.parent;
      const originalPostMessage = parentWindow.postMessage.bind(parentWindow);
      parentWindow.postMessage = (message, targetOrigin, transfer) => {
        if (message?.type === "NYX_GAME_PROGRESS") window.__nyxProgress.push(message.payload);
        return originalPostMessage(message, targetOrigin, transfer);
      };
    });

    await page.getByRole("button", { name: "Collect evidence" }).first().click();
    await page.getByRole("button", { name: "The Forensics Room" }).click();
    await page.getByRole("button", { name: "Collect evidence" }).nth(1).click();
    await page.getByRole("button", { name: "Question suspect" }).first().click();
    await page.locator("#culprit").selectOption("mara");
    await page.locator("#motive").selectOption("blackmail");

    await page.waitForFunction(() => {
      const latest = window.__nyxProgress?.at(-1);
      return latest?.specialistState?.mode === "investigation"
        && latest.specialistState.interviewed?.includes("mara")
        && latest.specialistState.culprit === "mara"
        && latest.specialistState.motive === "blackmail";
    });
    const saved = await page.evaluate(() => window.__nyxProgress.at(-1));
    assert.equal(saved.dimension, "2d");
    assert.equal(saved.specialistState.mode, "investigation");
    assert.deepEqual(new Set(saved.specialistState.found), new Set(["broken-watch", "fiber"]));
    assert.deepEqual(new Set(saved.specialistState.visited), new Set(["crime", "lab"]));
    assert.deepEqual(saved.specialistState.interviewed, ["mara"]);
    assert.equal(saved.specialistState.culprit, "mara");
    assert.equal(saved.specialistState.motive, "blackmail");

    await loadCase();
    await page.evaluate(payload => window.postMessage({ type: "NYX_GAME_RESTORE_PROGRESS", payload }, "*"), saved);
    assert.equal(await page.locator("#progress").textContent(), "2 / 7 clues");
    assert.equal(await page.locator("#locationText").textContent(), "The first tests are ready. Small details are beginning to contradict the witnesses.");
    assert.equal(await page.getByRole("button", { name: "Evidence collected" }).count(), 1);
    assert.equal(await page.getByRole("button", { name: "Interview recorded" }).count(), 1);
    assert.equal(await page.locator("#culprit").inputValue(), "mara");
    assert.equal(await page.locator("#motive").inputValue(), "blackmail");

    await page.getByRole("button", { name: "The Old Library" }).click();
    await page.getByRole("button", { name: "Collect evidence" }).first().click();
    await page.getByRole("button", { name: "Collect evidence" }).click();
    assert.equal(await page.locator("#progress").textContent(), "4 / 7 clues");
    assert.equal(await page.locator("#accuse").isDisabled(), false);
    await page.locator("#accuse").click();
    assert.match(await page.locator("#ending").textContent(), /CASE SOLVED/);
    await page.waitForFunction(() => window.__nyxProgress?.some(progress => progress.ended === true && progress.won === true));
    const completed = await page.evaluate(() => window.__nyxProgress.at(-1));
    assert.equal(completed.ended, true);
    assert.equal(completed.won, true);
    assert.equal(completed.specialistState.solved, true);

    await loadCase();
    await page.evaluate(payload => window.postMessage({ type: "NYX_GAME_RESTORE_PROGRESS", payload }, "*"), completed);
    assert.equal(await page.locator("#progress").textContent(), "4 / 7 clues");
    assert.match(await page.locator("#ending").textContent(), /CASE SOLVED/);
    assert.equal(await page.locator("#accuse").isDisabled(), true);
    assert.match(await page.locator("#status").textContent(), /Case closed/);
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser.close();
  }
});


test("every built-in 2D genre engine launches in Chromium with a real interactive surface", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const failures = [];
    page.on("pageerror", error => failures.push(error.stack || error.message));
    for (const mode of GAME_MODES) {
      failures.length = 0;
      const html = createGameHtml({
        title: "NYX Genre Smoke Test — " + mode.label,
        mode: mode.id,
        instructions: "Test the generated " + mode.label + " game."
      });
      const start = html.indexOf("<script>") + 8;
      const end = html.indexOf("</script>", start);
      assert.ok(start >= 8 && end > start, mode.id + " must include a standalone game script");
      assert.doesNotThrow(() => new Function(html.slice(start, end)), mode.id + " script must parse");
      await page.setContent(html);
      await page.locator("main").waitFor({ state: "visible" });
      assert.ok(await page.locator("button").count() > 0, mode.id + " must expose interactive controls");
      assert.ok(await page.locator("canvas, [role='application'], #choices, #locations, #board, #game, #objects").count() > 0,
        mode.id + " must expose a game surface");
      const restart = page.locator("#restart");
      if (await restart.count() && mode.id !== "investigation") await restart.click();
      assert.deepEqual(failures, [], mode.id + " must launch without browser runtime errors");
    }
  } finally {
    await browser.close();
  }
});

test("specialized 2D engines execute distinct player actions in Chromium without runtime errors", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setContent(createGameHtml({ mode: "management" }));
    await page.getByRole("button", { name: "Plant crop" }).click();
    assert.match(await page.locator("#status").textContent(), /Crops: 1/);
    await page.getByRole("button", { name: "Harvest" }).click();
    assert.match(await page.locator("#status").textContent(), /Crops: 0/);
    assert.match(await page.locator("#status").textContent(), /Coins: 13/);
    await page.setContent(createGameHtml({ mode: "tower-defense" }));
    await page.locator("canvas").click({ position: { x: 180, y: 180 } });
    assert.deepEqual(errors, [], "specialized player actions must not throw browser runtime errors");
  } finally {
    await browser.close();
  }
});


test("specialized 2D modes respond to their core gameplay actions in Chromium", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));

    await page.setContent(createGameHtml({ mode: "fighting" }));
    await page.getByRole("button", { name: "Attack" }).click();
    assert.match(await page.locator("#status").textContent(), /Rival health: 86/);
    await page.getByRole("button", { name: "Guard" }).click();

    await page.setContent(createGameHtml({ mode: "board", localPlayers: 2 }));
    await page.locator("#game").click({ position: { x: 360, y: 150 } });
    assert.match(await page.locator("#status").textContent(), /Player 2 turn: O/);

    await page.setContent(createGameHtml({ mode: "tactical" }));
    await page.getByRole("button", { name: "Move / End turn" }).click();
    assert.match(await page.locator("#status").textContent(), /Turn: 1/);

    await page.setContent(createGameHtml({ mode: "racing" }));
    const before = await page.locator("#status").textContent();
    await page.keyboard.down("ArrowUp");
    await page.waitForTimeout(500);
    await page.keyboard.up("ArrowUp");
    const after = await page.locator("#status").textContent();
    assert.notEqual(after, before, "racing input should change speed or progress");

    await page.setContent(createGameHtml({ mode: "tower-defense" }));
    await page.locator("canvas").click({ position: { x: 180, y: 180 } });
    await page.getByRole("button", { name: "Place tower" }).click();

    assert.deepEqual(errors, [], "specialized core actions must not produce browser runtime errors");
  } finally {
    await browser.close();
  }
});


test("NYX horror engine runs flashlight, hiding and threat systems in Chromium", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto("data:text/html;charset=utf-8," + encodeURIComponent(createGameHtml({ mode: "horror", title: "The Quiet House" })));
    await page.getByRole("button", { name: "Flashlight on/off" }).click();
    assert.match(await page.locator("#battery").textContent(), /Flashlight: 9[0-9]%|Flashlight: 100%/);
    await page.getByRole("button", { name: "Hide / emerge" }).click();
    assert.match(await page.locator("#status").textContent(), /hiding/i);
    await page.getByRole("button", { name: "Hide / emerge" }).click();
    await page.getByRole("button", { name: "Up" }).click();
    assert.match(await page.locator("#threat").textContent(), /Threat:/);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});


test("NYX escape room supports clue collection, multi-room progression, solving and save restore in Chromium", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => {
      window.__nyxSavedProgress = null;
      window.addEventListener("message", event => {
        if (event.data?.type === "NYX_GAME_PROGRESS") window.__nyxSavedProgress = event.data.payload;
      });
    });
    const url = "data:text/html;charset=utf-8," + encodeURIComponent(createGameHtml({
      title: "The Locked Observatory", mode: "escape-room"
    }));
    await page.goto(url);
    await page.getByRole("button", { name: "Inspect the painting" }).click();
    await page.getByRole("button", { name: "Search the desk" }).click();
    assert.match(await page.locator("#inventory").textContent(), /brass key.*UV lens|UV lens.*brass key/);
    await page.getByRole("button", { name: "Hallway" }).click();
    await page.getByRole("button", { name: "Open the cabinet" }).click();
    await page.getByRole("button", { name: "Inspect the wall" }).click();
    assert.match(await page.locator("#clue").textContent(), /3-1-4-2/);
    await page.getByRole("button", { name: "Observatory" }).click();
    await page.locator("#code").fill("3142");
    await page.getByRole("button", { name: "Unlock exit" }).click();
    await page.waitForFunction(() => window.__nyxSavedProgress?.won === true);
    const saved = await page.evaluate(() => window.__nyxSavedProgress);
    assert.equal(saved.specialistState.mode, "escape-room");
    assert.equal(saved.specialistState.room, "lab");
    assert.equal(saved.specialistState.solved, true);
    assert.equal(saved.ended, true);
    await page.reload();
    await page.evaluate(payload => window.postMessage({ type: "NYX_GAME_RESTORE_PROGRESS", payload }, "*"), saved);
    await page.waitForFunction(() => /ESCAPED/.test(document.querySelector("#status")?.textContent || ""));
    assert.equal(await page.locator("#roomName").textContent(), "The Observatory");
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});


test("creator-directed 2D Level 1 plays through its authored objectives, enemy and save state in Chromium", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => {
      window.__nyxRuntimeSaves = [];
      window.addEventListener("NYX_GAME_PROGRESS", event => window.__nyxRuntimeSaves.push(event.detail));
    });
    const objectives = ["Collect the brass key", "Defeat the station guard", "Reach the emergency exit"];
    const html = createGameHtml({
      title: "Creator-Directed Level 1",
      mode: "horror",
      creatorDirected: true,
      brief: "A tense station escape with a key, a guard and an emergency exit.",
      gameDesign: {
        world: "Creator-designed underground subway",
        objectives,
        weapon: { name: "Service baton", mode: "melee", damage: 3, range: 180, cooldown: 6 },
        entities: [
          { id: "brass-key", name: "Brass key", kind: "item", x: 80, y: 250, width: 30, height: 30 },
          { id: "station-guard", name: "Station guard", kind: "enemy", command: "hold", x: 140, y: 250, width: 34, height: 34, health: 3, speed: 0.1, attackRange: 20, sightRange: 80 },
          { id: "station-survivor", name: "Station survivor", kind: "ally", command: "hold", x: 300, y: 350, width: 30, height: 30 },
          { id: "emergency-exit", name: "Emergency exit", kind: "goal", x: 90, y: 250, width: 30, height: 30 }
        ]
      },
      levelCampaign: {
        version: 1, title: "Subway Escape", activeLevelId: "level-001",
        levels: [{ id: "level-001", title: "The First Platform", objective: objectives.join("; "), objectives, environment: "subway", unlocked: true }]
      }
    });
    await page.goto("data:text/html;charset=utf-8," + encodeURIComponent(html));
    assert.equal(await page.locator("#game").count(), 1);
    assert.match(await page.locator("#objective").textContent(), /Collect the brass key/);
    assert.equal(await page.getByRole("button", { name: "Squad Hold" }).isVisible(), true);

    await page.getByRole("button", { name: "Squad Hold" }).click();
    await page.waitForFunction(() => window.__nyxRuntimeSaves.at(-1)?.allyCommand === "hold");
    await page.getByRole("button", { name: "Interact" }).click();
    await page.waitForFunction(() => window.__nyxRuntimeSaves.at(-1)?.entities?.some(entity => entity.id === "brass-key" && entity.active === false));
    assert.match(await page.locator("#objective").textContent(), /1\/3/);
    assert.match(await page.locator("#status").textContent(), /Items: 1/);

    await page.locator("#attack").click();
    await page.waitForFunction(() => window.__nyxRuntimeSaves.at(-1)?.entities?.some(entity => entity.id === "station-guard" && entity.active === false), { timeout: 4000 });
    assert.match(await page.locator("#objective").textContent(), /2\/3/);

    await page.getByRole("button", { name: "Interact" }).click();
    await page.waitForFunction(() => /Campaign finished/i.test(document.querySelector("#status")?.textContent || ""));
    assert.match(await page.locator("#objective").textContent(), /3\/3/);
    const completed = await page.evaluate(() => window.__nyxRuntimeSaves.at(-1));
    assert.equal(completed.ended, true);
    assert.deepEqual(new Set(completed.completed), new Set(["brass-key", "station-guard", "emergency-exit"]));
    assert.equal(completed.allyCommand, "hold");
    assert.equal(completed.entities.find(entity => entity.id === "station-guard").command, "hold");

    for (const command of ["follow", "defend", "attack"]) {
      await page.getByRole("button", { name: "Squad " + command[0].toUpperCase() + command.slice(1) }).click();
      await page.waitForFunction(value => window.__nyxRuntimeSaves.at(-1)?.allyCommand === value, command);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});


test("creator-directed racing, stealth, tactical-combat, investigation and puzzle briefs produce interactive games in the studio engine", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  let activeHtml = "";
  const server = createServer((_request, response) => { response.writeHead(200, { "content-type": "text/html; charset=utf-8" }); response.end(activeHtml); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const cases = [
    {
      genre: "racing",
      title: "Coastline Rally",
      brief: "Create an original 2D racing game. Drive the rally car along a coastal route and reach the checkpoint.",
      design: { world: "Cliffside coastal rally course", camera: "top-down", mechanics: ["vehicle driving", "racing", "route navigation"], entities: [{ id: "rally-car", name: "Rally car", kind: "vehicle", vehicleType: "ground", x: 45, y: 245, width: 60, height: 50, routePoints: [{ x: 75, y: 270 }, { x: 500, y: 270 }, { x: 850, y: 400 }] }, { id: "checkpoint", name: "Coastal checkpoint", kind: "station", x: 820, y: 380 }], objectives: ["Board the rally car", "Reach the coastal checkpoint"] },
      verify: async page => {
        // The instruction runtime spawns the player at (70, 270); this authored vehicle
        // is already within interaction range, so test the real boarding action directly.
        await page.getByRole("button", { name: "Interact" }).click();
        await page.waitForFunction(() => document.querySelector("#status")?.textContent.includes("Boarded Rally car"), { timeout: 5000 });
        await page.keyboard.down("ArrowRight"); await page.waitForTimeout(250); await page.keyboard.up("ArrowRight");
        assert.match(await page.locator("#status").textContent(), /Boarded Rally car/);
      }
    },
    {
      genre: "stealth",
      title: "Museum After Dark",
      brief: "Create an original 2D stealth infiltration game. Sneak through a museum, hide behind cover and avoid the patrol guard.",
      design: { world: "Closed modern art museum", camera: "top-down", mechanics: ["stealth", "sneaking", "hide", "infiltration"], entities: [{ id: "cover", name: "Marble display plinth", kind: "cover", x: 45, y: 245, width: 60, height: 50, solid: true }, { id: "guard", name: "Patrol guard", kind: "enemy", x: 650, y: 200, speed: 0.5, sightRange: 120, command: "patrol" }, { id: "exit", name: "Staff exit", kind: "goal", x: 850, y: 250 }], objectives: ["Reach the staff exit"] },
      verify: async page => {
        const hide = page.locator('[data-key="hide"]');
        await hide.dispatchEvent("pointerdown", { pointerId: 1, pointerType: "touch", isPrimary: true });
        await page.waitForFunction(() => document.querySelector("#status")?.textContent.includes("Hidden"), { timeout: 5000 });
        assert.match(await page.locator("#status").textContent(), /Visibility: 0%.*Hidden/);
        await hide.dispatchEvent("pointerup", { pointerId: 1, pointerType: "touch", isPrimary: true });
      }
    },
    {
      genre: "tactical-combat",
      title: "Outpost Delta",
      brief: "Create an original 2D tactical combat mission. Defeat the sentry and secure the outpost.",
      design: { world: "Remote desert communications outpost", camera: "top-down", mechanics: ["tactical combat", "melee combat", "enemy encounter"], weapon: { name: "Pulse blade", mode: "melee", damage: 1, range: 120, cooldown: 18 }, entities: [{ id: "sentry", name: "Outpost sentry", kind: "enemy", x: 95, y: 245, width: 38, height: 48, health: 2, speed: 0.1, command: "hold", sightRange: 80 }], objectives: ["Defeat the outpost sentry"] },
      verify: async page => {
        await page.getByRole("button", { name: "Attack", exact: true }).click(); await page.waitForTimeout(400);
        await page.getByRole("button", { name: "Attack", exact: true }).click(); await page.waitForTimeout(250);
        await page.waitForFunction(() => document.querySelector("#status")?.textContent.includes("Campaign levels completed: 1"));
        assert.match(await page.locator("#status").textContent(), /Outpost sentry defeated/);
      }
    },
    {
      genre: "investigation",
      title: "The Glasshouse Cipher",
      brief: "Create an original 2D detective investigation game. Question the witness and collect evidence to solve the mystery.",
      design: { world: "Locked botanical glasshouse at midnight", camera: "top-down", mechanics: ["investigation", "dialogue", "evidence collection", "deduction"], entities: [{ id: "witness", name: "Night witness", kind: "npc", x: 45, y: 245, width: 60, height: 50, dialogue: "I saw the curator leave through the eastern door.", evidence: true }, { id: "clue", name: "Broken glass fragment", kind: "item", x: 320, y: 250, evidence: true }], objectives: ["Question the night witness", "Inspect the broken glass fragment"] },
      verify: async page => {
        await page.getByRole("button", { name: "Interact" }).click(); await page.waitForTimeout(100);
        await page.waitForFunction(() => document.querySelector("#status")?.textContent.includes("Evidence: 1"));
        assert.match(await page.locator("#status").textContent(), /I saw the curator leave/);
      }
    },
    {
      genre: "puzzle",
      title: "Clockwork Conservatory",
      brief: "Create an original 2D environmental puzzle game. Collect the brass gear, activate the mechanism and open the greenhouse door.",
      design: { world: "Abandoned clockwork greenhouse", camera: "top-down", mechanics: ["environmental puzzle", "inventory", "switches", "locked doors"], entities: [{ id: "gear", name: "Brass gear", kind: "item", x: 45, y: 245, width: 60, height: 50 }, { id: "mechanism", name: "Clockwork mechanism", kind: "switch", x: 360, y: 250, linkedTo: "greenhouse-door" }, { id: "greenhouse-door", name: "Greenhouse door", kind: "door", x: 820, y: 245, requiresItem: "Brass gear" }], objectives: ["Collect the brass gear", "Activate the clockwork mechanism", "Open the greenhouse door"] },
      verify: async page => {
        await page.getByRole("button", { name: "Interact" }).click(); await page.waitForTimeout(100);
        await page.waitForFunction(() => document.querySelector("#status")?.textContent.includes("Items: 1"));
        assert.match(await page.locator("#status").textContent(), /Brass gear/);
      }
    }
  ];
  try {
    for (const scenario of cases) {
      const html = createGameHtml({ title: scenario.title, mode: "custom", brief: scenario.brief, instructions: scenario.brief, gameDesign: scenario.design, creatorDirected: true, gameInstanceId: "genre-test-" + scenario.genre });
      assert.ok(html.includes(scenario.design.world), scenario.genre + ": creator world was not included in the build");
      for (const entity of scenario.design.entities) assert.ok(html.includes(entity.name), scenario.genre + ": entity missing: " + entity.name);
      for (const objective of scenario.design.objectives) assert.ok(html.includes(objective), scenario.genre + ": objective missing: " + objective);
      activeHtml = html;
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      const errors = [];
      page.on("pageerror", error => errors.push(error.stack || error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "load" });
      await page.waitForTimeout(100);
      await scenario.verify(page);
      assert.deepEqual(errors, [], scenario.genre + ": generated game threw a browser error");
      await page.waitForTimeout(450);
      const persisted = await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith("nyx.game.progress.") || key.startsWith("nyx-game-progress:")));
      assert.equal(persisted, true, scenario.genre + ": game did not persist its own progress");
      await page.close();
    }
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});


test("NYX rescue engine completes a survivor evacuation and restores its progress on a mobile-sized browser", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true
    });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const html = createGameHtml({
      title: "Stormfront Rescue",
      mode: "rescue",
      instructions: "Locate stranded survivors, escort each one to the evacuation zone and avoid the flood and fire hazards."
    });
    await page.setContent(html);
    await page.evaluate(() => {
      window.__rescueProgress = [];
      window.addEventListener("message", event => {
        if (event.data?.type === "NYX_GAME_PROGRESS") window.__rescueProgress.push(event.data.payload);
      });
    });
    assert.match(await page.locator("#objective").textContent(), /Evacuated 0\/3/);
    for (const selector of ["[data-move='up']", "[data-move='down']", "[data-move='left']", "[data-move='right']", "#interact", "#restart"]) {
      assert.equal(await page.locator(selector).isVisible(), true, selector + " must be visible on mobile");
    }

    const hold = async (key, milliseconds) => {
      await page.keyboard.down(key);
      await page.waitForTimeout(milliseconds);
      await page.keyboard.up(key);
    };
    await hold("d", 1100);
    await hold("w", 650);
    await page.locator("#interact").click();
    await page.waitForFunction(() => /Escorting Maya/.test(document.querySelector("#status")?.textContent || ""), null, { timeout: 5000 });

    await hold("d", 3000);
    await hold("s", 250);
    await page.locator("#interact").click();
    await page.waitForFunction(() => /Evacuated 1\/3/.test(document.querySelector("#objective")?.textContent || ""), null, { timeout: 5000 });
    await page.waitForFunction(() => {
      const latest = window.__rescueProgress?.at(-1);
      return latest?.specialistState?.survivors?.filter(person => person.evacuated).length === 1;
    }, null, { timeout: 3000 });
    const saved = await page.evaluate(() => window.__rescueProgress.at(-1));
    assert.equal(saved.specialistState.mode, "rescue");
    assert.equal(saved.specialistState.survivors.filter(person => person.evacuated).length, 1);

    await page.setContent(html);
    await page.evaluate(() => {
      window.__rescueProgress = [];
      window.addEventListener("message", event => {
        if (event.data?.type === "NYX_GAME_PROGRESS") window.__rescueProgress.push(event.data.payload);
      });
    });
    await page.waitForTimeout(80);
    await page.evaluate(payload => window.postMessage({ type: "NYX_GAME_RESTORE_PROGRESS", payload }, "*"), saved);
    await page.waitForFunction(() => /Evacuated 1\/3/.test(document.querySelector("#objective")?.textContent || ""), null, { timeout: 3000 });
    await page.locator("#restart").click();
    assert.match(await page.locator("#objective").textContent(), /Evacuated 0\/3/);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
