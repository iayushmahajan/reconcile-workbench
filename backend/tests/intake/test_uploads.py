"""CSV-extension rejection for upload and preview endpoints."""

import pytest
from app.main import app
from fastapi.testclient import TestClient

@pytest.mark.parametrize("path", ["/api/v1/uploads", "/api/v1/imports/preview"])
def test_non_csv_upload_and_preview_are_rejected(path) -> None:
    with TestClient(app) as client:
        response = client.post(
            path,
            files={"file": ("sample.txt", b"hello", "text/plain")},
        )

    assert response.status_code == 400
    assert response.json() == {"detail": "Only CSV files are allowed."}
