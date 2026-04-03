"""Thin wrapper around the Docker SDK for listing containers and streaming logs."""

from __future__ import annotations

import threading
from collections.abc import Callable
from typing import Any

import docker
from docker.models.containers import Container

LogSink = Callable[[str, str], None]


class DockerLogStreamer:
    """Manages background threads that tail container logs and persist them."""

    def __init__(self, sink: LogSink) -> None:
        self.client: docker.DockerClient = docker.from_env()
        self.sink = sink
        self._streams: dict[str, threading.Thread] = {}
        self._stop_events: dict[str, threading.Event] = {}

    def list_containers(self) -> list[dict[str, str]]:
        """Return a list of running containers with id, name, and status."""
        containers: list[Container] = self.client.containers.list(all=True)
        result: list[dict[str, str]] = []
        for c in containers:
            result.append(
                {
                    "id": c.short_id,
                    "name": c.name,
                    "status": c.status,
                    "image": str(c.image.tags[0]) if c.image.tags else str(c.image.short_id),
                }
            )
        return result

    def start_tailing(self, container_name: str) -> None:
        """Begin tailing logs for *container_name* in a background thread."""
        if container_name in self._streams and self._streams[container_name].is_alive():
            return

        stop_event = threading.Event()
        self._stop_events[container_name] = stop_event

        thread = threading.Thread(
            target=self._tail_worker,
            args=(container_name, stop_event),
            daemon=True,
        )
        self._streams[container_name] = thread
        thread.start()

    def stop_tailing(self, container_name: str) -> None:
        """Signal the tail thread for *container_name* to stop."""
        if container_name in self._stop_events:
            self._stop_events[container_name].set()

    def _tail_worker(self, container_name: str, stop_event: threading.Event) -> None:
        try:
            container: Container = self.client.containers.get(container_name)
            log_stream: Any = container.logs(stream=True, follow=True, tail=100)
            for chunk in log_stream:
                if stop_event.is_set():
                    break
                line = chunk.decode("utf-8", errors="replace")
                self.sink(container_name, line)
        except Exception:
            pass  # container may have been removed
