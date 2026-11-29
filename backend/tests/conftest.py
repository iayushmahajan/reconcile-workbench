"""Configure isolation BEFORE importing any application module."""

import os
import json
import re
import stat
from pathlib import Path
from tempfile import TemporaryDirectory

_test_workspace = TemporaryDirectory(prefix="file-intake-tests-")
postgres_url = os.getenv("RECONCILE_TEST_POSTGRES_URL")
postgres_proof = None
if postgres_url:
    proof_path = Path(os.environ["RECONCILE_TEST_POSTGRES_PROOF"])
    assert proof_path.parent.name.startswith("reconcile-postgres-") and not proof_path.is_symlink()
    assert proof_path.stat().st_uid == os.getuid() and stat.S_IMODE(proof_path.stat().st_mode) == 0o600
    postgres_proof = json.loads(proof_path.read_text())
    assert postgres_proof["url"] == postgres_url
    assert re.fullmatch(r"reconcile_test_[0-9a-f]{32}", postgres_proof["database"])
os.environ["DATABASE_URL"] = postgres_url or f"sqlite:///{_test_workspace.name}/tests.db"
os.environ["DATA_DIR"] = f"{_test_workspace.name}/data"
os.environ["OPENAI_API_KEY"] = ""
# Unit/API tests explicitly invoke tasks; never publish into a developer broker.
for key, value in {
    "CELERY_BROKER_URL": "memory://",
    "CELERY_QUEUE": "unit-tests",
    "JOB_TIME_LIMIT_SECONDS": "120",
    "JOB_LEASE_SECONDS": "150",
    "JOB_MAX_ATTEMPTS": "3",
    "JOB_REDISPATCH_SECONDS": "30",
    "JOB_QUEUE_TIMEOUT_SECONDS": "600",
    "PUBLISH_MAX_FAILURES": "8",
    "DISPATCH_INTERVAL_SECONDS": "2",
}.items():
    os.environ[key] = value

import pytest
from app.core.db import engine, migrate_database
from app.models.processing_job import ProcessingJob  # noqa: F401
from sqlalchemy import event, text
from sqlalchemy import inspect
from sqlmodel import SQLModel

if postgres_proof:
    assert engine.url.host == "127.0.0.1" and engine.url.database == postgres_proof["database"]
    # The dedicated runner must supply a new, empty database. Never adopt existing tables.
    assert inspect(engine).get_table_names() == [], "Refusing nonempty PostgreSQL test database"


@pytest.fixture(autouse=True)
def reset_test_database(request):
    # Feature folders may mix pure rules and persisted API tests.
    if request.node.get_closest_marker("no_database"):
        def reject_sql(*args, **kwargs):
            raise AssertionError("no_database tests must not execute SQL through the application engine")
        event.listen(engine, "before_cursor_execute", reject_sql)
        try:
            yield
        finally:
            event.remove(engine, "before_cursor_execute", reject_sql)
        return
    assert postgres_proof or str(engine.url).startswith(f"sqlite:///{_test_workspace.name}/")
    SQLModel.metadata.drop_all(engine)
    with engine.begin() as connection:
        connection.execute(text("DROP TABLE IF EXISTS alembic_version"))
    migrate_database()
    yield
    SQLModel.metadata.drop_all(engine)
