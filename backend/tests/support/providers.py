import json
import pytest
from app.reconciliation import ai
from support.evidence import row, investigate

@pytest.fixture
def configured(monkeypatch):
    monkeypatch.setattr(ai, "OPENAI_API_KEY", "synthetic-test-key")
    monkeypatch.setattr(ai, "OPENAI_BASE_URL", "https://fake.invalid/v1")
    monkeypatch.setattr(ai, "OPENAI_MODEL", "test-model")


def evidence():
    return investigate([row("a", "private-source-a", "9:22 AM"),
                        row("b", "private-source-b", "9:32 AM", position=3)])


def proposal(prepared):
    payload = json.loads(prepared.messages[1]["content"])
    candidate = payload["candidates"][0]
    return dict(recommendation="propose", candidate_id=candidate["candidate_id"],
                supporting_claim_ids=candidate["supporting_claim_ids"],
                contradicting_claim_ids=candidate["contradicting_claim_ids"],
                explanation="Observed support favors this candidate; this is not ground truth.",
                uncertainty="Reporting sources may repeat the same error.")


def abstention():
    return dict(recommendation="abstain", candidate_id=None, supporting_claim_ids=[],
                contradicting_claim_ids=[], explanation="Evidence cannot distinguish the candidates.",
                uncertainty="No source has established reliability.")


def fake_result(data):
    return ai.ProviderResult(json.dumps(data), "test-model-snapshot", "response-test", {"total_tokens": 44})


def install_provider(monkeypatch, data=None):
    calls = []
    async def fake(prepared):
        calls.append(prepared)
        return fake_result(data if data is not None else proposal(prepared))
    monkeypatch.setattr(ai, "call_provider", fake)
    return calls
