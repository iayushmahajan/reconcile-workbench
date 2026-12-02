# Testing Reconcile Workbench

Tests are organized by the feature they protect, with explicit execution boundaries for pure rules, PostgreSQL and browser E2E. A passing mocked provider test does not establish that a real model makes useful recommendations. See [known product issues](TESTING_KNOWN_ISSUES.md), the [original cleanup report](TESTING_CHANGES.md) and the [retry/organization follow-up](RETRY_RECOVERY_AND_TEST_ORGANIZATION.md).

## Groups and ownership

| Group | Location | Responsibility |
|---|---|---|
| Intake | `backend/tests/intake/` | Flights/legacy imports, previews, mappings, validation, transformation, original input and processing boundaries; pure and persisted tests together |
| Reconciliation | `backend/tests/reconciliation/` | Normalization, evidence, grouping, investigation, human review/history, exports, retries and frontend response contracts; pure and persisted tests together |
| Cross-cutting backend behavior | `backend/tests/test_*.py` | Jobs, async dispatch/reliability, health, HTTP contracts and offline-runtime dependency guards |
| Fast pure selection | `pytest -m no_database` | Marked modules across features; no per-test schema initialization and application-engine SQL is rejected |
| Migrations | `backend/tests/test_migrations.py` | Upgrade and preservation checks; retained in place to avoid unnecessary moves |
| Backend fixtures | `backend/tests/support/` | Small explicit input/provider builders; not imports from other test modules |
| PostgreSQL reliability | `backend/tests/postgres/` plus selected existing API tests | Actual PostgreSQL row locks and selected review/export/investigation races |
| Frontend component/routed tests | `frontend/src/**/*.test.{ts,tsx}` | User-visible states, URL navigation, drafts, explicit writes, failures and recovery with mocked HTTP |
| Mocked browser checks | `frontend/scripts/verify-*.mjs` | Real Chromium layout, keyboard, dialogs, navigation and export recovery with fictional intercepted APIs |
| Persisted browser E2E | `frontend/e2e/` | Real UI → API → worker → database/files; Flights and retained legacy workflows, AI disabled |
| Evaluation-tool tests | `scripts/test_flights_*.py` | Benchmark loading, evaluator scoring and contamination boundaries; no claim of real-model quality |

The directory map is deliberately shallow:

```text
backend/tests/
  intake/                 # Imports, validation, mapping, source retention and limits
  reconciliation/         # Evidence, AI investigation, review/history and frozen exports
  postgres/               # Physical PostgreSQL locking; dedicated runner required
  support/                # Shared input/provider builders
  conftest.py             # Temporary DB/files, no_database guard and reset policy
  test_*.py               # Cross-cutting jobs, reliability, contracts, health, migrations
frontend/src/features/
  datasets/*.test.tsx      # Import and observation interactions
  investigate/*.test.tsx   # Navigation, evidence, AI, review and drafts
  history/*.test.tsx       # History, exports and recovery
frontend/src/components/   # Colocated reusable-component tests
frontend/e2e/              # Complete persisted browser journeys
```

Investigation frontend tests are split into navigation/lifecycle (`InvestigatePage.test.tsx`), AI (`InvestigatePage.ai.test.tsx`) and human decisions (`InvestigatePage.review.test.tsx`). History owns browsing and review history; `ExportPanel.test.tsx` owns export creation, artifacts and uncertain-request recovery. Frontend tests remain colocated. Review and frozen-export API tests remain together in `reconciliation/test_flight_review_exports.py` because they share transactional integrity scenarios; there is no forced directory per component or test type.

Shared representative Flights responses live in `frontend/scripts/fixtures/flights-responses.json`; `reconciliation/test_frontend_contracts.py` validates public backend schemas and AI citations. `frontend/src/test/flights.ts` supplies small builders and a failing unexpected-request ledger. Feature-local `test-support.tsx` modules contain explicit endpoint handlers. Malformed responses belong inside their negative tests.

## Commands

Run from the repository root with dependencies already provisioned. These commands do not install anything:

