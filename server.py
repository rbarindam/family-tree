#!/usr/bin/env python3
"""Local web server for Family Tree (v2 individual-graph edition).

Serves the web application at http://localhost:<port>/, mounts the active data
directory (data.js + optional images/) at /db/, and provides validated local
save, image upload/delete, undo-safe image backup, and safe shutdown endpoints.

Environment variables:
    FAMILY_TREE_DB       Active database directory (defaults to ./db).
                         Start-Family-Tree.command sets this to
                         ~/Library/Mobile Documents/com~apple~CloudDocs/Family Tree
    FAMILY_TREE_SYNC_TO  Optional secondary target directory (e.g. iCloud Drive
                         folder) to copy & verify data.js + images/ on shutdown.

Usage:
    python3 server.py --open
    python3 server.py --db "/path/to/Family Tree" --port 8765 --open
    python3 server.py --db docs/demo/db --open
"""

from __future__ import annotations

import argparse
import base64
import binascii
import hashlib
import json
import mimetypes
import os
import posixpath
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from datetime import datetime
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

APP_ROOT = Path(__file__).resolve().parent
DEFAULT_PORT = 8765
MAX_SAVE_BYTES = 10 * 1024 * 1024
MAX_IMAGE_BYTES = 20 * 1024 * 1024
MAX_IMAGE_WIDTH = 480
MAX_BACKUPS = 50
NO_CACHE_SUFFIXES = {".html", ".js", ".css", ".json"}
SAFE_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$")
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
        else:
            candidates.append(APP_ROOT / "db")

    for candidate in candidates:
        try:
            data_file = candidate / "data.js"
            if data_file.is_file():
                return candidate.resolve()
        except OSError:
            continue

    # If FAMILY_TREE_DB explicitly points to a directory that exists (even if empty/uninitialized),
    # return None only if data.js is missing unless --db was passed explicitly.
    if explicit:
        raw = Path(explicit).expanduser()
        print(f"Error: Could not find data.js in '{raw}' or '{raw / 'db'}'.", file=sys.stderr)
        sys.exit(1)

    env_db = os.environ.get("FAMILY_TREE_DB")
    if env_db:
        raw = Path(env_db).expanduser()
        print(
            f"Warning: Could not find data.js in FAMILY_TREE_DB '{raw}'. "
            "Check that iCloud Drive is synced and accessible.",
            file=sys.stderr,
        )
    return None


def resolve_sync_target(explicit: str | None, db_dir: Path | None) -> Path | None:
    raw_target = explicit or os.environ.get("FAMILY_TREE_SYNC_TO")
    if not raw_target:
        return None
    target = Path(raw_target).expanduser()
    try:
        resolved = target.resolve()
    except OSError:
        resolved = target
    if db_dir and resolved == db_dir.resolve():
        return None
    return resolved


def is_icloud_path(path: Path | None) -> bool:
    if not path:
        return False
    return "com~apple~CloudDocs" in str(path)


def compute_db_id(db_dir: Path | None) -> str:
    if db_dir is None:
        return "none"
    return hashlib.sha256(str(db_dir).encode("utf-8")).hexdigest()[:12]


def is_hidden_relpath(rel_parts: tuple[str, ...]) -> bool:
    return any(part.startswith(".") for part in rel_parts if part)


def parse_data_js(data_file: Path) -> dict[str, Any]:
    text = data_file.read_text(encoding="utf-8")
    m = re.search(r"(?:const|let|var)\s+FAMILY_DB\s*=\s*", text)
    if not m:
        raise ValueError("data.js does not contain a FAMILY_DB assignment.")
    body = text[m.end():].strip()
    if body.endswith(";"):
        body = body[:-1].strip()
    data = json.loads(body)
    if not isinstance(data, dict):
        raise ValueError("FAMILY_DB must be a JSON object.")
    return data


def format_data_js(data: dict[str, Any]) -> str:
    serialized = json.dumps(data, ensure_ascii=False, indent=2)
    return f"const FAMILY_DB = {serialized};\n"


