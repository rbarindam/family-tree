#!/usr/bin/env python3
"""Minimal zero-dependency local web server for Family Tree.

Serves the web application at http://localhost:<port>/ and mounts your private
data directory (data.js + optional images/) at /db/ without copying personal
data into the repository.

Usage:
    python3 server.py --open
    python3 server.py --db "/path/to/Family Tree" --port 8765 --open
    python3 server.py --db docs/demo/db --open
"""

from __future__ import annotations

import argparse
import hashlib
import json
import mimetypes
import os
import posixpath
import socket
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APP_ROOT = Path(__file__).resolve().parent
DEFAULT_PORT = 8765
NO_CACHE_SUFFIXES = {".html", ".js", ".css", ".json"}
MISSING_DB_STUB = (
    b"window.__FAMILY_DB_MISSING__ = true;\n"
    b"var FAMILY_DB = null;\n"
)


def resolve_db_dir(explicit: str | None) -> Path | None:
    """Resolve the database directory containing data.js (and optional images/)."""
    candidates: list[Path] = []
    if explicit:
        raw = Path(explicit).expanduser()
        if raw.is_file() and raw.name == "data.js":
            return raw.resolve().parent
        candidates.append(raw)
        candidates.append(raw / "db")
    else:
        env_db = os.environ.get("FAMILY_TREE_DB")
        if env_db:
            raw = Path(env_db).expanduser()
            if raw.is_file() and raw.name == "data.js":
                return raw.resolve().parent
            candidates.append(raw)
            candidates.append(raw / "db")
        candidates.append(APP_ROOT / "db")

    for candidate in candidates:
        try:
            data_file = candidate / "data.js"
            if data_file.is_file():
                return candidate.resolve()
        except OSError:
            continue

    if explicit:
        raw = Path(explicit).expanduser()
        print(f"Error: Could not find data.js in '{raw}' or '{raw / 'db'}'.", file=sys.stderr)
        sys.exit(1)
    return None


def compute_db_id(db_dir: Path | None) -> str:
    """Return an opaque short fingerprint of the active DB directory."""
    if db_dir is None:
        return "none"
    return hashlib.sha256(str(db_dir).encode("utf-8")).hexdigest()[:12]


def is_hidden_relpath(rel_parts: tuple[str, ...]) -> bool:
    return any(part.startswith(".") for part in rel_parts if part)


