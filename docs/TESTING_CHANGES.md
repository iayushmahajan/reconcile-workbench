# Test cleanup and reliability report

Historical snapshot of the original cleanup. The subsequent [retry recovery and feature-organization report](RETRY_RECOVERY_AND_TEST_ORGANIZATION.md) records the fixed frontend regressions, current test locations and verification results. Counts, paths and Git status below describe the earlier pass.

This pass changes tests, fixture builders, verification infrastructure, CI and testing documentation only. Existing UI edits were present at the start and were preserved. The suite is **not fully green**: two new ordinary frontend regressions expose the product's loss of uncertain AI/review request identity after a later HTTP 403 response. See [reproductions and proposed product fixes](TESTING_KNOWN_ISSUES.md).

## Work by phase

1. **Repair:** replaced stale Home/legacy heading selectors; removed exact palette, typography, obsolete structural-absence and generated OpenAPI operation-ID assertions; eliminated vacuous source-card checks by asserting the expected count first. Removed unsupported claims from polling/capacity/table test names. Browser assertions still cover reachable controls, responsive overflow, visible focus, contrast, keyboard navigation, reduced motion and drafts. Phase verification: 70 focused frontend tests, 69 backend contract/investigation tests and 47 foundation browser checks passed. No behavioral/accessibility protection was removed to accommodate presentation changes.

2. **Simplify:** split investigation navigation, AI and review responsibilities; separated history browsing from export/recovery ownership; extracted small explicit HTTP handlers and complete response builders. Unexpected unit-test requests now throw and are recorded in an after-test failure ledger; foundation browser requests are explicitly allowlisted and unexpected ones fail the run. Moved five pure backend test modules to `unit/`, bypassing per-case database migration/reset only there. Extracted shared builders into `support/` instead of importing test modules. Retained feature-oriented integration/migration files in place. Bounded concurrent jsdom applications to four workers after an existing one-second query failed during an overloaded unrestricted run; subsequent complete runs retain every assertion and pass all retained preexisting cases. Phase verification: 239 frontend and 296 backend tests passed. Distinct integrity, concurrency and recovery scenarios remained intact.

3. **Missing coverage:** added actual 250/251-claim and 5,000/5,001-observation imports, two persisted lost-acknowledgement/second-failure API tests, four frontend uncertain-retry cases (503 and 403 for AI and review), a real persisted Flights browser journey and two browser import-boundary cases. The journey records human review, reloads/history, downloads and verifies all three artifacts, then confirms their bytes remain frozen after a later review revision; original input/observations remain unchanged and no AI request is posted. Added a physical PostgreSQL row-lock test and a safe runner for six selected PostgreSQL reliability checks. API tests and all new persisted browser tests pass; the two frontend 403 cases fail and are documented without suppression. Boundary tests expose a completed-versus-reconcilable readiness defect while preserving the existing safety ceilings and source data.

4. **Browser/CI:** added `pnpm test:browser` as the documented mocked smoke entry point and `--full` for all six checks. Repaired obsolete selectors and decorative assumptions while preserving behavior. Persisted E2E has a separate entry point and creates owner-labelled Redis, temporary SQLite/files, dynamic loopback ports and its own API/worker/dispatcher. Added a small browser smoke CI job that uses an existing runner Chromium installation, with failure diagnostics. Real-provider evaluation remains outside routine CI. Smoke and all six full browser scripts pass; seven persisted browser tests pass. Existing cross-layer and accessibility protection is retained.

5. **Document/verify:** added the [testing guide](TESTING.md), workflow mapping, known-defect reproductions and this change inventory; updated existing development/frontend test instructions. Ran complete feasible backend/frontend/tool suites, builds/type checks, both browser groups and disposable PostgreSQL checks. Full async Compose fault injection and hosted CI execution remain unverified here, as explained below. No valuable tests were deleted to obtain green results.

## Consolidated, moved and added tests

