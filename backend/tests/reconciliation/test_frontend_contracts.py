"""Frontend success fixtures must remain valid public backend responses."""
from dataclasses import asdict
import json
from pathlib import Path

from pydantic import TypeAdapter
import pytest
from app.intake.flights_routes import FlightsJobResponse
from app.reconciliation.ai import prepare_evidence, validate_recommendation
from app.reconciliation.evidence import FieldEvidence, investigate_field
from app.reconciliation.grouping import RawObservation, group_flights
from app.reconciliation.investigation_routes import InvestigationResponse
from app.reconciliation.review_routes import CurrentReview, DecisionEvent, ReviewedExport

FIXTURES = Path(__file__).resolve().parents[3] / "frontend/scripts/fixtures"
pytestmark = pytest.mark.no_database


def test_frontend_evidence_fixture_matches_backend_computation():
    fixture = json.loads((FIXTURES / "investigation.json").read_text())
    evidence = TypeAdapter(FieldEvidence).validate_python(fixture)
    rows = [RawObservation(evidence.job_id, c.tuple_id, c.row_number, c.src, evidence.flight,
                           c.normalization.raw, "", "", "") for c in evidence.claims]
    reconstructed = investigate_field(group_flights(rows).groups[0], evidence.field)
    assert json.loads(json.dumps(asdict(reconstructed))) == fixture


def test_shared_frontend_success_responses_match_backend_contracts_and_citations():
    fixtures = json.loads((FIXTURES / "flights-responses.json").read_text())
    for key, model in {"job": FlightsJobResponse, "investigation": InvestigationResponse,
                       "decision": DecisionEvent, "review": CurrentReview, "export": ReviewedExport}.items():
        model.model_validate(fixtures[key])
    evidence = TypeAdapter(FieldEvidence).validate_python(json.loads((FIXTURES / "investigation.json").read_text()))
    recommendation = validate_recommendation(json.dumps(fixtures["investigation"]["recommendation"]),
                                             evidence, prepare_evidence(evidence))
    assert recommendation.candidate_id == fixtures["decision"]["candidate_id"]