def make_handler(db_dir: Path | None, db_id: str) -> type[BaseHTTPRequestHandler]:
    db_file = (db_dir / "data.js").resolve() if db_dir else None
    images_dir = (db_dir / "images").resolve() if db_dir else None

    class FamilyTreeHandler(BaseHTTPRequestHandler):
        server_version = "FamilyTreeServer/1.0"

        def log_message(self, format: str, *args) -> None:  # noqa: A002
            # Keep terminal output quiet and readable (still log errors).
            if len(args) >= 2 and str(args[1]).startswith(("4", "5")):
                super().log_message(format, *args)

        def _send_bytes(
            self,
            status: HTTPStatus,
            body: bytes,
            content_type: str,
            no_cache: bool = False,
            head_only: bool = False,
        ) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            if no_cache:
                self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            if not head_only:
                self.wfile.write(body)

        def _send_file(self, path: Path, head_only: bool = False) -> None:
            try:
                data = path.read_bytes()
            except OSError:
                self._send_bytes(
                    HTTPStatus.NOT_FOUND,
                    b"Not Found\n",
                    "text/plain; charset=utf-8",
                    head_only=head_only,
                )
                return

            ctype, _ = mimetypes.guess_type(str(path))
            if path.suffix.lower() == ".js":
                ctype = "application/javascript; charset=utf-8"
            elif path.suffix.lower() in {".html", ".css", ".json", ".svg", ".txt", ".md"}:
                base = ctype or "text/plain"
                ctype = f"{base}; charset=utf-8" if "charset" not in base else base
            elif not ctype:
                ctype = "application/octet-stream"

            self._send_bytes(
                HTTPStatus.OK,
                data,
                ctype,
                no_cache=path.suffix.lower() in NO_CACHE_SUFFIXES,
                head_only=head_only,
            )

        def _serve(self, head_only: bool = False) -> None:
            parsed = urllib.parse.urlsplit(self.path)
            raw_path = urllib.parse.unquote(parsed.path)
            raw_parts = raw_path.split("/")
            if ".." in raw_parts or "\\" in raw_path:
                self._send_bytes(
                    HTTPStatus.FORBIDDEN,
                    b"Forbidden\n",
                    "text/plain; charset=utf-8",
                    head_only=head_only,
                )
                return
            norm_path = posixpath.normpath(raw_path)
            if raw_path.endswith("/") and not norm_path.endswith("/"):
                norm_path += "/"

            if norm_path == "/api/health":
                payload = {
                    "app": "family-tree",
                    "ok": True,
                    "dbConfigured": db_dir is not None,
                    "dbHasImages": bool(images_dir and images_dir.is_dir()),
                    "dbId": db_id,
                }
                self._send_bytes(
                    HTTPStatus.OK,
                    json.dumps(payload).encode("utf-8"),
                    "application/json; charset=utf-8",
                    no_cache=True,
                    head_only=head_only,
                )
                return

            if norm_path == "/favicon.ico":
                self._send_bytes(HTTPStatus.NO_CONTENT, b"", "image/x-icon", head_only=head_only)
                return

            # Mount database files directly from the configured db_dir.
            if norm_path == "/db/data.js":
                if db_file and db_file.is_file():
                    self._send_file(db_file, head_only=head_only)
                else:
                    self._send_bytes(
                        HTTPStatus.OK,
                        MISSING_DB_STUB,
                        "application/javascript; charset=utf-8",
                        no_cache=True,
                        head_only=head_only,
                    )
                return

            if norm_path.startswith("/db/images/"):
                if not images_dir or not images_dir.is_dir():
                    self._send_bytes(
                        HTTPStatus.NOT_FOUND,
                        b"Not Found\n",
                        "text/plain; charset=utf-8",
                        head_only=head_only,
                    )
                    return
                rel = norm_path[len("/db/images/"):]
                rel_parts = tuple(p for p in rel.split("/") if p)
                if not rel_parts or is_hidden_relpath(rel_parts):
                    self._send_bytes(
                        HTTPStatus.FORBIDDEN,
                        b"Forbidden\n",
                        "text/plain; charset=utf-8",
                        head_only=head_only,
                    )
                    return
                target = (images_dir.joinpath(*rel_parts)).resolve()
                if not target.is_relative_to(images_dir) or not target.is_file():
                    self._send_bytes(
                        HTTPStatus.NOT_FOUND,
                        b"Not Found\n",
                        "text/plain; charset=utf-8",
                        head_only=head_only,
                    )
                    return
                self._send_file(target, head_only=head_only)
                return

            # Serve static application files from APP_ROOT.
            rel_path = norm_path.lstrip("/")
            if not rel_path:
                target = (APP_ROOT / "index.html").resolve()
            else:
                rel_parts = tuple(p for p in rel_path.split("/") if p)
                if is_hidden_relpath(rel_parts) or rel_parts[0] in {"db", "server.py", "Start-Family-Tree.command"}:
                    self._send_bytes(
                        HTTPStatus.FORBIDDEN,
                        b"Forbidden\n",
                        "text/plain; charset=utf-8",
                        head_only=head_only,
                    )
                    return
                candidate = (APP_ROOT.joinpath(*rel_parts)).resolve()
                if not candidate.is_relative_to(APP_ROOT):
                    self._send_bytes(
                        HTTPStatus.FORBIDDEN,
                        b"Forbidden\n",
                        "text/plain; charset=utf-8",
                        head_only=head_only,
                    )
                    return
                if candidate.is_dir():
                    if not raw_path.endswith("/"):
                        self.send_response(HTTPStatus.MOVED_PERMANENTLY)
                        location = f"{raw_path}/"
                        if parsed.query:
                            location = f"{location}?{parsed.query}"
                        self.send_header("Location", location)
                        self.end_headers()
                        return
                    target = (candidate / "index.html").resolve()
                else:
                    target = candidate

            if not target.is_file():
                self._send_bytes(
                    HTTPStatus.NOT_FOUND,
                    b"Not Found\n",
                    "text/plain; charset=utf-8",
                    head_only=head_only,
                )
                return

            self._send_file(target, head_only=head_only)

        def do_GET(self) -> None:  # noqa: N802
            self._serve(head_only=False)

        def do_HEAD(self) -> None:  # noqa: N802
            self._serve(head_only=True)

    return FamilyTreeHandler


