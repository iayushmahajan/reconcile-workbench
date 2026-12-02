"""Persisted Cases progress reuses current-review validation, never finding flags."""
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.exc import OperationalError
from sqlmodel import Session, select

from app.core.db import engine
from app.main import app
from app.models.processing_job import FlightObservation, FlightReviewDecision
from support.datasets import dataset
from support.providers import configured, install_provider


@pytest.fixture
def client():
    with TestClient(app) as client:
        yield client


def decide(client, url, row, action="unresolved", revision=0, **extra):
    response = client.post(f"{url}/{row['discrepancy_id']}/review", json=dict(
        action=action, expected_evidence_digest=row['evidence_digest'], expected_revision=revision,
        request_id=uuid4().hex, reviewer_label="Test reviewer", rationale="Reviewed original evidence.", **extra))
    assert response.status_code == 200, response.text
    return response.json()


def test_progress_latest_revision_filters_and_pagination_without_ai(client):
    job, _ = dataset(client)
    url = f"/api/v1/flights/jobs/{job}/discrepancies"
    rows = client.get(url + "?kind=all").json()['discrepancies']
    assert len(rows) == 8 and {r['review_status'] for r in rows} == {'unreviewed'}
    # Agreement is still unreviewed. Both source-supported and human-entered values count.
    detail = client.get(f"{url}/{rows[0]['discrepancy_id']}").json()
    decide(client, url, rows[0], "override", candidate_id=detail['candidates'][0]['candidate_id'])
    decide(client, url, rows[1], "override", manual_value="14:27")
    decide(client, url, rows[2])
    approved = client.get(url + "?kind=all&review_status=approved&page_size=1").json()
    assert approved['total'] == 2 and approved['discrepancies'][0]['discrepancy_id'] == rows[0]['discrepancy_id']
    second = client.get(url + "?kind=all&review_status=approved&page_size=1&page=2").json()
    assert second['total'] == 2 and second['discrepancies'][0]['discrepancy_id'] == rows[1]['discrepancy_id']
    assert client.get(url + "?kind=all&review_status=approved&page=99").json()['discrepancies'] == []
    assert client.get(url + "?kind=conflict&review_status=approved").json()['total'] == 1
    assert client.get(url + "?kind=all&field=act_dep_time&review_status=approved").json()['total'] == 1
    assert client.get(url + "?kind=all&review_status=unreviewed").json()['total'] == 5
    assert client.get(url + "?kind=all&review_status=unresolved").json()['total'] == 1
    # Latest decision replaces progress, even if an earlier revision approved a value.
    decide(client, url, rows[0], revision=1)
    assert client.get(url + "?kind=all&review_status=approved").json()['total'] == 1
    assert client.get(url + "?kind=all&review_status=unresolved").json()['total'] == 2
    other, _ = dataset(client)
    assert client.get(f"/api/v1/flights/jobs/{other}/discrepancies?kind=all&review_status=unreviewed").json()['total'] == 8
    assert client.get(url + "?review_status=complete").status_code == 422


def test_rejected_proposal_is_not_an_approved_or_unresolved_value(client, monkeypatch, configured):
    job, _ = dataset(client)
    url = f"/api/v1/flights/jobs/{job}/discrepancies"
    row = client.get(url).json()['discrepancies'][0]
    install_provider(monkeypatch)
    response = client.post(f"{url}/{row['discrepancy_id']}/investigations", json={
        "request_id": uuid4().hex, "expected_evidence_digest": row['evidence_digest']})
    assert response.status_code == 200, response.text
    decide(client, url, row, "reject", investigation_id=response.json()['id'])
    assert client.get(url + "?review_status=rejected").json()['total'] == 1
    assert client.get(url + "?review_status=approved").json()['total'] == 0
    assert client.get(url + "?review_status=unresolved").json()['total'] == 0


def test_stale_and_invalid_reviews_cannot_appear_approved(client):
    job, _ = dataset(client)
    url = f"/api/v1/flights/jobs/{job}/discrepancies"
    row = client.get(url).json()['discrepancies'][0]
    decide(client, url, row, "override", manual_value="14:24")
    with Session(engine) as session:
        decision = session.exec(select(FlightReviewDecision).where(FlightReviewDecision.job_id == job)).one()
        decision.resolution = {"canonical_clock": "fabricated"}
        session.add(decision); session.commit()
    assert client.get(url + "?review_status=approved").status_code == 409
    with Session(engine) as session:
        observation = session.exec(select(FlightObservation).where(FlightObservation.job_id == job).order_by(FlightObservation.row_number)).first()
        observation.sched_dep_time = "9:41 AM"
        session.add(observation); session.commit()
    # Historical decisions are explicitly out of date and have no effective approved value.
    stale = client.get(url + "?kind=all&review_status=stale").json()
    assert stale['total'] == 1 and stale['discrepancies'][0]['review_status'] == 'stale'
    assert client.get(url + "?kind=all&review_status=approved").json()['total'] == 0


def test_listing_uses_one_review_query_and_storage_failure_is_not_unreviewed(client):
    job, _ = dataset(client)
    url = f"/api/v1/flights/jobs/{job}/discrepancies?kind=all"
    rows = client.get(url).json()['discrepancies']
    for row in rows:
        for revision in range(3):
            decide(client, url.split('?')[0], row, revision=revision)
    statements = []
    def record(connection, cursor, statement, *args):
        if 'flight_review_decisions' in statement:
            statements.append(statement)
    event.listen(engine, 'before_cursor_execute', record)
    try:
        page = client.get(url).json()
        assert len(page['discrepancies']) == 8 and {r['review_status'] for r in page['discrepancies']} == {'unresolved'}
        assert len(statements) == 1 and 'max(' in statements[0].lower()
    finally:
        event.remove(engine, 'before_cursor_execute', record)
    def fail(connection, cursor, statement, *args):
        if 'flight_review_decisions' in statement:
            raise OperationalError(statement, {}, Exception('Synthetic unavailable storage'))
    event.listen(engine, 'before_cursor_execute', fail)
    try:
        assert client.get(url).status_code == 503
    finally:
        event.remove(engine, 'before_cursor_execute', fail)
