"""Actual accepted input sizes, not monkeypatched projection limits.

Ingestion preserves sources independently of reconciliation readiness.
"""
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.services.job_processing import process_job
from app.reconciliation import readiness as sizing
from support.intake import csv_bytes, observation, submit


@pytest.mark.parametrize("count,single_flight,ready,reason", [
    (250, True, True, None),
    (251, True, False, "flight_observation_limit"),
    (5000, False, True, None),
    (5001, False, False, "observation_limit"),
])
def test_actual_import_bounds_preserve_sources_and_report_projection_readiness(count, single_flight, ready, reason, monkeypatch):
    rows = [observation(str(i), src=f"source-{i}", flight=f"ZZ-{1 if single_flight else i // 20 + 1}-AAA-BBB") for i in range(count)]
    payload = csv_bytes(rows)
    with TestClient(app) as client:
        job = submit(client, payload)
        assert client.get(f"/api/v1/flights/jobs/{job}").json()["reconciliation_readiness"]["status"] == "pending"
        assert process_job(job) == "completed"
        base = f"/api/v1/flights/jobs/{job}"
        detail = client.get(base).json()
        assert detail["status"] == "completed" and detail["observation_count"] == count
        readiness = detail["reconciliation_readiness"]
        assert readiness["status"] == ("ready" if ready else "blocked")
        assert readiness["reason"] == reason
        history = client.get("/api/v1/flights/jobs").json()["jobs"]
        assert next(row for row in history if row["id"] == job)["reconciliation_readiness"] == readiness
        with monkeypatch.context() as patch:
            def no_reconstruction(*args, **kwargs):
                pytest.fail("Readiness must not reconstruct grouped observations or evidence")
            patch.setattr(sizing.observations, "group_flights", no_reconstruction)
            patch.setattr(sizing.evidence, "investigate_field", no_reconstruction)
            assert client.get(base).json()["reconciliation_readiness"] == readiness
            assert client.get("/api/v1/flights/jobs").status_code == 200
        assert client.get(base + "/observations?page_size=1").json()["total"] == count
        assert client.get(f"/api/v1/jobs/{job}/download/input").content == payload
        cases = client.get(base + "/discrepancies?kind=all&page_size=1")
        assert cases.status_code == (200 if ready else 409), cases.text
        if ready:
            assert cases.json()["total"] == 4 * (1 if single_flight else 250)
            assert client.get(base + "/exports/snapshot").status_code == 200
        else:
            assert cases.json()["detail"] == readiness["message"]
            assert "preserved" in readiness["message"] and "keeping each flight's source records together" in readiness["message"]
            assert ("250" if single_flight else "5,000") in readiness["message"]
            snapshot = client.get(base + "/exports/snapshot")
            assert snapshot.status_code == 409 and snapshot.json()["detail"] == readiness["message"]


@pytest.mark.parametrize("flight", ["", "invalid-flight-key"])
def test_identity_exceptions_do_not_count_as_oversized_reconciliation_groups(flight):
    payload = csv_bytes([observation(str(i), flight=flight) for i in range(251)])
    with TestClient(app) as client:
        job = submit(client, payload)
        assert process_job(job) == "completed"
        base = f"/api/v1/flights/jobs/{job}"
        assert client.get(base).json()["reconciliation_readiness"]["status"] == "ready"
        cases = client.get(base + "/discrepancies").json()
        assert cases["total"] == 0 and cases["ungroupable_observation_count"] == 251
        assert client.get(f"/api/v1/jobs/{job}/download/input").content == payload
