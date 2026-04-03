"""FastAPI application serving the Docker log viewer."""

from __future__ import annotations

import asyncio
import os
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles

from docker_logs_web.docker_client import DockerLogStreamer
from docker_logs_web.log_store import LogStore

STATIC_DIR = Path(__file__).parent / "static"
LOG_DIR = os.environ.get("LOG_DIR", "/data/logs")
MAX_LOG_BYTES = int(os.environ.get("MAX_LOG_BYTES", str(50 * 1024 * 1024)))

app = FastAPI(title="Docker Log Viewer")
log_store = LogStore(log_dir=LOG_DIR, max_bytes_per_file=MAX_LOG_BYTES)


def _get_streamer() -> DockerLogStreamer:
    """Lazily create the Docker streamer (so import-time doesn't need Docker)."""
    if not hasattr(app.state, "streamer"):
        app.state.streamer = DockerLogStreamer(sink=log_store.append)
    streamer: DockerLogStreamer = app.state.streamer
    return streamer


# --- Static files & SPA ---

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/", response_class=HTMLResponse)
async def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


# --- REST API ---


@app.get("/api/containers")
async def list_containers() -> list[dict[str, str]]:
    """Return all Docker containers (running and stopped)."""
    streamer = _get_streamer()
    return streamer.list_containers()


@app.get("/api/logs/{container_name}")
async def get_logs(container_name: str, tail: int = 1000) -> dict[str, str]:
    """Return persisted log lines for a container."""
    return {"container": container_name, "logs": log_store.read(container_name, tail=tail)}


# --- WebSocket for live tailing ---


@app.websocket("/ws/logs/{container_name}")
async def ws_logs(websocket: WebSocket, container_name: str) -> None:
    """Stream live logs to the client over a WebSocket."""
    await websocket.accept()
    streamer = _get_streamer()

    # Buffer that the background thread writes into
    buffer: list[str] = []

    def _sink(name: str, line: str) -> None:
        log_store.append(name, line)
        buffer.append(line)

    # Replace the global sink temporarily for this container
    original_sink = streamer.sink
    streamer.sink = _sink
    streamer.start_tailing(container_name)

    try:
        while True:
            await asyncio.sleep(0.3)
            if buffer:
                batch = "".join(buffer)
                buffer.clear()
                await websocket.send_text(batch)
    except WebSocketDisconnect:
        pass
    finally:
        streamer.sink = original_sink
        streamer.stop_tailing(container_name)


# --- CLI entry point ---


def cli() -> None:
    """Run the server via ``docker-logs-web`` command."""
    import uvicorn

    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8080"))
    uvicorn.run(app, host=host, port=port)


if __name__ == "__main__":
    cli()
