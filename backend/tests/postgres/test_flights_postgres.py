"""Physical PostgreSQL row locks; run only with verify_flights_postgres.py."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import OperationalError
from sqlmodel import Session
from app.core.db import engine
from app.main import app
from app.reconciliation.review import lock_review_job
from support.datasets import dataset

pytestmark = pytest.mark.skipif(engine.dialect.name != "postgresql", reason="Requires the disposable PostgreSQL runner")


def test_review_publication_gate_blocks_independent_postgres_connections():
    with TestClient(app) as client:
        job, _ = dataset(client)
    with Session(engine) as first, Session(engine) as second:
        lock_review_job(first, job)
        second.execute(text("SET LOCAL lock_timeout = '150ms'"))
        with pytest.raises(OperationalError) as blocked:
            lock_review_job(second, job)
        assert blocked.value.orig.sqlstate == "55P03"
        second.rollback()
        first.commit()
        lock_review_job(second, job)
        second.rollback()
