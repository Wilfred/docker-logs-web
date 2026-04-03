"""Persistent log storage with automatic truncation.

Logs are stored in per-container files (keyed by container name) so they
survive container restarts. Each file is capped at a configurable maximum
size; when the limit is exceeded the oldest half of lines are discarded.
"""

from __future__ import annotations

import threading
from pathlib import Path

DEFAULT_LOG_DIR = "/data/logs"
DEFAULT_MAX_BYTES = 50 * 1024 * 1024  # 50 MiB per container


class LogStore:
    """Thread-safe, file-backed log store keyed by container name."""

    def __init__(
        self,
        log_dir: str | Path = DEFAULT_LOG_DIR,
        max_bytes_per_file: int = DEFAULT_MAX_BYTES,
    ) -> None:
        self.log_dir = Path(log_dir)
        self.max_bytes = max_bytes_per_file
        self.log_dir.mkdir(parents=True, exist_ok=True)
        self._locks: dict[str, threading.Lock] = {}
        self._global_lock = threading.Lock()

    def _lock_for(self, container_name: str) -> threading.Lock:
        with self._global_lock:
            if container_name not in self._locks:
                self._locks[container_name] = threading.Lock()
            return self._locks[container_name]

    def _path_for(self, container_name: str) -> Path:
        safe_name = container_name.replace("/", "_").replace("..", "_")
        return self.log_dir / f"{safe_name}.log"

    def append(self, container_name: str, lines: str) -> None:
        """Append log lines and truncate if the file exceeds the size limit."""
        lock = self._lock_for(container_name)
        with lock:
            path = self._path_for(container_name)
            with open(path, "a", encoding="utf-8") as f:
                f.write(lines)

            if path.stat().st_size > self.max_bytes:
                self._truncate(path)

    def read(self, container_name: str, tail: int = 1000) -> str:
        """Return the last *tail* lines of the stored log."""
        lock = self._lock_for(container_name)
        with lock:
            path = self._path_for(container_name)
            if not path.exists():
                return ""
            all_lines = path.read_text(encoding="utf-8").splitlines(keepends=True)
            return "".join(all_lines[-tail:])

    def list_containers(self) -> list[str]:
        """Return container names that have stored logs."""
        names: list[str] = []
        for p in sorted(self.log_dir.glob("*.log")):
            names.append(p.stem)
        return names

    def _truncate(self, path: Path) -> None:
        """Keep only the most recent half of lines."""
        text = path.read_text(encoding="utf-8")
        lines = text.splitlines(keepends=True)
        keep = lines[len(lines) // 2 :]
        path.write_text("".join(keep), encoding="utf-8")