```bash
# Fast pure backend tests; no database reset/migrations per case.
PYTHONDONTWRITEBYTECODE=1 backend/.venv/bin/python -m pytest -p no:cacheprovider backend/tests -m no_database -q

# Frontend component/routed tests, including synthetic AI/review retry regressions.
pnpm --dir frontend test

# Integration/API, migrations and pure rules; PostgreSQL-only test skips on SQLite.
PYTHONDONTWRITEBYTECODE=1 backend/.venv/bin/python -m pytest -p no:cacheprovider backend/tests -q

# Offline evaluation tooling, without paid model calls.
python3 -B -m unittest discover -s scripts -p 'test_flights_*.py' -q

pnpm --dir frontend build

# One browser smoke entry point, using an existing Chromium installation.
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/existing/chromium pnpm --dir frontend test:browser

# Broader mocked browser coverage and viewport matrix.
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/existing/chromium pnpm --dir frontend test:browser --full

# Real persistence, real Celery/Redis, AI disabled. All seven journeys:
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/existing/chromium pnpm --dir frontend test:e2e

# Just the Flights journey and two oversized-import cases:
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/existing/chromium pnpm --dir frontend test:e2e flights.spec.ts

# PostgreSQL-specific reliability subset, using cached postgres:16 only:
backend/.venv/bin/python -B scripts/verify_flights_postgres.py

git diff --check
```

For integration/migrations without pure cases, append `-m 'not no_database'` to the backend command. To work on one feature, select `backend/tests/intake` or `backend/tests/reconciliation`; add `-m no_database` when only pure cases are needed. The ordinary full command and CI discovery remain unchanged. Run all groups above for full local verification; the focused Flights E2E command is a subset of the seven-journey command. Failures must be reported, not hidden with shell fallbacks or exclusions. CI runs ordinary backend/frontend checks, offline tool tests, a small mocked browser smoke job and the existing separate async-stack job. Real-provider evaluation remains outside routine CI.

## Infrastructure and isolation

Ordinary backend tests override `DATABASE_URL`, `DATA_DIR`, broker settings and AI keys before app imports. They use a newly created temporary SQLite database and storage. A module declaring `pytestmark = pytest.mark.no_database` retains that configuration isolation, bypasses schema resets/migrations and rejects SQL through the application engine. Database-dependent tests remain unmarked and keep the existing reset/migration policy regardless of directory. The marker is registered in `backend/pytest.ini`.

Persisted E2E requires the existing `backend/.venv`, frontend dependencies, Chromium, Docker's local Unix socket and cached `redis:7-alpine`. Its runner creates unique owner-labelled Redis, temporary SQLite/files and dynamic loopback ports; starts its own API, worker, dispatcher and Vite; and stops only its own processes/container. It refuses to adopt a running development API. SQLite, artifacts and diagnostics remain under the printed `/tmp/reconcile-e2e-*` directory. Never substitute a development database or API URL.

The PostgreSQL runner requires the same backend dependencies, Docker and cached `postgres:16`. It creates a unique database/container with memory-backed storage, random credentials and a dynamic loopback port. Before migrations/drop operations, the harness checks ownership proof, database identity and an empty initial schema. It stops only its labelled container. Do not set `RECONCILE_TEST_POSTGRES_*` by hand or direct it to existing data. Logs and the private owner proof remain in `/tmp/reconcile-postgres-*`; the proof contains disposable credentials and must not be published.

Neither runner pulls images or installs dependencies. Missing prerequisites are blocked verification, not passing tests. Restricted sandboxes may need approved socket/browser execution; this does not justify targeting an existing stack.

The older `scripts/verify_async_stack.py` separately exercises dispatcher/broker recovery and worker termination in its owned Compose stack. It can build images/install image dependencies, so inspect and authorize its infrastructure separately when dependencies are not already approved. Its final smoke check uploads a fresh `anomaly_demo.csv`: the earlier recovery job deliberately has its clean artifact removed and cannot verify successful downloads. The optional `smoke_api.py --job-id` path requires a disposable job with an intact clean artifact and matching smoke fixture/search assumptions. Never pass a user job for write-oriented verification.

