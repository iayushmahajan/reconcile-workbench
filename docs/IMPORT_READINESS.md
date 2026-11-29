# Flights import and reconciliation readiness

The import-readiness P1 is resolved. Ingestion completion now means the original file and decoded observations were preserved; an independent response field says whether the dataset fits reconciliation's existing size limits.

## Root cause and behavior

The worker correctly accepted and atomically persisted valid source data without applying reconciliation limits. The frontend treated `status: completed` as permission to investigate and create exports. Only later did the read-only reconciliation layer reject more than 250 observations for one flight or more than 5,000 overall.

Flights detail and history-summary responses now expose:

```json
{
  "status": "completed",
  "observation_count": 251,
  "reconciliation_readiness": {
    "status": "blocked",
    "reason": "flight_observation_limit",
    "message": "At least one flight has more than 250 observations. Import only flights within this limit, keeping each flight's source records together. Your original file and observations are preserved."
  }
}
```

This is a response excerpt. Readiness is `pending` before a completed import, `ready` when the dataset-size checks pass, or `blocked` for `observation_limit` / `flight_observation_limit`. Ingestion status remains unchanged. A dataset at the overall limit must also fit the per-flight limit.

| Dataset | Ingestion | Reconciliation sizing readiness |
|---|---|---|
| 250 observations for one flight | Completed | Ready |
| 251 observations for one flight | Completed | Blocked: per-flight limit |
| 5,000 observations distributed within the per-flight limit | Completed | Ready |
| 5,001 observations overall | Completed | Blocked: dataset limit |

The dataset page retains raw records, pagination and original-file/provenance access while withholding its investigation action when blocked. History lists show the reason and withhold per-import investigation links and export creation. Direct overview/table/case URLs show the readiness explanation and a source-record link before mounting reconciliation views or making their requests. Missing readiness fails closed and offers an explicit refresh. Global application navigation remains available.

Direct discrepancy and export-snapshot requests still enforce the original guards and return HTTP 409 for oversized inputs, with the same actionable wording as readiness. They do not return truncated evidence or a false empty success. Guidance instructs users to keep all source records for each included flight together, rather than silently dropping observations.

## Implementation and persistence

- `reconciliation/readiness.py` derives the state from persisted job counts and batched SQL grouping. Only potentially oversized groups require reading their identity issues; no time-value normalization, candidate graphs or field evidence are reconstructed.
- Flight grouping uses the existing persisted identity-issue policy. Blank/flagged flight identities remain ungroupable source exceptions, rather than falsely counting them as an oversized reconcilable flight.
- History readiness is computed in a batch for the returned page, not through one detail request/query per job. Its query-budget test now allows the additional batch read while continuing to guard against N+1 behavior.
- Typed observation/claim-limit errors let existing projection/export guards return user-facing guidance without changing their thresholds or algorithms.
- No migration, backfill, persisted readiness cache or worker rewrite was needed. Existing imports receive the new derived state immediately. Model tables, ingestion publication, original bytes, observation contents, input hashes and frozen export serialization are unchanged.
- The frontend checks the explicit readiness field as well as ingestion completion. Fictional success fixtures/browser handlers were updated to the additive response contract.

Readiness is a dataset-sizing preflight. Existing field-level candidate limits, source-integrity validation, evidence freshness, revision checks and explicit human review remain authoritative; `ready` does not certify evidence correctness or bypass those checks. The existing 64-candidate field guard is unchanged and still enforced during field construction. The additive API should be deployed with the matching frontend; a newer frontend deliberately withholds reconciliation actions if talking to an older response lacking readiness.

## Verification

| Check | Result |
|---|---|
| Relevant API boundaries/history/frontend response contracts | 13 passed |
| Complete backend | **304 passed, 1 PostgreSQL-only skip**, 305 collected, 117.73s |
| Complete frontend | **257 passed**, 20 files, 11.16s |
| Persisted browser E2E | **9 passed**, 49.4s |
| PostgreSQL reliability + readiness/boundary/identity cases | **12 passed**, 4.32s |
| All mocked browser checks | All 6 scripts passed, including 47 foundation checks |
| Offline evaluation-tool tests | **24 passed** |
| Production build/type checks | Passed |
| Whitespace check | `git diff --check` passed |

The four boundary cases use actual source sizes, check detail/history readiness, retained observations and exact original bytes, and verify successful within-limit projections/export snapshots or explicit matching 409 refusals. They also fail if status/history tries to rebuild evidence. Two new API cases protect oversized sets of ungroupable identity exceptions.

Seven new frontend cases verify blocked/missing readiness, retained source access, direct overview/table/case links and the absence of reconciliation/export requests. Existing retry/draft, AI-unavailable, validation and normal navigation tests remain intact. The persisted boundary tests now include both sides of each threshold, plus reload/history and withheld actions. The existing real human-review journey still verifies later revisions cannot change frozen download bytes, and posts no AI request.

Counts changed from 303 to 305 backend cases, 250 to 257 frontend cases, and 7 to 9 persisted browser cases. No test files were reorganized or meaningful cases removed. The PostgreSQL-only skip in the ordinary SQLite run was exercised through the dedicated disposable runner.

Verification used newly owned temporary SQLite/files and owner-labelled disposable Redis/PostgreSQL resources, with cached images and installed dependencies only. To validate PostgreSQL's boundary-query path as well as the runner's six default scenarios, a one-off command appended `backend/tests/intake/test_flights_processing_bounds.py` to that runner's pytest invocation; repository infrastructure was not changed.

Evidence retained on this machine:

