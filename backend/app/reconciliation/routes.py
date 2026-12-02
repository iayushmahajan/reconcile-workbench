"""Bounded read-only investigation projections. No evidence or decision persistence."""

from dataclasses import dataclass
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from sqlalchemy import and_, func
from sqlalchemy.exc import SQLAlchemyError
from sqlmodel import Session, select

from app.core.db import get_session
from app.reconciliation.evidence import (
    Baseline, EvidenceFlags, FieldEvidence, StatusCounts, ClaimLimitError, investigate_field, investigation_id,
)
from app.reconciliation.grouping import GroupedFlights, TIME_FIELDS, TimeField
from app.reconciliation.observations import MAX_GROUPING_OBSERVATIONS, ObservationLimitError, load_grouped_flights
from app.reconciliation.readiness import flight_limit_message, observation_limit_message
from app.models.processing_job import FlightReviewDecision
from app.reconciliation.review import effective_review

router = APIRouter(prefix="/api/v1/flights/jobs", tags=["flight discrepancies"])
ReviewStatus = Literal["unreviewed", "approved", "unresolved", "rejected", "stale"]
ReviewFilter = Literal["all", "unreviewed", "approved", "unresolved", "rejected", "stale"]
DiscrepancyKind = Literal["attention", "conflict", "uncertain", "missing", "all"]


@dataclass(frozen=True)
class DiscrepancySummary:
    discrepancy_id: str
    flight: str
    field: TimeField
    observation_count: int
    usable_source_count: int
    candidate_count: int
    counts: StatusCounts
    flags: EvidenceFlags
    baseline: Baseline
    requires_attention: bool
    summary: str
    evidence_digest: str
    detection_policy: str
    normalization_policy: str
    review_status: ReviewStatus


@dataclass(frozen=True)
class DiscrepancyPage:
    job_id: int
    discrepancies: tuple[DiscrepancySummary, ...]
    total: int
    page: int
    page_size: int
    ungroupable_observation_count: int
    raw_observations_url: str


def _read_fields(
    session: Session, job_id: int, *, field: TimeField | None = None,
    discrepancy_id: str | None = None,
) -> tuple[GroupedFlights, tuple[FieldEvidence, ...]]:
    try:
        grouped = load_grouped_flights(session, job_id)
        evidence = tuple(investigate_field(group, name)
                         for group in grouped.groups for name in TIME_FIELDS
                         if (field is None or name == field) and (
                             discrepancy_id is None or
                             investigation_id(group.job_id, group.flight, name) == discrepancy_id
                         ))
        return grouped, evidence
    except ClaimLimitError as error:
        raise HTTPException(409, flight_limit_message()) from error
    except ObservationLimitError as error:
        raise HTTPException(409, observation_limit_message()) from error
    except ValueError as error:
        # The loader/domain ValueErrors are deliberate, constant public diagnostics.
        raise HTTPException(409, str(error)) from error
    except (TypeError, AttributeError, KeyError) as error:
        # Malformed stored issues/claims must not leak their values or diagnostics.
        raise HTTPException(409, "Stored Flights observation state is inconsistent.") from error
    except LookupError as error:
        raise HTTPException(404, "Job not found.") from error
    except SQLAlchemyError as error:
        raise HTTPException(503, "Flights evidence storage is unavailable.") from error


def _matches(evidence: FieldEvidence, kind: DiscrepancyKind) -> bool:
    flags = evidence.flags
    if kind == "all":
        return True
    if kind == "conflict":
        return flags.confirmed_conflict
    if kind == "missing":
        return flags.has_missing or flags.has_placeholders
    if kind == "uncertain":
        return any((flags.has_ambiguous, flags.has_unsupported,
                    flags.incomparable_supported_values, flags.unusable_source_identity,
                    flags.internal_source_conflict, flags.insufficient_support))
    return evidence.requires_attention


def _review_statuses(session: Session, job_id: int, fields: list[FieldEvidence]) -> dict[str, ReviewStatus]:
    if not fields:
        return {}
    # The export snapshot uses the same latest-revision vector and effective-review rules.
    # One statement, bounded by the maximum number of fields in a supported snapshot.
    bound = MAX_GROUPING_OBSERVATIONS * len(TIME_FIELDS)
    maxima = select(FlightReviewDecision.discrepancy_id.label("scope"),
                    func.max(FlightReviewDecision.revision).label("revision")).where(
        FlightReviewDecision.job_id == job_id).group_by(FlightReviewDecision.discrepancy_id).subquery()
    try:
        events = session.exec(select(FlightReviewDecision).join(maxima, and_(
            FlightReviewDecision.discrepancy_id == maxima.c.scope,
            FlightReviewDecision.revision == maxima.c.revision,
        )).where(FlightReviewDecision.job_id == job_id).limit(bound + 1)).all()
    except SQLAlchemyError as error:
        raise HTTPException(503, "Flights review storage is unavailable.") from error
    if len(events) > bound:
        raise HTTPException(409, "Stored review state exceeds the supported snapshot limit.")
    indexed = {event.discrepancy_id: event for event in events}
    result = {}
    for item in fields:
        status, _ = effective_review(item, indexed.get(item.discrepancy_id))
        result[item.discrepancy_id] = "approved" if status in ("accepted", "overridden") else status
    return result


@router.get("/{job_id}/discrepancies", response_model=DiscrepancyPage)
def list_discrepancies(
    job_id: int,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    kind: DiscrepancyKind = "attention",
    field: TimeField | None = None,
    review_status: ReviewFilter = "all",
    session: Session = Depends(get_session),
):
    grouped, fields = _read_fields(session, job_id, field=field)
    matching = [item for item in fields if _matches(item, kind)]
    statuses = _review_statuses(session, job_id, matching)
    selected = [item for item in matching if
                review_status == "all" or statuses[item.discrepancy_id] == review_status]
    summaries = tuple(DiscrepancySummary(
        discrepancy_id=item.discrepancy_id, flight=item.flight, field=item.field,
        observation_count=item.observation_count, usable_source_count=item.usable_source_count,
        candidate_count=len(item.candidates), counts=item.counts, flags=item.flags,
        baseline=item.baseline, requires_attention=item.requires_attention,
        summary=item.summary, evidence_digest=item.evidence_digest,
        detection_policy=item.detection_policy, normalization_policy=item.normalization_policy,
        review_status=statuses[item.discrepancy_id],
    ) for item in selected[(page - 1) * page_size:page * page_size])
    return DiscrepancyPage(job_id, summaries, len(selected), page, page_size,
                           len(grouped.ungroupable), f"/api/v1/flights/jobs/{job_id}/observations")


@router.get("/{job_id}/discrepancies/{discrepancy_id}", response_model=FieldEvidence)
def get_discrepancy(
    job_id: int,
    discrepancy_id: str = Path(min_length=1, max_length=80),
    session: Session = Depends(get_session),
):
    _, fields = _read_fields(session, job_id, discrepancy_id=discrepancy_id)
    for item in fields:
        if item.discrepancy_id == discrepancy_id:
            return item
    raise HTTPException(404, "Discrepancy not found in this job snapshot.")
