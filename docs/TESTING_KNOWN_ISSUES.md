# Product defects exposed by testing

The original test cleanup exposed these findings without changing production behavior. Both issues are now resolved: retry recovery preserves uncertain writes, and imports report reconciliation readiness separately from source preservation. Tests preserve the existing safety limits.

## Resolved: A rejected retry loses an earlier uncertain AI/review request

Reproduce with the ordinary frontend suite:

```bash
pnpm --dir frontend test src/features/investigate/InvestigatePage.ai.test.tsx src/features/investigate/InvestigatePage.review.test.tsx
```

The new cases are:

- `retains a committed AI request after a lost response and HTTP 403 retry failure`
- `retains a committed review's request after a lost response and HTTP 403 retry failure`

Each server fixture commits the first request and loses its response. The user retries the exact request; that subsequent attempt receives HTTP 403. Before the fix, the UI dropped its earlier uncertainty and request identity: “Retry same AI request” / “Retry exact review request” disappeared, although the later rejection could not disprove the earlier commit. Backend lost-acknowledgement tests independently verify that exact replay returns one persisted receipt after two failed responses.

The production catches in `frontend/src/features/investigate/ReviewPanel.tsx` previously classified uncertainty from only the latest exception (`network error || status >= 500`). They now capture whether the original request is being retried and preserve its identity, payload and uncertainty on any subsequent failure, following the existing export-recovery pattern. The latest server error remains visible alongside unresolved-outcome guidance. Review conflict/validation handling cannot replace that guidance or unlock the uncertain draft. A definitely rejected first request retains the existing editable validation behavior.

Both original HTTP 403 regressions now pass without weakened assertions; additional 409/422, manual-draft and first-attempt authorization cases cover the adjacent safeguards. Pending recovery is retained until successful receipt handling; retries remain explicit and use the original payload. No paid AI POST is scheduled automatically, and authorization errors are not bypassed. Persistent authorization failure keeps recovery pending rather than enabling a fresh duplicate write. AI-unavailable behavior is preserved; tests use synthetic responses and require no provider/key. See the [follow-up report](RETRY_RECOVERY_AND_TEST_ORGANIZATION.md).

## Resolved: Completed Flights imports can exceed reconciliation readiness limits

Previously, valid Flights imports with 251 observations for one flight or 5,001 observations overall reported `completed`, and the UI offered investigation even though later reconciliation reads returned HTTP 409. Ingestion had succeeded; reconciliation eligibility had never been represented separately.

Flights job detail and history summaries now include `reconciliation_readiness`, with a separate `status`, stable `reason` and actionable `message`. Oversized imports remain `completed` for ingestion, retain their original file/observations/provenance and report readiness `blocked`. Dataset/history actions and direct overview, table and case URLs respect that state before requesting reconciliation data. Missing readiness also fails closed in the UI. Direct reconciliation/export snapshot requests still return HTTP 409, now with the same clear limit guidance; no partial or empty success is fabricated.

`backend/tests/intake/test_flights_processing_bounds.py::test_actual_import_bounds_preserve_sources_and_report_projection_readiness` verifies the corrected contract at 250/251 per flight and 5,000/5,001 overall, plus retained bytes and observation access. Separate identity-exception cases preserve existing ungroupable-record behavior. `frontend/e2e/flights.spec.ts` verifies all four boundaries with real uploads/persistence, usable within-limit case tables, blocked actions, reload/history behavior and no automatic reconciliation requests when blocked. The normal persisted human-review/frozen-export journey still passes.

Readiness is derived with batch SQL counts and identity-issue checks; it does not rebuild field evidence, write to storage or require a migration/backfill. Existing imports receive the same checks. Limits remain 250 observations per reconcilable flight and 5,000 total observations. Guidance keeps each included flight's source records together instead of suggesting truncation. Field-level evidence/candidate, integrity, freshness and revision checks remain authoritative; readiness is a sizing preflight, not evidence certification. See the [implementation and verification report](IMPORT_READINESS.md).

## Remaining verification limits

- Paid-provider usefulness and quality were not evaluated; no provider calls were made by the new E2E journey.
- Twelve PostgreSQL cases passed on a new disposable database: six selected reliability scenarios plus the six readiness/boundary/identity cases. This is not the entire backend suite on PostgreSQL.
- The full Docker async restart/worker-kill verifier was not rerun because its image-build/dependency-install flow was outside the no-install execution scope. Its tests and CI job remain; the restored independent fresh-upload smoke invocation still requires complete async-stack verification.
- CI configuration was checked locally through its browser commands; a hosted GitHub Actions run was not triggered. The smoke job requires a pre-provisioned Chromium executable and fails clearly if unavailable.
