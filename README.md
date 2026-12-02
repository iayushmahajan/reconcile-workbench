# Reconcile Workbench

Reconcile Workbench is an AI-assisted data reconciliation and evidence-review application. Import a Flights CSV, investigate conflicting or missing values, compare original source reports and record a human decision, or leave a case unresolved when evidence is insufficient.

The React and TypeScript frontend connects to a Python/FastAPI backend and PostgreSQL. Deterministic code validates imports, interprets supported time formats and builds the evidence for each case. An optional AI assessment can suggest an existing value, but the reviewer decides what, if anything, to approve.

## Features

- **CSV imports** run asynchronously, retaining original input bytes and source observations. A separate readiness state blocks reconciliation above 250 observations per flight or 5,000 overall without discarding the imported data.
- **Dataset overviews** summarize flights, source records and overlapping findings, without presenting flagged cases as unreviewed or verified errors.
- **Case investigation** provides finding, time-field and human-review filters with pagination and one-case-at-a-time navigation. Unreviewed, approved-value, unresolved, rejected-proposal and stale states remain distinct.
- **Reported-value comparisons** separate source support, missing information and uncertain interpretations. More reports do not automatically make a value correct.
- **Human review** supports documented value selection, permitted manual replacements and unresolved outcomes, with versioned history and protection for unfinished drafts. Mobile users can open the same review form before scrolling through evidence or AI content.
- **Frozen exports** produce a reviewed CSV, exceptions CSV and provenance JSON tied to an exact decision snapshot. Unapproved fields remain empty.
- **Optional AI assistance** offers evidence-bounded candidate suggestions or abstention through an explicit request, with validated references and no automatic approval.
- **Recovery safeguards** retain uncertain AI, review and export requests for explicit exact-request retries. A rejected retry does not erase the unresolved outcome of an earlier attempt.

## Application screenshots

The production Atmospheric Navy frontend, captured with synthetic demonstration records. Review states below are fixture examples, not claims of verified flight times or model accuracy.

### Home

<img src="docs/screenshots/home-desktop.png" alt="Reconcile Workbench Home with the production source-comparison illustration" width="960" />

Compare source reports; human review remains explicit.

### Dataset Overview

<img src="docs/screenshots/overview-desktop.png" alt="Dataset overview showing flights, source records and overlapping system findings" width="960" />

Findings summarize evidence, not review progress.

### Cases

<img src="docs/screenshots/cases-desktop.png" alt="Cases table with separate finding and human-review statuses and filters" width="960" />

Filter by finding, time field and recorded review state.

### Investigation

<img src="docs/screenshots/investigation-desktop.png" alt="Focused Investigation comparing reported times alongside optional AI Assessment and Human Review" width="960" />

Inspect supporting reports and record a decision without requesting AI.

[More desktop and mobile screenshots, capture provenance and reproduction](docs/screenshots/README.md).

## Architecture

The backend is a feature-oriented modular monolith. Its API, dispatcher and worker share one codebase; the frontend presents server-owned evidence and manages navigation and review drafts.

```mermaid
flowchart LR
    UI[React + TypeScript] --> API[FastAPI]
    API --> DB[(PostgreSQL)]
    DB --> Worker[Dispatcher / Redis / Celery]
    Worker --> DB
    API --> Evidence[Deterministic evidence]
    Evidence --> DB
    Evidence --> AI[Optional AI assessment]
    Evidence --> Review[Human review]
    AI --> Review
    Review --> DB
    Review --> Export[Frozen artifacts]
```

The API saves an upload and durable job intent before returning acceptance. The dispatcher and Celery worker process it independently of the browser request. Attempt tokens and leases protect result publication, while original observations remain available for investigation.

Deterministic services handle normalization, discrepancy detection, candidate support and validation. AI can interpret bounded evidence but cannot approve a repair. Explicit human decisions are appended to history; exports preserve their evidence and decision revisions even after later reviews.