def validate_v2_db(data: Any) -> list[str]:
    """Validate Family Tree v2 schema invariants. Returns list of error strings."""
    errors: list[str] = []
    if not isinstance(data, dict):
        return ["Database payload must be an object."]
    if data.get("version") != 2:
        errors.append("Database version must be 2.")

    people = data.get("people")
    marriages = data.get("marriages")
    branches = data.get("branches")
    husband_order = data.get("husbandWifeOrder", {})
    wife_order = data.get("wifeMarriageOrder", {})
    daughter_status = data.get("daughterStatus", {})

    if not isinstance(people, dict):
        errors.append("'people' must be an object map.")
        return errors
    if not isinstance(marriages, dict):
        errors.append("'marriages' must be an object map.")
        return errors
    if not isinstance(branches, list):
        errors.append("'branches' must be an array.")
        return errors

    for pid, p in people.items():
        if not isinstance(p, dict):
            errors.append(f"Person '{pid}' must be an object.")
            continue
        if p.get("id") != pid:
            errors.append(f"Person key '{pid}' does not match id '{p.get('id')}'.")
        if not SAFE_ID_RE.match(str(pid)):
            errors.append(f"Person id '{pid}' contains invalid characters.")
        if p.get("gender") not in ("M", "F", None):
            errors.append(f"Person '{pid}' has invalid gender '{p.get('gender')}'.")
        if "links" in p and p["links"] is not None:
            links = p["links"]
            if not isinstance(links, list):
                errors.append(f"Person '{pid}' links must be an array.")
            else:
                for idx, item in enumerate(links):
                    if not isinstance(item, dict):
                        errors.append(f"Person '{pid}' links[{idx}] must be an object.")
                        continue
                    url_val = item.get("url")
                    lbl_val = item.get("label", "")
                    if not isinstance(url_val, str) or not url_val.strip():
                        errors.append(f"Person '{pid}' links[{idx}].url must be a non-empty string.")
                    if not isinstance(lbl_val, str):
                        errors.append(f"Person '{pid}' links[{idx}].label must be a string.")

    child_parent_map: dict[str, str] = {}
    husband_m_seen: dict[str, set[str]] = {}
    wife_m_seen: dict[str, set[str]] = {}
    parent_adj: dict[str, list[str]] = {pid: [] for pid in people}

    for mid, m in marriages.items():
        if not isinstance(m, dict):
            errors.append(f"Marriage '{mid}' must be an object.")
            continue
        if m.get("id") != mid:
            errors.append(f"Marriage key '{mid}' does not match id '{m.get('id')}'.")
        hid = m.get("husbandId")
        wid = m.get("wifeId")
        if hid not in people:
            errors.append(f"Marriage '{mid}' references missing husband '{hid}'.")
        if wid not in people:
            errors.append(f"Marriage '{mid}' references missing wife '{wid}'.")
        if hid == wid:
            errors.append(f"Marriage '{mid}' cannot marry person '{hid}' to themselves.")
        if hid in people and people[hid].get("gender") != "M":
            errors.append(f"Marriage '{mid}' husband '{hid}' must have gender 'M'.")
        if wid in people and people[wid].get("gender") != "F":
            errors.append(f"Marriage '{mid}' wife '{wid}' must have gender 'F'.")
        if hid in people and wid in people:
            husband_m_seen.setdefault(hid, set()).add(mid)
            wife_m_seen.setdefault(wid, set()).add(mid)

        ph_label = m.get("placeholderStatus", "")
        if not isinstance(ph_label, str) or len(ph_label) > 10:
            errors.append(f"Marriage '{mid}' placeholderStatus must be a string <= 10 chars.")

        children = m.get("children", [])
        if not isinstance(children, list):
            errors.append(f"Marriage '{mid}' children must be an array.")
            continue
        seen_kids: set[str] = set()
        for cid in children:
            if cid not in people:
                errors.append(f"Marriage '{mid}' references missing child '{cid}'.")
                continue
            if cid in seen_kids:
                errors.append(f"Marriage '{mid}' lists child '{cid}' more than once.")
                continue
            seen_kids.add(cid)
            if cid in child_parent_map:
                errors.append(
                    f"Child '{cid}' has multiple parent marriages: '{child_parent_map[cid]}' and '{mid}'."
                )
            else:
                child_parent_map[cid] = mid
            if cid == hid or cid == wid:
                errors.append(f"Person '{cid}' cannot be their own child in marriage '{mid}'.")
            if hid in people:
                parent_adj[hid].append(cid)
            if wid in people:
                parent_adj[wid].append(cid)

    # Check parent-child cycles using 3-color DFS
    color: dict[str, int] = {}

    def has_cycle(node: str) -> bool:
        color[node] = 1
        for nxt in parent_adj.get(node, ()):
            c = color.get(nxt, 0)
            if c == 1 or (c == 0 and has_cycle(nxt)):
                return True
        color[node] = 2
        return False

    for pid in people:
        if color.get(pid, 0) == 0 and has_cycle(pid):
            errors.append(f"Parent-child cycle detected involving '{pid}'.")
            break

    if isinstance(husband_order, dict):
        for hid, mlist in husband_order.items():
            if hid not in people or not isinstance(mlist, list):
                errors.append(f"Invalid husbandWifeOrder entry for '{hid}'.")
                continue
            if len(mlist) != len(set(mlist)):
                errors.append(f"Duplicate marriage in husbandWifeOrder for '{hid}'.")
            for mid in mlist:
                if mid not in marriages or marriages[mid].get("husbandId") != hid:
                    errors.append(f"husbandWifeOrder[{hid}] contains invalid marriage '{mid}'.")

    if isinstance(wife_order, dict):
        for wid, mlist in wife_order.items():
            if wid not in people or not isinstance(mlist, list):
                errors.append(f"Invalid wifeMarriageOrder entry for '{wid}'.")
                continue
            if len(mlist) != len(set(mlist)):
                errors.append(f"Duplicate marriage in wifeMarriageOrder for '{wid}'.")
            for mid in mlist:
                if mid not in marriages or marriages[mid].get("wifeId") != wid:
                    errors.append(f"wifeMarriageOrder[{wid}] contains invalid marriage '{mid}'.")

    if isinstance(daughter_status, dict):
        for pid, lbl in daughter_status.items():
            if pid not in people:
                errors.append(f"daughterStatus references missing person '{pid}'.")
            if not isinstance(lbl, str) or len(lbl) > 10:
                errors.append(f"daughterStatus[{pid}] must be a string <= 10 chars.")

    seen_roots: set[str] = set()
    for br in branches:
        if not isinstance(br, dict):
            errors.append("Each branch entry must be an object.")
            continue
        rid = br.get("rootId")
        if rid not in people:
            errors.append(f"Branch references missing rootId '{rid}'.")
        elif rid in seen_roots:
            errors.append(f"Duplicate branch rootId '{rid}'.")
        else:
            seen_roots.add(rid)

    return errors


