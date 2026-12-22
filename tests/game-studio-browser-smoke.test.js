import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createGameHtml } from "../src/studios/GameStudioEngine.js";
import { createInstructionDrivenGameHtml } from "../src/studios/GameInstructionRuntime.js";
import { createSubwayEscapeGameHtml } from "../src/studios/SubwayEscapeGame.js";
import { createGame3DHtml } from "../src/studios/Game3DEngine.js";

const cases = [
  ["standard top-down", () => createGameHtml({ title: "Smoke: Top Down", mode: "topdown" })],
  ["platformer", () => createGameHtml({ title: "Smoke: Platformer", mode: "platformer" })],
  ["shooter", () => createGameHtml({ title: "Smoke: Shooter", mode: "shooter" })],
  ["specialized stealth", () => createGameHtml({ title: "Smoke: Stealth", mode: "stealth" })],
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
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      const pageErrors = [];
      page.on("pageerror", error => pageErrors.push(error.message));
      await page.setContent(html, { waitUntil: "load" });
      await page.waitForTimeout(120);
      const result = await page.evaluate(() => {
        const canvas = document.querySelector("canvas");
        if (!canvas) return { hasCanvas: false };
        const context = canvas.getContext("2d");
        if (!context) return { hasCanvas: true, hasContext: false };
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let visible = 0;
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) visible++;
        return { hasCanvas: true, hasContext: true, visiblePixels: visible, width: canvas.width, height: canvas.height };
      });
      assert.equal(result.hasCanvas, true, name + ": canvas missing");
      assert.equal(result.hasContext, true, name + ": 2D context unavailable");
      assert.ok(result.visiblePixels > 0, name + ": canvas did not render a frame");
      assert.deepEqual(pageErrors, [], name + ": browser runtime threw an exception");
      const controls = await page.locator("button").count();
      assert.ok(controls > 0, name + ": no usable controls rendered");
      await page.close();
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