- Removed the routed `paginates original claims locally without losing raw values or making extra API requests` case: the focused `EvidenceView.test.tsx` already owns raw-value visibility, source paging and no-extra-request behavior. Shortened the routed table case to case selection/Back/Forward; `CaseTable.test.tsx` retains filtering, pagination, URL context and final-page boundaries.
- Collapsed history's generic HTTP 401/403/404/429/503 matrix to one representative 503 rendering case. Shared API-client status classification remains tested. Export authorization/conflict recovery, artifact-specific errors, AI capacity and revision-conflict cases remain distinct and retained.
- Consolidated repeated runtime AST/reference-dependency scans into `unit/test_runtime_boundaries.py`. Retained the separate no-evaluation-route check, benchmark Git-ignore/standalone-import safeguards and evaluator no-operational-write checks.
- Reused the async verifier's already completed owned anomaly job through `smoke_api.py --job-id`, retaining score/anomaly/search/download checks. Manually verified the reused-job branch against the real isolated in-process API/database and asserted that it created no second job. Full Compose fault-injection execution was not rerun.
- Moved normalization, evidence, import-schema, validator and transformer modules to `backend/tests/unit/` without deleting their cases. Migrated the frontend evidence-fixture check from history to the pure contract module and added validation of complete job/AI/decision/review/export fixtures and citations.
- Added four real processing-boundary cases, two committed-but-unacknowledged API cases, one physical PostgreSQL locking case, four frontend uncertainty cases and three persisted Flights browser cases. The PostgreSQL runner also reuses five existing high-value tests rather than duplicating them.
- Split suites retain their existing assertions and responsibilities. Existing large evidence fixtures and deliberately malformed negative fixtures were preserved.

## Counts and execution

Counts describe cases collected, including parameterization; no reduction target was used.

| Group | Before | After | Final result |
|---|---:|---:|---|
| Frontend Vitest | 244 | 243 | 241 passed, 2 real regression failures |
| Backend pytest | 295 | 303 | 302 passed, 1 PostgreSQL-only skip on SQLite |
| Evaluation-tool unittest | 24 | 24 | 24 passed |
| Persisted browser E2E | 4 | 7 | 7 passed, 33.7 seconds |
| Disposable PostgreSQL subset | No dedicated runner | 6 selected | 6 passed, 1.84 seconds |
| Mocked browser entry points | Individual scripts | Smoke / full | Smoke passed; all 6 full scripts passed |

Frontend arithmetic is 244 minus one duplicate source-paging case minus four repeated generic history statuses plus four uncertain-retry cases = 243. Backend net addition is eight cases, including the one PostgreSQL-only case. Seventy-three pure tests can run without per-case database setup; the original baseline had no isolated fast-unit group.

Measured backend baseline: **133.88 seconds pytest / 147.59 seconds process wall time**. Intermediate post-isolation run: **96.03 seconds** for 296 tests. Final comparable result: **99.58 seconds pytest / 109.46 seconds process wall time** for 303 collected tests. These are single local runs under different concurrent loads, not a controlled benchmark or guaranteed speedup.

Measured frontend baseline: **9.74 seconds Vitest / 12.79 seconds process wall time**; final complete run: **10.65 seconds Vitest**, including four new recovery cases and two intentionally visible failures. Worker bounding addresses oversubscription; no frontend speedup is claimed. Evaluation tools: **24 passed in 0.510 seconds** on the final run. Build and TypeScript checks passed; production bundle hashes remained unchanged.

Evidence logs retained on this machine:

- `/tmp/reconcile-tests-before-{backend,frontend}.log`
- `/tmp/reconcile-tests-final-backend.log`
- `/tmp/reconcile-tests-final-frontend.log` and the final 11-case history rerun `/tmp/reconcile-tests-final-history.log`
- `/tmp/reconcile-tests-final-evaluation.log`
- `/tmp/reconcile-tests-after-e2e-fixed.log`; isolated persistence/artifacts: `/tmp/reconcile-e2e-Ll9JCo`
- `/tmp/reconcile-tests-final-postgres.log`; owned-run evidence: `/tmp/reconcile-postgres-h5gwqiw2`
- `/tmp/reconcile-tests-after-browser-strict.log` and `/tmp/reconcile-tests-final-browser-full.log`
- `/tmp/reconcile-tests-smoke-reuse.log`, `/tmp/reconcile-phase4-build.log`, `/tmp/reconcile-tests-final-types.log`