def atomic_write_bytes(target: Path, payload: bytes) -> str:
    """Write bytes atomically with fsync and return sha256 hex digest."""
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{target.name}.", suffix=".tmp", dir=str(target.parent))
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(payload)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_path, target)
        # fsync parent directory where supported (POSIX)
        try:
            dir_fd = os.open(str(target.parent), os.O_RDONLY)
            try:
                os.fsync(dir_fd)
            finally:
                os.close(dir_fd)
        except OSError:
            pass
    except BaseException:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise

    digest = hashlib.sha256(payload).hexdigest()
    readback = hashlib.sha256(target.read_bytes()).hexdigest()
    if digest != readback:
        raise IOError(f"Checksum mismatch after writing '{target}'.")
    return digest


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def ensure_jpeg_max_width(raw_bytes: bytes, max_width: int = MAX_IMAGE_WIDTH) -> bytes:
    """Verify image is JPEG and <= max_width px wide using macOS sips when available."""
    is_jpeg = raw_bytes.startswith(b"\xff\xd8\xff")
    sips = shutil.which("sips")
    if not sips:
        if not is_jpeg:
            raise ValueError("Uploaded image must be JPEG (sips unavailable on this system).")
        return raw_bytes

    with tempfile.TemporaryDirectory(prefix="ft-img-") as td:
        in_path = Path(td) / ("input.jpg" if is_jpeg else "input.img")
        out_path = Path(td) / "output.jpg"
        in_path.write_bytes(raw_bytes)

        width = None
        proc = subprocess.run(
            [sips, "-g", "pixelWidth", str(in_path)],
            capture_output=True,
            text=True,
            timeout=15,
        )
        if proc.returncode == 0:
            m = re.search(r"pixelWidth:\s*(\d+)", proc.stdout)
            if m:
                width = int(m.group(1))

        if is_jpeg and (width is None or width <= max_width):
            return raw_bytes

        cmd = [sips, "-s", "format", "jpeg", "-s", "formatOptions", "88"]
        if width and width > max_width:
            cmd.extend(["--resampleWidth", str(max_width)])
        cmd.extend([str(in_path), "--out", str(out_path)])
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=20)
        if res.returncode != 0 or not out_path.is_file():
            raise ValueError(f"Failed to convert/resize image: {res.stderr.strip() or res.stdout.strip()}")
        return out_path.read_bytes()


