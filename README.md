# Reconcile Workbench

Reconcile Workbench is a workspace for investigating inconsistent flight records. Import a Flights CSV, compare reported values with the original evidence, and record human decisions with a clear history.

Source records stay intact throughout the process. You can approve a value or leave a case unresolved when the evidence is insufficient, then export the reviewed results alongside their provenance.

## Application Preview

The Atmospheric Navy interface, shown with synthetic demonstration data.

### Home

<img src="docs/screenshots/home-desktop.png" alt="Reconcile Workbench Home with its source-comparison illustration" width="960" />

Start with source comparison and human review.

### Dataset Overview

<img src="docs/screenshots/overview-desktop.png" alt="Dataset overview showing flights, source records and findings" width="960" />

See the dataset at a glance and find cases to investigate.

### Cases

<img src="docs/screenshots/cases-desktop.png" alt="Cases table with finding and human-review filters" width="960" />

Filter cases by finding, time field or review status.

### Investigation

<img src="docs/screenshots/investigation-desktop.png" alt="Investigation comparing reported values with source evidence and a human-review form" width="960" />

Compare the reports, inspect the evidence and record your decision.

[More desktop and mobile screenshots](docs/screenshots/README.md).

## Features

- **CSV import and validation:** Process uploads in the background while preserving original files and source records. See whether each dataset is ready for reconciliation.
- **Dataset overview:** Summarize flights, source records and findings before opening individual cases.
- **Discrepancy detection:** Identify conflicting, missing or uncertain time values without silently correcting the source data.
- **Case investigation:** Compare reported values and inspect their supporting records. Filter and navigate cases without losing your place.
- **Human review and history:** Select a value, enter a supported manual replacement or leave the case unresolved. Review status and decision history remain available for follow-up.
- **Exports:** Download a reviewed CSV, exceptions CSV and provenance JSON from a fixed decision snapshot. Unapproved fields stay empty.
- **Optional AI suggestions:** Request a suggestion for a case when a provider is configured. Human review works independently and remains the only way to approve a value.

## How It Works

1. **Import** a CSV using the Flights schema below. Validation checks the file and preserves its source records.
2. **Explore** the dataset overview and filter cases that need attention.
3. **Investigate** differences by comparing reported values with the original evidence. Agreement between sources is useful context, not proof of correctness.
4. **Review** the case and record a decision, or leave it unresolved.
5. **Export** a snapshot of the reviewed results, exceptions and provenance.

## Architecture & Tech Stack

The backend is a feature-oriented modular monolith. Intake, reconciliation, review and exports share one Python codebase, with separate API, dispatcher and worker processes. The React frontend handles navigation, evidence views and review drafts.

```mermaid
flowchart LR
    UI[React frontend] --> API[FastAPI]
    API -->|Save upload and job intent| DB[(PostgreSQL)]
    Dispatcher[Dispatcher] -->|Poll and update job intent| DB
    Dispatcher -->|Publish job IDs| Queue[Redis broker]
    Queue --> Worker[Celery worker]
    Worker -->|Claim jobs and save results| DB
    API --> Workflow[Evidence, human review and exports]
    Workflow --> DB
```

Uploads are processed asynchronously. Reconciliation builds evidence from preserved observations; human decisions are recorded in history, and exports retain a fixed snapshot even if later reviews change.

| Area | Technologies |
|---|---|
| Frontend | React 18, TypeScript, Vite 5, React Router 6, Tailwind CSS 3, customized shadcn-compatible components |
| Backend | Python 3.10, FastAPI, Pydantic, SQLModel, SQLAlchemy |
| Storage | PostgreSQL 16, Alembic migrations, upload and export volumes |
| Background processing | Redis 7, Celery, database-backed dispatcher |
| Testing | Vitest, Testing Library, pytest, unittest, Playwright |

See [Architecture](docs/ARCHITECTURE.md) for module ownership and processing details.

## Getting Started

You need Docker Engine or Docker Desktop with Compose v2 and the `default` context, Python 3, Node.js 22 and pnpm 10.32.1. Backend services run in Docker; the frontend runs locally with Vite.

```bash
git clone https://github.com/iayushmahajan/reconcile-workbench.git
cd reconcile-workbench
pnpm --dir frontend install --frozen-lockfile
bash scripts/reconcile.sh init
bash scripts/reconcile.sh config
bash scripts/reconcile.sh up
```

In a second terminal, from the repository root:

```bash
bash scripts/reconcile.sh frontend
```

Open **http://localhost:5174/** or **http://127.0.0.1:5174/**. API documentation is at **http://127.0.0.1:8011/docs**; the frontend connects directly to that API.

`init` creates a private, ignored `.env.reconcile.local` with a generated database password. Keep it with your existing volumes: regenerating the file does not change an initialized database's password. Do not share the file or resolved Compose configuration containing credentials.

`up` builds and recreates the dedicated containers, retains their volumes and applies database migrations at API startup. Back up the database and file storage before upgrades. Use this dedicated setup separately from the original stack and its legacy `run.sh`.

```bash
# Check backend services.
bash scripts/reconcile.sh ps

# Stop services while preserving containers and volumes.
bash scripts/reconcile.sh stop

# Restart an already provisioned environment.
bash scripts/reconcile.sh start
```

Stop the frontend with Ctrl+C. See [Development](docs/DEVELOPMENT.md) for environment settings, setup and recovery instructions.

## Testing

With development dependencies installed, run these commands from the repository root:

```bash
# Frontend tests and production build.
pnpm --dir frontend test
pnpm --dir frontend build

# Backend tests using temporary databases and storage.
backend/.venv/bin/python -m pytest -p no:cacheprovider backend/tests -q

# Offline evaluation-tool tests.
python3 -B -m unittest discover -s scripts -p 'test_flights_*.py' -q

# Mocked browser smoke checks using an existing Chromium installation.
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/existing/chromium pnpm --dir frontend test:browser
```

The [testing guide](docs/TESTING.md) covers dependency setup, persisted browser journeys and isolated infrastructure checks. [Validation records](docs/VALIDATION.md) document results and remaining verification gaps.

## Current Scope

Reconcile Workbench currently supports a specific Flights CSV schema and is intended for local, single-operator use. Additional input formats and authentication are not implemented.

Imports above 250 observations per flight or 5,000 overall remain stored, but cannot be reconciled. The dataset shows the restriction rather than offering unavailable investigation actions.

The `raha_flights_v1` contract requires exactly these columns:

```csv
tuple_id,src,flight,sched_dep_time,act_dep_time,sched_arr_time,act_arr_time
```

Research sample provenance is recorded in the [source manifest](docs/flights-source-manifest.json). Benchmark files are excluded from Git, and their redistribution rights remain unresolved. Consult the [dataset provenance and use restrictions](docs/AI_AND_EVALUATION.md#dataset-provenance) before using or sharing them.

## Documentation

- [Architecture](docs/ARCHITECTURE.md): modules, persistence and background processing.
- [Development](docs/DEVELOPMENT.md): setup, environment settings, migrations and troubleshooting.
- [Reconciliation](docs/RECONCILIATION.md): input schema, evidence, decisions and exports.
- [Human Review and Cases](docs/HUMAN_REVIEW_AND_CASES.md): review states, filters and mobile access.
- [AI and Evaluation](docs/AI_AND_EVALUATION.md): provider configuration, privacy, safeguards and research methodology.
- [Testing](docs/TESTING.md): test groups, commands and infrastructure requirements.
- [Validation](docs/VALIDATION.md): verification results and open issues.
