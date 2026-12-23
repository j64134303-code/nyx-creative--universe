import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const studioWorkspace = readFileSync(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");

test("creator workspace is bundled with the app shell to avoid production chunk-load failures", () => {
  assert.match(app, /import StudioWorkspace from "\.\/studios\/StudioWorkspace"/);
  assert.doesNotMatch(app, /import\("\.\/studios\/StudioWorkspace"\)/);
  assert.doesNotMatch(app, /const StudioWorkspace = lazy\(/);
  assert.doesNotMatch(app, /<Suspense fallback=/);
  assert.match(app, /<StudioWorkspaceErrorBoundary[\s\S]*?<StudioWorkspace[\s\S]*?<\/StudioWorkspaceErrorBoundary>/);
  assert.match(studioWorkspace, /import GameProductionWorkspace from "\.\/GameProductionWorkspace"/);
  assert.match(studioWorkspace, /import GameCreatorCompass from "\.\/GameCreatorCompass"/);
  assert.doesNotMatch(studioWorkspace, /lazyWithDeploymentRefresh\(\(\) => import\("\.\/Game(?:ProductionWorkspace|CreatorCompass)"\)/);
});
