# Human Review and Cases

Human Review is available without an AI Assessment. On stacked Investigation layouts below 1024px, **Review this case** opens the same authoritative review dialog before System Findings. The existing draft, validation, exact-request retry and uncertain-write recovery paths are shared; no second form or automatic AI request was added.

The Cases list displays `review_status` from the latest persisted decision evaluated against current evidence:

| Status | Display | Meaning |
|---|---|---|
| `unreviewed` | Unreviewed | No recorded decision for this field |
| `approved` | Approved value | A current accepted proposal or independently selected value |
| `unresolved` | Left unresolved | An explicit unresolved decision, without an approved value |
| `rejected` | Proposal rejected | An explicit rejection of a proposal, without an approved value |
| `stale` | Review out of date | A prior decision no longer matches current evidence |

Missing review metadata displays **Review unavailable**, never Unreviewed. Finding flags remain separate from review completion. The Human review filter combines with existing finding/time-field filters before total counts and pagination. Navigation preserves filter context; returning to Cases refreshes progress.

The API uses one bounded latest-decision query per listing, following the export snapshot's revision-vector pattern. It reuses existing effective-review validation without a migration. Storage failures remain explicit; they are not reported as unreviewed cases. The projection is a current read, not a frozen export or a database-wide transactional certification.

Protection is covered by `backend/tests/reconciliation/test_case_review_progress.py`, `CaseTable.test.tsx`, `InvestigatePage.review.test.tsx` and existing AI/review recovery suites. Tests exercise latest revisions, job scope, stale/corrupt decisions, filters/totals/pagination, one review SELECT, AI-independent submission and preserved drafts. [Testing commands](TESTING.md).
