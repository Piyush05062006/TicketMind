import os
import sys
import tempfile
import time

import jwt
import pytest

# Must be set before main is imported: no model download, no real Groq/Redis, throwaway index
SECRET = "test-secret-".ljust(48, "x")
os.environ.update(
    JWT_SECRET=SECRET,
    INTERNAL_API_KEY="internal-key-".ljust(48, "y"),
    EMBEDDINGS="fake",
    GROQ_API_KEY="test-key-not-real",
    REDIS_URL="",
    VECTOR_STORE_DIR=tempfile.mkdtemp(prefix="tm_vs_"),
    RAG_MAX_DISTANCE="1e9",  # fake embeddings are random; treat every chunk as relevant
    CHAT_RATE_LIMIT="5",
)
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import main  # noqa: E402

SAMPLE_PDF = os.path.join(os.path.dirname(__file__), "..", "..", "amazon_merged_sample.pdf")


def make_token(user_id: int, role: str, company_id: int = 1, **extra) -> str:
    payload = {"id": user_id, "role": role, "company_id": company_id, "jti": f"j{user_id}{time.time()}", "exp": int(time.time()) + 600}
    payload.update(extra)
    return jwt.encode(payload, SECRET, algorithm="HS256")


def auth(user_id=1, role="customer", company_id=1):
    return {"Authorization": f"Bearer {make_token(user_id, role, company_id)}"}


class FakeStructured:
    def __init__(self, result):
        self.result = result
        self.prompts = []

    def invoke(self, prompt):
        self.prompts.append(prompt)
        if isinstance(self.result, Exception):
            raise self.result
        return self.result


@pytest.fixture
def backend_calls(monkeypatch):
    """Captures service-to-service calls instead of hitting the Node backend."""
    calls = []

    def fake_call(path, payload):
        calls.append((path, payload))
        return {"ticket_id": 42} if path == "/tickets" else {"ok": True}

    monkeypatch.setattr(main, "call_backend", fake_call)
    return calls


@pytest.fixture(autouse=True)
def reset_state(monkeypatch):
    main._local_history.clear()
    main._local_rate.clear()
    # Any un-mocked LLM call fails loudly rather than reaching Groq
    monkeypatch.setattr(main, "llm", FakeStructured(RuntimeError("LLM not mocked")))
    monkeypatch.setattr(main, "triage_llm", FakeStructured(
        main.Triage(category="refunds", priority="high", summary="Customer wants a refund status.")))
    yield