| Layer | Implementation |
|---|---|
| Frontend | React 18, TypeScript, Vite 5, React Router 6, Tailwind CSS 3 and customized shadcn-compatible components |
| Backend | Python 3.10 and FastAPI; Pydantic contracts, SQLModel and SQLAlchemy |
| Storage | PostgreSQL 16, Alembic migrations and dedicated upload/export volumes |
| Processing | Redis 7, Celery and a database-backed dispatcher |
| AI | OpenAI Python SDK with a configured compatible Chat Completions endpoint |
| Quality | pytest, unittest, Vitest, Testing Library and Playwright |
| Runtime | Docker Compose backend services and a host Vite frontend |

The project evolved from a transaction-intake application. Its original backend, records and bookmarked workspace remain available for compatibility; Flights uses separate contracts and review semantics.

## Dataset and provenance

The current input contract is `raha_flights_v1`, with exactly these columns:

```csv
tuple_id,src,flight,sched_dep_time,act_dep_time,sched_arr_time,act_arr_time
```

The research sample comes from [BigDaMa/raha](https://github.com/BigDaMa/raha), pinned by commit and SHA-256 in the [source manifest](docs/flights-source-manifest.json). It contains 2,376 observations across 100 flight identifiers. Original strings are retained; ambiguous clocks, unavailable values and unsupported context remain distinguishable rather than being silently corrected.

Dirty observations are operational evidence. The clean benchmark reference is withheld from investigation and AI, and is used only by separate offline tooling after results are frozen. Source agreement and reference consistency do not independently verify historical flight times.

Benchmark source files stay outside Git and are not mounted into application containers. Underlying dataset redistribution rights remain unresolved despite the upstream project's license notice. See [research provenance, use restrictions and evaluation methodology](docs/AI_AND_EVALUATION.md#dataset-provenance); older screenshots under `docs/screenshots/product/` are historical documentation views, not dataset redistribution clearance. The current README showcase uses synthetic records instead.

## Run locally with Docker

Requires Docker Engine/Desktop with Compose v2 and context `default`, Python 3 for local settings, Node.js 22 and pnpm 10.32.1 for the host frontend. For a new checkout:

```bash
git clone https://github.com/iayushmahajan/File-Intake-Data-Quality-Platform.git
cd File-Intake-Data-Quality-Platform
pnpm --dir frontend install --frozen-lockfile
bash scripts/reconcile.sh init
bash scripts/reconcile.sh config
bash scripts/reconcile.sh up
```

In a second terminal, from the repository root:

```bash
bash scripts/reconcile.sh frontend
```

Open **http://localhost:5174/**. API documentation: **http://127.0.0.1:8011/docs**. The frontend also supports http://127.0.0.1:5174/ and calls the API directly on port 8011.

The dedicated `reconcile-workbench` project runs PostgreSQL, Redis, FastAPI, a Celery worker and the dispatcher. `init` creates ignored, permission-restricted `.env.reconcile.local` with a generated database password. Keep it private and preserve it with existing volumes; regenerating the file does not rotate an initialized database's password. Do not publish resolved Compose configuration containing credentials.

API startup applies Alembic migrations. `up` builds and recreates the dedicated containers while retaining volumes; back up existing database and file storage before upgrades. Do not combine this Compose configuration with the original stack or use the legacy `run.sh` for it. Full setup and recovery guidance is in [Development](docs/DEVELOPMENT.md).

```bash
# Read service status without changing application data.
bash scripts/reconcile.sh ps

# Stop the dedicated backend; containers and named volumes remain intact.
bash scripts/reconcile.sh stop

# Restart an already provisioned, stopped environment.
bash scripts/reconcile.sh start
```

Stop host Vite with Ctrl+C. AI is unconfigured by default; imports, evidence, human review and exports work without a provider.

## AI assistance and limitations

The integration uses `OPENAI_API_KEY`, `OPENAI_BASE_URL` and `OPENAI_MODEL` configured for the backend. The dedicated launcher clears inherited shell settings and Compose leaves the key empty, so setting a host key alone does not enable it. See [AI configuration and safeguards](docs/AI_AND_EVALUATION.md) before configuring a provider.

An explicit investigation sends only the selected field's bounded claims, candidates and relevant context. The server validates the structured result, candidate selection, evidence references and freshness. A model may suggest a value or abstain; malformed output, unavailable providers and failed requests remain distinct outcomes. Suggestions do not become approved values without human review.

Selected source text is sent to the configured provider. Keep credentials out of Git, review privacy and retention terms, and use a controlled spending limit for any live evaluation. Real-provider compatibility and useful performance beyond the deterministic baseline have not been established.

## Validation

For this publishing checkpoint (2026-12-02), local verification passed **308 backend tests** (one PostgreSQL-only skip), **262 frontend tests**, **24 offline evaluation-tool tests**, the production build and all **seven mocked browser check groups**. Details are recorded in [Validation](docs/VALIDATION.md); the complete test guide is [Testing](docs/TESTING.md). Hosted CI results for this checkpoint and the full async Docker restart/worker-kill verifier have not been verified by this publishing pass.

After installing the development dependencies described in the guide, run from the repository root:

```bash
backend/.venv/bin/python -m pytest -p no:cacheprovider backend/tests -q
python3 -B -m unittest discover -s scripts -p 'test_flights_*.py' -q
pnpm --dir frontend test
pnpm --dir frontend build
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/existing/chromium pnpm --dir frontend test:browser --full
```

Backend tests use temporary databases/storage and mocked or disabled AI. Browser checks and the current showcase use synthetic API fixtures; they do not prove persistence. Separate persisted browser journeys cover actual ingestion, review/history and frozen downloads, and selected PostgreSQL checks exist; neither infrastructure suite was rerun for this publishing pass. See [validation evidence and remaining gates](docs/VALIDATION.md). Passing tests does not establish production readiness or real-model usefulness.

## Documentation

- [Architecture](docs/ARCHITECTURE.md): component ownership, durable execution and frontend responsibilities.
- [Development](docs/DEVELOPMENT.md): dedicated runtime, environment settings, tests, migrations and troubleshooting.
- [Reconciliation](docs/RECONCILIATION.md): Flights intake, normalization, evidence, review history and frozen exports.
- [AI and Evaluation](docs/AI_AND_EVALUATION.md): provider boundaries, research provenance, offline metrics and limitations.
- [Validation](docs/VALIDATION.md): dated results, persisted-workflow evidence and outstanding verification gates.
- [Testing](docs/TESTING.md): feature-oriented test groups, execution commands and infrastructure boundaries.
- [Human Review and Cases](docs/HUMAN_REVIEW_AND_CASES.md): mobile access, review-state semantics and regression coverage.

## Known limitations

The input contract is Flights-specific, and flight identifiers do not establish service dates or timezones. Review records documented judgment, not independently verified historical truth. Dataset-wide flight search and aggregate review progress are not supplied by the current case-list API.

This is a local single-operator portfolio application, not a proven production deployment. Authentication/RBAC and public-deployment hardening are not implemented. Selected PostgreSQL reliability scenarios and a persisted browser review-to-export journey have test coverage, but broad PostgreSQL equivalence, the full async interruption/recovery verifier and coordinated backup/restore remain verification limits. Physical-device and Safari/iOS coverage is limited.

## Future development

Next steps include controlled AI-provider evaluation against the deterministic baseline and broader real-device and infrastructure verification. Broader reconciliation contracts are a future direction, requiring their own evidence and validation rules rather than assuming the Flights workflow supports arbitrary datasets.

Alternative Home illustrations and glass-material experiments remain unpublished design work, not the current production interface. Liquid Glass React is not installed. Environmental-compliance research is a separate future direction; no environmental-compliance workflow or legal compliance capability is implemented or claimed.