- `/tmp/reconcile-readiness-backend-relevant.log`, `/tmp/reconcile-readiness-backend-full.log`
- `/tmp/reconcile-readiness-frontend-final.log`, `/tmp/reconcile-readiness-build-final.log`
- `/tmp/reconcile-readiness-e2e-final.log`; persisted test data/artifacts: `/tmp/reconcile-e2e-Y2Up98`
- `/tmp/reconcile-readiness-postgres-boundaries.log`; owned-run evidence: `/tmp/reconcile-postgres-47gz6205`
- `/tmp/reconcile-readiness-browser-full.log`, `/tmp/reconcile-readiness-evaluation.log`

No failures remain in the executed suites. The full Docker restart/worker-kill verifier and hosted CI were not rerun; no dependencies were installed, services enabled or paid-provider calls made. Real AI usefulness and production-scale throughput remain outside this verification.

## Exact files changed in this pass

This list compares against the starting working tree, including its preexisting uncommitted work:

```text
backend/app/intake/flights_routes.py
backend/app/reconciliation/evidence.py
backend/app/reconciliation/observations.py
backend/app/reconciliation/readiness.py
backend/app/reconciliation/reviewed_exports.py
backend/app/reconciliation/routes.py
backend/tests/intake/test_flights_processing_bounds.py
backend/tests/reconciliation/test_flights_history.py
docs/IMPORT_READINESS.md
docs/TESTING.md
docs/TESTING_KNOWN_ISSUES.md
frontend/e2e/flights.spec.ts
frontend/scripts/fixtures/flights-responses.json
frontend/scripts/verify-cases-navigation.mjs
frontend/scripts/verify-datasets-overview.mjs
frontend/scripts/verify-export-recovery.mjs
frontend/scripts/verify-focused-investigation.mjs
frontend/scripts/verify-foundation.mjs
frontend/src/features/apiErrors.test.tsx
frontend/src/features/datasets/DatasetsPage.test.tsx
frontend/src/features/datasets/DatasetsPage.tsx
frontend/src/features/datasets/flights.ts
frontend/src/features/history/HistoryPage.test.tsx
frontend/src/features/history/HistoryPage.tsx
frontend/src/features/history/contracts.ts
frontend/src/features/investigate/DatasetOverview.test.tsx
frontend/src/features/investigate/InvestigatePage.test.tsx
frontend/src/features/investigate/InvestigatePage.tsx
```

## Safety and final status

Starting hashes confirmed the screenshot galleries, persistence models, ingestion/worker code, migration files, AI integration and unrelated UI/testing changes were preserved. The retained stash remains `bd76ba441f585b744faf62c661406293a468395c`. Existing local data and Docker resources were not targeted. No staging, commit, push, reset or clean was performed.

Final `git status --short` includes preserved earlier UI/test changes and galleries. Old root test paths shown as deletions are the earlier unstaged feature-folder moves, not deletions from this pass.

```text
 M .github/workflows/ci.yaml
 M backend/app/intake/flights_routes.py
 M backend/app/reconciliation/evidence.py
 M backend/app/reconciliation/observations.py
 M backend/app/reconciliation/reviewed_exports.py
 M backend/app/reconciliation/routes.py
 M backend/pytest.ini
 M backend/tests/conftest.py
 M backend/tests/test_api_contracts.py
 M backend/tests/test_async_jobs.py
 D backend/tests/test_flight_investigations.py
 D backend/tests/test_flight_review_exports.py
 D backend/tests/test_flights_discrepancy_api.py
 D backend/tests/test_flights_evidence.py
 D backend/tests/test_flights_grouping.py
 D backend/tests/test_flights_history.py
 D backend/tests/test_flights_intake.py
 D backend/tests/test_flights_normalization.py
 D backend/tests/test_flights_offline_evaluation.py
 D backend/tests/test_import_edge_cases.py
 D backend/tests/test_import_schema_contracts.py
 D backend/tests/test_import_workspace.py
 D backend/tests/test_transformer.py
 D backend/tests/test_uploads.py
 D backend/tests/test_validator.py
 M docs/DEVELOPMENT.md
 M frontend/README.md
 M frontend/e2e/workflow.spec.ts
 M frontend/package.json
 M frontend/playwright.config.ts
 M frontend/scripts/run-e2e.mjs
 M frontend/scripts/verify-cases-navigation.mjs
 M frontend/scripts/verify-datasets-overview.mjs
 M frontend/scripts/verify-export-recovery.mjs
 M frontend/scripts/verify-foundation.mjs
 M frontend/scripts/verify-home.mjs
 M frontend/src/features/HomePage.tsx
 M frontend/src/features/apiErrors.test.tsx
 M frontend/src/features/datasets/DatasetsPage.test.tsx
 M frontend/src/features/datasets/DatasetsPage.tsx
 M frontend/src/features/datasets/flights.ts
 M frontend/src/features/history/HistoryPage.test.tsx
 M frontend/src/features/history/HistoryPage.tsx
 M frontend/src/features/history/contracts.ts
 M frontend/src/features/investigate/CaseDetail.tsx
 M frontend/src/features/investigate/CaseTable.test.tsx
 M frontend/src/features/investigate/DatasetOverview.test.tsx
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
?? backend/app/reconciliation/readiness.py
?? backend/tests/intake/
?? backend/tests/postgres/
?? backend/tests/reconciliation/
?? backend/tests/support/
?? backend/tests/test_runtime_boundaries.py
?? docs/IMPORT_READINESS.md
?? docs/RETRY_RECOVERY_AND_TEST_ORGANIZATION.md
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
