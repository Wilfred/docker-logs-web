"""Tests for the LogStore persistence layer."""

from __future__ import annotations

from pathlib import Path

from docker_logs_web.log_store import LogStore


def test_append_and_read(tmp_path: Path) -> None:
    store = LogStore(log_dir=tmp_path, max_bytes_per_file=1024)
    store.append("myapp", "line 1\n")
    store.append("myapp", "line 2\n")
    result = store.read("myapp")
    assert "line 1\n" in result
    assert "line 2\n" in result


def test_read_empty(tmp_path: Path) -> None:
    store = LogStore(log_dir=tmp_path)
    assert store.read("nonexistent") == ""


def test_tail_limits_output(tmp_path: Path) -> None:
    store = LogStore(log_dir=tmp_path)
    for i in range(100):
        store.append("svc", f"line {i}\n")
    result = store.read("svc", tail=5)
    lines = result.strip().splitlines()
    assert len(lines) == 5
    assert lines[-1] == "line 99"


def test_truncation(tmp_path: Path) -> None:
    store = LogStore(log_dir=tmp_path, max_bytes_per_file=200)
    # Write enough data to exceed 200 bytes
    for i in range(50):
        store.append("big", f"log line number {i:04d}\n")

    path = tmp_path / "big.log"
    assert path.stat().st_size < 200 * 2  # should have been truncated at least once


def test_list_containers(tmp_path: Path) -> None:
    store = LogStore(log_dir=tmp_path)
    store.append("alpha", "x\n")
    store.append("beta", "y\n")
    names = store.list_containers()
    assert "alpha" in names
    assert "beta" in names


def test_safe_name_slash(tmp_path: Path) -> None:
    store = LogStore(log_dir=tmp_path)
    store.append("my/container", "data\n")
    assert store.read("my/container") == "data\n"
    # File should use underscore, not create subdirectory
    assert (tmp_path / "my_container.log").exists()