## Critical behavior mapping

| Product behavior | Primary protection |
|---|---|
| Import schema, original bytes and provenance | `intake/test_flights_intake.py`, `intake/test_import_workspace.py`, `intake/test_import_edge_cases.py`, `intake/test_import_schema_contracts.py`; persisted Flights E2E |
| Conservative normalization and source independence | `reconciliation/test_flights_normalization.py`, `reconciliation/test_flights_evidence.py`, `reconciliation/test_flights_grouping.py` |
| Actual 250-claim/5,000-observation boundaries | `intake/test_flights_processing_bounds.py`; two persisted Flights browser boundary cases |
| Evidence inspection, source paging and URL state | `reconciliation/test_flights_discrepancy_api.py`, `EvidenceView.test.tsx`, `CaseTable.test.tsx`, navigation tests and mocked browser checks |
| AI eligibility, payload limits, fabricated citations and capacity | `reconciliation/test_flight_investigations.py`, AI frontend tests; provider is mocked |
| Cases persisted review states, combined filters and bounded reads | `reconciliation/test_case_review_progress.py`, `CaseTable.test.tsx`; progress refresh in `InvestigatePage.review.test.tsx` |
| Explicit human decisions, revisions and retained drafts | `reconciliation/test_flight_review_exports.py`, review frontend tests, `ReviewPanel.test.tsx`, persisted Flights journey |
| Lost acknowledgement, failed retry and deduplication | `reconciliation/test_flights_uncertain_commits.py`, AI/review retry regressions, `ExportPanel.test.tsx`, built-browser export recovery |
| Frozen export bytes, provenance and corruption rejection | `reconciliation/test_flight_review_exports.py`, `ExportPanel.test.tsx`, persisted Flights journey (download hashes unchanged after later review) |
| Locks, concurrent reviews/export retries and claim ownership | Selected PostgreSQL runner targets plus existing SQLite/API race tests |
| Async job retry/leases/duplicate delivery and recovery | `test_async_jobs.py`, `test_reliability.py`, `test_migrations.py`, separate async-stack verifier |

## Adding tests and interpreting results

Add backend tests beside the functionality they protect in `intake/` or `reconciliation/`. Keep related pure and persisted tests easy to find through descriptive filenames. Mark a wholly pure module `pytestmark = pytest.mark.no_database`; for a mixed module, mark only its pure test functions. Do not mark tests that need persistence or bypass the SQL guard. Cross-cutting jobs/reliability/contracts and migration tests can stay at the root. PostgreSQL-only semantics belong under `postgres/`, or select an existing race in the dedicated runner. Do not split a cohesive file or add another directory solely to classify test type.

Add frontend behavior beside its component/feature and browser-only focus/layout behavior to the mocked browser scripts. Keep complete persisted browser journeys in `frontend/e2e/`. Extend the Flights journey only for cross-layer behavior that component/API tests cannot establish. Keep shared builders under the existing support locations; test modules must not import other test modules.

Keep separate assertions for evidence freshness, fencing, duplicate delivery, revisions and artifact integrity: these are different failure mechanisms. Avoid remounting the entire application to repeat a generic HTTP status matrix already owned by the API client, or to repeat source/table pagination already covered by a focused component. Do not replace physical database locks with mocks.

Passing results establish deterministic rules, tested API contracts and the exercised recovery/persistence paths. They do not establish real-model recommendation usefulness, production throughput, arbitrary fault tolerance, complete PostgreSQL equivalence or deployment security. Offline benchmark/evaluator tests validate the measuring tool; a separately approved real-provider evaluation is needed to judge model usefulness. The uncertain AI/review retry regressions are fixed and remain normal tests, with synthetic responses and no real provider configuration required. [Import readiness](IMPORT_READINESS.md) is also fixed: processing completion preserves sources, while a separate readiness result gates reconciliation. The four actual size boundaries are covered through both the API and persisted browser tests; retained identity exceptions are tested separately.
