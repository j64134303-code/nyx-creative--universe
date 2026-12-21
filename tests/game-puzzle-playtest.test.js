import test from "node:test";
import assert from "node:assert/strict";
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* Installed by the dedicated browser-test workflow. */ }
import { createGameHtml } from "../src/studios/GameStudioEngine.js";

test("NYX sliding puzzle accepts only adjacent moves and updates the board in Chromium", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => {
      const original = CanvasRenderingContext2D.prototype.fillText;
      window.__nyxPuzzleDraws = [];
      CanvasRenderingContext2D.prototype.fillText = function (value, x, y, ...rest) {
        if (/^(?:[1-9]|1[0-5])$/.test(String(value))) {
          window.__nyxPuzzleDraws.push({ value: Number(value), x, y });
        }
        return original.call(this, value, x, y, ...rest);
      };
    });
    await page.goto("data:text/html;charset=utf-8," + encodeURIComponent(createGameHtml({ title: "NYX Sliding Puzzle Playtest", mode: "puzzle" })));
    const canvas = page.locator("#game");
    await canvas.waitFor({ state: "visible" });

    const positions = async () => page.evaluate(() => {
      const latest = new Map();
      for (const draw of window.__nyxPuzzleDraws) latest.set(draw.value, draw);
      return [...latest.values()].map(draw => ({
        value: draw.value,
        col: Math.round((draw.x - 298) / 120),
        row: Math.round((draw.y - 99) / 120)
      }));
    });
    const before = await positions();
    assert.equal(before.length, 15, "the board must render all fifteen numbered tiles");
    const occupied = new Set(before.map(tile => tile.row * 4 + tile.col));
    const blankIndex = Array.from({ length: 16 }, (_, index) => index).find(index => !occupied.has(index));
    assert.notEqual(blankIndex, undefined, "one board cell must be empty");
    const blankRow = Math.floor(blankIndex / 4);
    const blankCol = blankIndex % 4;
    const adjacent = before.find(tile => Math.abs(tile.row - blankRow) + Math.abs(tile.col - blankCol) === 1);
    assert.ok(adjacent, "the empty cell must have a movable neighbour");

    const box = await canvas.boundingBox();
    const scaleX = box.width / 960;
    const scaleY = box.height / 540;
    await page.mouse.click(box.x + (298 + adjacent.col * 120) * scaleX, box.y + (99 + adjacent.row * 120) * scaleY);
    await page.waitForFunction(() => document.querySelector("#status")?.textContent.includes("Moves: 1"));
    const after = await positions();
    const moved = after.find(tile => tile.value === adjacent.value);
    assert.deepEqual(
      { row: moved.row, col: moved.col },
      { row: blankRow, col: blankCol },
      "the selected adjacent tile must slide into the empty cell"
    );
    assert.deepEqual(errors, [], "puzzle gameplay must not produce browser runtime errors");
  } finally {
    await browser.close();
  }
});

test("NYX sliding puzzle rejects a non-adjacent tile click", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
    await page.addInitScript(() => {
      const original = CanvasRenderingContext2D.prototype.fillText;
      window.__nyxPuzzleDraws = [];
      CanvasRenderingContext2D.prototype.fillText = function (value, x, y, ...rest) {
        if (/^(?:[1-9]|1[0-5])$/.test(String(value))) {
          window.__nyxPuzzleDraws.push({ value: Number(value), x, y });
        }
        return original.call(this, value, x, y, ...rest);
      };
    });
    await page.goto("data:text/html;charset=utf-8," + encodeURIComponent(createGameHtml({ title: "NYX Puzzle Illegal Move Test", mode: "puzzle" })));
    const tiles = await page.evaluate(() => {
      const latest = new Map();
      for (const draw of window.__nyxPuzzleDraws) latest.set(draw.value, draw);
      return [...latest.values()].map(draw => ({
        col: Math.round((draw.x - 298) / 120),
        row: Math.round((draw.y - 99) / 120)
      }));
    });
    const occupied = new Set(tiles.map(tile => tile.row * 4 + tile.col));
    const blank = Array.from({ length: 16 }, (_, index) => index).find(index => !occupied.has(index));
    const blankRow = Math.floor(blank / 4);
    const blankCol = blank % 4;
    const illegal = tiles.find(tile => Math.abs(tile.row - blankRow) + Math.abs(tile.col - blankCol) > 1);
    assert.ok(illegal, "the shuffled board must contain at least one non-adjacent tile");
    const canvas = page.locator("#game");
    const box = await canvas.boundingBox();
    const scaleX = box.width / 960;
    const scaleY = box.height / 540;
    await page.mouse.click(box.x + (298 + illegal.col * 120) * scaleX, box.y + (99 + illegal.row * 120) * scaleY);
    assert.match(await page.locator("#status").textContent(), /Moves: 0/);
  } finally {
    await browser.close();
  }
});


test("NYX sliding puzzle accepts a legal tile move through mobile touch input", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => {
      const original = CanvasRenderingContext2D.prototype.fillText;
      window.__nyxPuzzleDraws = [];
      CanvasRenderingContext2D.prototype.fillText = function (value, x, y, ...rest) {
        if (/^(?:[1-9]|1[0-5])$/.test(String(value))) {
          window.__nyxPuzzleDraws.push({ value: Number(value), x, y });
        }
        return original.call(this, value, x, y, ...rest);
      };
    });
    await page.goto("data:text/html;charset=utf-8," + encodeURIComponent(createGameHtml({ title: "NYX Android Puzzle Touch Test", mode: "puzzle" })));
    const canvas = page.locator("#game");
    const box = await canvas.boundingBox();
    const positions = await page.evaluate(() => {
      const latest = new Map();
      for (const draw of window.__nyxPuzzleDraws) latest.set(draw.value, draw);
      return [...latest.values()].map(draw => ({
        value: draw.value,
        col: Math.round((draw.x - 298) / 120),
        row: Math.round((draw.y - 99) / 120)
      }));
    });
    assert.equal(positions.length, 15);
    const occupied = new Set(positions.map(tile => tile.row * 4 + tile.col));
    const empty = Array.from({ length: 16 }, (_, index) => index).find(index => !occupied.has(index));
    const emptyRow = Math.floor(empty / 4);
    const emptyCol = empty % 4;
    const adjacent = positions.find(tile => Math.abs(tile.row - emptyRow) + Math.abs(tile.col - emptyCol) === 1);
    assert.ok(adjacent, "a legal touch target must exist beside the empty cell");
    const x = box.x + (298 + adjacent.col * 120) * box.width / 960;
    const y = box.y + (99 + adjacent.row * 120) * box.height / 540;
    await page.touchscreen.tap(x, y);
    await page.waitForFunction(() => document.querySelector("#status")?.textContent.includes("Moves: 1"));
    assert.deepEqual(errors, [], "touch gameplay must not produce browser runtime errors");
    await context.close();
  } finally {
    await browser.close();
  }
});