## Limits and remaining work

The two failing frontend retry regressions and oversized-import readiness inconsistency need separate production fixes. No changes to product contracts, limits, UI, architecture or business logic were made here. Do not merge under a claim that the complete suite passes.

Paid AI quality was not evaluated; mocked providers and evaluator-tool tests establish contracts and measurement behavior only. SQLite E2E plus selected PostgreSQL races do not prove complete production/database equivalence. The full Docker async-stack restart/worker-kill verifier was not run because its image-build/install workflow was outside this task's no-install execution scope. Its existing CI job and distinct tests remain; only the reused smoke-job branch was locally exercised. Hosted GitHub Actions was not triggered.

## Exact files changed in this pass

The five old pure-test paths below are moves to `unit/`, shown by Git as unstaged deletions plus new paths. This inventory compares against the captured **starting working tree**, not just HEAD, so it excludes preserved preexisting UI/gallery changes. `verify-focused-investigation.mjs` was already untracked at the start; its test-only repairs are included.

```text
.github/workflows/ci.yaml
backend/pytest.ini
backend/tests/conftest.py
backend/tests/postgres/test_flights_postgres.py
backend/tests/support/__init__.py
backend/tests/support/datasets.py
backend/tests/support/evidence.py
backend/tests/support/intake.py
backend/tests/support/legacy.py
backend/tests/support/providers.py
backend/tests/test_api_contracts.py
backend/tests/test_async_jobs.py
backend/tests/test_flight_investigations.py
backend/tests/test_flight_review_exports.py
backend/tests/test_flights_discrepancy_api.py
backend/tests/test_flights_evidence.py
backend/tests/test_flights_grouping.py
backend/tests/test_flights_history.py
backend/tests/test_flights_intake.py
backend/tests/test_flights_normalization.py
backend/tests/test_flights_offline_evaluation.py
backend/tests/test_flights_processing_bounds.py
backend/tests/test_flights_uncertain_commits.py
backend/tests/test_import_schema_contracts.py
backend/tests/test_transformer.py
backend/tests/test_uploads.py
backend/tests/test_validator.py
backend/tests/unit/test_flights_evidence.py
backend/tests/unit/test_flights_normalization.py
backend/tests/unit/test_frontend_contracts.py
backend/tests/unit/test_import_schema_contracts.py
backend/tests/unit/test_runtime_boundaries.py
backend/tests/unit/test_transformer.py
backend/tests/unit/test_validator.py
docs/DEVELOPMENT.md
docs/TESTING.md
docs/TESTING_CHANGES.md
docs/TESTING_KNOWN_ISSUES.md
frontend/README.md
frontend/e2e/flights.spec.ts
frontend/e2e/workflow.spec.ts
frontend/package.json
frontend/playwright.config.ts
frontend/scripts/fixtures/flights-responses.json
frontend/scripts/run-browser-checks.mjs
frontend/scripts/run-e2e.mjs
frontend/scripts/verify-cases-navigation.mjs
frontend/scripts/verify-datasets-overview.mjs
frontend/scripts/verify-focused-investigation.mjs
frontend/scripts/verify-foundation.mjs
frontend/scripts/verify-home.mjs
frontend/src/features/datasets/DatasetsPage.test.tsx
frontend/src/features/history/ExportPanel.test.tsx
frontend/src/features/history/HistoryPage.test.tsx
frontend/src/features/history/test-support.tsx
frontend/src/features/investigate/CaseTable.test.tsx
frontend/src/features/investigate/InvestigatePage.ai.test.tsx
frontend/src/features/investigate/InvestigatePage.review.test.tsx
frontend/src/features/investigate/InvestigatePage.test.tsx
frontend/src/features/investigate/ReviewPanel.test.tsx
frontend/src/features/investigate/test-support.tsx
frontend/src/test/flights.ts
frontend/vitest.config.ts
scripts/smoke_api.py
scripts/test_flights_benchmark.py
scripts/verify_async_stack.py
scripts/verify_flights_postgres.py
```

## Repository safety and final status

