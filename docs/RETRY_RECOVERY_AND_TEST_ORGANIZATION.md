# Retry recovery and feature-oriented test organization

Completed in sequence: first the narrowly scoped frontend fix and verification, then backend test organization. No import-readiness fix, backend business-rule change, UI redesign, dependency install or real-provider configuration/call was made.

## Retry fix

The two original regressions reproduced before editing production code. Both catch handlers classified only the latest exception: a network/5xx failure retained the request, but a later 403 cleared it. That later rejection cannot establish whether the original write committed.

`ReviewPanel.tsx` now captures whether each AI/review submission is retrying an existing pending request before sending it. A failed retry preserves uncertainty and the original payload/request ID, regardless of the new HTTP status. The latest error remains visible with unresolved-outcome guidance. Review 422 mapping and 409 refresh messaging no longer replace that guidance or turn an uncertain write into an editable fresh submission. First-attempt authorization/validation failures retain their existing definite-rejection behavior.

The fix adds no generic framework, scheduled POST, provider configuration or authorization bypass. Retries require an explicit user action. Human drafts stay locked and intact while their request is uncertain; the success-receipt path clears pending state. Persistent authorization errors therefore keep the request pending rather than creating a new identity. Existing evidence/revision checks, draft/navigation guards, AI-unavailable states and bounded GET-only polling remain.

Original 403 assertions were preserved. Seven additional cases cover AI/review 409/422 retries, an uncertain manual draft receiving field validation, and definitely rejected first AI/review authorization attempts. Existing retry tests also assert that the latest error retains uncertainty guidance and that no extra POST occurred before the user's next click.

## Organization and ownership

Two shallow backend feature directories now group related pure and persisted tests:

- `intake/`: imports, preview/mapping, validation, transformation, original inputs and processing boundaries.
- `reconciliation/`: normalization/evidence, grouping, AI investigation, human review/history, frozen exports, uncertain commits and frontend contracts.

Nineteen existing modules moved; no backend cases were added or removed. Nine moved byte-for-byte. The other ten changed only to declare pure execution or correct location-relative migration/script/runtime paths. Cross-cutting jobs, async reliability, health/contracts and migrations stay at the root. PostgreSQL and shared support keep their dedicated locations. Frontend tests remain colocated; complete browser E2E stays in `frontend/e2e/`. Combined review/export integrity tests remain one cohesive file.

Pure execution is now explicit rather than tied to a `unit/` directory: seven modules declare `pytestmark = pytest.mark.no_database`, registered in `backend/pytest.ini`. The root fixture skips schema reset/migration for these cases and rejects SQL through the application engine. Unmarked database tests retain the previous temporary storage and reset/migration policy. This allows features to contain both types without sacrificing isolation/performance.

The [testing guide](TESTING.md) contains the directory map, ownership and commands. Add tests beside the feature, mark only genuinely pure cases, keep database cases unmarked and use descriptive filenames. Full-suite and CI discovery commands remain unchanged; replace the former `backend/tests/unit` fast selector with:

```bash
PYTHONDONTWRITEBYTECODE=1 backend/.venv/bin/python -m pytest -p no:cacheprovider backend/tests -m no_database -q
```

## Verification

| Check | Result |
|---|---|
| Original two HTTP 403 regressions, before fix | Both failed |
| Original two HTTP 403 regressions, after fix | Both passed, original assertions retained |
| Relevant AI/review/form tests | 51 passed |
| Full frontend | **250 passed**, 20 files, 9.64 seconds; previously 243 cases |
| Production build/type checks | Passed |
| Full backend after moves | **302 passed, 1 PostgreSQL-only skip**, 303 collected, 97.50 seconds |
| Pure selection | **73 passed**, 230 deselected, 1.39 seconds |
| Isolation probe | All 73 pure cases passed with migration/drop functions replaced by failures; attempted SQL was rejected by the active fixture |
| Default backend discovery from `backend/`, strict markers | 303 collected |
| Disposable PostgreSQL runner after selector updates | **6 passed**, 1.75 seconds |
| Offline evaluation-tool tests | **24 passed**; no provider calls |
| Mocked browser smoke | Passed: 17 foundation checks plus built export recovery |
| Whitespace checks | `git diff --check` passed |

There are no remaining test failures in the executed suites. The one ordinary backend skip requires PostgreSQL and passed through its dedicated runner. The original 73-case fast group and 303-case backend inventory are preserved. No meaningful provenance, source-independence, concurrency, duplicate-delivery, retry, evidence-freshness, human-decision or frozen-export protection was removed.

