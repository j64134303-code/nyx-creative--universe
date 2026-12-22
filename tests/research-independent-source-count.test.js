import test from "node:test";
import assert from "node:assert/strict";
import { requestedIndependentSourceCount } from "../src/studios/ResearchProductionWorkspace.jsx";

test("Research honors numeric and written independent source requests", () => {
 assert.equal(requestedIndependentSourceCount("Use three independent sources"), 3);
 assert.equal(requestedIndependentSourceCount("Find at least 5 different publishers"), 5);
 assert.equal(requestedIndependentSourceCount("Compare 2 domains"), 2);
});

test("Research operation parameters override text inference and counts are bounded", () => {
 assert.equal(requestedIndependentSourceCount("Use one source", { requiredIndependentSources: 4 }), 4);
 assert.equal(requestedIndependentSourceCount("Use 99 sources"), 10);
 assert.equal(requestedIndependentSourceCount("Research this topic"), 1);
});
