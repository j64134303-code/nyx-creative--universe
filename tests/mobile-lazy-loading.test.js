import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");

test("large studio workspace is loaded only when a studio is opened", () => {
  assert.match(app, /const loadStudioWorkspace = \(\) =>[\s\S]*?import\("\.\/studios\/StudioWorkspace"\)[\s\S]*?const StudioWorkspace = lazy\(loadStudioWorkspace\)/);
  assert.doesNotMatch(app, /import StudioWorkspace from "\.\/studios\/StudioWorkspace"/);
  assert.match(app, /<Suspense fallback=\{<section role="status"/);
  assert.match(app, /<StudioWorkspaceErrorBoundary[\s\S]*?<Suspense[\s\S]*?<StudioWorkspace[\s\S]*?<\/Suspense>[\s\S]*?<\/StudioWorkspaceErrorBoundary>/);
});
