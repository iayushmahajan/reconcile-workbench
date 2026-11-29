"""Read-only dataset sizing checks; never reconstruct or truncate field evidence."""
from collections import Counter
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import func, tuple_
from sqlmodel import Session, select

from app.models.processing_job import FlightObservation, ProcessingJob
from app.reconciliation import evidence, observations


class ReconciliationReadiness(BaseModel):
    status: Literal["pending", "ready", "blocked"]
    reason: Literal["import_incomplete", "observation_limit", "flight_observation_limit"] | None = None
    message: str | None = None


def observation_limit_message() -> str:
    return (f"This dataset has more than {observations.MAX_GROUPING_OBSERVATIONS:,} observations. "
            f"Import smaller datasets with at most {observations.MAX_GROUPING_OBSERVATIONS:,} observations, "
            "keeping each flight's source records together. Your original file and observations are preserved.")


def flight_limit_message() -> str:
    return (f"At least one flight has more than {evidence.MAX_FIELD_CLAIMS:,} observations. "
            "Import only flights within this limit, keeping each flight's source records together. "
            "Your original file and observations are preserved.")


def readiness_for_jobs(session: Session, jobs: list[ProcessingJob]) -> dict[int, ReconciliationReadiness]:
    """Batch checks for detail/history, including imports predating this API field.

    Count possible oversized groups in SQL. Read identity issues only for those
    groups, since flagged flight identities are excluded from reconciliation.
    No time values, normalization, evidence graphs or stored data are changed.
    """
    result = {}
    eligible = []
    for job in jobs:
        if job.status != "completed":
            result[job.id] = ReconciliationReadiness(status="pending", reason="import_incomplete",
                message="Reconciliation requires a completed import.")
        elif job.total_rows > observations.MAX_GROUPING_OBSERVATIONS:
            result[job.id] = ReconciliationReadiness(status="blocked", reason="observation_limit", message=observation_limit_message())
        else:
            result[job.id] = ReconciliationReadiness(status="ready")
            eligible.append(job.id)
    if not eligible:
        return result
    oversized = session.exec(select(FlightObservation.job_id, FlightObservation.flight)
        .where(FlightObservation.job_id.in_(eligible))
        .group_by(FlightObservation.job_id, FlightObservation.flight)
        .having(func.count() > evidence.MAX_FIELD_CLAIMS)).all()
    if oversized:
        counts = Counter()
        for job_id, flight, issues in session.exec(select(FlightObservation.job_id, FlightObservation.flight, FlightObservation.issues)
                .where(tuple_(FlightObservation.job_id, FlightObservation.flight).in_(oversized))):
            if flight.strip() and not any(issue.get("field") == "flight" for issue in issues):
                counts[job_id, flight] += 1
        for (job_id, _), count in counts.items():
            if count > evidence.MAX_FIELD_CLAIMS:
                result[job_id] = ReconciliationReadiness(status="blocked", reason="flight_observation_limit", message=flight_limit_message())
    return result