def probe_existing_server(port: int) -> dict | None:
    url = f"http://localhost:{port}/api/health"
    try:
        with urllib.request.urlopen(url, timeout=0.45) as resp:
            if resp.status == 200:
                data = json.loads(resp.read().decode("utf-8"))
                if data.get("app") == "family-tree" and data.get("ok"):
                    return data
    except (urllib.error.URLError, TimeoutError, ValueError, OSError):
        return None
    return None


class IPv6ThreadingHTTPServer(ThreadingHTTPServer):
    address_family = socket.AF_INET6

    def server_bind(self) -> None:
        self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
        super().server_bind()


def bind_localhost_servers(preferred_port: int, handler: type[BaseHTTPRequestHandler]) -> tuple[list[ThreadingHTTPServer], int]:
    """Bind localhost listeners (IPv4 + optional IPv6) on the same port."""
    ports_to_try = [preferred_port] if preferred_port == 0 else list(range(preferred_port, preferred_port + 30)) + [0]
    last_error: OSError | None = None

    for candidate in ports_to_try:
        servers: list[ThreadingHTTPServer] = []
        try:
            v4 = ThreadingHTTPServer(("127.0.0.1", candidate), handler)
            v4.daemon_threads = True
            v4.allow_reuse_address = True
            servers.append(v4)
            actual_port = v4.server_address[1]
        except OSError as exc:
            last_error = exc
            continue

        # Best-effort IPv6 loopback listener so http://localhost:<port> responds immediately on dual-stack macOS.
        try:
            v6 = IPv6ThreadingHTTPServer(("::1", actual_port), handler)
            v6.daemon_threads = True
            v6.allow_reuse_address = True
            servers.append(v6)
        except OSError:
            pass

        return servers, actual_port

    raise RuntimeError(f"Unable to bind a localhost port: {last_error}")


def wait_until_ready(port: int, timeout: float = 5.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if probe_existing_server(port) is not None:
            return True
        time.sleep(0.08)
    return False


def main() -> int:
    parser = argparse.ArgumentParser(description="Start the local Family Tree mini server.")
    parser.add_argument(
        "--db",
        default=None,
        help="Path to family data directory containing data.js (and optional images/). Defaults to ./db.",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=DEFAULT_PORT,
        help=f"Preferred localhost port (default: {DEFAULT_PORT}).",
    )
    parser.add_argument(
        "--open",
        action="store_true",
        help="Open http://localhost:<port>/ in the default browser once the server is ready.",
    )
    args = parser.parse_args()

    db_dir = resolve_db_dir(args.db)
    db_id = compute_db_id(db_dir)

    if args.port > 0:
        existing = probe_existing_server(args.port)
        if existing and existing.get("dbId") == db_id:
            url = f"http://localhost:{args.port}/"
            print(f"Family Tree server is already running at {url}")
            if args.open:
                webbrowser.open(url)
            return 0

    handler = make_handler(db_dir, db_id)
    servers, actual_port = bind_localhost_servers(args.port, handler)
    url = f"http://localhost:{actual_port}/"

    threads: list[threading.Thread] = []
    for srv in servers:
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        threads.append(t)

    ready = wait_until_ready(actual_port)
    db_status = "Connected" if db_dir else "Not configured (showing setup screen)"
    print("")
    print("  Family Tree Server")
    print("  ------------------")
    print(f"  URL:      {url}")
    print(f"  Database: {db_status}")
    print("  Press Ctrl+C to stop.")
    print("")
    sys.stdout.flush()

    if args.open and ready:
        webbrowser.open(url)
    elif args.open and not ready:
        print(f"Warning: Server did not respond to health check before timeout; open {url} manually.", file=sys.stderr)

    try:
        while any(t.is_alive() for t in threads):
            time.sleep(0.5)
    except KeyboardInterrupt:
        print("\nStopping Family Tree server…")
    finally:
        for srv in servers:
            srv.shutdown()
            srv.server_close()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
