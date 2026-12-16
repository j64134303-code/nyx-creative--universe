# NYX Brain v2

This directory is the isolated replacement intelligence core. It is intentionally separate from the current production `nyx-core` and `nyx-intelligence` functions until the adapter layer and integration tests are complete.

## Runtime lifecycle

1. Authenticate the creator and load only the explicitly selected project context. Personal/project memory settings are respected.
2. Interpret the request semantically into an intent frame: goal, intent type, deliverables, constraints, acceptance criteria and essential ambiguity.
3. Discover the runtime capability catalogue. A capability is executable only when its studio has a registered, versioned adapter.
4. Build the smallest sufficient work graph. A studio must own concrete operations; a studio is not selected because a word or topic happens to match.
5. Independently audit the proposed plan. If it fails, provide one focused correction pass and audit again. A second failure stops before execution.
6. Validate capability ownership, exact actions, operation contracts, studio assignments and dependency graph.
7. Persist the work order and event trail before dispatch.
8. Execute independent operations concurrently. Required dependencies gate work; optional handoffs never block unrelated studios. Retry only classified transient failures and respect per-operation timeouts.
9. Pause consequential operations until explicit creator approval.
10. Run each studio's own stage workflow, including relevant discovery/research, preparation, production, review, verification, save, project import, preview and export.
11. Save actual file bytes to private project storage, read them back, create the project asset record and Brain deliverable manifest, then return short-lived preview/download links.
12. Persist stable asset IDs and paths only; temporary signed URLs are returned to the caller and never stored as durable run history.

## Specialist workflows

`studio-workflows.ts` defines the full production lifecycle for all twelve studios. It is a workflow catalogue, not a claim that all production engines have been connected. Stages are conditionally skipped when the request does not need them; for example, a normal Books task does not automatically require the Research Studio.

## Adapter contract

A studio adapter must:
- declare its studio ID, version and exact capabilities;
- validate each operation and reject unsupported actions;
- execute the actual specialist work;
- return real assets or structured outputs;
- verify its own result against the creator's acceptance criteria;
- classify failures for safe retry/recovery.

Only adapter-registered capabilities are marked `implemented`. The current catalogue remains `planned` until adapters are connected and tested. The scheduler will not pretend that a missing adapter has completed work.

## Persistence

The additive migration `20261216000100_nyx_brain_execution_foundation.sql` creates owner-scoped run, operation, event and deliverable records. The companion asset MIME migration extends the existing private `nyx-project-assets` bucket. Neither migration has been applied to production by this branch.

## Activation safety

`NYX_BRAIN_EXECUTION_ENABLED` must remain unset/false until:
- all required migrations are applied and checked;
- the studio adapters needed for real user requests are registered;
- per-studio and cross-studio end-to-end tests pass;
- the existing app can call the new endpoint and render its real progress/results;
- a rollback path to the current production endpoint is verified.

The new endpoint currently supports authenticated interpretation and planning, but is not deployed or wired into the production app. Do not remove or replace the existing production functions as part of this isolated work.

## Tests

Run the isolated Brain tests with:

```sh
node --test tests/nyx-brain-graph.test.js tests/nyx-brain-workflows.test.js tests/nyx-brain-scheduler.test.js tests/nyx-brain-delivery.test.js tests/nyx-brain-adapter-kit.test.js tests/nyx-brain-research-provider.test.js
```

The GitHub workflow also parses the new Deno modules and builds the existing app without deploying it.
