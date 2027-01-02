import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* Installed by the dedicated Game Studio quality workflow. */ }

test("standalone 2.5D engine renders, animates, collides and responds to desktop and touch input in Chromium", {
  skip: !chromium && "Playwright is installed by the dedicated Game Studio quality workflow",
  timeout: 90000
}, async () => {
  const server = await createServer({
    configFile: false,
    root: process.cwd(),
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, strictPort: false }
  });
  let browser;
  try {
    await server.listen();
    const address = server.httpServer.address();
    assert.ok(address && typeof address === "object" && address.port > 0, "Vite must expose an ephemeral local port.");
    browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    const desktop = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const pageErrors = [];
    desktop.on("pageerror", error => pageErrors.push(error.message));
    const url = "http://127.0.0.1:" + address.port + "/tests/fixtures/game-2-5d-engine.html";
    await desktop.goto(url, { waitUntil: "domcontentloaded" });
    await desktop.waitForFunction(() => window.__NYX_2_5D__?.ready && window.__NYX_2_5D__?.render?.ok, { timeout: 20000 });
    await desktop.waitForFunction(() => window.__NYX_2_5D__?.scene?.getObject("hero")?.body?.grounded, { timeout: 12000 });

    const initial = await desktop.evaluate(() => {
      const canvas = document.querySelector("#world");
      const ctx = canvas.getContext("2d");
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const colors = new Set();
      for (let index = 0; index < pixels.length; index += 4 * 97) {
        colors.add(pixels[index] + "," + pixels[index + 1] + "," + pixels[index + 2]);
      }
      const engine = window.__NYX_2_5D__;
      return {
        heroX: engine.scene.getObject("hero").x,
        heroY: engine.scene.getObject("hero").y,
        frameCount: engine.frameCount,
        drawn: engine.render.drawn,
        objects: engine.render.objectCount,
        colors: colors.size,
        keyboardAttached: engine.keyboardAttached
      };
    });
    assert.ok(initial.frameCount > 3, "The engine render loop must continue advancing.");
    assert.ok(initial.drawn >= 10, "The renderer must draw layered scene objects.");
    assert.ok(initial.objects >= 10);
    assert.ok(initial.colors >= 5, "The canvas must contain multiple rendered scene colors, not a blank fill.");
    assert.equal(initial.keyboardAttached, true);

    await desktop.keyboard.down("ArrowRight");
    await desktop.waitForTimeout(320);
    await desktop.keyboard.up("ArrowRight");
    const afterMove = await desktop.evaluate(() => window.__NYX_2_5D__.scene.getObject("hero").x);
    assert.ok(afterMove > initial.heroX + 25, "Desktop keyboard input must move the simulated character.");

    await desktop.waitForFunction(() => window.__NYX_2_5D__?.scene?.getObject("hero")?.body?.grounded, null, { timeout: 5000 });
    const beforeJump = await desktop.evaluate(() => window.__NYX_2_5D__.scene.getObject("hero").y);
    await desktop.keyboard.down("Space");
    await desktop.waitForFunction(() => window.__NYX_2_5D__?.scene?.getObject("hero")?.body?.velocity?.y < -100, null, { timeout: 3000 });
    await desktop.keyboard.up("Space");
    await desktop.waitForTimeout(80);
    const afterJump = await desktop.evaluate(() => {
      const engine = window.__NYX_2_5D__;
      return { y: engine.scene.getObject("hero").y, audio: engine.audioEvents.map(event => event.name) };
    });
    assert.ok(afterJump.y < beforeJump - 10, "The character controller must execute a real jump.");
    assert.ok(afterJump.audio.includes("jump"), "Gameplay events must reach the connected audio adapter.");

    const interaction = await desktop.evaluate(() => window.__NYX_2_5D__.scene.interact("hero", 700));
    assert.equal(interaction.ok, true, "World interaction queries must find the nearby beacon.");
    assert.equal(interaction.target.id, "beacon");

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    mobile.on("pageerror", error => pageErrors.push(error.message));
    await mobile.goto(url, { waitUntil: "domcontentloaded" });
    await mobile.waitForFunction(() => window.__NYX_2_5D__?.ready && window.__NYX_2_5D__?.scene?.getObject("hero")?.body?.grounded, { timeout: 20000 });
    const mobileStart = await mobile.evaluate(() => window.__NYX_2_5D__.scene.getObject("hero").x);
    await mobile.locator('[data-action="right"]').dispatchEvent("pointerdown", { pointerType: "touch", isPrimary: true });
    await mobile.waitForTimeout(280);
    await mobile.locator('[data-action="right"]').dispatchEvent("pointerup", { pointerType: "touch", isPrimary: true });
    const mobileEnd = await mobile.evaluate(() => ({
      x: window.__NYX_2_5D__.scene.getObject("hero").x,
      canvasWidth: document.querySelector("#world").getBoundingClientRect().width,
      viewportWidth: window.innerWidth
    }));
    assert.ok(mobileEnd.x > mobileStart + 20, "Touch controls must move the character on a phone-sized viewport.");
    const mobileDepthStart = await mobile.evaluate(() => window.__NYX_2_5D__.scene.getObject("hero").z);
    await mobile.locator('[data-action="down"]').dispatchEvent("pointerdown", { pointerType: "touch", isPrimary: true });
    await mobile.waitForTimeout(240);
    await mobile.locator('[data-action="down"]').dispatchEvent("pointerup", { pointerType: "touch", isPrimary: true });
    const mobileDepthEnd = await mobile.evaluate(() => window.__NYX_2_5D__.scene.getObject("hero").z);
    assert.ok(mobileDepthEnd > mobileDepthStart + 15, "Touch controls must move the character through the depth plane.");
    assert.ok(mobileEnd.canvasWidth <= mobileEnd.viewportWidth, "The 2.5D canvas must fit a narrow mobile viewport.");
    assert.deepEqual(pageErrors, [], "The browser scene must not produce uncaught JavaScript errors.");
    await mobile.close();
    await desktop.close();
  } finally {
    if (browser) await browser.close();
    await server.close();
  }
});