Application/backend migration files, production frontend source/styles/assets, screenshot galleries and preexisting unrelated test edits were hash-checked against the starting working tree and preserved. The retained stash remains `bd76ba441f585b744faf62c661406293a468395c`. Existing local databases, data directories and Docker resources were not targeted. New runners used unique temporary storage and labelled containers; no labelled test containers remained after completion. No dependency install, image pull, Git reset/clean/staging, commit or push was performed. `git diff --check` passed.

Final `git status --short` (includes preserved preexisting UI work and galleries):

```text
 M .github/workflows/ci.yaml
 M backend/pytest.ini
 M backend/tests/conftest.py
 M backend/tests/test_api_contracts.py
 M backend/tests/test_async_jobs.py
 M backend/tests/test_flight_investigations.py
 M backend/tests/test_flight_review_exports.py
 M backend/tests/test_flights_discrepancy_api.py
 D backend/tests/test_flights_evidence.py
 M backend/tests/test_flights_grouping.py
 M backend/tests/test_flights_history.py
 M backend/tests/test_flights_intake.py
 D backend/tests/test_flights_normalization.py
 M backend/tests/test_flights_offline_evaluation.py
 D backend/tests/test_import_schema_contracts.py
 D backend/tests/test_transformer.py
 M backend/tests/test_uploads.py
 D backend/tests/test_validator.py
 M docs/DEVELOPMENT.md
 M frontend/README.md
 M frontend/e2e/workflow.spec.ts
 M frontend/package.json
 M frontend/playwright.config.ts
 M frontend/scripts/run-e2e.mjs
 M frontend/scripts/verify-cases-navigation.mjs
 M frontend/scripts/verify-datasets-overview.mjs
 M frontend/scripts/verify-foundation.mjs
 M frontend/scripts/verify-home.mjs
 M frontend/src/features/HomePage.tsx
 M frontend/src/features/datasets/DatasetsPage.test.tsx
 M frontend/src/features/datasets/DatasetsPage.tsx
 M frontend/src/features/history/HistoryPage.test.tsx
 M frontend/src/features/investigate/CaseDetail.tsx
 M frontend/src/features/investigate/CaseTable.test.tsx
 M frontend/src/features/investigate/DatasetOverview.tsx
 M frontend/src/features/investigate/EvidenceView.test.tsx
 M frontend/src/features/investigate/EvidenceView.tsx
 M frontend/src/features/investigate/InvestigatePage.test.tsx
 M frontend/src/features/investigate/InvestigatePage.tsx
 M frontend/src/features/investigate/ReviewPanel.test.tsx
 M frontend/src/features/investigate/ReviewPanel.tsx
 M frontend/src/routes.test.tsx
 M frontend/src/styles/cases-navigation.css
 M frontend/src/styles/datasets-overview.css
 M frontend/vitest.config.ts
 M scripts/smoke_api.py
 M scripts/test_flights_benchmark.py
 M scripts/verify_async_stack.py
?? backend/tests/postgres/
?? backend/tests/support/
?? backend/tests/test_flights_processing_bounds.py
?? backend/tests/test_flights_uncertain_commits.py
?? backend/tests/unit/
?? docs/TESTING.md
?? docs/TESTING_CHANGES.md
?? docs/TESTING_KNOWN_ISSUES.md
?? docs/ui-review/current-design/
?? docs/ui-review/layered-navy-blush-pilot/
?? docs/ui-review/production-ui-1/
?? frontend/e2e/flights.spec.ts
?? frontend/scripts/fixtures/flights-responses.json
?? frontend/scripts/run-browser-checks.mjs
?? frontend/scripts/verify-focused-investigation.mjs
?? frontend/src/features/history/ExportPanel.test.tsx
?? frontend/src/features/history/test-support.tsx
?? frontend/src/features/investigate/InvestigatePage.ai.test.tsx
?? frontend/src/features/investigate/InvestigatePage.review.test.tsx
?? frontend/src/features/investigate/test-support.tsx
?? frontend/src/styles/dataset-overview-refinement.css
?? frontend/src/styles/focused-investigation.css
?? frontend/src/styles/layered-pilot.css
?? frontend/src/test/
?? scripts/verify_flights_postgres.py
```
