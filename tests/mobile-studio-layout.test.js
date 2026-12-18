import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const css = await readFile(new URL("../src/index.css", import.meta.url), "utf8");

test("mobile studio header prevents squeezed title wrapping", () => {
  assert.match(css, /\.nyx-chat-brand\s*\{[^}]*min-width:\s*0/s);
  assert.match(css, /\.nyx-chat-brand strong\s*\{[^}]*word-break:\s*normal/s);
});

test("mobile studio welcome prompts wrap within the viewport", () => {
  assert.match(css, /\.nyx-quick-ideas button\s*\{[^}]*white-space:\s*normal/s);
  assert.match(css, /\.nyx-chat-welcome > p\s*\{[^}]*overflow-wrap:\s*anywhere/s);
});

test("mobile composer accounts for fixed bottom navigation and safe area", () => {
  assert.match(css, /padding-bottom:\s*calc\(12px \+ env\(safe-area-inset-bottom, 0px\) \+ 72px\)/);
  assert.match(css, /\.nyx-chat-composer form\s*\{[^}]*min-width:\s*0/s);
  assert.match(css, /\.nyx-chat-action\s*\{[^}]*flex:\s*0 0 42px/s);
});
