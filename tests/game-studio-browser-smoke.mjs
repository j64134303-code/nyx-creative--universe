import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { createGameHtml, GAME_MODES } from "../src/studios/GameStudioEngine.js";
import { createInstructionDrivenGameHtml } from "../src/studios/GameInstructionRuntime.js";
import { createSubwayEscapeGameHtml } from "../src/studios/SubwayEscapeGame.js";
import { createGame3DHtml } from "../src/studios/Game3DEngine.js";

const cases = [
  ...GAME_MODES.map(({ id }) => [`built-in mode: ${id}`, () => createGameHtml({ title: `Smoke: ${id}`, mode: id })]),
  ["creator-directed brief", () => createInstructionDrivenGameHtml({
    title: "Smoke: Creator Directed",
    brief: "Explore a ruined station, collect the access key, avoid the guard and reach the exit.",
    gameDesign: { world: "Ruined station", entities: [
      { id: "guard", name: "Guard", kind: "enemy", x: 600, y: 240 },
      { id: "key", name: "Access key", kind: "item", x: 250, y: 250 },
      { id: "exit", name: "Exit", kind: "goal", x: 850, y: 440 }
    ], objectives: ["Collect the access key", "Reach the exit"] }
  })],
  ["Subway Escape Level 1", () => createSubwayEscapeGameHtml()]
];

test("generated 2D games execute in Chromium at desktop and mobile sizes", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [name, build] of cases) {
      const html = build();
      for (const viewport of [{ width: 390, height: 844, isMobile: true, hasTouch: true }, { width: 1280, height: 800, isMobile: false, hasTouch: false }]) {
      const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height }, isMobile: viewport.isMobile, hasTouch: viewport.hasTouch });
      const pageErrors = [];
      page.on("pageerror", error => pageErrors.push(error.stack || error.message));
      await page.setContent(html, { waitUntil: "load" });
      await page.waitForTimeout(120);
      const result = await page.evaluate(() => {
        const canvas = document.querySelector("canvas");
        if (!canvas) return { hasCanvas: false, hasMain: Boolean(document.querySelector("main")), hasInteractiveContent: Boolean(document.querySelector("button, input, [role=button]")) };
        const context = canvas.getContext("2d");
        if (!context) return { hasCanvas: true, hasContext: false };
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let visible = 0;
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) visible++;
        return { hasCanvas: true, hasContext: true, visiblePixels: visible, width: canvas.width, height: canvas.height };
      });
      if (result.hasCanvas) {
        assert.equal(result.hasContext, true, name + ": 2D context unavailable");
        assert.ok(result.visiblePixels > 0, name + ": canvas did not render a frame");
      } else {
        assert.equal(result.hasMain, true, name + ": game interface missing");
        assert.equal(result.hasInteractiveContent, true, name + ": no interactive game interface rendered");
      }
      assert.deepEqual(pageErrors, [], name + ": browser runtime threw an exception");
      const controls = await page.locator("button").count();
      assert.ok(controls > 0, name + ": no usable controls rendered");
      await page.close();
      }
    }
  } finally {
    await browser.close();
  }
});

test("generated 3D game script parses before it can be shipped", () => {
  const html = createGame3DHtml({ title: "3D Preflight" });
  const start = html.indexOf("<script>") + 8;
  const end = html.indexOf("</script>", start);
  assert.ok(start >= 8 && end > start, "3D HTML must include its runtime script");
  assert.doesNotThrow(() => new Function(html.slice(start, end)), "3D runtime script must parse");
});

test("Subway Escape lets a player collect the baton and restore the saved inventory", async () => {
  const html = createSubwayEscapeGameHtml();
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(html);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on("pageerror", error => errors.push(error.stack || error.message));
    await page.goto(`http://127.0.0.1:${address.port}/`, { waitUntil: "load" });
    await page.keyboard.down("ArrowUp");
    await page.waitForTimeout(560);
    await page.keyboard.up("ArrowUp");
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(240);
    await page.keyboard.up("ArrowRight");
    await page.getByRole("button", { name: "INTERACT" }).click();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("nyx.subway-escape-night-shift.level1.v1") || "null"));
    assert.equal(saved?.hasBaton, true, "player should be able to collect the service baton");
    await page.reload();
    await page.waitForTimeout(80);
    await page.locator("#inventory").filter({ hasText: "Baton" }).waitFor();
    assert.deepEqual(errors, [], "Subway Escape must not throw browser errors during movement, interaction or resume");
    await page.close();
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test("3D game starts a WebGL scene in Chromium on desktop and Android-sized screens", async () => {
  const browser = await chromium.launch({ headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader"] });
  try {
    for (const viewport of [{ width: 390, height: 844, isMobile: true, hasTouch: true }, { width: 1280, height: 800, isMobile: false, hasTouch: false }]) {
      const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height }, isMobile: viewport.isMobile, hasTouch: viewport.hasTouch });
      const errors = [];
      page.on("pageerror", error => errors.push(error.stack || error.message));
      page.on("console", message => { if (message.type() === "error") errors.push("console: " + message.text()); });
      page.on("crash", () => errors.push("page crashed"));
      await page.addInitScript(() => { window.addEventListener("error", event => { const detail = event.error?.stack || `${event.message} at ${event.filename}:${event.lineno}:${event.colno}`; window.__nyxRuntimeErrors = [...(window.__nyxRuntimeErrors || []), detail]; }); window.addEventListener("unhandledrejection", event => { window.__nyxRuntimeErrors = [...(window.__nyxRuntimeErrors || []), event.reason?.stack || String(event.reason)]; }); });
      await page.setContent(createGame3DHtml({ title: "3D Browser Verification" }), { waitUntil: "load" });
      await page.waitForTimeout(180);
      const result = await page.evaluate(() => {
        const canvas = document.querySelector("#world");
        const gl = canvas?.getContext("webgl");
        if (!canvas || !gl) return { hasCanvas: Boolean(canvas), hasWebGL: Boolean(gl), status: document.querySelector("#status")?.textContent };
        const pixels = new Uint8Array(4);
        gl.readPixels(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return { hasCanvas: true, hasWebGL: true, status: document.querySelector("#status")?.textContent, pixels: [...pixels], controls: document.querySelectorAll("button").length, runtimeErrors: window.__nyxRuntimeErrors || [] };
      });
      assert.equal(result.hasCanvas, true, "3D canvas must exist");
      assert.equal(result.hasWebGL, true, "3D WebGL must initialize");
      assert.ok(result.controls >= 5, "3D movement, jump and restart controls must exist");
      assert.doesNotMatch(result.status || "", /WebGL is not available|error|failed/i, "3D runtime must not report an initialization failure");
      assert.deepEqual([...errors, ...(result.runtimeErrors || [])], [], "3D runtime must not throw browser exceptions; runtime diagnostics: " + JSON.stringify(result.runtimeErrors || []));
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