def sync_directory_verified(src_dir: Path, dst_dir: Path) -> dict[str, Any]:
    """Copy data.js and images/ from src_dir to dst_dir with sha256 verification."""
    dst_dir.mkdir(parents=True, exist_ok=True)
    src_data = src_dir / "data.js"
    if not src_data.is_file():
        raise FileNotFoundError(f"Source data.js not found: {src_data}")

    data_bytes = src_data.read_bytes()
    expected_hash = atomic_write_bytes(dst_dir / "data.js", data_bytes)
    copied_images = 0

    src_images = src_dir / "images"
    dst_images = dst_dir / "images"
    if src_images.is_dir():
        dst_images.mkdir(parents=True, exist_ok=True)
        for img_file in src_images.iterdir():
            if not img_file.is_file() or img_file.name.startswith("."):
                continue
            target_file = dst_images / img_file.name
            src_hash = sha256_file(img_file)
            if target_file.is_file() and sha256_file(target_file) == src_hash:
                continue
            atomic_write_bytes(target_file, img_file.read_bytes())
            copied_images += 1

    return {"dataHash": expected_hash, "copiedImages": copied_images}


class ServerState:
    def __init__(
        self,
        db_dir: Path | None,
        db_id: str,
        sync_target: Path | None,
        shutdown_event: threading.Event,
    ) -> None:
        self.db_dir = db_dir
        self.db_id = db_id
        self.sync_target = sync_target
        self.shutdown_event = shutdown_event
        self.lock = threading.Lock()
        self.last_backup_ts = 0.0
        self.last_saved_hash: str | None = None
        self.pending_sync = False
        self.last_sync_error: str | None = None

        if self.db_dir and (self.db_dir / "data.js").is_file():
            try:
                self.last_saved_hash = sha256_file(self.db_dir / "data.js")
            except OSError:
                pass

    def list_image_ids(self) -> list[str]:
        if not self.db_dir:
            return []
        images_dir = self.db_dir / "images"
        if not images_dir.is_dir():
            return []
        ids: list[str] = []
        try:
            for item in images_dir.iterdir():
                if item.is_file() and not item.name.startswith(".") and item.suffix.lower() == ".jpg":
                    ids.append(item.stem)
        except OSError:
            return []
        ids.sort()
        return ids

    def _maybe_backup(self, data_file: Path, force: bool = False) -> str | None:
        if not data_file.is_file():
            return None
        now = time.monotonic()
        if not force and (now - self.last_backup_ts) < 2.5:
            return None
        backups_dir = data_file.parent / "backups"
        backups_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
        backup_path = backups_dir / f"data-{stamp}.js"
        shutil.copy2(data_file, backup_path)
        self.last_backup_ts = now

        # Keep latest MAX_BACKUPS files
        try:
            files = sorted(
                (p for p in backups_dir.iterdir() if p.is_file() and p.name.startswith("data-") and p.suffix == ".js"),
                key=lambda p: p.name,
            )
            while len(files) > MAX_BACKUPS:
                oldest = files.pop(0)
                oldest.unlink(missing_ok=True)
        except OSError:
            pass
        return backup_path.name

    def save_db(self, payload: dict[str, Any]) -> dict[str, Any]:
        if not self.db_dir:
            raise RuntimeError("No database directory is configured.")
        errors = validate_v2_db(payload)
        if errors:
            raise ValueError("Validation failed: " + "; ".join(errors[:5]))

        js_bytes = format_data_js(payload).encode("utf-8")
        data_file = self.db_dir / "data.js"
        with self.lock:
            backup_name = self._maybe_backup(data_file)
            digest = atomic_write_bytes(data_file, js_bytes)
            self.last_saved_hash = digest
            if self.sync_target:
                self.pending_sync = True
        return {
            "ok": True,
            "sha256": digest,
            "backup": backup_name,
            "savedAt": datetime.now().isoformat(timespec="seconds"),
        }

    def upload_image(self, person_id: str, data_url: str) -> dict[str, Any]:
        if not self.db_dir:
            raise RuntimeError("No database directory is configured.")
        if not SAFE_ID_RE.match(person_id):
            raise ValueError("Invalid personId for image upload.")
        if not isinstance(data_url, str) or not data_url:
            raise ValueError("Missing image dataUrl.")

        b64_part = data_url.split(",", 1)[1] if data_url.startswith("data:") and "," in data_url else data_url
        try:
            raw_bytes = base64.b64decode(b64_part, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("Invalid base64 image data.") from exc
        if len(raw_bytes) > MAX_IMAGE_BYTES:
            raise ValueError("Image exceeds maximum allowed size.")

        jpg_bytes = ensure_jpeg_max_width(raw_bytes, MAX_IMAGE_WIDTH)
        img_path = self.db_dir / "images" / f"{person_id}.jpg"
        with self.lock:
            digest = atomic_write_bytes(img_path, jpg_bytes)
            if self.sync_target:
                self.pending_sync = True
        return {
            "ok": True,
            "personId": person_id,
            "bytes": len(jpg_bytes),
            "sha256": digest,
        }

    def delete_image(self, person_id: str) -> dict[str, Any]:
        if not self.db_dir:
            raise RuntimeError("No database directory is configured.")
        if not SAFE_ID_RE.match(person_id):
            raise ValueError("Invalid personId for image deletion.")
        img_path = self.db_dir / "images" / f"{person_id}.jpg"
        removed = False
        with self.lock:
            if img_path.is_file():
                img_path.unlink()
                removed = True
                if self.sync_target:
                    self.pending_sync = True
        return {"ok": True, "personId": person_id, "removed": removed}

    def flush_and_verify_for_shutdown(self) -> dict[str, Any]:
        """Verify active data.js integrity and perform any configured local-to-iCloud sync.

        Raises RuntimeError/OSError if verification or copy fails so shutdown is blocked.
        """
        with self.lock:
            result: dict[str, Any] = {"ok": True}
            if self.db_dir:
                data_file = self.db_dir / "data.js"
                if not data_file.is_file():
                    raise RuntimeError(f"Database file missing at '{data_file}'. Refusing to stop.")
                current_hash = sha256_file(data_file)
                if self.last_saved_hash and current_hash != self.last_saved_hash:
                    # External edit occurred or write drifted — make sure file is still valid JSON/JS
                    parse_data_js(data_file)
                # Ensure directory & data.js are flushed on disk (especially important for iCloud Drive)
                with data_file.open("rb") as f:
                    os.fsync(f.fileno())
                result["dbVerified"] = True
                result["dbHash"] = current_hash
                result["isIcloud"] = is_icloud_path(self.db_dir)

                if self.sync_target:
                    sync_info = sync_directory_verified(self.db_dir, self.sync_target)
                    self.pending_sync = False
                    self.last_sync_error = None
                    result["synced"] = True
                    result["syncInfo"] = sync_info
            return result


def make_handler(state: ServerState) -> type[BaseHTTPRequestHandler]:
    db_dir = state.db_dir
    db_file = (db_dir / "data.js").resolve() if db_dir else None
    images_dir = (db_dir / "images").resolve() if db_dir else None

    class FamilyTreeHandler(BaseHTTPRequestHandler):
        server_version = "FamilyTreeServer/2.0"

        def log_message(self, format: str, *args) -> None:  # noqa: A002
            if len(args) >= 2 and str(args[1]).startswith(("4", "5")):
                super().log_message(format, *args)

        def _is_same_origin(self) -> bool:
            origin = self.headers.get("Origin")
            if not origin:
                return True
            parsed = urllib.parse.urlsplit(origin)
            host = (parsed.hostname or "").lower()
            return host in ("localhost", "127.0.0.1", "::1")

        def _send_json(self, status: HTTPStatus, payload: dict[str, Any], head_only: bool = False) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self._send_bytes(
                status,
                body,
                "application/json; charset=utf-8",
                no_cache=True,
                head_only=head_only,
            )

        def _read_json_body(self, max_bytes: int) -> dict[str, Any]:
            raw_len = self.headers.get("Content-Length")
            if raw_len is None:
                raise ValueError("Missing Content-Length header.")
            length = int(raw_len)
            if length < 0 or length > max_bytes:
                raise ValueError(f"Request body exceeds limit ({max_bytes} bytes).")
            raw = self.rfile.read(length)
            parsed = json.loads(raw.decode("utf-8"))
            if not isinstance(parsed, dict):
                raise ValueError("JSON body must be an object.")
            return parsed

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

        def _serve_get(self, head_only: bool = False) -> None:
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
                writable = bool(db_dir and os.access(db_dir, os.W_OK))
                payload = {
                    "app": "family-tree",
                    "ok": True,
                    "schemaVersion": 2,
                    "dbConfigured": db_dir is not None,
                    "dbHasImages": bool(images_dir and images_dir.is_dir()),
                    "dbId": state.db_id,
                    "writable": writable,
                    "isIcloud": is_icloud_path(db_dir),
                    "syncConfigured": state.sync_target is not None,
                    "pendingSync": state.pending_sync,
                }
                self._send_json(HTTPStatus.OK, payload, head_only=head_only)
                return

            if norm_path == "/api/db":
                if not db_file or not db_file.is_file():
                    self._send_json(HTTPStatus.NOT_FOUND, {"ok": False, "error": "Database not configured."}, head_only=head_only)
                    return
                try:
                    data = parse_data_js(db_file)
                    self._send_json(
                        HTTPStatus.OK,
                        {
                            "ok": True,
                            "db": data,
                            "imageIds": state.list_image_ids(),
                            "writable": bool(db_dir and os.access(db_dir, os.W_OK)),
                        },
                        head_only=head_only,
                    )
                except Exception as exc:  # noqa: BLE001
                    self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"ok": False, "error": str(exc)}, head_only=head_only)
                return

            if norm_path == "/api/images":
                self._send_json(HTTPStatus.OK, {"ok": True, "imageIds": state.list_image_ids()}, head_only=head_only)
                return

            if norm_path == "/favicon.ico":
                self._send_bytes(HTTPStatus.NO_CONTENT, b"", "image/x-icon", head_only=head_only)
                return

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
            self._serve_get(head_only=False)

        def do_HEAD(self) -> None:  # noqa: N802
            self._serve_get(head_only=True)

        def do_POST(self) -> None:  # noqa: N802
            if not self._is_same_origin():
                self._send_json(HTTPStatus.FORBIDDEN, {"ok": False, "error": "Cross-origin POST rejected."})
                return

            parsed = urllib.parse.urlsplit(self.path)
            norm_path = posixpath.normpath(urllib.parse.unquote(parsed.path))

            try:
                if norm_path == "/api/save":
                    body = self._read_json_body(MAX_SAVE_BYTES)
                    payload = body.get("db") if "db" in body else body
                    result = state.save_db(payload)
                    self._send_json(HTTPStatus.OK, result)
                    return

                if norm_path == "/api/upload-image":
                    body = self._read_json_body(MAX_IMAGE_BYTES)
                    person_id = str(body.get("personId") or "")
                    data_url = str(body.get("dataUrl") or "")
                    result = state.upload_image(person_id, data_url)
                    self._send_json(HTTPStatus.OK, result)
                    return

                if norm_path == "/api/delete-image":
                    body = self._read_json_body(64 * 1024)
                    person_id = str(body.get("personId") or "")
                    result = state.delete_image(person_id)
                    self._send_json(HTTPStatus.OK, result)
                    return

                if norm_path == "/api/shutdown":
                    try:
                        # Consume optional empty body cleanly
                        raw_len = self.headers.get("Content-Length")
                        if raw_len:
                            length = int(raw_len)
                            if 0 < length <= 64 * 1024:
                                self.rfile.read(length)
                    except (ValueError, OSError):
                        pass

                    try:
                        verify = state.flush_and_verify_for_shutdown()
                    except Exception as exc:  # noqa: BLE001
                        state.last_sync_error = str(exc)
                        self._send_json(
                            HTTPStatus.INTERNAL_SERVER_ERROR,
                            {
                                "ok": False,
                                "error": f"Final save/iCloud sync failed: {exc}",
                                "shutdownAborted": True,
                            },
                        )
                        return

                    self._send_json(HTTPStatus.OK, {**verify, "stopping": True})
                    threading.Timer(0.25, state.shutdown_event.set).start()
                    return

                self._send_json(HTTPStatus.NOT_FOUND, {"ok": False, "error": "Unknown API endpoint."})
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": str(exc)})
            except Exception as exc:  # noqa: BLE001
                self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"ok": False, "error": str(exc)})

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
        help="Path to family data directory containing data.js (and optional images/). Defaults to FAMILY_TREE_DB or ./db.",
    )
    parser.add_argument(
        "--sync-to",
        default=None,
        help="Optional target directory (e.g. iCloud Drive folder) to copy and verify on shutdown.",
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
    sync_target = resolve_sync_target(args.sync_to, db_dir)

    if args.port > 0:
        existing = probe_existing_server(args.port)
        if existing and existing.get("dbId") == db_id:
            url = f"http://localhost:{args.port}/"
            print(f"Family Tree server is already running at {url}")
            if args.open:
                webbrowser.open(url)
            return 0

    shutdown_event = threading.Event()
    state = ServerState(db_dir, db_id, sync_target, shutdown_event)
    handler = make_handler(state)
    servers, actual_port = bind_localhost_servers(args.port, handler)
    url = f"http://localhost:{actual_port}/"

    threads: list[threading.Thread] = []
    for srv in servers:
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        threads.append(t)

    ready = wait_until_ready(actual_port)
    db_status = str(db_dir) if db_dir else "Not configured (showing setup screen)"
    print("")
    print("  Family Tree Server (v2)")
    print("  -----------------------")
    print(f"  URL:      {url}")
    print(f"  Database: {db_status}")
    if sync_target:
        print(f"  Sync To:  {sync_target}")
    print("  Use the power button in the UI or press Ctrl+C to stop.")
    print("")
    sys.stdout.flush()

    if args.open and ready:
        webbrowser.open(url)
    elif args.open and not ready:
        print(f"Warning: Server did not respond to health check before timeout; open {url} manually.", file=sys.stderr)

    try:
        while not shutdown_event.is_set() and any(t.is_alive() for t in threads):
            shutdown_event.wait(timeout=0.35)
    except KeyboardInterrupt:
        print("\nStopping Family Tree server…")
    finally:
        if shutdown_event.is_set():
            print("Stopping Family Tree server (requested from UI)…")
        for srv in servers:
            srv.shutdown()
            srv.server_close()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
