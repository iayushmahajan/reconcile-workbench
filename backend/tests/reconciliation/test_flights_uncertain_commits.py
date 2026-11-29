"""A lost acknowledgement and a second failed request do not duplicate a commit."""
from uuid import uuid4
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError
from sqlmodel import Session, select
from app.main import app
from app.models.processing_job import FlightInvestigation, FlightReviewDecision
from app.reconciliation import investigations
from support.datasets import dataset
from support.providers import configured, install_provider


def selected(client):
    job, _ = dataset(client)
    base = f"/api/v1/flights/jobs/{job}/discrepancies"
    case = client.get(base).json()["discrepancies"][0]["discrepancy_id"]
    path = base + "/" + case
    return path, client.get(path).json()


def unavailable(*args, **kwargs):
    raise OperationalError("synthetic acknowledgement/storage failure", {}, RuntimeError("private"))


def test_committed_review_survives_lost_ack_second_failure_and_exact_retry(monkeypatch):
    with TestClient(app) as client:
        path, evidence = selected(client)
        body = dict(action="unresolved", expected_evidence_digest=evidence["evidence_digest"],
                    expected_revision=0, request_id=uuid4().hex, reviewer_label="Synthetic reviewer", rationale="")
        original = Session.commit
        def lose_ack(session):
            decision = any(isinstance(row, FlightReviewDecision) for row in session.new)
            original(session)
            if decision:
                unavailable()
        with monkeypatch.context() as patch:
            patch.setattr(Session, "commit", lose_ack)
            assert client.post(path + "/review", json=body).status_code == 503
        with monkeypatch.context() as patch:
            patch.setattr(Session, "exec", unavailable)
            assert client.post(path + "/review", json=body).status_code == 503
        receipt = client.post(path + "/review", json=body)
        assert receipt.status_code == 200 and receipt.json()["request_id"] == body["request_id"]
        assert receipt.json()["revision"] == 1
        assert client.get(path + "/review/history").json()["total"] == 1
        assert client.get(path).json() == evidence


def test_committed_ai_survives_lost_ack_second_failure_without_another_provider_call(monkeypatch, configured):
    calls = install_provider(monkeypatch)
    with TestClient(app) as client:
        path, evidence = selected(client)
        body = dict(expected_evidence_digest=evidence["evidence_digest"], request_id=uuid4().hex)
        original = investigations._publish
        def lose_ack(*args, **kwargs):
            original(*args, **kwargs)
            unavailable()
        with monkeypatch.context() as patch:
            patch.setattr(investigations, "_publish", lose_ack)
            assert client.post(path + "/investigations", json=body).status_code == 503
        with monkeypatch.context() as patch:
            patch.setattr(investigations, "_existing", unavailable)
            assert client.post(path + "/investigations", json=body).status_code == 503
        receipt = client.post(path + "/investigations", json=body)
        assert receipt.status_code == 200 and receipt.json()["status"] == "proposed"
        assert receipt.json()["request_id"] == body["request_id"] and len(calls) == 1
        with Session(investigations.engine) as session:
            assert len(session.exec(select(FlightInvestigation)).all()) == 1
        assert client.get(path).json() == evidence
