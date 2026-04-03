"""Tests for the FastAPI endpoints (mocking Docker)."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path: pytest.TempPathFactory) -> TestClient:  # type: ignore[type-arg]
    """Create a test client with a temporary log directory."""
    with patch.dict("os.environ", {"LOG_DIR": str(tmp_path)}):
        # Re-import to pick up the patched LOG_DIR
        import importlib

        import docker_logs_web.main as main_mod

        importlib.reload(main_mod)

        # Mock the Docker streamer so tests don't need a real Docker daemon
        mock_streamer = MagicMock()
        mock_streamer.list_containers.return_value = [
            {"id": "abc123", "name": "web", "status": "running", "image": "nginx:latest"},
        ]
        main_mod.app.state.streamer = mock_streamer

        yield TestClient(main_mod.app)


def test_index(client: TestClient) -> None:
    resp = client.get("/")
    assert resp.status_code == 200
    assert "Docker Log Viewer" in resp.text


def test_list_containers(client: TestClient) -> None:
    resp = client.get("/api/containers")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 1
    assert data[0]["name"] == "web"


def test_get_logs_empty(client: TestClient) -> None:
    resp = client.get("/api/logs/web")
    assert resp.status_code == 200
    data = resp.json()
    assert data["container"] == "web"
    assert data["logs"] == ""
