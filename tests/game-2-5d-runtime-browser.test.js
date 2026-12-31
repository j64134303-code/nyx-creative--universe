import test from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { createServer as createViteServer } from "vite";

let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* Installed by the 2.5D acceptance workflow. */ }

const blueprint = {
  version: 1, dimension: "2.5d", width: 960, height: 540, projectionMode: "perspective",
  playerId: "hero", gravity: 0,
  layers: [{ id: "world", depth: 0, parallax: 1 }],
  objects: [
    { id: "hero", x: 0, y: 0, z: 0, width: 34, height: 54, layer: "world", collider: { width: 30, height: 50 }, body: { type: "dynamic" }, controller: { speed: 240, depthSpeed: 200 }, payload: { visual: { kind: "character", color: "#d8b18b" } } },
    { id: "platform", x: 0, y: 100, z: 0, width: 600, height: 30, layer: "world", collider: { width: 600, height: 30 }, body: { type: "static" }, payload: { visual: { kind: "rect", color: "#455568" } } },
    { id: "beacon", x: 120, y: 0, z: 0, width: 24, height: 36, layer: "world", interactable: true, payload: { visual: { kind: "ellipse", color: "#74d8ca" } } }
  ],
  objectives: [{ id: "activate-beacon", title: "Activate the beacon", type: "interact", targetId: "beacon" }]
};

test("generated 2.5D game plays, completes objectives and restores saved progress in Chromium", {
  skip: !chromium && "Playwright is installed by the dedicated 2.5D acceptance workflow",
  timeout: 90000
}, async () => {
  const vite = await createViteServer({ configFile: false, root: process.cwd(), logLevel: "error", server: { middlewareMode: true }, appType: "custom" });
  let browser;
  let http;
  try {
    const module = await vite.ssrLoadModule("/src/studios/Game2_5DGameRuntime.js");
    const html = module.createGame2_5DHtml({
      title: "Generated Depth World",
      gameInstanceId: "browser-acceptance",
      instructions: "Move to the beacon and interact.",
      sceneBlueprint: blueprint,
      assetManifest: { assets: [], audioAssets: [] }
    });
    http = createHttpServer((request, response) => {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(html);
    });
    await new Promise(resolve => http.listen(0, "127.0.0.1", resolve));
    const address = http.address();
    assert.ok(address && typeof address === "object");
    browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto("http://127.0.0.1:" + address.port, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector("#status")?.textContent.includes("World assets loaded"), { timeout: 15000 });
    const initialPixels = await page.locator("canvas").evaluate(canvas => {
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      const colors = new Set();
      for (let i = 0; i < data.length; i += 4 * 101) colors.add(data[i] + "," + data[i + 1] + "," + data[i + 2]);
      return colors.size;
    });
    assert.ok(initialPixels > 5, "Generated 2.5D scene should draw a real multi-colour world.");
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(700);
    await page.keyboard.up("ArrowRight");
    await page.keyboard.down("e");
    await page.waitForTimeout(160);
    await page.keyboard.up("e");
    await page.waitForSelector(".objective.done", { timeout: 8000 });
    const saved = await page.evaluate(() => Object.keys(localStorage).some(key => key.includes("browser-acceptance")));
    assert.equal(saved, true, "Completing an objective should persist the game state.");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(".objective.done", { timeout: 10000 });
    assert.deepEqual(errors, [], "Generated game runtime must not produce uncaught browser errors.");

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    mobile.on("pageerror", error => errors.push(error.message));
    await mobile.goto("http://127.0.0.1:" + address.port, { waitUntil: "domcontentloaded" });
    await mobile.waitForFunction(() => document.querySelector("#status")?.textContent.includes("World assets loaded"), { timeout: 15000 });
    const canvasWidth = await mobile.locator("canvas").evaluate(canvas => canvas.getBoundingClientRect().width);
    assert.ok(canvasWidth <= 390, "Generated game canvas must fit a phone viewport.");
    await mobile.locator('[data-action="right"]').dispatchEvent("pointerdown", { pointerType: "touch", isPrimary: true });
    await mobile.waitForTimeout(300);
    await mobile.locator('[data-action="right"]').dispatchEvent("pointerup", { pointerType: "touch", isPrimary: true });
    assert.deepEqual(errors, [], "Mobile game runtime must not produce uncaught browser errors.");
    await mobile.close();
    await page.close();
  } finally {
    if (browser) await browser.close();
    if (http?.listening) await new Promise(resolve => http.close(resolve));
    await vite.close();
  }
});