Logs are retained in `/tmp/reconcile-retry-{before,fixed,relevant,frontend,build,browser}.log` and `/tmp/reconcile-org-{pure,isolation,collection,default-discovery,backend,postgres,evaluation}.log`. PostgreSQL evidence is retained at `/tmp/reconcile-postgres-pg_uzd_u`.

The full persisted E2E journey, broader six-script browser matrix, full Docker async fault-injection verifier and hosted CI were not rerun in this follow-up; the smoke, complete frontend/backend suites and selected actual PostgreSQL scenarios were run. Real AI usefulness remains unverified. The separate completed-import/reconciliation-readiness issue is still documented and unchanged.

## Exact files changed in this follow-up

Modified/added files outside module moves:

- `frontend/src/features/investigate/ReviewPanel.tsx`
- `frontend/src/features/investigate/InvestigatePage.ai.test.tsx`
- `frontend/src/features/investigate/InvestigatePage.review.test.tsx`
- `frontend/src/features/investigate/ReviewPanel.test.tsx`
- `backend/tests/conftest.py`
- `backend/pytest.ini`
- `scripts/verify_flights_postgres.py`
- `docs/TESTING.md`
- `docs/TESTING_KNOWN_ISSUES.md`
- `docs/TESTING_CHANGES.md`
- `docs/RETRY_RECOVERY_AND_TEST_ORGANIZATION.md`

Exact module moves (source → destination):

| Source | Destination |
|---|---|
| `backend/tests/test_flights_intake.py` | `backend/tests/intake/test_flights_intake.py` |
| `backend/tests/test_flights_processing_bounds.py` | `backend/tests/intake/test_flights_processing_bounds.py` |
| `backend/tests/test_import_workspace.py` | `backend/tests/intake/test_import_workspace.py` |
| `backend/tests/test_import_edge_cases.py` | `backend/tests/intake/test_import_edge_cases.py` |
| `backend/tests/unit/test_import_schema_contracts.py` | `backend/tests/intake/test_import_schema_contracts.py` |
| `backend/tests/unit/test_validator.py` | `backend/tests/intake/test_validator.py` |
| `backend/tests/unit/test_transformer.py` | `backend/tests/intake/test_transformer.py` |
| `backend/tests/test_uploads.py` | `backend/tests/intake/test_uploads.py` |
| `backend/tests/unit/test_flights_normalization.py` | `backend/tests/reconciliation/test_flights_normalization.py` |
| `backend/tests/unit/test_flights_evidence.py` | `backend/tests/reconciliation/test_flights_evidence.py` |
| `backend/tests/unit/test_frontend_contracts.py` | `backend/tests/reconciliation/test_frontend_contracts.py` |
| `backend/tests/test_flights_grouping.py` | `backend/tests/reconciliation/test_flights_grouping.py` |
| `backend/tests/test_flights_discrepancy_api.py` | `backend/tests/reconciliation/test_flights_discrepancy_api.py` |
| `backend/tests/test_flight_investigations.py` | `backend/tests/reconciliation/test_flight_investigations.py` |
| `backend/tests/test_flight_review_exports.py` | `backend/tests/reconciliation/test_flight_review_exports.py` |
| `backend/tests/test_flights_history.py` | `backend/tests/reconciliation/test_flights_history.py` |
| `backend/tests/test_flights_offline_evaluation.py` | `backend/tests/reconciliation/test_flights_offline_evaluation.py` |
| `backend/tests/test_flights_uncertain_commits.py` | `backend/tests/reconciliation/test_flights_uncertain_commits.py` |
| `backend/tests/unit/test_runtime_boundaries.py` | `backend/tests/test_runtime_boundaries.py` |

Only the seven pure modules gained `no_database` declarations. Relocated investigation/review tests use the corrected Alembic path, offline evaluation uses the corrected scripts path, and the runtime dependency guard uses the corrected app path. PostgreSQL runner selectors were updated to the new reconciliation paths.

## Safety and final Git status

The working tree was already dirty. Starting file hashes confirmed no changes to unrelated production files, backend application/migrations, screenshot galleries or other preexisting testing work. Reversing only the narrow recovery patch reproduced the starting hash of `ReviewPanel.tsx`, confirming its preexisting UI changes were retained. File moves used the actual working-tree contents, preserving earlier uncommitted test edits.

The retained stash is unchanged: `bd76ba441f585b744faf62c661406293a468395c`. Tests used new temporary databases/files and an owned disposable PostgreSQL container; existing data/resources were not targeted. No staging, commit, push, reset or clean was performed. The final status includes prior work; tracked old module paths appear as deletions with untracked destinations because nothing was staged.

```text
 M .github/workflows/ci.yaml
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
?? backend/tests/intake/
?? backend/tests/postgres/
?? backend/tests/reconciliation/
?? backend/tests/support/
?? backend/tests/test_runtime_boundaries.py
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
